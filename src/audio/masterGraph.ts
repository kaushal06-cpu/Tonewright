import type { CompositionSpec, TextureId, TrackId, TrackMixState } from '../types/music';
import { STYLES, TRACKS } from '../music/styles';
import { clamp } from '../music/theory';
import { biq, getPinkNoiseBuffer } from './patches';

/** Silky 3D stereo studio room IR: distinct L/R early reflections + frequency-damped late hall tail. */
function makeStudioIR(ctx: BaseAudioContext, secs: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.max(sr * 0.6, Math.round(sr * clamp(secs, 0.8, 4.5)));
  const buf = ctx.createBuffer(2, len, sr);
  const erTapsL = [0.013, 0.023, 0.037, 0.053];
  const erTapsR = [0.017, 0.029, 0.043, 0.061];

  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    const taps = ch === 0 ? erTapsL : erTapsR;
    for (let ti = 0; ti < taps.length; ti++) {
      const idx = Math.min(len - 1, Math.round(taps[ti] * sr));
      d[idx] += (ti % 2 === 0 ? 1 : -1) * (0.34 / (ti + 1));
    }

    let lpState = 0;
    const preDelaySamp = Math.round(sr * 0.016);
    for (let i = preDelaySamp; i < len; i++) {
      const t = (i - preDelaySamp) / (len - preDelaySamp);
      const env = Math.pow(1 - t, 2.35) * Math.min(1, (i - preDelaySamp) / (sr * 0.028));
      const raw = (Math.random() * 2 - 1) * env;
      lpState = lpState * 0.78 + raw * 0.22;
      d[i] += lpState * 0.54;
    }
  }
  return buf;
}

/** Subtle studio harmonic polish curve (clean linear core, zero harsh buzzing). */
function makeGentleWarmthCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 1024;
  const c = new Float32Array(new ArrayBuffer(n * 4));
  const drive = 1 + clamp(amount, 0, 0.35) * 0.28;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(x * drive) / Math.tanh(drive);
  }
  return c;
}

export interface MasterGraph {
  ctx: BaseAudioContext;
  tracks: Record<TrackId, GainNode>;
  auditionBus: GainNode;
  panners: Record<TrackId, StereoPannerNode>;
  sendReverb: Record<TrackId, GainNode>;
  sendDelay: Record<TrackId, GainNode>;
  sendChorus: Record<TrackId, GainNode>;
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

export function createMasterGraph(ctx: BaseAudioContext, withAnalyser = true): MasterGraph {
  // Master Bus Architecture (High-headroom, zero intermodulation buzz):
  // Tracks -> Track HPF -> Panners -> Dry/Duck Bus & Sends -> Sum Headroom Stage -> Tone Filter -> 3-Band EQ
  // -> Gentle Bus Glue -> Clean Peak Safety Limiter -> Master Gain -> Analyser -> Out

  const dryBus = ctx.createGain();
  const duckBus = ctx.createGain();
  const sumBus = ctx.createGain();
  sumBus.gain.value = 0.56; // Generous studio headroom so multi-track arrangements never distort

  const subCleanHP = biq(ctx, 'highpass', 30, 0.55); // Remove sub-sonic DC rumble eating limiter headroom
  const toneLP = biq(ctx, 'lowpass', 15500, 0.55);

  const eqBass = biq(ctx, 'lowshelf', 100);
  const eqMid = biq(ctx, 'peaking', 1100, 0.8);
  const eqTreble = biq(ctx, 'highshelf', 7200);

  // Musical glue compressor
  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -14;
  glue.knee.value = 14;
  glue.ratio.value = 1.8;
  glue.attack.value = 0.024;
  glue.release.value = 0.24;

  // Ultra-clean gentle tape polish
  const shaper = ctx.createWaveShaper();
  shaper.curve = makeGentleWarmthCurve(0.12);
  shaper.oversample = '2x';

  // Clean transparent safety limiter (attack >= 10ms prevents low-frequency modulation buzz)
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1.5;
  limiter.knee.value = 6;
  limiter.ratio.value = 10;
  limiter.attack.value = 0.01;
  limiter.release.value = 0.18;

  const masterGain = ctx.createGain();
  masterGain.gain.value = 0.86;

  let analyser: AnalyserNode | null = null;
  if (withAnalyser && 'createAnalyser' in ctx) {
    analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.82;
  }

  // Silk Convolution Reverb Send
  const revIn = ctx.createGain();
  const revHP = biq(ctx, 'highpass', 180, 0.5);
  const revLP = biq(ctx, 'lowpass', 4800, 0.5);
  const convolver = ctx.createConvolver();
  convolver.buffer = makeStudioIR(ctx, 2.2);
  const revOut = ctx.createGain();
  revOut.gain.value = 0.26;
  revIn.connect(revHP);
  revHP.connect(revLP);
  revLP.connect(convolver);
  convolver.connect(revOut);
  revOut.connect(sumBus);

  // Stereo Ping-Pong Delay Send
  const delIn = ctx.createGain();
  const delL = ctx.createDelay(2.0);
  const delR = ctx.createDelay(2.0);
  delL.delayTime.value = 0.24;
  delR.delayTime.value = 0.36;
  const delFbL = ctx.createGain();
  const delFbR = ctx.createGain();
  delFbL.gain.value = 0.24;
  delFbR.gain.value = 0.24;
  const delDamp = biq(ctx, 'lowpass', 3000, 0.6);
  const delPanL = ctx.createStereoPanner();
  const delPanR = ctx.createStereoPanner();
  delPanL.pan.value = -0.45;
  delPanR.pan.value = 0.45;
  const delOut = ctx.createGain();
  delOut.gain.value = 0.2;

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

  // Stereo Dimension Chorus Send
  const chIn = ctx.createGain();
  const chL = ctx.createDelay(0.1);
  const chR = ctx.createDelay(0.1);
  chL.delayTime.value = 0.014;
  chR.delayTime.value = 0.019;
  const chLfo = ctx.createOscillator();
  chLfo.type = 'sine';
  chLfo.frequency.value = 0.5;
  const chDepthL = ctx.createGain();
  const chDepthR = ctx.createGain();
  chDepthL.gain.value = 0.0024;
  chDepthR.gain.value = -0.0024;
  chLfo.connect(chDepthL);
  chLfo.connect(chDepthR);
  chDepthL.connect(chL.delayTime);
  chDepthR.connect(chR.delayTime);
  chLfo.start();
  const chPanL = ctx.createStereoPanner();
  const chPanR = ctx.createStereoPanner();
  chPanL.pan.value = -0.65;
  chPanR.pan.value = 0.65;
  const chOut = ctx.createGain();
  chOut.gain.value = 0.24;

  chIn.connect(chL);
  chIn.connect(chR);
  chL.connect(chPanL);
  chR.connect(chPanR);
  chPanL.connect(chOut);
  chPanR.connect(chOut);
  chOut.connect(sumBus);

  // Wire Main Mastering Chain
  dryBus.connect(sumBus);
  duckBus.connect(sumBus);
  sumBus.connect(subCleanHP);
  subCleanHP.connect(toneLP);
  toneLP.connect(eqBass);
  eqBass.connect(eqMid);
  eqMid.connect(eqTreble);
  eqTreble.connect(glue);
  glue.connect(shaper);
  shaper.connect(limiter);
  limiter.connect(masterGain);

  if (analyser) {
    masterGain.connect(analyser);
    analyser.connect(ctx.destination);
  } else {
    masterGain.connect(ctx.destination);
  }

  // Per-track strips
  const tracks = {} as Record<TrackId, GainNode>;
  const panners = {} as Record<TrackId, StereoPannerNode>;
  const sendReverb = {} as Record<TrackId, GainNode>;
  const sendDelay = {} as Record<TrackId, GainNode>;
  const sendChorus = {} as Record<TrackId, GainNode>;

  const revRatios: Record<TrackId, number> = {
    drums: 0.12,
    bass: 0.02,
    chords: 0.36,
    pad: 0.52,
    arp: 0.38,
    lead: 0.42,
    fx: 0.46,
  };
  const delRatios: Record<TrackId, number> = {
    drums: 0.02,
    bass: 0,
    chords: 0.16,
    pad: 0.2,
    arp: 0.32,
    lead: 0.34,
    fx: 0.3,
  };
  const chRatios: Record<TrackId, number> = {
    drums: 0,
    bass: 0.04,
    chords: 0.34,
    pad: 0.48,
    arp: 0.32,
    lead: 0.24,
    fx: 0.16,
  };

  for (const t of TRACKS) {
    const g = ctx.createGain();
    g.gain.value = 0.72;
    const p = ctx.createStereoPanner();
    const targetDry = t === 'chords' || t === 'pad' ? duckBus : dryBus;

    // Trim only sub-bass rumble out of melodic/chord tracks while preserving full acoustic body warmth down to C3/B3
    if (t === 'chords' || t === 'pad' || t === 'arp' || t === 'lead') {
      const hpf = biq(ctx, 'highpass', t === 'chords' || t === 'pad' ? 65 : 85, 0.55);
      g.connect(hpf);
      hpf.connect(p);
    } else {
      g.connect(p);
    }
    p.connect(targetDry);

    const rs = ctx.createGain();
    rs.gain.value = revRatios[t];
    p.connect(rs);
    rs.connect(revIn);

    const ds = ctx.createGain();
    ds.gain.value = delRatios[t];
    p.connect(ds);
    ds.connect(delIn);

    const cs = ctx.createGain();
    cs.gain.value = chRatios[t];
    p.connect(cs);
    cs.connect(chIn);

    tracks[t] = g;
    panners[t] = p;
    sendReverb[t] = rs;
    sendDelay[t] = ds;
    sendChorus[t] = cs;
  }

  // Dedicated Studio Keys & Chords audition bus (unaffected by track mutes/solos, clean studio room send)
  const auditionBus = ctx.createGain();
  auditionBus.gain.value = 0.92;
  auditionBus.connect(dryBus);
  const auditionRev = ctx.createGain();
  auditionRev.gain.value = 0.22;
  auditionBus.connect(auditionRev);
  auditionRev.connect(revIn);

  // Gentle Ambience Texture Engine (smooth fade-in, zero clicks)
  const texGain = ctx.createGain();
  texGain.gain.value = 0;
  texGain.connect(eqBass);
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
    if (tex === activeTexKind && activeTexNode) return;
    stopTexture();
    activeTexKind = tex;
    if (tex === 'none') return;

    const src = ctx.createBufferSource();
    src.buffer = getPinkNoiseBuffer(ctx);
    src.loop = true;

    const now = ctx.currentTime;
    const out = ctx.createGain();
    let targetGain = 0.04;

    if (tex === 'vinyl') {
      const hp = biq(ctx, 'highpass', 260, 0.5);
      const lp = biq(ctx, 'lowpass', 2000, 0.6);
      targetGain = 0.045;
      src.connect(hp);
      hp.connect(lp);
      lp.connect(out);
    } else if (tex === 'rain') {
      const hp = biq(ctx, 'highpass', 520, 0.5);
      const lp = biq(ctx, 'lowpass', 3600, 0.6);
      targetGain = 0.1;
      src.connect(hp);
      hp.connect(lp);
      lp.connect(out);
    } else if (tex === 'wind') {
      const bp = biq(ctx, 'bandpass', 480, 1.3);
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.14;
      const lg = ctx.createGain();
      lg.gain.value = 160;
      lfo.connect(lg);
      lg.connect(bp.frequency);
      lfo.start();
      targetGain = 0.11;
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
      const lp = biq(ctx, 'lowpass', 700, 0.6);
      const waveGain = ctx.createGain();
      waveGain.gain.value = 0.1;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.12;
      const lg = ctx.createGain();
      lg.gain.value = 0.055;
      lfo.connect(lg);
      lg.connect(waveGain.gain);
      lfo.start();
      targetGain = 0.7;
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

  let lastWarmth = 0.12;

  const update: MasterGraph['update'] = ({ spec, mix, master, texLevel, eq }) => {
    const now = ctx.currentTime;
    const anySolo = TRACKS.some((t) => mix[t]?.solo);

    for (const t of TRACKS) {
      const m = mix[t] || { vol: 0.8, pan: 0, mute: false, solo: false };
      const audible = !m.mute && (!anySolo || m.solo);
      const gainVal = audible ? clamp(m.vol, 0, 1) * 0.72 : 0;
      tracks[t].gain.setTargetAtTime(gainVal, now, 0.025);
      panners[t].pan.setTargetAtTime(clamp(m.pan || 0, -1, 1), now, 0.025);
    }

    masterGain.gain.setTargetAtTime(clamp(master, 0, 1) * 0.9, now, 0.025);
    revOut.gain.setTargetAtTime(spec.space * 0.42, now, 0.04);
    delOut.gain.setTargetAtTime(spec.echo * 0.32, now, 0.04);
    chOut.gain.setTargetAtTime((spec.width ?? 0.6) * 0.34, now, 0.04);

    const beatSec = 60 / Math.max(40, spec.bpm);
    delL.delayTime.setTargetAtTime(clamp(beatSec * 0.5, 0.08, 1.2), now, 0.08);
    delR.delayTime.setTargetAtTime(clamp(beatSec * 0.75, 0.12, 1.6), now, 0.08);

    const lpHz = 3600 + Math.pow(spec.brightness, 1.3) * 14000;
    toneLP.frequency.setTargetAtTime(lpHz, now, 0.05);

    if (Math.abs(spec.warmth - lastWarmth) > 0.04) {
      lastWarmth = spec.warmth;
      shaper.curve = makeGentleWarmthCurve(spec.warmth * 0.42);
    }

    eqBass.gain.setTargetAtTime(clamp(eq.bass, -12, 12), now, 0.03);
    eqMid.gain.setTargetAtTime(clamp(eq.mid, -12, 12), now, 0.03);
    eqTreble.gain.setTargetAtTime(clamp(eq.treble, -12, 12), now, 0.03);

    texGain.gain.setTargetAtTime(spec.texture === 'none' ? 0 : clamp(texLevel, 0, 1) * 0.4, now, 0.08);
  };

  /** Smooth exponential sidechain ducking with zero step-discontinuity clicks. */
  const duckSidechain = (t: number, amount: number, bpm: number) => {
    if (amount <= 0.02) return;
    const tSafe = Math.max(ctx.currentTime + 0.004, t);
    const dur = Math.min(0.24, (60 / Math.max(40, bpm)) * 0.45);
    const minVal = clamp(1 - amount * 0.56, 0.36, 1);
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
