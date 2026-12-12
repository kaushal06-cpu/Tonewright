import type {
  CompositionSpec,
  DrumLaneId,
  GeneratedSong,
  TrackId,
  TrackMixState,
} from '../types/music';
import { STYLES, TRACKS } from '../music/styles';
import { clamp, mtof, swingWarp } from '../music/theory';
import { playCachedDrumBuffer, playDrumHit, playFxEvent, prewarmDrumBuffers } from './drums';
import { createMasterGraph, MASTER_SEND_RATIOS, type MasterGraph } from './masterGraph';
import { playPatch, startLivePatch, type LiveVoiceHandle } from './patches';

const yieldOfflineTick = (): Promise<void> => {
  if (typeof MessageChannel !== 'undefined') {
    return new Promise((resolve) => {
      const mc = new MessageChannel();
      mc.port1.onmessage = () => resolve();
      mc.port2.postMessage(null);
    });
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
};

export function midiToTunedFreq(midi: number, tuningCents = 0): number {
  const base = mtof(midi);
  if (!tuningCents) return base;
  return base * Math.pow(2, clamp(tuningCents, -100, 100) / 1200);
}

export interface StudioStateSnapshot {
  spec: CompositionSpec;
  song: GeneratedSong;
  mix: Record<TrackId, TrackMixState>;
  master: number;
  tex: number;
  eq: { bass: number; mid: number; treble: number };
}

class StudioAudioEngine {
  ctx: AudioContext | null = null;
  graph: MasterGraph | null = null;
  playing = false;
  loop = true;
  loopSectionRange: { startStep: number; endStep: number } | null = null;
  finished = false;
  cursor = 0; // current playhead step
  nextStep = 0;
  endTime = 0;
  playbackRate = 1;
  metronomeEnabled = false;

  private timerId: number | null = null;
  private startAudioTime = 0;
  private startStep = 0;
  private playSessionId = 0;
  private snapshot: StudioStateSnapshot | null = null;
  private sessionBuses: Record<TrackId, GainNode> | null = null;
  private sessionPanPool: Record<TrackId, StereoPannerNode[]> | null = null;
  private liveVoices = new Map<string, LiveVoiceHandle>();
  private sustainedVoices: LiveVoiceHandle[] = [];

  ensureContext(): AudioContext {
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      try {
        this.ctx = new AC({ latencyHint: 'playback' });
      } catch {
        this.ctx = new AC();
      }
      this.graph = createMasterGraph(this.ctx, true);
    }
    if ((this.ctx.state as string) !== 'running') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /** Synchronously primes and resumes Web Audio during a user gesture (required before async API calls). */
  unlock(): Promise<void> {
    const ctx = this.ensureContext();
    try {
      const silent = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = silent;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(g);
      g.connect(ctx.destination);
      src.start(0);
    } catch {
      // ignore unlock buffer failure
    }
    if ((ctx.state as string) !== 'running') {
      return ctx.resume().catch(() => {});
    }
    return Promise.resolve();
  }

  /** Smoothly fades out & disconnects any ringing voices from the prior playback session. */
  private fadeOutSessionBuses() {
    if (!this.ctx || !this.sessionBuses) return;
    const oldBuses = this.sessionBuses;
    const oldPool = this.sessionPanPool;
    this.sessionBuses = null;
    this.sessionPanPool = null;
    const now = this.ctx.currentTime;
    for (const t of TRACKS) {
      const g = oldBuses[t];
      try {
        g.gain.cancelScheduledValues(now);
        g.gain.setValueAtTime(g.gain.value, now);
        g.gain.linearRampToValueAtTime(0, now + 0.03);
      } catch {
        // ignore
      }
    }
    window.setTimeout(() => {
      for (const t of TRACKS) {
        try {
          oldBuses[t].disconnect();
          if (oldPool?.[t]) {
            for (const p of oldPool[t]) p.disconnect();
          }
        } catch {
          // ignore
        }
      }
    }, 80);
  }

  private createSessionBuses(): Record<TrackId, GainNode> | null {
    if (!this.ctx || !this.graph) return null;
    this.fadeOutSessionBuses();
    const buses = {} as Record<TrackId, GainNode>;
    const panPool = {} as Record<TrackId, StereoPannerNode[]>;
    const now = this.ctx.currentTime;
    const panValues = [-0.45, -0.25, 0, 0.25, 0.45];
    for (const t of TRACKS) {
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(1, now + 0.014);
      g.connect(this.graph.tracks[t]);
      buses[t] = g;
      panPool[t] = panValues.map((pv) => {
        const p = this.ctx!.createStereoPanner();
        p.pan.value = pv;
        p.connect(g);
        return p;
      });
    }
    this.sessionBuses = buses;
    this.sessionPanPool = panPool;
    return buses;
  }

  updateLive(snap: StudioStateSnapshot) {
    this.snapshot = snap;
    if (this.graph && this.ctx) {
      this.graph.update({
        spec: snap.spec,
        mix: snap.mix,
        master: snap.master,
        texLevel: snap.tex,
        eq: snap.eq,
      });
      if (this.playing) {
        this.graph.startTexture(snap.spec.texture);
      }
    }
  }

  play(snap: StudioStateSnapshot, fromStep?: number) {
    const ctx = this.ensureContext();
    const sessionId = ++this.playSessionId;
    this.snapshot = snap;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }

    let startS = clamp(fromStep ?? this.cursor, 0, Math.max(0, snap.song.T - 1));
    if (this.loopSectionRange) {
      const { startStep, endStep } = this.loopSectionRange;
      if (startS < startStep || startS >= endStep) startS = startStep;
    }
    this.cursor = startS;
    this.nextStep = startS;
    this.startStep = startS;
    this.finished = false;
    this.playing = true;

    this.createSessionBuses();
    this.updateLive(snap);
    this.graph?.startTexture(snap.spec.texture);

    const beginScheduling = () => {
      if (!this.playing || this.playSessionId !== sessionId || !this.ctx) return;
      this.startAudioTime = this.ctx.currentTime + 0.06;
      this.scheduleLoop();
      if (this.timerId !== null) window.clearInterval(this.timerId);
      this.timerId = window.setInterval(() => this.scheduleLoop(), 25);
    };

    if (ctx.state === 'running') {
      beginScheduling();
    } else {
      void ctx
        .resume()
        .then(() => {
          beginScheduling();
        })
        .catch(() => {
          beginScheduling();
        });
    }
  }

  pause(snap: StudioStateSnapshot) {
    if (!this.playing) return;
    this.cursor = this.getPosition(snap);
    this.playing = false;
    this.playSessionId++;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    this.fadeOutSessionBuses();
    this.graph?.stopTexture();
  }

  stop() {
    this.playing = false;
    this.finished = false;
    this.playSessionId++;
    this.cursor = 0;
    this.nextStep = 0;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    this.fadeOutSessionBuses();
    this.graph?.stopTexture();
  }

  seek(snap: StudioStateSnapshot, step: number) {
    const clamped = clamp(step, 0, Math.max(0, snap.song.T - 1));
    this.cursor = clamped;
    if (this.playing) {
      this.play(snap, clamped);
    }
  }

  getPosition(snap: StudioStateSnapshot): number {
    if (!this.playing || !this.ctx || this.ctx.state !== 'running') return this.cursor;
    const effBpm = snap.spec.bpm * this.playbackRate;
    const stepSec = 60 / (effBpm * 4);
    const elapsed = Math.max(0, this.ctx.currentTime - this.startAudioTime);
    const pos = this.startStep + elapsed / stepSec;

    if (this.loopSectionRange) {
      const { startStep, endStep } = this.loopSectionRange;
      const len = Math.max(1, endStep - startStep);
      if (pos >= startStep) {
        return startStep + ((pos - startStep) % len);
      }
    }

    if (this.loop && snap.song.T > 0) {
      return pos % snap.song.T;
    }
    return clamp(pos, 0, snap.song.T);
  }

  previewNote(snap: StudioStateSnapshot, patchName: string, midi: number, durSteps = 2, vel = 0.76) {
    const ctx = this.ensureContext();
    this.updateLive(snap);
    if (!this.graph) return;
    const t = ctx.currentTime + 0.008;
    const sec = Math.max(0.16, (durSteps * 60) / (snap.spec.bpm * 4));
    const tc = snap.spec.tuningCents || 0;
    playPatch(patchName, ctx, this.graph.auditionBus, midiToTunedFreq(midi, tc), t, sec, clamp(vel, 0.15, 0.94));
  }

  previewChord(snap: StudioStateSnapshot, patchName: string, midis: number[], durSteps = 4, vel = 0.68) {
    const ctx = this.ensureContext();
    this.updateLive(snap);
    if (!this.graph || !midis.length) return;
    const baseT = ctx.currentTime + 0.008;
    const sec = Math.max(0.28, (durSteps * 60) / (snap.spec.bpm * 4));
    const scaleVel = clamp(vel / Math.sqrt(Math.max(1, midis.length * 0.65)), 0.18, 0.8);
    const tc = snap.spec.tuningCents || 0;
    midis.forEach((m, i) => {
      playPatch(patchName, ctx, this.graph!.auditionBus, midiToTunedFreq(m, tc), baseT + i * 0.012, sec, scaleVel);
    });
  }

  startLiveNote(keyId: string, snap: StudioStateSnapshot, patchName: string, midi: number, vel = 0.78) {
    const ctx = this.ensureContext();
    this.updateLive(snap);
    if (!this.graph) return;
    const prev = this.liveVoices.get(keyId);
    if (prev) {
      prev.release(false);
      this.liveVoices.delete(keyId);
    }
    const tc = snap.spec.tuningCents || 0;
    const handle = startLivePatch(
      patchName,
      ctx,
      this.graph.auditionBus,
      midiToTunedFreq(midi, tc),
      clamp(vel, 0.15, 0.94)
    );
    this.liveVoices.set(keyId, handle);
  }

  stopLiveNote(keyId: string, sustainPedal = false) {
    const handle = this.liveVoices.get(keyId);
    if (!handle) return;
    this.liveVoices.delete(keyId);
    if (sustainPedal) {
      this.sustainedVoices.push(handle);
    } else {
      handle.release(false);
    }
  }

  releaseSustainedNotes() {
    if (!this.sustainedVoices.length) return;
    for (const h of this.sustainedVoices) h.release(false);
    this.sustainedVoices = [];
  }

  private playMetronomeClick(time: number, isDownbeat: boolean) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isDownbeat ? 1560 : 1040, time);
    osc.frequency.exponentialRampToValueAtTime(isDownbeat ? 680 : 480, time + 0.025);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(isDownbeat ? 0.28 : 0.16, time + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.04);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(time);
    osc.stop(time + 0.045);
  }

  previewDrum(snap: StudioStateSnapshot, lane: DrumLaneId) {
    const ctx = this.ensureContext();
    this.updateLive(snap);
    if (!this.graph) return;
    const kit = snap.spec.kit || STYLES[snap.spec.genre].kit;
    playDrumHit(kit, lane, ctx, this.graph.tracks.drums, ctx.currentTime + 0.01, 0.8);
  }

  private scheduleLoop() {
    if (!this.playing || !this.ctx || !this.graph || !this.snapshot) return;
    const snap = this.snapshot;
    const { song, spec } = snap;
    const style = STYLES[spec.genre];
    const effBpm = spec.bpm * this.playbackRate;
    const stepSec = 60 / (effBpm * 4);
    const ahead = 0.48;
    const maxCatchupLag = 0.08;
    const now = this.ctx.currentTime;
    const targetTracks = this.sessionBuses || this.graph.tracks;
    let stepsScheduled = 0;

    while (stepsScheduled < 12) {
      const stepTime = this.startAudioTime + (this.nextStep - this.startStep) * stepSec;
      if (stepTime > now + ahead) break;

      // If main thread stalled (e.g. during audio/video export), skip missed past steps
      // rather than piling them all onto `now + 0.01` and clipping the audio bus!
      if (stepTime < now - maxCatchupLag) {
        const missed = Math.max(1, Math.floor((now - 0.02 - stepTime) / stepSec));
        this.nextStep += missed;
        if (!this.loop && !this.loopSectionRange && this.nextStep >= song.T) {
          this.finished = true;
          this.endTime = now + 0.4;
          break;
        }
        continue;
      }

      let wrappedStep: number;
      if (this.loopSectionRange) {
        const { startStep, endStep } = this.loopSectionRange;
        const len = Math.max(1, endStep - startStep);
        wrappedStep = startStep + (Math.max(0, this.nextStep - startStep) % len);
      } else if (this.loop) {
        wrappedStep = this.nextStep % song.T;
      } else {
        if (this.nextStep >= song.T) {
          this.finished = true;
          this.endTime = stepTime + 0.4;
          break;
        }
        wrappedStep = this.nextStep;
      }

      const windowStart = wrappedStep;
      const windowEnd = wrappedStep + 1;
      const baseTime = stepTime;

      const spb = song.stepsPerBar || 16;
      const beatDiv = spec.timeSignature === '6/8' ? 6 : 4;
      if (this.metronomeEnabled && wrappedStep % beatDiv === 0) {
        const clickTime = Math.max(now + 0.008, baseTime);
        this.playMetronomeClick(clickTime, wrappedStep % spb === 0);
      }

      const kit = spec.kit || style.kit;
      const human = spec.humanize * 0.012;
      const swP = style.swingP || 2;

      for (const track of TRACKS) {
        const dst = targetTracks[track];
        const pool = this.sessionPanPool?.[track];
        const evs = song.tracks[track];
        for (let i = 0; i < evs.length; i++) {
          const ev = evs[i];
          if (ev.t < windowStart || ev.t >= windowEnd) continue;
          const warped = swingWarp(ev.t, spec.swing, swP);
          const dt = (warped - windowStart) * stepSec;
          const jitter = track === 'drums' && ev.lane === 'kick' ? 0 : Math.random() * human * 0.6;
          const tPlay = Math.max(now + 0.01, baseTime + dt + jitter);
          const durSec = Math.max(0.04, ev.d * stepSec);
          const vel = clamp(ev.v * song.fadeAt(ev.t), 0.12, 0.94);

          try {
            if (track === 'drums') {
              playDrumHit(ev.kit || kit, ev.lane || 'kick', this.ctx, dst, tPlay, vel, ev.p);
              if (ev.lane === 'kick' && style.sidechain > 0 && !(style.indian && !spec.mixModern)) {
                this.graph.duckSidechain(tPlay, style.sidechain, effBpm);
              }
            } else if (track === 'fx') {
              playFxEvent(ev.kind || 'impact', this.ctx, dst, tPlay, durSec, vel);
            } else {
              const patch = spec.patches[track] || style[track].patch[0];
              let noteDst: AudioNode = dst;
              if (ev.pan && Math.abs(ev.pan) > 0.04 && pool && pool.length === 5) {
                const idx = clamp(Math.round((clamp(ev.pan, -0.45, 0.45) + 0.45) / 0.225), 0, 4);
                noteDst = pool[idx];
              }
              const tc = spec.tuningCents || 0;
              playPatch(patch, this.ctx, noteDst, midiToTunedFreq(ev.n, tc), tPlay, durSec, vel, {
                from: ev.from ? midiToTunedFreq(ev.from, tc) : undefined,
              });
            }
          } catch {
            // Skip single problematic event without halting scheduler
          }
        }
      }

      this.nextStep++;
      stepsScheduled++;
    }
  }
}

export const Engine = new StudioAudioEngine();

export async function renderSongOffline(
  snap: StudioStateSnapshot,
  opts: { only?: TrackId | 'texture' } = {}
): Promise<AudioBuffer> {
  const { song, spec, mix, master, tex, eq } = snap;
  const style = STYLES[spec.genre];
  const sr = 44100;
  const stepSec = 60 / (spec.bpm * 4);
  const anySolo = TRACKS.some((t) => mix[t]?.solo);

  const audibleTracks: TrackId[] = opts.only
    ? opts.only === 'texture'
      ? []
      : [opts.only]
    : TRACKS.filter((t) => {
        const m = mix[t];
        return !m?.mute && (!anySolo || Boolean(m?.solo)) && m.vol > 0.001 && song.tracks[t].length > 0;
      });

  const isPureAcoustic =
    !spec.mixModern &&
    (Boolean(style?.indian) ||
      spec.arrangementStyle === 'traditional_folk' ||
      spec.arrangementStyle === 'classical');

  const needReverb =
    audibleTracks.some((t) => MASTER_SEND_RATIOS.rev[t] > 0) &&
    spec.space > (isPureAcoustic ? 0.08 : 0.03);
  const needDelay = !isPureAcoustic && audibleTracks.some((t) => MASTER_SEND_RATIOS.del[t] > 0) && spec.echo > 0.01;
  const needChorus =
    !isPureAcoustic && audibleTracks.some((t) => MASTER_SEND_RATIOS.ch[t] > 0) && (spec.width ?? 0.6) > 0.01;
  const needTexture = (!opts.only || opts.only === 'texture') && spec.texture !== 'none' && tex > 0.001;

  const tailSec = needReverb || needDelay ? 1.5 : 0.65;
  const totalSec = song.T * stepSec + tailSec;
  const off = new OfflineAudioContext(2, Math.ceil(totalSec * sr), sr);
  const graph = createMasterGraph(off, false, {
    neededBuses: {
      reverb: needReverb,
      delay: needDelay,
      chorus: needChorus,
      texture: needTexture,
    },
  });

  graph.update({ spec, mix, master, texLevel: tex, eq });
  if (opts.only) {
    for (const t of TRACKS) {
      graph.tracks[t].gain.value = opts.only === t ? clamp(mix[t].vol, 0, 1) * 1.08 : 0;
    }
    if (opts.only === 'texture' && needTexture) graph.startTexture(spec.texture);
  } else if (needTexture) {
    graph.startTexture(spec.texture);
  }

  const kit = spec.kit || style.kit;
  const swP = style.swingP || 2;
  const tc = spec.tuningCents || 0;
  const panValues = [-0.45, -0.25, 0, 0.25, 0.45];

  // Pre-render each unique (kit, lane) drum hit once to replace thousands of offline oscillators/filters
  const drumBufs =
    audibleTracks.includes('drums') && song.tracks.drums.length > 0
      ? await prewarmDrumBuffers(off, song.tracks.drums, kit)
      : new Map<string, AudioBuffer>();

  let lastYield = performance.now();
  for (const track of audibleTracks) {
    const dst = graph.tracks[track];
    const events = song.tracks[track];
    if (!events.length) continue;

    // Reuse a 5-slot StereoPannerNode pool per track rather than creating 1500+ nodes
    let panPool: StereoPannerNode[] | null = null;
    if (track !== 'drums' && track !== 'fx') {
      panPool = panValues.map((pv) => {
        const p = off.createStereoPanner();
        p.pan.value = pv;
        p.connect(dst);
        return p;
      });
    }

    let evIdx = 0;
    for (const ev of events) {
      const tPlay = 0.02 + swingWarp(ev.t, spec.swing, swP) * stepSec;
      const durSec = Math.max(0.04, ev.d * stepSec);
      const vel = clamp(ev.v * song.fadeAt(ev.t), 0.12, 0.94);

      if (track === 'drums') {
        const evKit = ev.kit || kit;
        const evLane = ev.lane || 'kick';
        const pKey = ev.p !== undefined ? ev.p.toFixed(1) : '';
        const cachedBuf = drumBufs.get(`${sr}:${evKit}:${evLane}:${pKey}`);
        if (cachedBuf) {
          const jitter = 0.992 + ((evIdx * 7) % 13) * 0.0012;
          playCachedDrumBuffer(off, dst, cachedBuf, tPlay, vel, jitter);
        } else {
          playDrumHit(evKit, evLane, off, dst, tPlay, vel, ev.p);
        }
        if (evLane === 'kick' && style.sidechain > 0 && !(style.indian && !spec.mixModern)) {
          graph.duckSidechain(tPlay, style.sidechain, spec.bpm);
        }
      } else if (track === 'fx') {
        playFxEvent(ev.kind || 'impact', off, dst, tPlay, durSec, vel);
      } else {
        const patch = spec.patches[track] || style[track].patch[0];
        let noteDst: AudioNode = dst;
        if (panPool && ev.pan && Math.abs(ev.pan) > 0.04) {
          const idx = clamp(Math.round((ev.pan + 0.5) * 4), 0, 4);
          noteDst = panPool[idx];
        }
        playPatch(patch, off, noteDst, midiToTunedFreq(ev.n, tc), tPlay, durSec, vel, {
          from: ev.from ? midiToTunedFreq(ev.from, tc) : undefined,
        });
      }

      evIdx++;
      if (Engine.playing && evIdx % 160 === 0 && performance.now() - lastYield >= 10) {
        await yieldOfflineTick();
        lastYield = performance.now();
      }
    }
    if (Engine.playing) {
      await yieldOfflineTick();
      lastYield = performance.now();
    }
  }

  return await off.startRendering();
}

export interface SoloOfflineRenderNote {
  step: number;
  midi: number;
  durSteps: number;
  vel: number;
}

export async function renderSoloNotesOffline(opts: {
  notes: SoloOfflineRenderNote[];
  patchName: string;
  bpm: number;
  tuningCents?: number;
  eq?: { bass: number; mid: number; treble: number };
}): Promise<AudioBuffer> {
  const { notes, patchName, bpm, tuningCents = 0, eq = { bass: 1, mid: 0, treble: 1 } } = opts;
  const sr = 44100;
  const stepSec = 60 / (clamp(bpm, 40, 210) * 4);
  const maxStepEnd = notes.reduce((m, n) => Math.max(m, n.step + n.durSteps), 4);
  const totalSec = maxStepEnd * stepSec + 2.2;
  const off = new OfflineAudioContext(2, Math.ceil(totalSec * sr), sr);
  const graph = createMasterGraph(off, false, {
    neededBuses: { reverb: true, delay: true, chorus: false, texture: false },
  });

  const soloSpec = {
    bpm,
    space: 0.34,
    echo: 0.16,
    warmth: 0.25,
    width: 0.55,
    brightness: 0.65,
    texture: 'none',
  } as CompositionSpec;

  const soloMix: Record<TrackId, TrackMixState> = {
    drums: { vol: 0, pan: 0, mute: true, solo: false },
    bass: { vol: 0, pan: 0, mute: true, solo: false },
    chords: { vol: 0, pan: 0, mute: true, solo: false },
    pad: { vol: 0, pan: 0, mute: true, solo: false },
    arp: { vol: 0, pan: 0, mute: true, solo: false },
    lead: { vol: 0.92, pan: 0, mute: false, solo: false },
    fx: { vol: 0, pan: 0, mute: true, solo: false },
  };

  graph.update({ spec: soloSpec, mix: soloMix, master: 0.9, texLevel: 0, eq });
  const dst = graph.tracks.lead;
  const minStep = notes.reduce((m, n) => Math.min(m, n.step), Infinity);
  const offsetSteps = Number.isFinite(minStep) ? minStep : 0;

  for (const n of notes) {
    const tPlay = 0.04 + Math.max(0, n.step - offsetSteps) * stepSec;
    const durSec = Math.max(0.14, n.durSteps * stepSec);
    playPatch(patchName, off, dst, midiToTunedFreq(n.midi, tuningCents), tPlay, durSec, clamp(n.vel, 0.2, 0.92));
  }

  return await off.startRendering();
}

