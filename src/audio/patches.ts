import { clamp } from '../music/theory';

const ctxCache = new WeakMap<
  BaseAudioContext,
  {
    noise?: AudioBuffer;
    pinkNoise?: AudioBuffer;
    waves: Record<string, PeriodicWave>;
  }
>();

function getStore(ctx: BaseAudioContext) {
  let s = ctxCache.get(ctx);
  if (!s) {
    s = { waves: {} };
    ctxCache.set(ctx, s);
  }
  return s;
}

/** Seamless cross-faded white noise buffer (zero loop clicks). */
export function getNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const s = getStore(ctx);
  if (s.noise) return s.noise;
  const sr = ctx.sampleRate;
  const len = sr * 3;
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const cf = Math.min(2048, Math.floor(len / 8));
  for (let i = 0; i < cf; i++) {
    const t = i / cf;
    d[i] = d[i] * Math.sin(t * Math.PI * 0.5) + d[len - cf + i] * Math.cos(t * Math.PI * 0.5);
  }
  s.noise = buf;
  return buf;
}

/** Smooth Paul Kellet pink noise buffer, seamless loop. */
export function getPinkNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const s = getStore(ctx);
  if (s.pinkNoise) return s.pinkNoise;
  const sr = ctx.sampleRate;
  const len = sr * 4;
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    d[i] = clamp((b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.1, -0.95, 0.95);
    b6 = white * 0.115926;
  }
  const cf = Math.min(4096, Math.floor(len / 8));
  for (let i = 0; i < cf; i++) {
    const t = i / cf;
    d[i] = d[i] * Math.sin(t * Math.PI * 0.5) + d[len - cf + i] * Math.cos(t * Math.PI * 0.5);
  }
  s.pinkNoise = buf;
  return buf;
}

export function noiseSrc(ctx: BaseAudioContext, t: number, dur: number, pink = false): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = pink ? getPinkNoiseBuffer(ctx) : getNoiseBuffer(ctx);
  src.loop = true;
  src.start(t, Math.random() * 1.5);
  src.stop(t + Math.max(0.02, dur));
  return src;
}

type WarmWaveKind =
  | 'warmSaw'
  | 'warmSquare'
  | 'pulse25'
  | 'piano'
  | 'organ'
  | 'brass'
  | 'glass'
  | 'veena'
  | 'santoor'
  | 'rudra';

/**
 * Octave-band-limited harmonic PeriodicWave with Lanczos sigma smoothing.
 * Dynamically caps upper harmonics below Nyquist (0.41 * sampleRate) based on pitch
 * so high chord/arp/lead notes never produce metallic aliasing grit.
 */
export function getWarmWave(ctx: BaseAudioContext, kind: WarmWaveKind, freq = 220): PeriodicWave {
  const s = getStore(ctx);
  const nyquistHarm = Math.floor((ctx.sampleRate * 0.41) / Math.max(55, freq));
  const N = clamp(nyquistHarm, 4, 28);
  const key = `${kind}:${N}`;
  if (s.waves[key]) return s.waves[key];

  const real = new Float32Array(N);
  const imag = new Float32Array(N);

  const sigma = (n: number, maxN: number) => {
    if (n === 0) return 1;
    const x = (Math.PI * n) / maxN;
    return Math.sin(x) / x;
  };

  if (kind === 'warmSaw') {
    for (let n = 1; n < N; n++) imag[n] = (1 / n) * sigma(n, N) * Math.pow(0.92, n - 1);
  } else if (kind === 'warmSquare') {
    for (let n = 1; n < N; n += 2) imag[n] = (1 / n) * sigma(n, N) * Math.pow(0.91, n - 1);
  } else if (kind === 'pulse25') {
    for (let n = 1; n < N; n++) real[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * 0.25) * sigma(n, N);
  } else if (kind === 'piano') {
    [0, 1, 0.56, 0.32, 0.18, 0.1, 0.06, 0.032, 0.018].forEach((a, i) => {
      if (i < N) imag[i] = a;
    });
  } else if (kind === 'organ') {
    [0, 1, 0.68, 0.44, 0.28, 0.1, 0.15, 0, 0.06].forEach((a, i) => {
      if (i < N) imag[i] = a;
    });
  } else if (kind === 'brass') {
    [0, 1, 0.72, 0.52, 0.36, 0.22, 0.13, 0.07, 0.035].forEach((a, i) => {
      if (i < N) imag[i] = a;
    });
  } else if (kind === 'glass') {
    [0, 1, 0.12, 0.34, 0.05, 0.16, 0.02, 0.06].forEach((a, i) => {
      if (i < N) imag[i] = a;
    });
  } else if (kind === 'veena') {
    [0, 1, 0.62, 0.38, 0.22, 0.13, 0.07, 0.035].forEach((a, i) => {
      if (i < N) imag[i] = a;
    });
  } else if (kind === 'santoor') {
    [0, 1, 0.4, 0.25, 0.13, 0.07].forEach((a, i) => {
      if (i < N) imag[i] = a;
    });
  } else if (kind === 'rudra') {
    [0, 1, 0.78, 0.48, 0.26, 0.14, 0.07].forEach((a, i) => {
      if (i < N) imag[i] = a;
    });
  }

  const pw = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  s.waves[key] = pw;
  return pw;
}

export function gainNode(ctx: BaseAudioContext, v: number): GainNode {
  const g = ctx.createGain();
  g.gain.value = v;
  return g;
}

export function biq(ctx: BaseAudioContext, type: BiquadFilterType, f: number, q?: number): BiquadFilterNode {
  const b = ctx.createBiquadFilter();
  b.type = type;
  b.frequency.value = clamp(f, 20, Math.min(18000, ctx.sampleRate * 0.44));
  if (q !== undefined) b.Q.value = Math.min(q, 4.8);
  return b;
}

function makeOsc(
  ctx: BaseAudioContext,
  waveOrType: OscillatorType | PeriodicWave,
  f: number,
  t: number,
  stop: number,
  detune = 0
): OscillatorNode {
  const o = ctx.createOscillator();
  if (typeof waveOrType === 'string') o.type = waveOrType as OscillatorType;
  else o.setPeriodicWave(waveOrType);
  o.frequency.setValueAtTime(clamp(f, 20, 15500), t);
  if (detune) o.detune.setValueAtTime(detune, t);
  o.start(t);
  o.stop(stop);
  return o;
}

/**
 * Click-free ADSR envelope that smoothly reaches exact 0 before returning the safe oscillator stop time.
 * Every caller MUST pass the returned stop time to its oscillators so waveforms are never chopped mid-cycle.
 */
function adsr(
  g: GainNode,
  t: number,
  dur: number,
  a: number,
  d: number,
  s: number,
  r: number,
  peak: number
): number {
  const p = g.gain;
  const safeA = Math.max(0.005, a);
  const safeDur = Math.max(dur, safeA + 0.015);
  const rel = t + safeDur;
  const safeR = Math.max(0.03, r);
  p.setValueAtTime(0.0001, t);
  p.linearRampToValueAtTime(Math.max(0.0002, peak), t + safeA);
  const dEnd = Math.min(t + safeA + d, rel);
  const lvl =
    dEnd >= t + safeA + d ? peak * s : peak * Math.max(s, 1 - (1 - s) * ((dEnd - t - safeA) / Math.max(0.005, d)));
  if (dEnd > t + safeA + 0.002) {
    p.exponentialRampToValueAtTime(Math.max(lvl, 0.0002), dEnd);
  }
  p.setValueAtTime(Math.max(lvl, 0.0002), rel);
  const tailEnd = rel + safeR * 0.92;
  const zeroAt = rel + safeR * 1.15;
  p.exponentialRampToValueAtTime(0.00015, tailEnd);
  p.linearRampToValueAtTime(0, zeroAt);
  return zeroAt + 0.025;
}

function vibrato(
  ctx: BaseAudioContext,
  targets: OscillatorNode[],
  t: number,
  stop: number,
  rate: number,
  depth: number,
  delay: number
) {
  const l = ctx.createOscillator();
  l.type = 'sine';
  l.frequency.setValueAtTime(rate, t);
  const lg = ctx.createGain();
  lg.gain.setValueAtTime(0.0001, t);
  lg.gain.linearRampToValueAtTime(depth, t + delay + 0.25);
  l.connect(lg);
  targets.forEach((o) => lg.connect(o.detune));
  l.start(t);
  l.stop(stop);
}

function slideTo(osc: OscillatorNode, f: number, from: number | undefined, t: number, gt: number) {
  const safeF = clamp(f, 20, 15500);
  if (from && Math.abs(Math.log2(from / safeF)) > 0.002) {
    osc.frequency.setValueAtTime(clamp(from, 20, 15500), t);
    osc.frequency.exponentialRampToValueAtTime(safeF, t + gt);
  } else {
    osc.frequency.setValueAtTime(safeF, t);
  }
}

function formantBank(ctx: BaseAudioContext, src: AudioNode, dst: AudioNode, list: [number, number, number][]) {
  list.forEach(([fr, q, gn]) => {
    const bp = biq(ctx, 'bandpass', fr, Math.min(q, 3.8));
    const bg = gainNode(ctx, gn);
    src.connect(bp);
    bp.connect(bg);
    bg.connect(dst);
  });
}

function pluckClick(ctx: BaseAudioContext, dst: AudioNode, t: number, v: number, hz: number) {
  const n = noiseSrc(ctx, t, 0.032, true);
  const bp = biq(ctx, 'bandpass', hz, 0.9);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(v * 0.34, t + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.016);
  g.gain.linearRampToValueAtTime(0, t + 0.02);
  n.connect(bp);
  bp.connect(g);
  g.connect(dst);
}

export interface PatchOpts {
  from?: number;
}

export type PatchFn = (
  ctx: BaseAudioContext,
  dst: AudioNode,
  f: number,
  t: number,
  dur: number,
  v: number,
  o?: PatchOpts
) => void;

export const PATCHES: Record<string, PatchFn> = {
  sub808(ctx, dst, f, t, dur, v, o = {}) {
    const len = clamp(dur * 1.12, 0.38, 2.4);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    if (o.from) {
      osc.frequency.setValueAtTime(clamp(o.from, 24, 300), t);
      osc.frequency.exponentialRampToValueAtTime(f, t + 0.075);
    } else {
      osc.frequency.setValueAtTime(f * 1.48, t);
      osc.frequency.exponentialRampToValueAtTime(f, t + 0.036);
    }
    const g = ctx.createGain();
    const susTime = t + Math.min(0.24, len * 0.35);
    const relStart = t + len * 0.78;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.66, t + 0.012);
    g.gain.exponentialRampToValueAtTime(v * 0.45, susTime);
    g.gain.setValueAtTime(v * 0.45, relStart);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len + 0.14);
    g.gain.linearRampToValueAtTime(0, t + len + 0.2);
    osc.connect(g);
    g.connect(dst);
    osc.start(t);
    osc.stop(t + len + 0.24);

    // Subtle warm 2nd harmonic so sub-bass reads cleanly on smaller speakers without mud
    const o2 = makeOsc(ctx, 'triangle', f * 2, t, t + len * 0.55 + 0.12);
    const lp2 = biq(ctx, 'lowpass', 250, 0.6);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.linearRampToValueAtTime(v * 0.11, t + 0.008);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + len * 0.48);
    g2.gain.linearRampToValueAtTime(0, t + len * 0.54);
    o2.connect(lp2);
    lp2.connect(g2);
    g2.connect(dst);
  },

  pluckbass(ctx, dst, f, t, dur, v) {
    const saw = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.006, 0.14, 0.55, 0.11, v * 0.44);
    const o1 = makeOsc(ctx, saw, f, t, stop);
    const o2 = makeOsc(ctx, 'triangle', f / 2, t, stop);
    const g2 = gainNode(ctx, 0.52);
    const lp = biq(ctx, 'lowpass', 1100, 1.3);
    lp.frequency.setValueAtTime(clamp(f * 5.8, 420, 1950), t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(f * 1.5, 140), t + 0.18);
    o1.connect(lp);
    o2.connect(g2);
    g2.connect(lp);
    lp.connect(g);
    g.connect(dst);
  },

  reese(ctx, dst, f, t, dur, v) {
    const saw = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.018, 0.14, 0.85, 0.18, v * 0.42);
    const lp = biq(ctx, 'lowpass', 580, 0.8);
    [-9, 0, 9].forEach((d) => {
      const o = makeOsc(ctx, saw, f, t, stop, d);
      o.connect(gainNode(ctx, 0.24)).connect(lp);
    });
    const sub = makeOsc(ctx, 'sine', f, t, stop);
    sub.connect(gainNode(ctx, 0.48)).connect(g);
    lp.connect(g);
    g.connect(dst);
  },

  upright(ctx, dst, f, t, dur, v) {
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.011, 0.28, 0.36, 0.16, v * 0.66);
    const lp = biq(ctx, 'lowpass', 880, 0.65);
    lp.frequency.setValueAtTime(clamp(f * 5.6, 340, 1280), t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(f * 1.65, 160), t + 0.28);
    const body = biq(ctx, 'peaking', 175, 0.9);
    body.gain.value = 3.2;
    const o1 = makeOsc(ctx, 'triangle', f, t, stop);
    const o2 = makeOsc(ctx, 'sine', f, t, stop);
    o1.connect(lp);
    o2.connect(gainNode(ctx, 0.68)).connect(lp);
    lp.connect(body);
    body.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.09, 760);
  },

  fretless(ctx, dst, f, t, dur, v, o = {}) {
    const saw = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.02, 0.16, 0.72, 0.15, v * 0.48);
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(saw);
    slideTo(osc, f, o.from, t, 0.09);
    osc.start(t);
    osc.stop(stop);
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    slideTo(sub, f, o.from, t, 0.09);
    sub.start(t);
    sub.stop(stop);
    const lp = biq(ctx, 'lowpass', 820, 1.1);
    lp.frequency.setValueAtTime(clamp(f * 4.5, 380, 1350), t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(f * 2.0, 220), t + 0.24);
    vibrato(ctx, [osc, sub], t, stop, 4.8, 7, 0.28);
    osc.connect(lp);
    sub.connect(gainNode(ctx, 0.5)).connect(g);
    lp.connect(g);
    g.connect(dst);
  },

  chipbass(ctx, dst, f, t, dur, v) {
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.006, 0.05, 0.85, 0.05, v * 0.56);
    const o = makeOsc(ctx, 'triangle', f, t, stop);
    o.connect(g);
    g.connect(dst);
  },

  sinebass(ctx, dst, f, t, dur, v) {
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.14, 0.2, 0.92, 0.45, v * 0.45);
    const o = makeOsc(ctx, 'sine', f, t, stop);
    const o2 = makeOsc(ctx, 'sine', f * 2, t, stop);
    o.connect(g);
    o2.connect(gainNode(ctx, 0.09)).connect(g);
    g.connect(dst);
  },

  acid(ctx, dst, f, t, dur, v, o = {}) {
    const saw = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.006, 0.12, 0.55, 0.07, v * 0.36);
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(saw);
    slideTo(osc, f, o.from, t, 0.055);
    osc.start(t);
    osc.stop(stop);
    const lp = biq(ctx, 'lowpass', 1100, 3.2);
    lp.frequency.setValueAtTime(f * 2.0, t);
    lp.frequency.exponentialRampToValueAtTime(clamp(f * 7.5, 620, 2900), t + 0.018);
    lp.frequency.setTargetAtTime(f * 1.9, t + 0.02, 0.13);
    osc.connect(lp);
    lp.connect(g);
    g.connect(dst);
  },

  piano(ctx, dst, f, t, dur, v) {
    // Physical-modeled Acoustic Concert Grand Piano:
    // Stretched inharmonic partials + register-dependent decay + unison string shimmer + hammer felt transient + soundboard resonance
    const safeF = clamp(f, 27.5, 4200);
    const registerNorm = clamp((Math.log2(safeF / 55)) / 6, 0, 1); // 0 = low bass strings, 1 = upper treble
    const maxRing = lerpScalar(4.8, 1.45, registerNorm);
    const noteDur = Math.max(0.14, dur);
    const damperRel = t + noteDur;
    const dampTime = lerpScalar(0.24, 0.12, registerNorm);
    const stop = Math.min(t + maxRing + 0.35, damperRel + dampTime + 0.08);

    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(clamp(v * 0.46, 0.04, 0.55), t + 0.004);
    // Natural piano string two-stage energy curve (fast initial strike drop -> warm singing body)
    const afterStrike = t + Math.min(noteDur * 0.6, lerpScalar(0.32, 0.14, registerNorm));
    out.gain.exponentialRampToValueAtTime(clamp(v * 0.31, 0.03, 0.4), afterStrike);
    const heldDecay = t + Math.min(noteDur, maxRing);
    if (heldDecay > afterStrike + 0.02) {
      const heldRatio = clamp(Math.exp(-(heldDecay - afterStrike) / lerpScalar(3.4, 0.9, registerNorm)), 0.12, 0.95);
      out.gain.exponentialRampToValueAtTime(Math.max(0.001, v * 0.31 * heldRatio), heldDecay);
    }
    // Damper felt drop upon key release
    out.gain.setValueAtTime(Math.max(0.001, v * 0.26), damperRel);
    out.gain.exponentialRampToValueAtTime(0.00015, damperRel + dampTime);
    out.gain.linearRampToValueAtTime(0, stop - 0.01);

    // Soundboard warmth peaking + velocity brightness lowpass
    const bodyEQ = biq(ctx, 'peaking', 250, 0.75);
    bodyEQ.gain.value = 2.4;
    const toneLP = biq(ctx, 'lowpass', clamp(safeF * (4.2 + v * 6.5) + 700, 950, 11000), 0.52);
    toneLP.frequency.setValueAtTime(clamp(safeF * (5.2 + v * 7.2) + 850, 1100, 12500), t);
    toneLP.frequency.exponentialRampToValueAtTime(clamp(safeF * 2.4 + 420, 480, 3800), Math.min(stop - 0.02, t + lerpScalar(1.4, 0.45, registerNorm)));

    bodyEQ.connect(toneLP);
    toneLP.connect(out);
    out.connect(dst);

    // Inharmonicity B (higher strings are stiffer -> brighter stretched overtones)
    const B = 0.00012 + registerNorm * 0.00038;
    const partials: [number, number, number][] = [
      [1, 0.56, 1.0],
      [2, lerpScalar(0.38, 0.24, registerNorm), 0.72],
      [3, lerpScalar(0.22, 0.11, registerNorm) * (0.65 + v * 0.5), 0.46],
      [4, lerpScalar(0.13, 0.05, registerNorm) * (0.5 + v * 0.65), 0.28],
      [5, lerpScalar(0.07, 0.02, registerNorm) * v, 0.16],
    ];

    partials.forEach(([n, amp, decayFactor]) => {
      const stretchedFreq = safeF * n * Math.sqrt(1 + B * n * n);
      if (stretchedFreq > ctx.sampleRate * 0.42) return;
      const pg = ctx.createGain();
      const pDur = Math.min(stop - t - 0.02, Math.max(0.09, maxRing * decayFactor));
      pg.gain.setValueAtTime(amp, t);
      pg.gain.exponentialRampToValueAtTime(0.0002, t + pDur);
      if (n === 1) {
        // Real tri-string / bi-string unison warmth on fundamental
        makeOsc(ctx, 'sine', stretchedFreq, t, stop, -1.3).connect(gainNode(ctx, 0.52)).connect(pg);
        makeOsc(ctx, 'sine', stretchedFreq, t, stop, 1.3).connect(gainNode(ctx, 0.52)).connect(pg);
      } else {
        makeOsc(ctx, 'sine', stretchedFreq, t, stop).connect(pg);
      }
      pg.connect(bodyEQ);
    });

    // Felt hammer strike thump (tactile wood + felt Transient, zero harsh click)
    const hammer = noiseSrc(ctx, t, 0.028, true);
    const hbp = biq(ctx, 'bandpass', clamp(520 + safeF * 1.15 + v * 750, 480, 2600), 1.15);
    const hg = ctx.createGain();
    hg.gain.setValueAtTime(0.0001, t);
    hg.gain.linearRampToValueAtTime(v * 0.095, t + 0.0025);
    hg.gain.exponentialRampToValueAtTime(0.0001, t + 0.016);
    hg.gain.linearRampToValueAtTime(0, t + 0.022);
    hammer.connect(hbp);
    hbp.connect(hg);
    hg.connect(out);

    // Subtle wooden keybed knock
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(clamp(165 + safeF * 0.15, 130, 320), t);
    thump.frequency.exponentialRampToValueAtTime(82, t + 0.018);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.0001, t);
    tg.gain.linearRampToValueAtTime(v * 0.055, t + 0.002);
    tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.024);
    tg.gain.linearRampToValueAtTime(0, t + 0.028);
    thump.connect(tg);
    tg.connect(dst);
    thump.start(t);
    thump.stop(t + 0.032);
  },

  epiano(ctx, dst, f, t, dur, v) {
    // Vintage Suitcase 73 Rhodes: silky dual-detuned tines, gentle suitcase tremolo, warm low-mid body
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.16), 0.01, 1.05, 0.28, 0.36, v * 0.36);

    const c = makeOsc(ctx, 'sine', f, t, stop);
    const m = makeOsc(ctx, 'sine', f, t, stop);
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(f * 0.4 * (0.38 + v * 0.38), t);
    mg.gain.exponentialRampToValueAtTime(f * 0.055, t + 0.48);
    m.connect(mg);
    mg.connect(c.frequency);

    const warmDetune = makeOsc(ctx, 'sine', f, t, stop, 3.2);
    const warmG = gainNode(ctx, 0.32);
    warmDetune.connect(warmG);

    const bodyOsc = makeOsc(ctx, 'triangle', f, t, stop, -2.5);
    const bodyG = gainNode(ctx, 0.16);
    bodyOsc.connect(bodyG);

    const lp = biq(ctx, 'lowpass', 1550 + v * 1450, 0.52);
    c.connect(lp);
    warmG.connect(lp);
    bodyG.connect(lp);

    // Subtle bell tine kiss on attack
    if (f * 7 < 9000) {
      const tn = makeOsc(ctx, 'sine', f * 7, t, t + 0.11);
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.0001, t);
      tg.gain.linearRampToValueAtTime(v * 0.018, t + 0.004);
      tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      tg.gain.linearRampToValueAtTime(0, t + 0.095);
      tn.connect(tg);
      tg.connect(lp);
    }

    // Gentle suitcase stereo-amp shimmer (3.6 Hz subtle tremolo)
    const trem = ctx.createGain();
    trem.gain.setValueAtTime(0.92, t);
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(3.6, t);
    const lfoAmt = gainNode(ctx, 0.08);
    lfo.connect(lfoAmt);
    lfoAmt.connect(trem.gain);
    lfo.start(t);
    lfo.stop(stop);

    lp.connect(trem);
    trem.connect(g);
    g.connect(dst);
  },

  organ(ctx, dst, f, t, dur, v) {
    const wave = getWarmWave(ctx, 'organ', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.018, 0.06, 0.88, 0.12, v * 0.3);
    const lp = biq(ctx, 'lowpass', 2900, 0.5);
    [-3.5, 3.5].forEach((d) => {
      makeOsc(ctx, wave, f, t, stop, d).connect(gainNode(ctx, 0.42)).connect(lp);
    });
    lp.connect(g);
    g.connect(dst);
  },

  pluck(ctx, dst, f, t, dur, v) {
    const saw = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.12), 0.006, 0.22, 0.22, 0.11, v * 0.36);
    const lp = biq(ctx, 'lowpass', 2100, 1.0);
    lp.frequency.setValueAtTime(clamp(f * 6.2 + 800, 1000, 4400), t);
    lp.frequency.setTargetAtTime(Math.max(f * 1.65, 320), t, 0.14);
    [-4.5, 4.5].forEach((d) => {
      makeOsc(ctx, saw, f, t, stop, d).connect(gainNode(ctx, 0.34)).connect(lp);
    });
    lp.connect(g);
    g.connect(dst);
  },

  nylon(ctx, dst, f, t, dur, v) {
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.2), 0.006, 0.48, 0.18, 0.28, v * 0.42);
    const lp = biq(ctx, 'lowpass', 2400, 0.6);
    lp.frequency.setValueAtTime(clamp(f * 5.8, 950, 3600), t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(f * 1.5, 340), t + 0.32);
    const o1 = makeOsc(ctx, 'triangle', f, t, stop);
    const o2 = makeOsc(ctx, 'sine', f * 2, t, stop);
    o1.connect(lp);
    o2.connect(gainNode(ctx, 0.2)).connect(lp);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.08, 1380);
  },

  kalimba(ctx, dst, f, t, dur, v) {
    const len = clamp(dur * 0.9 + 0.55, 0.55, 1.5);
    const o = makeOsc(ctx, 'sine', f, t, t + len + 0.08);
    const o2 = makeOsc(ctx, 'sine', f * 4.01, t, t + 0.16);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.linearRampToValueAtTime(v * 0.13, t + 0.004);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    g2.gain.linearRampToValueAtTime(0, t + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.44, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);
    o.connect(g);
    o2.connect(g2);
    g2.connect(g);
    g.connect(dst);
  },

  supersaw(ctx, dst, f, t, dur, v) {
    const saw = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.02, 0.14, 0.84, 0.24, v * 0.25);
    const lp = biq(ctx, 'lowpass', 3600, 0.55);
    [-14, -7, 0, 7, 14].forEach((d) => {
      makeOsc(ctx, saw, f, t, stop, d).connect(gainNode(ctx, 0.18)).connect(lp);
    });
    lp.connect(g);
    g.connect(dst);
  },

  strings(ctx, dst, f, t, dur, v) {
    const saw = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, clamp(dur * 0.3, 0.06, 0.32), 0.12, 0.88, 0.36, v * 0.27);
    const lp = biq(ctx, 'lowpass', 2200, 0.5);
    lp.frequency.setValueAtTime(680, t);
    lp.frequency.linearRampToValueAtTime(2100, t + 0.38);
    const os = [-7, 0, 7].map((d) => {
      const o = makeOsc(ctx, saw, f, t, stop, d);
      o.connect(gainNode(ctx, 0.26)).connect(lp);
      return o;
    });
    vibrato(ctx, os, t, stop, 5.1, 7, 0.26);
    lp.connect(g);
    g.connect(dst);
  },

  brass(ctx, dst, f, t, dur, v) {
    // Velvet flugelhorn / warm studio soul brass swell (smooth low-mid bloom, zero harsh buzz)
    const wave = getWarmWave(ctx, 'brass', f);
    const g = ctx.createGain();
    const att = clamp(dur * 0.24, 0.065, 0.15);
    const stop = adsr(g, t, dur, att, 0.16, 0.84, 0.22, v * 0.33);
    const lp = biq(ctx, 'lowpass', 1550, 0.62);
    lp.frequency.setValueAtTime(360, t);
    lp.frequency.exponentialRampToValueAtTime(clamp(f * 4.4, 820, 2150), t + att + 0.08);
    lp.frequency.setTargetAtTime(clamp(f * 2.8, 620, 1550), t + att + 0.1, 0.38);
    const os = [-4.2, 4.2].map((d) => {
      const o = makeOsc(ctx, wave, f, t, stop, d);
      o.connect(gainNode(ctx, 0.4)).connect(lp);
      return o;
    });
    makeOsc(ctx, 'sine', f * 0.5, t, stop).connect(gainNode(ctx, 0.16)).connect(lp);
    vibrato(ctx, os, t, stop, 4.7, 6.5, 0.32);
    lp.connect(g);
    g.connect(dst);
  },

  sax(ctx, dst, f, t, dur, v, o = {}) {
    const wave = getWarmWave(ctx, 'brass', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.05, 0.12, 0.85, 0.18, v * 0.36);

    const osc = ctx.createOscillator();
    osc.setPeriodicWave(wave);
    slideTo(osc, f, o.from ?? f * 0.945, t, 0.07);
    osc.start(t);
    osc.stop(stop);

    const lp = biq(ctx, 'lowpass', 2050, 0.85);
    const bp = biq(ctx, 'bandpass', 880, 1.3);
    osc.connect(lp);
    osc.connect(bp);
    const mix = ctx.createGain();
    lp.connect(gainNode(ctx, 0.64)).connect(mix);
    bp.connect(gainNode(ctx, 0.36)).connect(mix);

    // Smoothly enveloped breath air
    const n = noiseSrc(ctx, t, dur + 0.15, true);
    const nbp = biq(ctx, 'bandpass', 2000, 1.3);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(v * 0.028, t + 0.035);
    ng.gain.setTargetAtTime(v * 0.014, t + 0.08, 0.2);
    ng.gain.linearRampToValueAtTime(0, t + dur + 0.12);
    n.connect(nbp);
    nbp.connect(ng);
    ng.connect(mix);

    vibrato(ctx, [osc], t, stop, 5.2, 10.5, 0.25);
    mix.connect(g);
    g.connect(dst);
  },

  vocalhum(ctx, dst, f, t, dur, v, o = {}) {
    // Intimate warm "mmm / ooo" human vocal hum: soft scoop onset, delayed vibrato, airy chest resonance
    const tri = 'triangle' as const;
    const saw = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const att = clamp(dur * 0.24, 0.07, 0.18);
    const stop = adsr(g, t, dur, att, 0.16, 0.86, 0.28, v * 0.5);
    const startFreq = o.from ?? f * 0.955;

    const mix = ctx.createGain();
    const oscList: OscillatorNode[] = [];

    // Warm velvety sine fundamental
    const fund = ctx.createOscillator();
    fund.type = 'sine';
    slideTo(fund, f, startFreq, t, 0.08);
    fund.start(t);
    fund.stop(stop);
    fund.connect(gainNode(ctx, 0.62)).connect(mix);
    oscList.push(fund);

    // Soft triangle vocal body
    const body = ctx.createOscillator();
    body.type = tri;
    slideTo(body, f, startFreq, t, 0.08);
    body.detune.setValueAtTime(3.2, t);
    body.start(t);
    body.stop(stop);
    body.connect(gainNode(ctx, 0.32)).connect(mix);
    oscList.push(body);

    // Gentle band-limited harmonic sheen
    const sheen = ctx.createOscillator();
    sheen.setPeriodicWave(saw);
    slideTo(sheen, f, startFreq, t, 0.08);
    sheen.detune.setValueAtTime(-4.2, t);
    sheen.start(t);
    sheen.stop(stop);
    sheen.connect(gainNode(ctx, 0.18)).connect(mix);
    oscList.push(sheen);

    // Delicate airy breath whisper
    const breath = noiseSrc(ctx, t, dur + 0.18, true);
    const bFilter = biq(ctx, 'bandpass', 1850, 1.4);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.linearRampToValueAtTime(v * 0.02, t + att);
    bg.gain.setTargetAtTime(v * 0.008, t + att + 0.06, 0.2);
    bg.gain.linearRampToValueAtTime(0, t + dur + 0.14);
    breath.connect(bFilter);
    bFilter.connect(bg);
    bg.connect(g);

    vibrato(ctx, oscList, t, stop, 5.1, 11, 0.23);

    const lp = biq(ctx, 'lowpass', 1320, 0.6);
    formantBank(ctx, mix, lp, [
      [330, 2.2, 0.48],
      [710, 2.5, 0.26],
      [1950, 2.8, 0.05],
    ]);
    lp.connect(g);
    g.connect(dst);
  },

  chip(ctx, dst, f, t, dur, v) {
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.005, 0.05, 0.78, 0.04, v * 0.24);
    const o = makeOsc(ctx, getWarmWave(ctx, 'pulse25', f), f, t, stop);
    vibrato(ctx, [o], t, stop, 5.8, 8, 0.14);
    const lp = biq(ctx, 'lowpass', 4800, 0.5);
    o.connect(lp);
    lp.connect(g);
    g.connect(dst);
  },

  sawlead(ctx, dst, f, t, dur, v, op = {}) {
    const saw = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.015, 0.09, 0.75, 0.16, v * 0.34);
    const lp = biq(ctx, 'lowpass', clamp(f * 4.5 + 1000, 1200, 4400), 1.0);
    const os = [-5.5, 5.5].map((d) => {
      const o = ctx.createOscillator();
      o.setPeriodicWave(saw);
      slideTo(o, f, op.from, t, 0.055);
      o.detune.setValueAtTime(d, t);
      o.start(t);
      o.stop(stop);
      o.connect(gainNode(ctx, 0.4)).connect(lp);
      return o;
    });
    vibrato(ctx, os, t, stop, 5.4, 8, 0.24);
    lp.connect(g);
    g.connect(dst);
  },

  squarelead(ctx, dst, f, t, dur, v) {
    const sq = getWarmWave(ctx, 'warmSquare', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.014, 0.08, 0.75, 0.14, v * 0.27);
    const lp = biq(ctx, 'lowpass', 2400, 0.8);
    const o = makeOsc(ctx, sq, f, t, stop);
    o.connect(lp);
    vibrato(ctx, [o], t, stop, 5.2, 8, 0.24);
    lp.connect(g);
    g.connect(dst);
  },

  flute(ctx, dst, f, t, dur, v, o = {}) {
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.055, 0.1, 0.85, 0.18, v * 0.4);
    const parts = [
      [1, 0.88],
      [2, 0.15],
      [3, 0.05],
    ].map(([r, a]) => {
      const x = ctx.createOscillator();
      x.type = 'sine';
      slideTo(x, f * r, o.from ? o.from * r : undefined, t, 0.07);
      x.start(t);
      x.stop(stop);
      x.connect(gainNode(ctx, a)).connect(g);
      return x;
    });
    vibrato(ctx, parts, t, stop, 5, 10, 0.22);
    const n = noiseSrc(ctx, t, dur + 0.15, true);
    const bp = biq(ctx, 'bandpass', clamp(f * 2.2, 700, 3000), 1.6);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(v * 0.03, t + 0.045);
    ng.gain.setTargetAtTime(v * 0.014, t + 0.1, 0.2);
    ng.gain.linearRampToValueAtTime(0, t + dur + 0.12);
    n.connect(bp);
    bp.connect(ng);
    ng.connect(g);
    g.connect(dst);
  },

  bell(ctx, dst, f, t, dur, v) {
    const len = clamp(dur * 1.1 + 0.75, 0.85, 2.2);
    const c = makeOsc(ctx, 'sine', f, t, t + len + 0.1);
    const m = makeOsc(ctx, 'sine', f * 3.5, t, t + len + 0.1);
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(f * 0.65, t);
    mg.gain.exponentialRampToValueAtTime(f * 0.02, t + 0.6);
    m.connect(mg);
    mg.connect(c.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.36, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.05);
    c.connect(g);
    g.connect(dst);
  },

  harp(ctx, dst, f, t, dur, v) {
    const len = clamp(dur * 1.2 + 0.55, 0.75, 1.7);
    const o = makeOsc(ctx, 'triangle', f, t, t + len + 0.1);
    const o2 = makeOsc(ctx, 'sine', f * 2, t, t + len + 0.1);
    const lp = biq(ctx, 'lowpass', 3100, 0.6);
    const g = ctx.createGain();
    o.connect(lp);
    o2.connect(gainNode(ctx, 0.2)).connect(lp);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.4, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.05);
    lp.connect(g);
    g.connect(dst);
  },

  saw(ctx, dst, f, t, dur, v) {
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.005, 0.12, 0.3, 0.07, v * 0.28);
    const lp = biq(ctx, 'lowpass', 2200, 1.5);
    lp.frequency.setValueAtTime(clamp(f * 6, 1100, 3900), t);
    lp.frequency.setTargetAtTime(Math.max(f * 1.6, 440), t, 0.09);
    const o = makeOsc(ctx, getWarmWave(ctx, 'warmSaw', f), f, t, stop);
    o.connect(lp);
    lp.connect(g);
    g.connect(dst);
  },

  warmpad(ctx, dst, f, t, dur, v) {
    const saw = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, clamp(dur * 0.36, 0.16, 1.0), 0.3, 0.8, 0.95, v * 0.2);
    const lp = biq(ctx, 'lowpass', 1100, 0.5);
    lp.frequency.setValueAtTime(520, t);
    lp.frequency.linearRampToValueAtTime(1320, t + clamp(dur * 0.4, 0.25, 1.4));
    const os = [-8, 0, 8].map((d) => {
      const o = makeOsc(ctx, saw, f, t, stop, d);
      o.connect(gainNode(ctx, 0.24)).connect(lp);
      return o;
    });
    vibrato(ctx, os, t, stop, 4.4, 4.5, 0.45);
    makeOsc(ctx, 'sine', f, t, stop).connect(gainNode(ctx, 0.26)).connect(lp);
    lp.connect(g);
    g.connect(dst);
  },

  glasspad(ctx, dst, f, t, dur, v) {
    const wave = getWarmWave(ctx, 'glass', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, clamp(dur * 0.4, 0.16, 1.1), 0.3, 0.84, 1.0, v * 0.19);
    const hp = biq(ctx, 'highpass', 200, 0.5);
    [-4.5, 4.5].forEach((d) => {
      makeOsc(ctx, wave, f, t, stop, d).connect(gainNode(ctx, 0.32)).connect(hp);
    });
    hp.connect(g);
    g.connect(dst);
  },

  choir(ctx, dst, f, t, dur, v) {
    // Velvet studio choir pad: warm sine + soft triangle + gentle saw harmonics through dark vowel formants
    const saw = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, clamp(dur * 0.36, 0.16, 0.9), 0.24, 0.88, 0.9, v * 0.38);
    const mix = ctx.createGain();
    const os = [-7, 7].map((d) => {
      const o = makeOsc(ctx, saw, f, t, stop, d);
      o.connect(gainNode(ctx, 0.24)).connect(mix);
      return o;
    });
    const f1 = makeOsc(ctx, 'sine', f, t, stop);
    f1.connect(gainNode(ctx, 0.46)).connect(mix);
    const f2 = makeOsc(ctx, 'triangle', f, t, stop, 3);
    f2.connect(gainNode(ctx, 0.26)).connect(mix);
    vibrato(ctx, [...os, f1, f2], t, stop, 4.8, 8.5, 0.38);
    const lp = biq(ctx, 'lowpass', 1650, 0.55);
    formantBank(ctx, mix, lp, [
      [440, 2.5, 0.46],
      [900, 2.8, 0.26],
      [2050, 3.0, 0.06],
    ]);
    lp.connect(g);
    g.connect(dst);
  },

  // Indian classical instruments (octave band-limited, smooth sympathetic resonance)
  sitar(ctx, dst, f, t, dur, v, o = {}) {
    const gt = clamp(dur * 0.48, 0.08, 0.22);
    const len = clamp(dur + 0.5, 1.1, 2.8);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.34, t + 0.006);
    g.gain.exponentialRampToValueAtTime(v * 0.13, t + 0.34);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.05);
    const stop = t + len + 0.08;

    const lp = biq(ctx, 'lowpass', 2200, 1.8);
    lp.frequency.setValueAtTime(clamp(f * 3, 450, 2200), t);
    lp.frequency.exponentialRampToValueAtTime(clamp(f * 8, 1800, 5000), t + 0.2);
    lp.frequency.setTargetAtTime(clamp(f * 4, 950, 3000), t + 0.24, 0.48);

    const o1 = makeOsc(ctx, getWarmWave(ctx, 'warmSaw', f), f, t, stop);
    slideTo(o1, f, o.from, t, gt);
    const o2 = makeOsc(ctx, getWarmWave(ctx, 'veena', f), f, t, stop, 5.5);
    slideTo(o2, f, o.from, t, gt);

    o1.connect(gainNode(ctx, 0.46)).connect(lp);
    o2.connect(gainNode(ctx, 0.38)).connect(lp);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.08, 2200);
  },

  sarod(ctx, dst, f, t, dur, v, o = {}) {
    const gt = clamp(dur * 0.48, 0.08, 0.2);
    const len = clamp(dur * 0.9 + 0.4, 0.8, 2.2);
    const g = ctx.createGain();
    const stop = adsr(g, t, len * 0.5, 0.006, 0.24, 0.32, len * 0.45, v * 0.38);

    const lp = biq(ctx, 'lowpass', 2000, 1.5);
    lp.frequency.setValueAtTime(clamp(f * 7.2, 1200, 4400), t);
    lp.frequency.setTargetAtTime(clamp(f * 2.6, 480, 1950), t, 0.3);
    const o1 = makeOsc(ctx, getWarmWave(ctx, 'warmSaw', f), f, t, stop);
    slideTo(o1, f, o.from, t, gt);
    const o2 = makeOsc(ctx, 'triangle', f, t, stop, 3);
    slideTo(o2, f, o.from, t, gt);
    o1.connect(gainNode(ctx, 0.48)).connect(lp);
    o2.connect(gainNode(ctx, 0.44)).connect(lp);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.1, 1350);
  },

  veena(ctx, dst, f, t, dur, v, o = {}) {
    const wave = getWarmWave(ctx, 'veena', f);
    const gt = clamp(dur * 0.48, 0.08, 0.22);
    const len = clamp(dur + 0.85, 1.3, 2.8);
    const g = ctx.createGain();
    const stop = adsr(g, t, len * 0.55, 0.006, 0.32, 0.42, len * 0.4, v * 0.38);
    const lp = biq(ctx, 'lowpass', 2600, 0.8);
    const os = [0, 3.5].map((d) => {
      const x = makeOsc(ctx, wave, f, t, stop, d);
      slideTo(x, f, o.from, t, gt);
      x.connect(gainNode(ctx, 0.45)).connect(lp);
      return x;
    });
    if (dur > 0.4) vibrato(ctx, os, t, stop, 5.2, 8, 0.28);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.06, 1900);
  },

  rudraveena(ctx, dst, f, t, dur, v, o = {}) {
    const wave = getWarmWave(ctx, 'rudra', f);
    const gt = clamp(dur * 0.48, 0.1, 0.28);
    const len = clamp(dur + 0.6, 1.3, 3.2);
    const g = ctx.createGain();
    const stop = adsr(g, t, len * 0.55, 0.008, 0.35, 0.42, len * 0.4, v * 0.46);
    const lp = biq(ctx, 'lowpass', 1100, 0.85);
    [0, 3.5].forEach((d) => {
      const x = makeOsc(ctx, wave, f, t, stop, d);
      slideTo(x, f, o.from, t, gt);
      x.connect(gainNode(ctx, 0.42)).connect(lp);
    });
    lp.connect(g);
    g.connect(dst);
  },

  santoor(ctx, dst, f, t, dur, v) {
    const wave = getWarmWave(ctx, 'santoor', f);
    const len = clamp(dur * 1.1 + 0.85, 1.1, 2.4);
    const stop = t + len + 0.08;
    const lp = biq(ctx, 'lowpass', clamp(f * 6.5, 2000, 5600), 0.6);
    [-7, 0, 6].forEach((d) => {
      makeOsc(ctx, wave, f, t, stop, d).connect(gainNode(ctx, 0.3)).connect(lp);
    });
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.42, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.09, 2900);
  },

  swarmandal(ctx, dst, f, t, dur, v) {
    const len = clamp(dur + 1.1, 1.6, 3.2);
    const stop = t + len + 0.08;
    const lp = biq(ctx, 'lowpass', 3800, 0.6);
    [-4, 0, 5].forEach((d) => {
      makeOsc(ctx, 'triangle', f, t, stop, d).connect(gainNode(ctx, 0.26)).connect(lp);
    });
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.38, t + 0.007);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);
    lp.connect(g);
    g.connect(dst);
  },

  tanpura(ctx, dst, f, t, _dur, v) {
    const len = 4.2;
    const stop = t + len + 0.08;
    const saw = getWarmWave(ctx, 'warmSaw', f);
    const lp = biq(ctx, 'lowpass', 1650, 1.2);
    lp.frequency.setValueAtTime(f * 1.5, t);
    lp.frequency.exponentialRampToValueAtTime(clamp(f * 8.5, 1100, 4200), t + 0.9);
    lp.frequency.setTargetAtTime(clamp(f * 3.8, 650, 2200), t + 1.1, 1.1);
    [0, 3.2].forEach((d) => {
      makeOsc(ctx, saw, f, t, stop, d).connect(gainNode(ctx, 0.28)).connect(lp);
    });
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.32, t + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);
    lp.connect(g);
    g.connect(dst);
  },

  bansuri(ctx, dst, f, t, dur, v, o = {}) {
    PATCHES.flute(ctx, dst, f, t, dur, v * 1.02, o);
  },
  shehnai(ctx, dst, f, t, dur, v, o = {}) {
    PATCHES.sax(ctx, dst, f, t, dur, v * 0.88, o);
  },
  nadaswaram(ctx, dst, f, t, dur, v, o = {}) {
    PATCHES.sax(ctx, dst, f, t, dur, v * 0.92, o);
  },
  sarangi(ctx, dst, f, t, dur, v) {
    PATCHES.strings(ctx, dst, f, t, dur, v * 0.92);
  },
  dilruba(ctx, dst, f, t, dur, v) {
    PATCHES.strings(ctx, dst, f, t, dur, v * 0.88);
  },
  violin(ctx, dst, f, t, dur, v) {
    PATCHES.strings(ctx, dst, f, t, dur, v);
  },
  harmonium(ctx, dst, f, t, dur, v) {
    PATCHES.organ(ctx, dst, f, t, dur, v * 0.82);
  },
  shrutibox(ctx, dst, f, t, dur, v) {
    PATCHES.warmpad(ctx, dst, f, t, dur, v * 0.88);
  },
  jaltarang(ctx, dst, f, t, dur, v) {
    PATCHES.bell(ctx, dst, f, t, dur, v * 0.82);
  },
  morsing(ctx, dst, f, t, dur, v) {
    PATCHES.kalimba(ctx, dst, f, t, dur, v * 0.88);
  },
  mandolin(ctx, dst, f, t, dur, v) {
    PATCHES.nylon(ctx, dst, f, t, dur, v * 0.88);
  },
};

function lerpScalar(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

export interface LiveVoiceHandle {
  release: (sustainActive?: boolean) => void;
}

/**
 * Starts a sustained acoustic or studio voice for live keyboard press-and-hold & sustain pedal.
 * Returns a handle whose `.release(sustainActive)` naturally damps the voice upon key-up / pedal-up.
 */
export function startLivePatch(
  patchName: string,
  ctx: AudioContext,
  dst: AudioNode,
  freq: number,
  v = 0.78
): LiveVoiceHandle {
  const t = ctx.currentTime + 0.004;
  const safeF = clamp(freq, 27.5, 4200);
  const registerNorm = clamp(Math.log2(safeF / 55) / 6, 0, 1);
  const isPiano = patchName === 'piano';
  const maxRing = isPiano ? lerpScalar(5.5, 1.8, registerNorm) : 4.2;

  const masterEnv = ctx.createGain();
  masterEnv.gain.setValueAtTime(0.0001, t);
  const peakGain = isPiano ? clamp(v * 0.48, 0.05, 0.56) : clamp(v * 0.36, 0.05, 0.45);
  masterEnv.gain.linearRampToValueAtTime(peakGain, t + (isPiano ? 0.004 : 0.015));

  const oscs: OscillatorNode[] = [];
  const registerStop = (o: OscillatorNode) => oscs.push(o);

  if (isPiano) {
    masterEnv.gain.exponentialRampToValueAtTime(peakGain * 0.68, t + lerpScalar(0.32, 0.14, registerNorm));
    masterEnv.gain.exponentialRampToValueAtTime(Math.max(0.001, peakGain * 0.14), t + maxRing);

    const bodyEQ = biq(ctx, 'peaking', 250, 0.75);
    bodyEQ.gain.value = 2.4;
    const toneLP = biq(ctx, 'lowpass', clamp(safeF * (5.2 + v * 7.2) + 850, 1100, 12500), 0.52);
    toneLP.frequency.exponentialRampToValueAtTime(clamp(safeF * 2.4 + 420, 480, 3800), t + lerpScalar(1.5, 0.45, registerNorm));
    bodyEQ.connect(toneLP);
    toneLP.connect(masterEnv);
    masterEnv.connect(dst);

    const B = 0.00012 + registerNorm * 0.00038;
    const partials: [number, number, number][] = [
      [1, 0.56, 1.0],
      [2, lerpScalar(0.38, 0.24, registerNorm), 0.72],
      [3, lerpScalar(0.22, 0.11, registerNorm) * (0.65 + v * 0.5), 0.46],
      [4, lerpScalar(0.13, 0.05, registerNorm) * (0.5 + v * 0.65), 0.28],
      [5, lerpScalar(0.07, 0.02, registerNorm) * v, 0.16],
    ];
    partials.forEach(([n, amp, decayFactor]) => {
      const sf = safeF * n * Math.sqrt(1 + B * n * n);
      if (sf > ctx.sampleRate * 0.42) return;
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(amp, t);
      pg.gain.exponentialRampToValueAtTime(0.0002, t + Math.max(0.12, maxRing * decayFactor));
      if (n === 1) {
        [-1.3, 1.3].forEach((d) => {
          const o = ctx.createOscillator();
          o.type = 'sine';
          o.frequency.setValueAtTime(sf, t);
          o.detune.setValueAtTime(d, t);
          o.connect(gainNode(ctx, 0.52)).connect(pg);
          o.start(t);
          registerStop(o);
        });
      } else {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(sf, t);
        o.connect(pg);
        o.start(t);
        registerStop(o);
      }
      pg.connect(bodyEQ);
    });

    // Felt hammer transient
    const hammer = noiseSrc(ctx, t, 0.028, true);
    const hbp = biq(ctx, 'bandpass', clamp(520 + safeF * 1.15 + v * 750, 480, 2600), 1.15);
    const hg = ctx.createGain();
    hg.gain.setValueAtTime(0.0001, t);
    hg.gain.linearRampToValueAtTime(v * 0.095, t + 0.0025);
    hg.gain.exponentialRampToValueAtTime(0.0001, t + 0.016);
    hg.gain.linearRampToValueAtTime(0, t + 0.022);
    hammer.connect(hbp);
    hbp.connect(hg);
    hg.connect(dst);
  } else {
    const waveKind: WarmWaveKind =
      patchName === 'organ' || patchName === 'harmonium'
        ? 'organ'
        : patchName === 'brass' || patchName === 'sax' || patchName === 'shehnai' || patchName === 'nadaswaram'
          ? 'brass'
          : patchName === 'veena' || patchName === 'sitar'
            ? 'veena'
            : patchName === 'santoor'
              ? 'santoor'
              : patchName === 'glasspad'
                ? 'glass'
                : 'warmSaw';
    const wave = getWarmWave(ctx, waveKind, safeF);
    const lp = biq(ctx, 'lowpass', patchName === 'epiano' ? 2400 : 3400, 0.55);
    [-3, 3].forEach((d) => {
      const o = ctx.createOscillator();
      if (patchName === 'epiano' || patchName === 'flute' || patchName === 'bansuri') {
        o.type = d < 0 ? 'sine' : 'triangle';
      } else {
        o.setPeriodicWave(wave);
      }
      o.frequency.setValueAtTime(safeF, t);
      o.detune.setValueAtTime(d, t);
      o.connect(gainNode(ctx, 0.45)).connect(lp);
      o.start(t);
      registerStop(o);
    });
    lp.connect(masterEnv);
    masterEnv.connect(dst);
  }

  let released = false;
  let safetyTimer: number | null = window.setTimeout(() => {
    stopAll();
  }, (maxRing + 0.8) * 1000);

  const stopAll = () => {
    if (safetyTimer !== null) {
      window.clearTimeout(safetyTimer);
      safetyTimer = null;
    }
    oscs.forEach((o) => {
      try {
        o.stop();
        o.disconnect();
      } catch {
        // ignore
      }
    });
  };

  return {
    release(sustainActive = false) {
      if (released || sustainActive) return;
      released = true;
      const now = ctx.currentTime;
      const dampDur = isPiano ? lerpScalar(0.22, 0.11, registerNorm) : 0.22;
      try {
        masterEnv.gain.cancelScheduledValues(now);
        const cur = Math.max(0.0002, masterEnv.gain.value);
        masterEnv.gain.setValueAtTime(cur, now);
        masterEnv.gain.exponentialRampToValueAtTime(0.00015, now + dampDur * 0.88);
        masterEnv.gain.linearRampToValueAtTime(0, now + dampDur);
      } catch {
        // ignore
      }
      window.setTimeout(stopAll, dampDur * 1000 + 60);
    },
  };
}

export function playPatch(
  patchName: string,
  ctx: BaseAudioContext,
  dst: AudioNode,
  freq: number,
  t: number,
  dur: number,
  v: number,
  opts?: PatchOpts
) {
  const fn = PATCHES[patchName] || PATCHES.epiano;
  fn(ctx, dst, freq, t, dur, v, opts);
}
