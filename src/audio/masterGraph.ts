import type { CompositionSpec, TextureId, TrackId, TrackMixState } from '../types/music';
import { STYLES, TRACKS } from '../music/styles';
import { clamp } from '../music/theory';
import { biq, getPinkNoiseBuffer } from './patches';

const rawIrCache = new Map<string, { left: Float32Array; right: Float32Array; len: number }>();

/** Silky 3D stereo studio room IR: distinct L/R early reflections + frequency-damped late hall tail. */
function makeStudioIR(ctx: BaseAudioContext, secs: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const clampedSecs = Math.round(clamp(secs, 0.45, 4.5) * 100) / 100;
  const cacheKey = `${sr}:${clampedSecs}`;
  let cached = rawIrCache.get(cacheKey);
  if (!cached) {
    const len = Math.max(Math.round(sr * 0.4), Math.round(sr * clampedSecs));
    const left = new Float32Array(len);
    const right = new Float32Array(len);
    const erTapsL = [0.013, 0.023, 0.037, 0.053];
    const erTapsR = [0.017, 0.029, 0.043, 0.061];
    const preDelaySamp = Math.round(sr * 0.016);
    const span = Math.max(1, len - preDelaySamp);
    const rampSamp = sr * 0.028;

    for (let ch = 0; ch < 2; ch++) {
      const d = ch === 0 ? left : right;
      const taps = ch === 0 ? erTapsL : erTapsR;
      for (let ti = 0; ti < taps.length; ti++) {
        const idx = Math.min(len - 1, Math.round(taps[ti] * sr));
        d[idx] += (ti % 2 === 0 ? 1 : -1) * (0.34 / (ti + 1));
      }

      let lpState = 0;
      for (let i = preDelaySamp; i < len; i++) {
        const t = (i - preDelaySamp) / span;
        const env = Math.pow(1 - t, 2.35) * Math.min(1, (i - preDelaySamp) / rampSamp);
        const raw = (Math.random() * 2 - 1) * env;
        lpState = lpState * 0.78 + raw * 0.22;
        d[i] += lpState * 0.54;
      }
    }
    cached = { left, right, len };
    rawIrCache.set(cacheKey, cached);
  }

  const buf = ctx.createBuffer(2, cached.len, sr);
  buf.getChannelData(0).set(cached.left);
  buf.getChannelData(1).set(cached.right);
  return buf;
}

export const MASTER_SEND_RATIOS: {
  rev: Record<TrackId, number>;
  del: Record<TrackId, number>;
  ch: Record<TrackId, number>;
} = {
  rev: {
    drums: 0.08,
    bass: 0,
    chords: 0.28,
    pad: 0.44,
    arp: 0.30,
    lead: 0.32,
    fx: 0.38,
  },
  del: {
    drums: 0,
    bass: 0,
    chords: 0.10,
    pad: 0.14,
    arp: 0.24,
    lead: 0.24,
    fx: 0.22,
  },
  ch: {
    drums: 0,
    bass: 0,
    chords: 0.12,
    pad: 0.24,
    arp: 0.04,
    lead: 0,
    fx: 0.10,
  },
};

export interface MasterGraphOptions {
  neededBuses?: {
    reverb?: boolean;
    delay?: boolean;
    chorus?: boolean;
    texture?: boolean;
  };
}

export interface MasterGraph {
  ctx: BaseAudioContext;
  tracks: Record<TrackId, GainNode>;
  auditionBus: GainNode;
  panners: Record<TrackId, StereoPannerNode>;
  sendReverb: Partial<Record<TrackId, GainNode>>;
  sendDelay: Partial<Record<TrackId, GainNode>>;
  sendChorus: Partial<Record<TrackId, GainNode>>;
  eq: { bass: BiquadFilterNode; mid: BiquadFilterNode; treble: BiquadFilterNode };
  masterGain: GainNode;
  analyser: AnalyserNode | null;
  update: (opts: {
    spec: CompositionSpec;
    mix: Record<TrackId, TrackMixState>;
    master: number;
    texLevel: number;
    eq: { bass: number; mid: number; treble: number };
  }) => void;
  startTexture: (tex: TextureId) => void;
  stopTexture: () => void;
  duckSidechain: (t: number, amount: number, bpm: number) => void;
}

export function createMasterGraph(
  ctx: BaseAudioContext,
  withAnalyser = true,
  opts: MasterGraphOptions = {}
): MasterGraph {
  const enableReverb = opts.neededBuses?.reverb ?? true;
  const enableDelay = opts.neededBuses?.delay ?? true;
  const enableChorus = opts.neededBuses?.chorus ?? true;
  const enableTexture = opts.neededBuses?.texture ?? true;

  // Master Bus Architecture (High-headroom, zero intermodulation buzz):
  // Tracks -> Track HPF -> Panners -> Dry/Duck Bus & Sends -> Sum Headroom Stage -> Tone Filter -> 3-Band EQ
  // -> Gentle Bus Glue -> Clean Peak Safety Limiter -> Master Gain -> Analyser -> Out

  const dryBus = ctx.createGain();
  const duckBus = ctx.createGain();
  const sumBus = ctx.createGain();
  sumBus.gain.value = 0.95; // Full-presence summing stage driving clean mastering compression

  const subCleanHP = biq(ctx, 'highpass', 30, 0.55); // Remove sub-sonic DC rumble eating limiter headroom
  const toneLP = biq(ctx, 'lowpass', 16500, 0.5);

  const eqBass = biq(ctx, 'lowshelf', 100);
  const eqMid = biq(ctx, 'peaking', 1100, 0.8);
  const eqTreble = biq(ctx, 'highshelf', 7200);

  // Subtle linear analog tilt/warmth shelf without nonlinear intermodulation fuzz
  const warmthLow = biq(ctx, 'lowshelf', 210);
  warmthLow.gain.value = 0.6;

  // Transparent bus glue compressor + clean studio makeup stage
  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -14;
  glue.knee.value = 12;
  glue.ratio.value = 2.0;
  glue.attack.value = 0.018;
  glue.release.value = 0.22;

  const makeupGain = ctx.createGain();
  makeupGain.gain.value = 1.42;

  const masterGain = ctx.createGain();
  masterGain.gain.value = 1.22;

  // Fast peak-catching brickwall safety limiter AFTER masterGain so louder master drives punch cleanly without DAC clipping
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -0.9;
  limiter.knee.value = 2.5;
  limiter.ratio.value = 18;
  limiter.attack.value = 0.0012;
  limiter.release.value = 0.09;

  let analyser: AnalyserNode | null = null;
  if (withAnalyser && 'createAnalyser' in ctx) {
    analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.82;
  }

  // Silk Convolution Reverb Send (high-passed cleanly so low-end never muddies)
  let revIn: GainNode | null = null;
  let revOut: GainNode | null = null;
  if (enableReverb) {
    revIn = ctx.createGain();
    const revHP = biq(ctx, 'highpass', 260, 0.55);
    const revLP = biq(ctx, 'lowpass', 4200, 0.48);
    const convolver = ctx.createConvolver();
    convolver.buffer = makeStudioIR(ctx, withAnalyser ? 2.0 : 0.55);
    revOut = ctx.createGain();
    revOut.gain.value = 0.2;
    revIn.connect(revHP);
    revHP.connect(revLP);
    revLP.connect(convolver);
    convolver.connect(revOut);
    revOut.connect(sumBus);
  }

  // Stereo Ping-Pong Delay Send
  let delIn: GainNode | null = null;
  let delL: DelayNode | null = null;
  let delR: DelayNode | null = null;
  let delOut: GainNode | null = null;
  if (enableDelay) {
    delIn = ctx.createGain();
    delL = ctx.createDelay(2.0);
    delR = ctx.createDelay(2.0);
    delL.delayTime.value = 0.24;
    delR.delayTime.value = 0.36;
    const delFbL = ctx.createGain();
    const delFbR = ctx.createGain();
    delFbL.gain.value = 0.22;
    delFbR.gain.value = 0.22;
    const delDamp = biq(ctx, 'lowpass', 2400, 0.55);
    const delPanL = ctx.createStereoPanner();
    const delPanR = ctx.createStereoPanner();
    delPanL.pan.value = -0.42;
    delPanR.pan.value = 0.42;
    delOut = ctx.createGain();
    delOut.gain.value = 0.14;

    delIn.connect(delDamp);
    delDamp.connect(delL);
    delL.connect(delPanL);
    delPanL.connect(delOut);
    delL.connect(delFbL);
    delFbL.connect(delR);
    delR.connect(delPanR);
    delPanR.connect(delOut);
    delR.connect(delFbR);
    delFbR.connect(delL);
    delOut.connect(sumBus);
  }

  // Subtle Stereo Dimension Chorus (pad/chords only so leads never comb-filter)
  let chIn: GainNode | null = null;
  let chOut: GainNode | null = null;
  if (enableChorus) {
    chIn = ctx.createGain();
    const chL = ctx.createDelay(0.1);
    const chR = ctx.createDelay(0.1);
    chL.delayTime.value = 0.013;
    chR.delayTime.value = 0.018;
    const chLfo = ctx.createOscillator();
    chLfo.type = 'sine';
    chLfo.frequency.value = 0.42;
    const chDepthL = ctx.createGain();
    const chDepthR = ctx.createGain();
    chDepthL.gain.value = 0.0018;
    chDepthR.gain.value = -0.0018;
    chLfo.connect(chDepthL);
    chLfo.connect(chDepthR);
    chDepthL.connect(chL.delayTime);
    chDepthR.connect(chR.delayTime);
    chLfo.start();
    const chPanL = ctx.createStereoPanner();
    const chPanR = ctx.createStereoPanner();
    chPanL.pan.value = -0.58;
    chPanR.pan.value = 0.58;
    chOut = ctx.createGain();
    chOut.gain.value = 0.12;

    chIn.connect(chL);
    chIn.connect(chR);
    chL.connect(chPanL);
    chR.connect(chPanR);
    chPanL.connect(chOut);
    chPanR.connect(chOut);
    chOut.connect(sumBus);
  }

  // Wire Clean Linear Mastering Chain
  dryBus.connect(sumBus);
  duckBus.connect(sumBus);
  sumBus.connect(subCleanHP);
  subCleanHP.connect(warmthLow);
  warmthLow.connect(toneLP);
  toneLP.connect(eqBass);
  eqBass.connect(eqMid);
  eqMid.connect(eqTreble);
  eqTreble.connect(glue);
  glue.connect(makeupGain);
  makeupGain.connect(masterGain);
  masterGain.connect(limiter);

  if (analyser) {
    limiter.connect(analyser);
    analyser.connect(ctx.destination);
  } else {
    limiter.connect(ctx.destination);
  }

  // Per-track strips
  const tracks = {} as Record<TrackId, GainNode>;
  const panners = {} as Record<TrackId, StereoPannerNode>;
  const sendReverb: Partial<Record<TrackId, GainNode>> = {};
  const sendDelay: Partial<Record<TrackId, GainNode>> = {};
  const sendChorus: Partial<Record<TrackId, GainNode>> = {};

  for (const t of TRACKS) {
    const g = ctx.createGain();
    g.gain.value = 0.72;
    const p = ctx.createStereoPanner();
    const targetDry = t === 'chords' || t === 'pad' ? duckBus : dryBus;

    if (t === 'chords' || t === 'pad' || t === 'arp' || t === 'lead') {
      const hpf = biq(ctx, 'highpass', t === 'chords' || t === 'pad' ? 75 : 95, 0.55);
      g.connect(hpf);
      hpf.connect(p);
    } else {
      g.connect(p);
    }
    p.connect(targetDry);

    if (revIn && MASTER_SEND_RATIOS.rev[t] > 0) {
      const rs = ctx.createGain();
      rs.gain.value = MASTER_SEND_RATIOS.rev[t];
      p.connect(rs);
      rs.connect(revIn);
      sendReverb[t] = rs;
    }

    if (delIn && MASTER_SEND_RATIOS.del[t] > 0) {
      const ds = ctx.createGain();
      ds.gain.value = MASTER_SEND_RATIOS.del[t];
      p.connect(ds);
      ds.connect(delIn);
      sendDelay[t] = ds;
    }

    if (chIn && MASTER_SEND_RATIOS.ch[t] > 0) {
      const cs = ctx.createGain();
      cs.gain.value = MASTER_SEND_RATIOS.ch[t];
      p.connect(cs);
      cs.connect(chIn);
      sendChorus[t] = cs;
    }

    tracks[t] = g;
    panners[t] = p;
  }

  // Dedicated Studio Keys & Chords audition bus (clean loud studio room send)
  const auditionBus = ctx.createGain();
  auditionBus.gain.value = 1.18;
  auditionBus.connect(dryBus);
  if (revIn) {
    const auditionRev = ctx.createGain();
    auditionRev.gain.value = 0.18;
    auditionBus.connect(auditionRev);
    auditionRev.connect(revIn);
  }

  // Gentle Ambience Texture Engine (smooth fade-in, subtle level, zero hiss over instruments)
  const texGain = enableTexture ? ctx.createGain() : null;
  if (texGain) {
    texGain.gain.value = 0;
    texGain.connect(eqBass);
  }
  let activeTexNode: { stop: () => void } | null = null;
  let activeTexKind: TextureId = 'none';

  const stopTexture = () => {
    if (activeTexNode) {
      try {
        activeTexNode.stop();
      } catch {
        // ignore already stopped
      }
      activeTexNode = null;
    }
    activeTexKind = 'none';
  };

  const startTexture = (tex: TextureId) => {
    if (!texGain) return;
    if (tex === activeTexKind && activeTexNode) return;
    stopTexture();
    activeTexKind = tex;
    if (tex === 'none') return;

    const src = ctx.createBufferSource();
    src.buffer = getPinkNoiseBuffer(ctx);
    src.loop = true;

    const now = ctx.currentTime;
    const out = ctx.createGain();
    let targetGain = 0.035;

    if (tex === 'vinyl') {
      const hp = biq(ctx, 'highpass', 300, 0.5);
      const lp = biq(ctx, 'lowpass', 1800, 0.6);
      targetGain = 0.032;
      src.connect(hp);
      hp.connect(lp);
      lp.connect(out);
    } else if (tex === 'rain') {
      const hp = biq(ctx, 'highpass', 580, 0.5);
      const lp = biq(ctx, 'lowpass', 3200, 0.6);
      targetGain = 0.075;
      src.connect(hp);
      hp.connect(lp);
      lp.connect(out);
    } else if (tex === 'wind') {
      const bp = biq(ctx, 'bandpass', 460, 1.3);
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.14;
      const lg = ctx.createGain();
      lg.gain.value = 140;
      lfo.connect(lg);
      lg.connect(bp.frequency);
      lfo.start();
      targetGain = 0.085;
      src.connect(bp);
      bp.connect(out);
      src.onended = () => {
        try {
          lfo.stop();
        } catch {
          // ignore
        }
      };
    } else if (tex === 'ocean') {
      const lp = biq(ctx, 'lowpass', 640, 0.6);
      const waveGain = ctx.createGain();
      waveGain.gain.value = 0.085;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.12;
      const lg = ctx.createGain();
      lg.gain.value = 0.045;
      lfo.connect(lg);
      lg.connect(waveGain.gain);
      lfo.start();
      targetGain = 0.55;
      src.connect(lp);
      lp.connect(waveGain);
      waveGain.connect(out);
      src.onended = () => {
        try {
          lfo.stop();
        } catch {
          // ignore
        }
      };
    }

    out.gain.setValueAtTime(0.0001, now);
    out.gain.linearRampToValueAtTime(targetGain, now + 0.18);
    out.connect(texGain);
    src.start(now, Math.random() * 1.5);
    activeTexNode = src;
  };

  const update: MasterGraph['update'] = ({ spec, mix, master, texLevel, eq }) => {
    const now = ctx.currentTime;
    const anySolo = TRACKS.some((t) => mix[t]?.solo);

    for (const t of TRACKS) {
      const m = mix[t] || { vol: 0.8, pan: 0, mute: false, solo: false };
      const audible = !m.mute && (!anySolo || m.solo);
      const gainVal = audible ? clamp(m.vol, 0, 1) * 1.08 : 0;
      tracks[t].gain.setTargetAtTime(gainVal, now, 0.025);
      panners[t].pan.setTargetAtTime(clamp(m.pan || 0, -1, 1), now, 0.025);
    }

    const styleDef = STYLES[spec.genre];
    const isPureAcoustic =
      !spec.mixModern &&
      (Boolean(styleDef?.indian) ||
        spec.arrangementStyle === 'traditional_folk' ||
        spec.arrangementStyle === 'classical');

    masterGain.gain.setTargetAtTime(clamp(master, 0, 1) * 1.32, now, 0.025);
    if (revOut) {
      revOut.gain.setTargetAtTime(isPureAcoustic ? clamp(spec.space * 0.24, 0, 0.11) : spec.space * 0.26, now, 0.04);
    }
    if (delOut && delL && delR) {
      delOut.gain.setTargetAtTime(isPureAcoustic ? 0 : spec.echo * 0.20, now, 0.04);
      const beatSec = 60 / Math.max(40, spec.bpm);
      delL.delayTime.setTargetAtTime(clamp(beatSec * 0.5, 0.08, 1.2), now, 0.08);
      delR.delayTime.setTargetAtTime(clamp(beatSec * 0.75, 0.12, 1.6), now, 0.08);
    }
    if (chOut) {
      chOut.gain.setTargetAtTime(isPureAcoustic ? 0 : (spec.width ?? 0.6) * 0.14, now, 0.04);
    }

    const lpHz = 4200 + Math.pow(spec.brightness, 1.2) * 13500;
    toneLP.frequency.setTargetAtTime(lpHz, now, 0.05);
    warmthLow.gain.setTargetAtTime(
      isPureAcoustic ? clamp(spec.warmth * 2.2, 0, 0.65) : clamp(spec.warmth * 6.5, 0, 2.4),
      now,
      0.05
    );

    eqBass.gain.setTargetAtTime(clamp(eq.bass, -12, 12), now, 0.03);
    eqMid.gain.setTargetAtTime(clamp(eq.mid, -12, 12), now, 0.03);
    eqTreble.gain.setTargetAtTime(clamp(eq.treble, -12, 12), now, 0.03);

    if (texGain) {
      texGain.gain.setTargetAtTime(spec.texture === 'none' ? 0 : clamp(texLevel, 0, 1) * 0.24, now, 0.08);
    }
  };

  /** Smooth exponential sidechain ducking with zero step-discontinuity clicks. */
  const duckSidechain = (t: number, amount: number, bpm: number) => {
    if (amount <= 0.02) return;
    const tSafe = Math.max(ctx.currentTime + 0.004, t);
    const dur = Math.min(0.24, (60 / Math.max(40, bpm)) * 0.45);
    const minVal = clamp(1 - amount * 0.52, 0.40, 1);
    duckBus.gain.setTargetAtTime(minVal, tSafe, 0.015);
    duckBus.gain.setTargetAtTime(1, tSafe + 0.032, dur * 0.45);
  };

  return {
    ctx,
    tracks,
    auditionBus,
    panners,
    sendReverb,
    sendDelay,
    sendChorus,
    eq: { bass: eqBass, mid: eqMid, treble: eqTreble },
    masterGain,
    analyser,
    update,
    startTexture,
    stopTexture,
    duckSidechain,
  };
}
