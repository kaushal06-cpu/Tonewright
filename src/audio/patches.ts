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

const rawNoiseCache = new Map<number, Float32Array>();
const rawPinkCache = new Map<number, Float32Array>();
const rawWaveCache = new Map<string, { real: Float32Array; imag: Float32Array }>();

function getRawNoiseData(sr: number): Float32Array {
  let d = rawNoiseCache.get(sr);
  if (d) return d;
  const len = sr * 3;
  d = new Float32Array(len);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const cf = Math.min(2048, Math.floor(len / 8));
  for (let i = 0; i < cf; i++) {
    const t = i / cf;
    d[i] = d[i] * Math.sin(t * Math.PI * 0.5) + d[len - cf + i] * Math.cos(t * Math.PI * 0.5);
  }
  rawNoiseCache.set(sr, d);
  return d;
}

function getRawPinkData(sr: number): Float32Array {
  let d = rawPinkCache.get(sr);
  if (d) return d;
  const len = sr * 4;
  d = new Float32Array(len);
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
  rawPinkCache.set(sr, d);
  return d;
}

/** Seamless cross-faded white noise buffer (zero loop clicks). */
export function getNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const s = getStore(ctx);
  if (s.noise) return s.noise;
  const sr = ctx.sampleRate;
  const raw = getRawNoiseData(sr);
  const buf = ctx.createBuffer(1, raw.length, sr);
  buf.getChannelData(0).set(raw);
  s.noise = buf;
  return buf;
}

/** Smooth Paul Kellet pink noise buffer, seamless loop. */
export function getPinkNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const s = getStore(ctx);
  if (s.pinkNoise) return s.pinkNoise;
  const sr = ctx.sampleRate;
  const raw = getRawPinkData(sr);
  const buf = ctx.createBuffer(1, raw.length, sr);
  buf.getChannelData(0).set(raw);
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
  | 'rudra'
  | 'bow'
  | 'reed'
  | 'hollow'
  | 'jawari'
  | 'steel'
  | 'freeReed';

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

  let coeffs = rawWaveCache.get(key);
  if (!coeffs) {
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
    } else if (kind === 'bow') {
      for (let n = 1; n < N; n++) {
        const notch = n % 6 === 0 ? 0.45 : 1;
        imag[n] = (1 / Math.pow(n, 1.18)) * notch * sigma(n, N) * Math.pow(0.9, n - 1);
      }
    } else if (kind === 'reed') {
      for (let n = 1; n < N; n++) {
        const nasal = n >= 2 && n <= 6 ? 1.18 : 0.85;
        imag[n] = (1 / Math.pow(n, 0.95)) * nasal * sigma(n, N) * Math.pow(0.89, n - 1);
      }
    } else if (kind === 'hollow') {
      for (let n = 1; n < N; n++) {
        const weight = n % 2 === 1 ? 1 / n : 0.14 / n;
        imag[n] = weight * sigma(n, N) * Math.pow(0.9, n - 1);
      }
    } else if (kind === 'jawari') {
      for (let n = 1; n < N; n++) {
        const hum = n >= 3 && n <= 9 ? 1.28 : 1;
        imag[n] = (1 / Math.pow(n, 0.84)) * hum * sigma(n, N) * Math.pow(0.93, n - 1);
      }
    } else if (kind === 'steel') {
      for (let n = 1; n < N; n++) {
        imag[n] = (1 / Math.pow(n, 1.05)) * sigma(n, N) * Math.pow(0.91, n - 1);
      }
    } else if (kind === 'freeReed') {
      for (let n = 1; n < N; n++) {
        const nasal = n >= 2 && n <= 6 ? 1.24 : n <= 9 ? 0.96 : 0.72;
        imag[n] = (1 / Math.pow(n, 0.82)) * nasal * sigma(n, N) * Math.pow(0.91, n - 1);
      }
    }

    coeffs = { real, imag };
    rawWaveCache.set(key, coeffs);
  }

  const pw = ctx.createPeriodicWave(coeffs.real, coeffs.imag, { disableNormalization: false });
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
  if (q !== undefined) b.Q.value = Math.min(q, 3.6);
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
  const safeA = Math.max(0.008, a);
  const safeDur = Math.max(dur, safeA + 0.018);
  const rel = t + safeDur;
  const safeR = Math.max(0.045, r);
  p.setValueAtTime(0.0001, t);
  p.linearRampToValueAtTime(Math.max(0.0002, peak), t + safeA);
  const dEnd = Math.min(t + safeA + d, rel);
  const lvl =
    dEnd >= t + safeA + d ? peak * s : peak * Math.max(s, 1 - (1 - s) * ((dEnd - t - safeA) / Math.max(0.006, d)));
  if (dEnd > t + safeA + 0.002) {
    p.exponentialRampToValueAtTime(Math.max(lvl, 0.0002), dEnd);
  }
  p.setValueAtTime(Math.max(lvl, 0.0002), rel);
  const tailEnd = rel + safeR * 0.94;
  const zeroAt = rel + safeR * 1.18;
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
    osc.frequency.exponentialRampToValueAtTime(safeF, t + Math.max(0.025, gt));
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
    g.gain.linearRampToValueAtTime(v * 0.62, t + 0.016);
    g.gain.exponentialRampToValueAtTime(v * 0.44, susTime);
    g.gain.setValueAtTime(v * 0.44, relStart);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len + 0.16);
    g.gain.linearRampToValueAtTime(0, t + len + 0.22);
    osc.connect(g);
    g.connect(dst);
    osc.start(t);
    osc.stop(t + len + 0.25);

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
    // Crisp Concert Grand Piano: bi-string unison warmth + octave harmonic bloom + clean damper felt decay
    const safeF = clamp(f, 27.5, 4200);
    const registerNorm = clamp(Math.log2(safeF / 55) / 6, 0, 1);
    const maxRing = lerpScalar(4.2, 1.5, registerNorm);
    const noteDur = Math.max(0.16, dur);
    const damperRel = t + noteDur;
    const dampTime = lerpScalar(0.32, 0.18, registerNorm);
    const stop = Math.min(t + maxRing + 0.35, damperRel + dampTime + 0.1);

    const peakGain = clamp(v * 0.42, 0.04, 0.48);
    const strikeEndGain = peakGain * 0.72;
    const afterStrike = t + Math.min(noteDur * 0.5, lerpScalar(0.28, 0.14, registerNorm));
    const heldDecay = Math.min(damperRel, t + maxRing);
    const decayTau = lerpScalar(3.0, 0.95, registerNorm);
    const heldRatio =
      heldDecay > afterStrike + 0.01
        ? clamp(Math.exp(-(heldDecay - afterStrike) / decayTau), 0.1, 0.96)
        : 0.96;
    const levelAtRel = Math.max(0.002, strikeEndGain * heldRatio);

    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(peakGain, t + 0.008);
    out.gain.exponentialRampToValueAtTime(strikeEndGain, afterStrike);
    if (heldDecay > afterStrike + 0.015) {
      out.gain.exponentialRampToValueAtTime(levelAtRel, heldDecay);
    }
    out.gain.setTargetAtTime(0.0001, damperRel, dampTime * 0.36);
    out.gain.linearRampToValueAtTime(0, stop - 0.015);

    const bodyEQ = biq(ctx, 'peaking', 235, 0.75);
    bodyEQ.gain.value = 1.9;
    const toneLP = biq(ctx, 'lowpass', clamp(safeF * (4.1 + v * 5.0) + 700, 900, 8800), 0.5);
    toneLP.frequency.setValueAtTime(clamp(safeF * (4.8 + v * 5.6) + 820, 1050, 9800), t);
    toneLP.frequency.exponentialRampToValueAtTime(
      clamp(safeF * 2.2 + 400, 460, 3200),
      Math.min(stop - 0.02, t + lerpScalar(1.35, 0.5, registerNorm))
    );

    const pianoWave = getWarmWave(ctx, 'piano', safeF);
    const spread = registerNorm < 0.25 ? 0.55 : 0.95;
    makeOsc(ctx, pianoWave, safeF, t, stop, -spread).connect(gainNode(ctx, 0.42)).connect(bodyEQ);
    makeOsc(ctx, pianoWave, safeF, t, stop, spread).connect(gainNode(ctx, 0.42)).connect(bodyEQ);

    // Clean warm octave fundamental bloom
    if (safeF * 2 < 6500) {
      const octGain = gainNode(ctx, lerpScalar(0.2, 0.09, registerNorm) * (0.7 + v * 0.3));
      makeOsc(ctx, 'sine', safeF * 2, t, Math.min(stop, t + maxRing * 0.65)).connect(octGain).connect(bodyEQ);
    }

    // Subtle wool-felt hammer attack
    const hammer = noiseSrc(ctx, t, 0.022, true);
    const hbp = biq(ctx, 'bandpass', clamp(460 + safeF * 0.85 + v * 520, 420, 1950), 0.95);
    const hg = ctx.createGain();
    hg.gain.setValueAtTime(0.0001, t);
    hg.gain.linearRampToValueAtTime(v * 0.036, t + 0.004);
    hg.gain.exponentialRampToValueAtTime(0.0001, t + 0.016);
    hg.gain.linearRampToValueAtTime(0, t + 0.02);
    hammer.connect(hbp);
    hbp.connect(hg);
    hg.connect(out);

    bodyEQ.connect(toneLP);
    toneLP.connect(out);
    out.connect(dst);
  },

  epiano(ctx, dst, f, t, dur, v) {
    // Vintage Suitcase 73 Rhodes: silky dual-detuned tines, gentle suitcase tremolo, warm low-mid body
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.16), 0.014, 1.05, 0.28, 0.38, v * 0.36);

    const c = makeOsc(ctx, 'sine', f, t, stop);
    const m = makeOsc(ctx, 'sine', f, t, stop);
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(f * 0.36 * (0.38 + v * 0.35), t);
    mg.gain.exponentialRampToValueAtTime(f * 0.055, t + 0.48);
    m.connect(mg);
    mg.connect(c.frequency);

    const warmDetune = makeOsc(ctx, 'sine', f, t, stop, 3.2);
    const warmG = gainNode(ctx, 0.32);
    warmDetune.connect(warmG);

    const bodyOsc = makeOsc(ctx, 'triangle', f, t, stop, -2.5);
    const bodyG = gainNode(ctx, 0.16);
    bodyOsc.connect(bodyG);

    const lp = biq(ctx, 'lowpass', 1450 + v * 1250, 0.5);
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
    const stop = adsr(g, t, dur, 0.018, 0.06, 0.88, 0.14, v * 0.31);
    const lp = biq(ctx, 'lowpass', 3100, 0.52);
    [-3.5, 3.5].forEach((d) => {
      makeOsc(ctx, wave, f, t, stop, d).connect(gainNode(ctx, 0.42)).connect(lp);
    });
    lp.connect(g);
    g.connect(dst);
  },

  pipeorgan(ctx, dst, f, t, dur, v) {
    // Cathedral principal chorus (8' + 4' + 2' ranks + subtle pipe wind chiff)
    const wave = getWarmWave(ctx, 'organ', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.045, 0.1, 0.9, 0.28, v * 0.28);
    const lp = biq(ctx, 'lowpass', clamp(f * 5 + 1400, 1600, 5200), 0.5);
    [
      [1, -3, 0.44],
      [1, 3, 0.42],
      [2, 1.5, 0.22],
      [4, -2, 0.09],
    ].forEach(([mult, d, a]) => {
      if (f * mult < ctx.sampleRate * 0.4) {
        makeOsc(ctx, wave, f * mult, t, stop, d).connect(gainNode(ctx, a)).connect(lp);
      }
    });
    const chiff = noiseSrc(ctx, t, 0.06, true);
    const cbp = biq(ctx, 'bandpass', clamp(f * 2.2, 600, 2600), 1.4);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.0001, t);
    cg.gain.linearRampToValueAtTime(v * 0.025, t + 0.014);
    cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.048);
    chiff.connect(cbp);
    cbp.connect(cg);
    cg.connect(lp);
    lp.connect(g);
    g.connect(dst);
  },

  pluck(ctx, dst, f, t, dur, v) {
    const saw = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.12), 0.009, 0.22, 0.22, 0.13, v * 0.35);
    const lp = biq(ctx, 'lowpass', 2000, 0.78);
    lp.frequency.setValueAtTime(clamp(f * 5.8 + 750, 950, 4100), t);
    lp.frequency.setTargetAtTime(Math.max(f * 1.6, 300), t, 0.15);
    [-4, 4].forEach((d) => {
      makeOsc(ctx, saw, f, t, stop, d).connect(gainNode(ctx, 0.34)).connect(lp);
    });
    lp.connect(g);
    g.connect(dst);
  },

  nylon(ctx, dst, f, t, dur, v) {
    // Concert Classical Guitar: warm cedar top body formants + round fingerstyle pluck
    const len = clamp(dur * 1.15 + 0.45, 0.55, 2.4);
    const stop = t + len + 0.06;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.46, t + 0.007);
    g.gain.exponentialRampToValueAtTime(v * 0.18, t + 0.28);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);

    const mix = ctx.createGain();
    const lp = biq(ctx, 'lowpass', clamp(f * 4.8 + 420, 900, 3200), 0.55);
    lp.frequency.setValueAtTime(clamp(f * 5.6 + 500, 1050, 3600), t);
    lp.frequency.exponentialRampToValueAtTime(clamp(f * 1.7 + 220, 360, 1600), t + 0.36);

    makeOsc(ctx, 'triangle', f, t, stop).connect(gainNode(ctx, 0.65)).connect(mix);
    makeOsc(ctx, getWarmWave(ctx, 'warmSaw', f), f, t, stop, 1.8).connect(gainNode(ctx, 0.24)).connect(mix);
    makeOsc(ctx, 'sine', f * 2, t, stop).connect(gainNode(ctx, 0.16)).connect(mix);

    formantBank(ctx, mix, lp, [
      [108, 2.2, 0.32],
      [235, 2.0, 0.38],
      [480, 1.5, 0.30],
    ]);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.06, 1180);
  },

  acousticguitar(ctx, dst, f, t, dur, v) {
    // Steel-String Dreadnought Acoustic Guitar: spruce soundboard sparkle + wound string harmonics
    const len = clamp(dur * 1.2 + 0.55, 0.65, 2.8);
    const stop = t + len + 0.06;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.44, t + 0.004);
    g.gain.exponentialRampToValueAtTime(v * 0.16, t + 0.32);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);

    const steel = getWarmWave(ctx, 'steel', f);
    const mix = ctx.createGain();
    const lp = biq(ctx, 'lowpass', clamp(f * 8.5 + 900, 1400, 6200), 0.55);
    lp.frequency.exponentialRampToValueAtTime(clamp(f * 2.5 + 380, 520, 2400), t + 0.45);

    makeOsc(ctx, steel, f, t, stop, -1.6).connect(gainNode(ctx, 0.46)).connect(mix);
    makeOsc(ctx, steel, f, t, stop, 1.6).connect(gainNode(ctx, 0.36)).connect(mix);
    makeOsc(ctx, 'triangle', f, t, stop).connect(gainNode(ctx, 0.28)).connect(mix);

    formantBank(ctx, mix, lp, [
      [102, 2.4, 0.32],
      [212, 2.0, 0.36],
      [430, 1.6, 0.32],
    ]);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.095, 2650);
  },

  electricguitar(ctx, dst, f, t, dur, v, o = {}) {
    // Clean Studio Electric Guitar (Strat/Tele neck pickup: glassy LC resonance + warm low-mid body)
    const len = clamp(dur * 1.15 + 0.35, 0.45, 2.4);
    const stop = t + len + 0.06;
    const g = ctx.createGain();
    const stopEnv = adsr(g, t, len * 0.65, 0.006, 0.35, 0.42, 0.32, v * 0.38);

    const wave = getWarmWave(ctx, 'warmSaw', f);
    const pickupPeak = biq(ctx, 'peaking', 1850, 1.4);
    pickupPeak.gain.value = 4.2;
    const ampLP = biq(ctx, 'lowpass', 3600, 0.65);

    const os = [-2.2, 2.2].map((d) => {
      const osc = makeOsc(ctx, wave, f, t, Math.max(stop, stopEnv), d);
      slideTo(osc, f, o.from, t, 0.06);
      osc.connect(gainNode(ctx, 0.38)).connect(pickupPeak);
      return osc;
    });
    makeOsc(ctx, 'triangle', f, t, Math.max(stop, stopEnv)).connect(gainNode(ctx, 0.32)).connect(pickupPeak);
    if (dur > 0.45) vibrato(ctx, os, t, stopEnv, 5.1, 6.5, 0.28);

    pickupPeak.connect(ampLP);
    ampLP.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.065, 2100);
  },

  banjo(ctx, dst, f, t, dur, v) {
    // 5-string Resonator Banjo: crisp vellum drumhead bark + bright twang
    const len = clamp(dur * 0.7 + 0.38, 0.35, 1.25);
    const stop = t + len + 0.05;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.44, t + 0.003);
    g.gain.exponentialRampToValueAtTime(v * 0.14, t + 0.11);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const head = biq(ctx, 'bandpass', clamp(f * 2.1 + 320, 620, 1850), 1.35);
    const lp = biq(ctx, 'lowpass', 4800, 0.6);
    makeOsc(ctx, getWarmWave(ctx, 'jawari', f), f, t, stop).connect(gainNode(ctx, 0.48)).connect(head);
    makeOsc(ctx, 'triangle', f, t, stop).connect(gainNode(ctx, 0.36)).connect(lp);
    head.connect(gainNode(ctx, 0.55)).connect(lp);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.11, 3100);
  },

  ukulele(ctx, dst, f, t, dur, v) {
    // Concert Koa Ukulele: sweet clear fundamental + woody mid-box resonance
    const len = clamp(dur * 0.8 + 0.42, 0.42, 1.35);
    const stop = t + len + 0.05;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.45, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const body = biq(ctx, 'peaking', 440, 1.1);
    body.gain.value = 3.5;
    const lp = biq(ctx, 'lowpass', clamp(f * 4.5 + 700, 1400, 4200), 0.55);
    makeOsc(ctx, 'triangle', f, t, stop).connect(gainNode(ctx, 0.72)).connect(body);
    makeOsc(ctx, 'sine', f * 2, t, stop).connect(gainNode(ctx, 0.22)).connect(body);
    body.connect(lp);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.07, 1750);
  },

  harpsichord(ctx, dst, f, t, dur, v) {
    // Baroque Harpsichord (8' + 4' quill-plucked brass wire strings)
    const len = clamp(dur * 1.1 + 0.45, 0.5, 2.0);
    const stop = t + len + 0.05;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.36, t + 0.003);
    g.gain.exponentialRampToValueAtTime(v * 0.16, t + 0.18);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const wire = getWarmWave(ctx, 'steel', f);
    const hp = biq(ctx, 'highpass', 180, 0.5);
    const lp = biq(ctx, 'lowpass', 6400, 0.65);
    makeOsc(ctx, wire, f, t, stop, -1.2).connect(gainNode(ctx, 0.45)).connect(hp);
    if (f * 2 < 6500) {
      makeOsc(ctx, wire, f * 2, t, stop, 1.5).connect(gainNode(ctx, 0.26)).connect(hp);
    }
    hp.connect(lp);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.09, 3400);
  },

  oud(ctx, dst, f, t, dur, v, o = {}) {
    // Arabic / Turkish / Persian Fretless Oud: pearwood bowl warmth + paired gut courses + quarter-tone slide
    const len = clamp(dur + 0.65, 0.75, 2.2);
    const stop = t + len + 0.06;
    const gt = clamp(dur * 0.42, 0.06, 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.45, t + 0.006);
    g.gain.exponentialRampToValueAtTime(v * 0.15, t + 0.24);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);

    const mix = ctx.createGain();
    const lp = biq(ctx, 'lowpass', clamp(f * 4.5 + 380, 900, 3100), 0.7);
    [-3.8, 3.8].forEach((d) => {
      const osc = makeOsc(ctx, getWarmWave(ctx, 'veena', f), f, t, stop, d);
      slideTo(osc, f, o.from, t, gt);
      osc.connect(gainNode(ctx, 0.4)).connect(mix);
    });
    const bowl = makeOsc(ctx, 'triangle', f, t, stop);
    slideTo(bowl, f, o.from, t, gt);
    bowl.connect(gainNode(ctx, 0.28)).connect(mix);

    formantBank(ctx, mix, lp, [
      [155, 2.2, 0.36],
      [355, 2.0, 0.40],
      [960, 1.6, 0.24],
    ]);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.08, 1520);
  },

  kora(ctx, dst, f, t, dur, v) {
    // West African 21-String Calabash Kora: harp clarity + warm gourd bottom
    const len = clamp(dur * 1.15 + 0.65, 0.75, 2.2);
    const stop = t + len + 0.06;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.44, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);

    const calabash = biq(ctx, 'peaking', 195, 1.4);
    calabash.gain.value = 4.2;
    const lp = biq(ctx, 'lowpass', 3600, 0.55);
    makeOsc(ctx, 'triangle', f, t, stop).connect(gainNode(ctx, 0.62)).connect(calabash);
    makeOsc(ctx, 'sine', f * 2, t, stop, 2.2).connect(gainNode(ctx, 0.24)).connect(calabash);
    makeOsc(ctx, 'sine', f * 3, t, stop).connect(gainNode(ctx, 0.08)).connect(calabash);
    calabash.connect(lp);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.075, 1880);
  },

  guzheng(ctx, dst, f, t, dur, v, o = {}) {
    // Chinese Guzheng / Japanese Koto: silk-over-paulownia bridge pluck + signature pitch bend scoop
    const len = clamp(dur + 0.95, 1.1, 2.8);
    const stop = t + len + 0.06;
    const startF = o.from ?? f * 0.945;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.42, t + 0.004);
    g.gain.exponentialRampToValueAtTime(v * 0.16, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);

    const mix = ctx.createGain();
    const lp = biq(ctx, 'lowpass', clamp(f * 6 + 600, 1400, 4800), 0.7);
    const os = [-2.5, 2.5].map((d) => {
      const osc = makeOsc(ctx, getWarmWave(ctx, 'steel', f), f, t, stop, d);
      slideTo(osc, f, startF, t, 0.085);
      osc.connect(gainNode(ctx, 0.42)).connect(mix);
      return osc;
    });
    if (dur > 0.4) vibrato(ctx, os, t, stop, 4.8, 9, 0.24);
    formantBank(ctx, mix, lp, [
      [175, 2.0, 0.34],
      [440, 1.8, 0.38],
      [1220, 1.5, 0.28],
    ]);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.095, 2550);
  },

  pipa(ctx, dst, f, t, dur, v, o = {}) {
    // Pipa / Shamisen: crisp taut skin/wood bachi snap + dramatic fast twang
    const len = clamp(dur * 0.75 + 0.42, 0.45, 1.45);
    const stop = t + len + 0.05;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.44, t + 0.003);
    g.gain.exponentialRampToValueAtTime(v * 0.14, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const lp = biq(ctx, 'lowpass', clamp(f * 6.5 + 800, 1500, 5200), 0.9);
    const o1 = makeOsc(ctx, getWarmWave(ctx, 'jawari', f), f, t, stop);
    slideTo(o1, f, o.from ?? f * 0.96, t, 0.045);
    const o2 = makeOsc(ctx, 'triangle', f, t, stop, 3);
    slideTo(o2, f, o.from ?? f * 0.96, t, 0.045);
    o1.connect(gainNode(ctx, 0.48)).connect(lp);
    o2.connect(gainNode(ctx, 0.36)).connect(lp);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.12, 2900);
  },

  folkpluck(ctx, dst, f, t, dur, v, o = {}) {
    // Ektara / Dotara / Tumbi / Rabab / Dombra / Balalaika: lively folk skin-wood pluck bounce
    const len = clamp(dur * 0.75 + 0.48, 0.48, 1.55);
    const stop = t + len + 0.05;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.46, t + 0.004);
    g.gain.exponentialRampToValueAtTime(v * 0.16, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const resonator = biq(ctx, 'peaking', clamp(f * 1.6, 260, 920), 1.4);
    resonator.gain.value = 4.0;
    const lp = biq(ctx, 'lowpass', clamp(f * 5.2 + 700, 1200, 4200), 0.75);
    const osc1 = makeOsc(ctx, getWarmWave(ctx, 'veena', f), f, t, stop);
    slideTo(osc1, f, o.from, t, 0.06);
    const osc2 = makeOsc(ctx, 'triangle', f, t, stop, 4.5);
    slideTo(osc2, f, o.from, t, 0.06);
    osc1.connect(gainNode(ctx, 0.48)).connect(resonator);
    osc2.connect(gainNode(ctx, 0.38)).connect(resonator);
    resonator.connect(lp);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.095, 2250);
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

  marimba(ctx, dst, f, t, dur, v) {
    // Rosewood concert marimba: warm resonant fundamental + fast-damping 4x bar mode + yarn mallet thump
    const len = clamp(dur * 0.8 + 0.55, 0.48, 1.45);
    const stop = t + len + 0.06;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.48, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    makeOsc(ctx, 'sine', f, t, stop).connect(g);
    if (f * 3.98 < 7500) {
      const bar = makeOsc(ctx, 'sine', f * 3.98, t, t + 0.14);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.0001, t);
      bg.gain.linearRampToValueAtTime(v * 0.14, t + 0.003);
      bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      bar.connect(bg);
      bg.connect(g);
    }
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.055, clamp(f * 2.2, 500, 1400));
  },

  vibraphone(ctx, dst, f, t, dur, v) {
    // Aluminum bar vibraphone with signature motor-paddle 4.6 Hz tremolo
    const len = clamp(dur * 1.3 + 0.9, 1.0, 2.8);
    const stop = t + len + 0.06;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.42, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);

    const trem = ctx.createGain();
    trem.gain.setValueAtTime(0.84, t);
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(4.6, t);
    lfo.connect(gainNode(ctx, 0.16)).connect(trem.gain);
    lfo.start(t);
    lfo.stop(stop);

    makeOsc(ctx, 'sine', f, t, stop).connect(trem);
    if (f * 4 < 8000) {
      const m4 = makeOsc(ctx, 'sine', f * 4, t, t + 0.25);
      const g4 = ctx.createGain();
      g4.gain.setValueAtTime(0.0001, t);
      g4.gain.linearRampToValueAtTime(0.18, t + 0.003);
      g4.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      m4.connect(g4).connect(trem);
    }
    trem.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.045, clamp(f * 2.4, 700, 1900));
  },

  handpan(ctx, dst, f, t, dur, v) {
    // Tuned steel handpan / steelpan dome: fundamental + tuned octave + 12th mode + soft hand tap
    const len = clamp(dur * 1.2 + 0.95, 1.0, 2.8);
    const stop = t + len + 0.06;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.42, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);

    makeOsc(ctx, 'sine', f, t, stop).connect(gainNode(ctx, 0.72)).connect(g);
    if (f * 2 < 7500) makeOsc(ctx, 'sine', f * 2, t, stop, 1.2).connect(gainNode(ctx, 0.28)).connect(g);
    if (f * 3 < 8500) makeOsc(ctx, 'sine', f * 3, t, t + Math.min(len, 0.65)).connect(gainNode(ctx, 0.12)).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.06, 980);
  },

  singingbowl(ctx, dst, f, t, dur, v) {
    // Himalayan bronze singing bowl / Tibetan gong: pure metallic bell ratios with meditative beat
    const len = clamp(dur + 2.2, 2.4, 4.6);
    const stop = t + len + 0.08;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.38, t + 0.025);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.05);

    makeOsc(ctx, 'sine', f, t, stop, -1.5).connect(gainNode(ctx, 0.52)).connect(g);
    makeOsc(ctx, 'sine', f, t, stop, 1.8).connect(gainNode(ctx, 0.46)).connect(g);
    if (f * 2.756 < 8000) makeOsc(ctx, 'sine', f * 2.756, t, stop).connect(gainNode(ctx, 0.18)).connect(g);
    if (f * 5.404 < 9500) makeOsc(ctx, 'sine', f * 5.404, t, t + len * 0.55).connect(gainNode(ctx, 0.06)).connect(g);
    g.connect(dst);
  },

  supersaw(ctx, dst, f, t, dur, v) {
    const saw = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.028, 0.16, 0.84, 0.26, v * 0.22);
    const lp = biq(ctx, 'lowpass', 2900, 0.52);
    [-7, 0, 7].forEach((d) => {
      makeOsc(ctx, saw, f, t, stop, d).connect(gainNode(ctx, 0.26)).connect(lp);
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

  violin(ctx, dst, f, t, dur, v, o = {}) {
    // Expressive Solo / Carnatic Violin: Helmholtz bow harmonics, spruce/maple body formants, bow grain & glide
    const bow = getWarmWave(ctx, 'bow', f);
    const g = ctx.createGain();
    const att = clamp(dur * 0.22, 0.045, 0.13);
    const stop = adsr(g, t, dur, att, 0.12, 0.88, 0.24, v * 0.38);
    const startF = o.from ?? f * 0.965;

    const mix = ctx.createGain();
    const o1 = makeOsc(ctx, bow, f, t, stop, -2.5);
    slideTo(o1, f, startF, t, 0.075);
    const o2 = makeOsc(ctx, bow, f, t, stop, 2.5);
    slideTo(o2, f, startF, t, 0.075);
    o1.connect(gainNode(ctx, 0.46)).connect(mix);
    o2.connect(gainNode(ctx, 0.42)).connect(mix);
    vibrato(ctx, [o1, o2], t, stop, 5.4, 11, 0.22);

    // Delicate horsehair bow rosin breath
    const rosin = noiseSrc(ctx, t, dur + 0.14, true);
    const rbp = biq(ctx, 'bandpass', clamp(f * 2.8, 1200, 3600), 1.6);
    const rg = ctx.createGain();
    rg.gain.setValueAtTime(0.0001, t);
    rg.gain.linearRampToValueAtTime(v * 0.022, t + att);
    rg.gain.setTargetAtTime(v * 0.009, t + att + 0.05, 0.2);
    rg.gain.linearRampToValueAtTime(0, t + dur + 0.1);
    rosin.connect(rbp);
    rbp.connect(rg);
    rg.connect(g);

    const lp = biq(ctx, 'lowpass', 3600, 0.6);
    formantBank(ctx, mix, lp, [
      [285, 2.2, 0.44],
      [515, 2.4, 0.36],
      [1320, 2.0, 0.22],
      [2650, 2.2, 0.12],
    ]);
    lp.connect(g);
    g.connect(dst);
  },

  cello(ctx, dst, f, t, dur, v, o = {}) {
    // Rich Baritone Solo Cello: chest-register body formants + singing bow sustain
    const bow = getWarmWave(ctx, 'bow', f);
    const g = ctx.createGain();
    const att = clamp(dur * 0.25, 0.055, 0.15);
    const stop = adsr(g, t, dur, att, 0.14, 0.9, 0.28, v * 0.42);
    const startF = o.from ?? f * 0.97;

    const mix = ctx.createGain();
    const o1 = makeOsc(ctx, bow, f, t, stop, -2);
    slideTo(o1, f, startF, t, 0.08);
    const o2 = makeOsc(ctx, 'triangle', f, t, stop, 2);
    slideTo(o2, f, startF, t, 0.08);
    o1.connect(gainNode(ctx, 0.48)).connect(mix);
    o2.connect(gainNode(ctx, 0.34)).connect(mix);
    vibrato(ctx, [o1, o2], t, stop, 4.9, 9.5, 0.25);

    const lp = biq(ctx, 'lowpass', 2400, 0.6);
    formantBank(ctx, mix, lp, [
      [140, 2.2, 0.44],
      [290, 2.4, 0.42],
      [680, 2.0, 0.24],
      [1650, 2.2, 0.10],
    ]);
    lp.connect(g);
    g.connect(dst);
  },

  sarangi(ctx, dst, f, t, dur, v, o = {}) {
    // North Indian Sarangi: resonant goatskin belly + crying vocal meend + subtle sympathetic gleam
    const bow = getWarmWave(ctx, 'bow', f);
    const g = ctx.createGain();
    const att = clamp(dur * 0.24, 0.055, 0.14);
    const stop = adsr(g, t, dur, att, 0.14, 0.88, 0.26, v * 0.4);
    const startF = o.from ?? f * 0.935;

    const mix = ctx.createGain();
    const o1 = makeOsc(ctx, bow, f, t, stop);
    slideTo(o1, f, startF, t, 0.095);
    const o2 = makeOsc(ctx, getWarmWave(ctx, 'jawari', f), f, t, stop, 3.2);
    slideTo(o2, f, startF, t, 0.095);
    o1.connect(gainNode(ctx, 0.56)).connect(mix);
    o2.connect(gainNode(ctx, 0.24)).connect(mix);
    vibrato(ctx, [o1, o2], t, stop, 5.1, 13, 0.22);

    const lp = biq(ctx, 'lowpass', 2800, 0.65);
    formantBank(ctx, mix, lp, [
      [245, 2.2, 0.44],
      [620, 2.5, 0.38],
      [1520, 2.2, 0.20],
    ]);
    lp.connect(g);
    g.connect(dst);
  },

  dilruba(ctx, dst, f, t, dur, v, o = {}) {
    // Dilruba / Esraj / Taus: bowed vocal warmth blended with sympathetic taraf glow
    PATCHES.sarangi(ctx, dst, f, t, dur, v * 0.94, o);
    if (f * 2 < 5200) {
      const sym = makeOsc(ctx, 'sine', f * 2, t, t + clamp(dur + 0.5, 0.6, 1.8));
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, t);
      sg.gain.linearRampToValueAtTime(v * 0.045, t + 0.12);
      sg.gain.exponentialRampToValueAtTime(0.0001, t + clamp(dur + 0.4, 0.5, 1.6));
      sym.connect(sg).connect(dst);
    }
  },

  erhu(ctx, dst, f, t, dur, v, o = {}) {
    // Chinese 2-string Erhu: expressive snakeskin resonance + singing lyrical slide
    const bow = getWarmWave(ctx, 'bow', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.06, 0.12, 0.88, 0.24, v * 0.38);
    const startF = o.from ?? f * 0.94;

    const mix = ctx.createGain();
    const o1 = makeOsc(ctx, bow, f, t, stop);
    slideTo(o1, f, startF, t, 0.11);
    o1.connect(gainNode(ctx, 0.7)).connect(mix);
    vibrato(ctx, [o1], t, stop, 5.3, 14, 0.25);

    const lp = biq(ctx, 'lowpass', 3200, 0.6);
    formantBank(ctx, mix, lp, [
      [460, 2.5, 0.42],
      [1280, 2.6, 0.36],
      [2480, 2.2, 0.16],
    ]);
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

  trumpet(ctx, dst, f, t, dur, v, o = {}) {
    // Ceremonial Brass Trumpet / Fanfare Horn: crisp brass flare + bright upper presence
    const wave = getWarmWave(ctx, 'brass', f);
    const g = ctx.createGain();
    const att = 0.04;
    const stop = adsr(g, t, dur, att, 0.12, 0.86, 0.18, v * 0.36);
    const lp = biq(ctx, 'lowpass', 3200, 0.65);
    lp.frequency.setValueAtTime(620, t);
    lp.frequency.exponentialRampToValueAtTime(clamp(f * 5.8, 1400, 3400), t + att + 0.06);

    const o1 = makeOsc(ctx, wave, f, t, stop, -2);
    slideTo(o1, f, o.from, t, 0.045);
    const o2 = makeOsc(ctx, wave, f, t, stop, 2);
    slideTo(o2, f, o.from, t, 0.045);
    o1.connect(gainNode(ctx, 0.46)).connect(lp);
    o2.connect(gainNode(ctx, 0.44)).connect(lp);
    vibrato(ctx, [o1, o2], t, stop, 5.2, 7.5, 0.28);
    lp.connect(g);
    g.connect(dst);
  },

  frenchhorn(ctx, dst, f, t, dur, v) {
    // Noble Orchestral French Horn: warm golden midrange bloom
    const wave = getWarmWave(ctx, 'brass', f);
    const g = ctx.createGain();
    const att = clamp(dur * 0.22, 0.06, 0.14);
    const stop = adsr(g, t, dur, att, 0.16, 0.88, 0.25, v * 0.38);
    const mix = ctx.createGain();
    const lp = biq(ctx, 'lowpass', 1800, 0.6);
    [-3.2, 3.2].forEach((d) => {
      makeOsc(ctx, wave, f, t, stop, d).connect(gainNode(ctx, 0.42)).connect(mix);
    });
    makeOsc(ctx, 'sine', f, t, stop).connect(gainNode(ctx, 0.24)).connect(mix);
    formantBank(ctx, mix, lp, [
      [340, 1.8, 0.48],
      [820, 2.0, 0.32],
    ]);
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

  clarinet(ctx, dst, f, t, dur, v, o = {}) {
    // Cylindrical-Bore Clarinet: warm odd-harmonic woody hollow spectrum + soft chalumeau reed
    const wave = getWarmWave(ctx, 'hollow', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.035, 0.1, 0.88, 0.16, v * 0.38);

    const osc = ctx.createOscillator();
    osc.setPeriodicWave(wave);
    slideTo(osc, f, o.from, t, 0.055);
    osc.start(t);
    osc.stop(stop);

    const mix = ctx.createGain();
    osc.connect(mix);
    const lp = biq(ctx, 'lowpass', 2400, 0.55);
    formantBank(ctx, mix, lp, [
      [360, 1.8, 0.45],
      [1080, 2.2, 0.34],
    ]);
    vibrato(ctx, [osc], t, stop, 5.0, 6.5, 0.28);
    lp.connect(g);
    g.connect(dst);
  },

  oboe(ctx, dst, f, t, dur, v, o = {}) {
    // Double-Reed Oboe: expressive lyrical reed nasal sweetness
    const wave = getWarmWave(ctx, 'reed', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.04, 0.12, 0.88, 0.18, v * 0.34);

    const osc = ctx.createOscillator();
    osc.setPeriodicWave(wave);
    slideTo(osc, f, o.from, t, 0.055);
    osc.start(t);
    osc.stop(stop);

    const mix = ctx.createGain();
    osc.connect(mix);
    const lp = biq(ctx, 'lowpass', 3400, 0.6);
    formantBank(ctx, mix, lp, [
      [920, 2.8, 0.44],
      [1620, 2.8, 0.32],
      [2550, 2.4, 0.16],
    ]);
    vibrato(ctx, [osc], t, stop, 5.4, 8, 0.24);
    lp.connect(g);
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

    const fund = ctx.createOscillator();
    fund.type = 'sine';
    slideTo(fund, f, startFreq, t, 0.08);
    fund.start(t);
    fund.stop(stop);
    fund.connect(gainNode(ctx, 0.62)).connect(mix);
    oscList.push(fund);

    const body = ctx.createOscillator();
    body.type = tri;
    slideTo(body, f, startFreq, t, 0.08);
    body.detune.setValueAtTime(3.2, t);
    body.start(t);
    body.stop(stop);
    body.connect(gainNode(ctx, 0.32)).connect(mix);
    oscList.push(body);

    const sheen = ctx.createOscillator();
    sheen.setPeriodicWave(saw);
    slideTo(sheen, f, startFreq, t, 0.08);
    sheen.detune.setValueAtTime(-4.2, t);
    sheen.start(t);
    sheen.stop(stop);
    sheen.connect(gainNode(ctx, 0.18)).connect(mix);
    oscList.push(sheen);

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
    const stop = adsr(g, t, dur, 0.022, 0.1, 0.78, 0.18, v * 0.34);
    const lp = biq(ctx, 'lowpass', clamp(f * 4.0 + 900, 1100, 3900), 0.72);
    const os = [-4.5, 4.5].map((d) => {
      const o = ctx.createOscillator();
      o.setPeriodicWave(saw);
      slideTo(o, f, op.from, t, 0.075);
      o.detune.setValueAtTime(d, t);
      o.start(t);
      o.stop(stop);
      o.connect(gainNode(ctx, 0.36)).connect(lp);
      return o;
    });
    const bodySine = ctx.createOscillator();
    bodySine.type = 'sine';
    slideTo(bodySine, f, op.from, t, 0.075);
    bodySine.start(t);
    bodySine.stop(stop);
    bodySine.connect(gainNode(ctx, 0.24)).connect(lp);
    vibrato(ctx, [...os, bodySine], t, stop, 5.2, 7.5, 0.24);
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

  panflute(ctx, dst, f, t, dur, v, o = {}) {
    // Breath-driven bamboo Pan Flute / Closed-Pipe Zampona: woody odd harmonics + soft air chiff
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.05, 0.1, 0.84, 0.2, v * 0.42);
    const parts = [
      [1, 0.85],
      [3, 0.16],
      [5, 0.04],
    ].map(([r, a]) => {
      const x = ctx.createOscillator();
      x.type = 'sine';
      slideTo(x, f * r, o.from ? o.from * r : undefined, t, 0.065);
      x.start(t);
      x.stop(stop);
      x.connect(gainNode(ctx, a)).connect(g);
      return x;
    });
    vibrato(ctx, parts, t, stop, 4.9, 8.5, 0.24);
    const n = noiseSrc(ctx, t, dur + 0.14, true);
    const bp = biq(ctx, 'bandpass', clamp(f * 2.0, 620, 2600), 1.3);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(v * 0.052, t + 0.032);
    ng.gain.setTargetAtTime(v * 0.02, t + 0.09, 0.18);
    ng.gain.linearRampToValueAtTime(0, t + dur + 0.1);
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
    const saw = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, clamp(dur * 0.36, 0.16, 0.85), 0.24, 0.86, 0.8, v * 0.32);
    const mix = ctx.createGain();
    const os = [-6, 6].map((d) => {
      const o = makeOsc(ctx, saw, f, t, stop, d);
      o.connect(gainNode(ctx, 0.24)).connect(mix);
      return o;
    });
    const f1 = makeOsc(ctx, 'sine', f, t, stop);
    f1.connect(gainNode(ctx, 0.46)).connect(mix);
    vibrato(ctx, [...os, f1], t, stop, 4.8, 7.5, 0.38);
    const lp = biq(ctx, 'lowpass', 1650, 0.55);
    formantBank(ctx, mix, lp, [
      [440, 2.5, 0.48],
      [900, 2.8, 0.28],
    ]);
    lp.connect(g);
    g.connect(dst);
  },

  // Indian classical & folk instruments (authentic bridge jawari, gourd formants, meend glide)
  sitar(ctx, dst, f, t, dur, v, o = {}) {
    // Classic Kharaj-Pancham Sitar: curved stag-horn jawari bridge shimmer + pumpkin tumba formants + shimmering taraf wires
    const gt = clamp(dur * 0.44, 0.068, 0.19);
    const len = clamp(dur + 0.95, 1.35, 3.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.62, t + 0.0045);
    g.gain.exponentialRampToValueAtTime(v * 0.28, t + 0.36);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.05);
    const stop = t + len + 0.08;

    const mix = ctx.createGain();
    const lp = biq(ctx, 'lowpass', clamp(f * 6.4 + 900, 1550, 5200), 1.45);
    lp.frequency.setValueAtTime(clamp(f * 3.1, 460, 2100), t);
    lp.frequency.exponentialRampToValueAtTime(clamp(f * 8.8, 1950, 5600), t + 0.14);
    lp.frequency.setTargetAtTime(clamp(f * 4.4, 980, 3300), t + 0.24, 0.48);

    const o1 = makeOsc(ctx, getWarmWave(ctx, 'jawari', f), f, t, stop);
    slideTo(o1, f, o.from, t, gt);
    const o2 = makeOsc(ctx, getWarmWave(ctx, 'veena', f), f, t, stop, 3.4);
    slideTo(o2, f, o.from, t, gt);

    o1.connect(gainNode(ctx, 0.48)).connect(mix);
    o2.connect(gainNode(ctx, 0.38)).connect(mix);

    // Sympathetic Taraf wire chorus (octave + twelfth + fifth shimmer blooming behind the mizrab pluck)
    const tarafRatios: [number, number, number][] = [
      [1.5, 0.042, 0.065],
      [2.0, 0.078, 0.085],
      [3.0, 0.036, 0.11],
    ];
    tarafRatios.forEach(([r, amp, delayA], idx) => {
      const tf = f * r;
      if (tf >= 6200) return;
      const sym = makeOsc(ctx, 'sine', tf, t, stop, idx % 2 === 0 ? 1.4 : -1.2);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, t);
      sg.gain.linearRampToValueAtTime(v * amp, t + delayA);
      sg.gain.exponentialRampToValueAtTime(0.0001, stop - 0.05);
      sym.connect(sg).connect(mix);
    });

    // Tuned pumpkin tumba gourd + teakwood tabli neck formants + direct string body
    mix.connect(gainNode(ctx, 0.34)).connect(lp);
    formantBank(ctx, mix, lp, [
      [285, 1.9, 0.44],
      [790, 2.1, 0.52],
      [1920, 1.85, 0.38],
    ]);
    lp.connect(g);
    g.connect(dst);
    // Crisp wire mizrab plectrum transient
    pluckClick(ctx, dst, t, v * 0.13, clamp(f * 4.2 + 900, 1800, 3200));
  },

  sarod(ctx, dst, f, t, dur, v, o = {}) {
    // Fretless Sarod: coconut-shell & goatskin drumhead body + polished steel fingerboard glide + jawari plectrum snap
    const gt = clamp(dur * 0.48, 0.08, 0.22);
    const len = clamp(dur * 0.9 + 0.45, 0.85, 2.3);
    const g = ctx.createGain();
    const stop = adsr(g, t, len * 0.5, 0.006, 0.24, 0.36, len * 0.45, v * 0.6);

    const mix = ctx.createGain();
    const lp = biq(ctx, 'lowpass', clamp(f * 5.2 + 500, 1100, 3800), 1.2);
    lp.frequency.setValueAtTime(clamp(f * 7.2, 1200, 4400), t);
    lp.frequency.setTargetAtTime(clamp(f * 2.6, 480, 1950), t, 0.3);
    const o1 = makeOsc(ctx, getWarmWave(ctx, 'warmSaw', f), f, t, stop);
    slideTo(o1, f, o.from, t, gt);
    const o2 = makeOsc(ctx, 'triangle', f, t, stop, 3);
    slideTo(o2, f, o.from, t, gt);
    o1.connect(gainNode(ctx, 0.48)).connect(mix);
    o2.connect(gainNode(ctx, 0.44)).connect(mix);
    mix.connect(gainNode(ctx, 0.32)).connect(lp);
    formantBank(ctx, mix, lp, [
      [165, 2.0, 0.46],
      [440, 2.0, 0.44],
      [1100, 1.6, 0.28],
    ]);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.13, 1380);
  },

  veena(ctx, dst, f, t, dur, v, o = {}) {
    // Saraswati Veena: twin jackwood gourd warmth + brass fret resonance + gamaka vibrato
    const wave = getWarmWave(ctx, 'veena', f);
    const gt = clamp(dur * 0.48, 0.08, 0.22);
    const len = clamp(dur + 0.95, 1.35, 2.9);
    const g = ctx.createGain();
    const stop = adsr(g, t, len * 0.55, 0.006, 0.32, 0.48, len * 0.4, v * 0.6);
    const mix = ctx.createGain();
    const lp = biq(ctx, 'lowpass', 2650, 0.8);
    const os = [0, 3.5].map((d) => {
      const x = makeOsc(ctx, wave, f, t, stop, d);
      slideTo(x, f, o.from, t, gt);
      x.connect(gainNode(ctx, 0.45)).connect(mix);
      return x;
    });
    if (dur > 0.4) vibrato(ctx, os, t, stop, 5.2, 8.5, 0.28);
    mix.connect(gainNode(ctx, 0.32)).connect(lp);
    formantBank(ctx, mix, lp, [
      [150, 2.0, 0.42],
      [380, 2.0, 0.48],
      [1020, 1.7, 0.32],
    ]);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.09, 1900);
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
    // 100-String Hammered Santoor: triple wire chorus + walnut mezrab attack + sparkling decay
    const wave = getWarmWave(ctx, 'santoor', f);
    const len = clamp(dur * 1.15 + 0.9, 1.1, 2.5);
    const stop = t + len + 0.08;
    const lp = biq(ctx, 'lowpass', clamp(f * 6.8, 2200, 5800), 0.6);
    [-7.5, 0, 6.8].forEach((d) => {
      makeOsc(ctx, wave, f, t, stop, d).connect(gainNode(ctx, 0.31)).connect(lp);
    });
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.58, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.12, 2950);
  },

  swarmandal(ctx, dst, f, t, dur, v) {
    const len = clamp(dur + 1.1, 1.6, 3.2);
    const stop = t + len + 0.08;
    const lp = biq(ctx, 'lowpass', 3800, 0.6);
    [-4, 0, 5].forEach((d) => {
      makeOsc(ctx, 'triangle', f, t, stop, d).connect(gainNode(ctx, 0.28)).connect(lp);
    });
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.52, t + 0.007);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);
    lp.connect(g);
    g.connect(dst);
  },

  tanpura(ctx, dst, f, t, dur, v) {
    // Classic Miraj Tanpura: soft finger-pad release + blooming cotton-thread Jiva/Jawari harmonic shimmer
    const len = clamp(dur + 1.35, 2.2, 4.1);
    const stop = t + len + 0.08;
    const jawari = getWarmWave(ctx, 'jawari', f);
    const lp = biq(ctx, 'lowpass', 1950, 1.35);
    lp.frequency.setValueAtTime(clamp(f * 1.45, 160, 900), t);
    lp.frequency.exponentialRampToValueAtTime(clamp(f * 8.4, 1150, 3100), t + 0.72);
    lp.frequency.setTargetAtTime(clamp(f * 3.8, 640, 1950), t + 1.1, 0.95);

    makeOsc(ctx, jawari, f, t, stop, -1.2).connect(gainNode(ctx, 0.36)).connect(lp);
    makeOsc(ctx, 'sine', f, t, stop, 1.1).connect(gainNode(ctx, 0.38)).connect(lp);
    // Warm resonant octave/5th overtone bloom from parabolic bridge
    if (f * 3 < 5200) {
      const jiva = makeOsc(ctx, 'sine', f * 3, t, stop, 0.8);
      const jg = ctx.createGain();
      jg.gain.setValueAtTime(0.0001, t);
      jg.gain.linearRampToValueAtTime(v * 0.08, t + 0.42);
      jg.gain.exponentialRampToValueAtTime(0.0001, stop - 0.06);
      jiva.connect(jg).connect(lp);
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.44, t + 0.048);
    g.gain.exponentialRampToValueAtTime(v * 0.24, t + len * 0.42);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);
    lp.connect(g);
    g.connect(dst);
  },

  bansuri(ctx, dst, f, t, dur, v, o = {}) {
    // Bamboo Bansuri / Venu Flute: warm mellow bamboo tone, soft chiff onset, singing meend glide
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.065, 0.12, 0.88, 0.2, v * 0.6);
    const startF = o.from ?? f * 0.94;
    const parts = [
      [1, 0.86],
      [2, 0.14],
      [3, 0.04],
    ].map(([r, a]) => {
      const x = ctx.createOscillator();
      x.type = 'sine';
      slideTo(x, f * r, startF * r, t, 0.085);
      x.start(t);
      x.stop(stop);
      x.connect(gainNode(ctx, a)).connect(g);
      return x;
    });
    vibrato(ctx, parts, t, stop, 4.9, 11.5, 0.24);
    const n = noiseSrc(ctx, t, dur + 0.16, true);
    const bp = biq(ctx, 'bandpass', clamp(f * 1.95, 580, 2400), 1.5);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(v * 0.045, t + 0.05);
    ng.gain.setTargetAtTime(v * 0.018, t + 0.12, 0.22);
    ng.gain.linearRampToValueAtTime(0, t + dur + 0.12);
    n.connect(bp);
    bp.connect(ng);
    ng.connect(g);
    g.connect(dst);
  },

  shehnai(ctx, dst, f, t, dur, v, o = {}) {
    // Auspicious North Indian Shehnai: quadruple-cane reed buzz + conical sheesham bore formants + singing gamak
    const wave = getWarmWave(ctx, 'reed', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.042, 0.1, 0.88, 0.19, v * 0.56);
    const startF = o.from ?? f * 0.935;

    const osc1 = ctx.createOscillator();
    osc1.setPeriodicWave(wave);
    slideTo(osc1, f, startF, t, 0.075);
    osc1.start(t);
    osc1.stop(stop);

    // Subtle second reed phase pair for thick organic quadruple-reed warmth (not synth chorus)
    const osc2 = ctx.createOscillator();
    osc2.setPeriodicWave(wave);
    osc2.detune.setValueAtTime(2.6, t);
    slideTo(osc2, f, startF, t, 0.075);
    osc2.start(t);
    osc2.stop(stop);

    const mix = ctx.createGain();
    osc1.connect(gainNode(ctx, 0.64)).connect(mix);
    osc2.connect(gainNode(ctx, 0.36)).connect(mix);

    // Subtle reed-tongue breath catch on attack
    const breath = noiseSrc(ctx, t, 0.06, true);
    const bbp = biq(ctx, 'bandpass', clamp(f * 2.6, 1050, 2650), 2.1);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.linearRampToValueAtTime(v * 0.055, t + 0.014);
    bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.048);
    breath.connect(bbp).connect(bg).connect(mix);

    const lp = biq(ctx, 'lowpass', 4150, 0.68);
    mix.connect(gainNode(ctx, 0.34)).connect(lp);
    formantBank(ctx, mix, lp, [
      [1050, 2.9, 0.54],
      [2050, 2.7, 0.38],
      [2950, 2.3, 0.2],
    ]);
    vibrato(ctx, [osc1, osc2], t, stop, 5.2, 11.5, 0.22);
    lp.connect(g);
    g.connect(dst);
  },

  nadaswaram(ctx, dst, f, t, dur, v, o = {}) {
    // Temple Nadaswaram: deep commanding South Indian double-reed over hard aacha wood bore
    const wave = getWarmWave(ctx, 'reed', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.045, 0.12, 0.9, 0.2, v * 0.38);
    const startF = o.from ?? f * 0.93;
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(wave);
    slideTo(osc, f, startF, t, 0.09);
    osc.start(t);
    osc.stop(stop);

    const mix = ctx.createGain();
    osc.connect(mix);
    const lp = biq(ctx, 'lowpass', 3200, 0.65);
    formantBank(ctx, mix, lp, [
      [760, 2.4, 0.48],
      [1540, 2.5, 0.34],
      [2400, 2.0, 0.16],
    ]);
    vibrato(ctx, [osc], t, stop, 5.1, 11, 0.24);
    lp.connect(g);
    g.connect(dst);
  },

  pungi(ctx, dst, f, t, dur, v, o = {}) {
    // Been / Pungi: buzzing twin gourd reeds + sustained lower drone note
    const wave = getWarmWave(ctx, 'reed', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.03, 0.08, 0.88, 0.15, v * 0.34);
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(wave);
    slideTo(osc, f, o.from ?? f * 0.94, t, 0.06);
    osc.start(t);
    osc.stop(stop);

    const mix = ctx.createGain();
    osc.connect(mix);
    // Subtle constant drone fifth underneath
    makeOsc(ctx, wave, f * 0.5, t, stop, 2).connect(gainNode(ctx, 0.22)).connect(mix);

    const lp = biq(ctx, 'lowpass', 3100, 0.7);
    formantBank(ctx, mix, lp, [
      [820, 2.6, 0.5],
      [1720, 2.8, 0.35],
    ]);
    vibrato(ctx, [osc], t, stop, 6.0, 14, 0.14);
    lp.connect(g);
    g.connect(dst);
  },

  shankh(ctx, dst, f, t, dur, v) {
    // Sacred Temple Conch Horn (Shankh): powerful resonant fundamental + brassy upper flare + breath swell
    const wave = getWarmWave(ctx, 'brass', f);
    const len = Math.max(dur, 0.9);
    const g = ctx.createGain();
    const stop = adsr(g, t, len, 0.14, 0.2, 0.85, 0.38, v * 0.42);
    const lp = biq(ctx, 'lowpass', 2400, 0.85);
    const o1 = makeOsc(ctx, wave, f, t, stop);
    slideTo(o1, f, f * 0.91, t, 0.16);
    o1.connect(gainNode(ctx, 0.56)).connect(lp);
    makeOsc(ctx, 'sine', f, t, stop, 3).connect(gainNode(ctx, 0.38)).connect(lp);
    vibrato(ctx, [o1], t, stop, 4.4, 9, 0.28);

    const breath = noiseSrc(ctx, t, len + 0.2, true);
    const bp = biq(ctx, 'bandpass', clamp(f * 2.2, 700, 2200), 1.4);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.linearRampToValueAtTime(v * 0.045, t + 0.12);
    bg.gain.exponentialRampToValueAtTime(0.0001, stop - 0.04);
    breath.connect(bp);
    bp.connect(bg);
    bg.connect(g);
    lp.connect(g);
    g.connect(dst);
  },

  harmonium(ctx, dst, f, t, dur, v) {
    // Double Free-Reed Indian Harmonium: warm brass reeds in teakwood bellows box + soft upper coupler + wood key click
    const reedWave = getWarmWave(ctx, 'freeReed', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.036, 0.09, 0.88, 0.17, v * 0.54);
    const mix = ctx.createGain();
    const lp = biq(ctx, 'lowpass', 2850, 0.58);

    // Paired brass reeds (subtle authentic ~2.8c free-reed beating, zero glassy synth chorus)
    [-2.8, 2.8].forEach((d) => {
      makeOsc(ctx, reedWave, f, t, stop, d).connect(gainNode(ctx, 0.44)).connect(mix);
    });
    // Classic bass/treble Harmonium double-reed octave coupler shimmer
    if (f * 2 < 4600) {
      makeOsc(ctx, reedWave, f * 2, t, stop, 1.4).connect(gainNode(ctx, 0.18)).connect(mix);
    }

    // Rosewood bellows case warm formants + direct free-reed body
    mix.connect(gainNode(ctx, 0.34)).connect(lp);
    formantBank(ctx, mix, lp, [
      [345, 1.85, 0.48],
      [840, 2.1, 0.42],
      [1680, 1.9, 0.24],
    ]);
    lp.connect(g);
    g.connect(dst);
    // Subtle wooden pallet key-thump on note onset
    pluckClick(ctx, dst, t, v * 0.055, 680);
  },

  accordion(ctx, dst, f, t, dur, v) {
    // French/Tango Musette Accordion: triple tuned reeds [-11, 0, +11] cents
    const wave = getWarmWave(ctx, 'reed', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.028, 0.08, 0.88, 0.16, v * 0.3);
    const lp = biq(ctx, 'lowpass', 3200, 0.58);
    [-11, 0, 11].forEach((d) => {
      makeOsc(ctx, wave, f, t, stop, d).connect(gainNode(ctx, 0.30)).connect(lp);
    });
    lp.connect(g);
    g.connect(dst);
  },

  bagpipes(ctx, dst, f, t, dur, v, o = {}) {
    // Highland / Mashak Bagpipes: bright chanter reed over steady octave/fifth drone
    const wave = getWarmWave(ctx, 'reed', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.025, 0.05, 0.92, 0.12, v * 0.3);
    const mix = ctx.createGain();
    const chanter = makeOsc(ctx, wave, f, t, stop);
    slideTo(chanter, f, o.from, t, 0.035);
    chanter.connect(gainNode(ctx, 0.58)).connect(mix);
    makeOsc(ctx, wave, f * 0.5, t, stop, 2).connect(gainNode(ctx, 0.24)).connect(mix);
    const lp = biq(ctx, 'lowpass', 3600, 0.65);
    formantBank(ctx, mix, lp, [
      [920, 2.4, 0.46],
      [1950, 2.5, 0.32],
    ]);
    lp.connect(g);
    g.connect(dst);
  },

  didgeridoo(ctx, dst, f, t, dur, v) {
    // Australian Didgeridoo: deep woody tube buzz + sweeping rhythmic vocal formant wobble
    const saw = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.45), 0.04, 0.1, 0.9, 0.2, v * 0.46);
    const bp = biq(ctx, 'bandpass', 420, 2.6);
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(2.6, t);
    lfo.connect(gainNode(ctx, 260)).connect(bp.frequency);
    lfo.start(t);
    lfo.stop(stop);

    makeOsc(ctx, saw, f, t, stop).connect(gainNode(ctx, 0.55)).connect(bp);
    makeOsc(ctx, 'sine', f, t, stop).connect(gainNode(ctx, 0.45)).connect(g);
    bp.connect(gainNode(ctx, 0.65)).connect(g);
    g.connect(dst);
  },

  shrutibox(ctx, dst, f, t, dur, v) {
    PATCHES.warmpad(ctx, dst, f, t, dur, v * 0.88);
  },

  jaltarang(ctx, dst, f, t, dur, v) {
    // Water-filled Porcelain Jal Tarang Bowls: glassy ceramic clarity + gentle watery harmonic shimmer
    const len = clamp(dur * 1.15 + 0.8, 0.9, 2.2);
    const stop = t + len + 0.08;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.4, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);

    makeOsc(ctx, 'sine', f, t, stop, -1.8).connect(gainNode(ctx, 0.68)).connect(g);
    makeOsc(ctx, 'sine', f, t, stop, 1.8).connect(gainNode(ctx, 0.28)).connect(g);
    if (f * 2.68 < 8500) {
      const m = makeOsc(ctx, 'sine', f * 2.68, t, t + 0.28);
      const mg = ctx.createGain();
      mg.gain.setValueAtTime(0.0001, t);
      mg.gain.linearRampToValueAtTime(v * 0.12, t + 0.003);
      mg.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      m.connect(mg).connect(g);
    }
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.055, clamp(f * 3.1, 1400, 4200));
  },

  morsing(ctx, dst, f, t, dur, v) {
    // Rajasthani / Carnatic Morchang / Global Jaw Harp: spring steel reed + sweeping oral cavity formant
    const len = clamp(dur * 0.8 + 0.42, 0.45, 1.3);
    const stop = t + len + 0.06;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.36, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);

    const bp = biq(ctx, 'bandpass', clamp(f * 3.2, 750, 2100), 4.2);
    bp.frequency.setValueAtTime(clamp(f * 2.1, 580, 1450), t);
    bp.frequency.exponentialRampToValueAtTime(clamp(f * 5.2, 1400, 3200), t + len * 0.55);
    bp.frequency.exponentialRampToValueAtTime(clamp(f * 2.4, 650, 1600), t + len);

    const osc = makeOsc(ctx, getWarmWave(ctx, 'jawari', f), f, t, stop);
    osc.connect(bp);
    makeOsc(ctx, 'sine', f, t, stop).connect(gainNode(ctx, 0.28)).connect(g);
    bp.connect(gainNode(ctx, 0.85)).connect(g);
    g.connect(dst);
  },

  ghanta(ctx, dst, f, t, dur, v) {
    // Sacred Indian Bronze Temple Bell (Ghanta): deep bronze partials + resonant ceremonial decay
    const len = clamp(dur * 1.4 + 1.5, 1.6, 3.8);
    const stop = t + len + 0.08;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.38, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.05);

    makeOsc(ctx, 'sine', f, t, stop, -1.5).connect(gainNode(ctx, 0.54)).connect(g);
    makeOsc(ctx, 'sine', f * 2, t, stop, 1.2).connect(gainNode(ctx, 0.28)).connect(g);
    if (f * 3.12 < 9000) makeOsc(ctx, 'sine', f * 3.12, t, t + len * 0.65).connect(gainNode(ctx, 0.16)).connect(g);
    if (f * 4.48 < 10000) makeOsc(ctx, 'sine', f * 4.48, t, t + len * 0.35).connect(gainNode(ctx, 0.09)).connect(g);
    g.connect(dst);
  },

  mandolin(ctx, dst, f, t, dur, v) {
    // Paired Steel Double-Course Mandolin (Italian Folk / U. Srinivas Carnatic Electric Mandolin)
    const len = clamp(dur * 0.9 + 0.48, 0.48, 1.6);
    const stop = t + len + 0.05;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.4, t + 0.004);
    g.gain.exponentialRampToValueAtTime(v * 0.14, t + 0.16);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const wave = getWarmWave(ctx, 'steel', f);
    const lp = biq(ctx, 'lowpass', clamp(f * 6.5 + 900, 1800, 5600), 0.65);
    [-6.5, 6.5].forEach((d) => {
      makeOsc(ctx, wave, f, t, stop, d).connect(gainNode(ctx, 0.42)).connect(lp);
    });
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.095, 2850);
  },

  // === Melodic & Pitched Indian Avanaddha & Ghana Instruments ===
  tabla(ctx, dst, f, t, dur, v) {
    // Dayan/Bayan pitched Syahi harmonic membrane: syahi emphasizes bell-like 2f & 3f harmonic ring
    const len = clamp(dur * 0.65 + 0.38, 0.38, 1.15);
    const stop = t + len + 0.05;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.56, t + 0.003);
    g.gain.exponentialRampToValueAtTime(v * 0.22, t + 0.09);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const o1 = makeOsc(ctx, 'sine', f, t, stop);
    o1.frequency.setValueAtTime(f * 1.14, t);
    o1.frequency.exponentialRampToValueAtTime(Math.max(40, f), t + 0.048);
    o1.connect(gainNode(ctx, 0.52)).connect(g);
    // Syahi natural 2nd & 2.98th circular-drum harmonic ring
    makeOsc(ctx, 'sine', f * 2.0, t, stop).connect(gainNode(ctx, 0.48)).connect(g);
    if (f * 2.98 < 7500) makeOsc(ctx, 'sine', f * 2.98, t, t + len * 0.62).connect(gainNode(ctx, 0.22)).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.14, clamp(f * 3.4, 900, 3400));
  },

  mridangam(ctx, dst, f, t, dur, v) {
    // South Indian Jackwood barrel drum: warm skin thump + bright harmonic ringing rim
    const len = clamp(dur * 0.65 + 0.42, 0.42, 1.25);
    const stop = t + len + 0.05;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.54, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const o = makeOsc(ctx, 'sine', f, t, stop);
    o.frequency.setValueAtTime(f * 1.26, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(42, f), t + 0.048);
    o.connect(gainNode(ctx, 0.64)).connect(g);
    makeOsc(ctx, 'sine', f * 2.04, t, stop).connect(gainNode(ctx, 0.34)).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.12, 2200);
  },

  pakhawaj(ctx, dst, f, t, dur, v) {
    // Deep Dhrupad barrel drum with rich wheat-paste bass boom + open treble overtone
    const len = clamp(dur * 0.7 + 0.48, 0.48, 1.4);
    const stop = t + len + 0.05;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.58, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const o = makeOsc(ctx, 'sine', f * 0.78, t, stop);
    o.frequency.setValueAtTime(f * 1.12, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(36, f * 0.78), t + 0.08);
    o.connect(gainNode(ctx, 0.76)).connect(g);
    makeOsc(ctx, 'sine', f * 1.98, t, stop).connect(gainNode(ctx, 0.28)).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.1, 1450);
  },

  dholak(ctx, dst, f, t, dur, v) {
    // Folk twin-headed mango-wood drum: bright crisp slap + bouncy belly pitch
    const len = clamp(dur * 0.6 + 0.34, 0.34, 0.95);
    const stop = t + len + 0.04;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.52, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const o = makeOsc(ctx, 'sine', f, t, stop);
    o.frequency.setValueAtTime(f * 1.38, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(48, f), t + 0.05);
    o.connect(gainNode(ctx, 0.68)).connect(g);
    makeOsc(ctx, 'sine', f * 1.58, t, t + len * 0.55).connect(gainNode(ctx, 0.26)).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.13, 2100);
  },

  dhol(ctx, dst, f, t, dur, v) {
    // Booming folk/Bhangra Dhol: heavy bass dagga head + modal tilli stick snap
    const len = clamp(dur * 0.7 + 0.45, 0.45, 1.3);
    const stop = t + len + 0.05;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.6, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const o = makeOsc(ctx, 'sine', f * 0.65, t, stop);
    o.frequency.setValueAtTime(f * 1.25, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(35, f * 0.65), t + 0.09);
    o.connect(gainNode(ctx, 0.8)).connect(g);
    makeOsc(ctx, 'sine', f * 1.58, t, t + 0.2).connect(gainNode(ctx, 0.28)).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.15, 2250);
  },

  damru(ctx, dst, f, t, _dur, v) {
    // Hourglass Shiva Damru: authentic rapid twin-pellet double strike with modal goatskin overtones
    [0, 0.068].forEach((off, idx) => {
      const ts = t + off;
      const len = idx === 0 ? 0.24 : 0.34;
      const stop = ts + len + 0.04;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, ts);
      g.gain.linearRampToValueAtTime(v * (idx === 0 ? 0.48 : 0.56), ts + 0.003);
      g.gain.exponentialRampToValueAtTime(0.00015, ts + len);
      g.gain.linearRampToValueAtTime(0, ts + len + 0.03);

      const base = idx === 0 ? f * 1.06 : f;
      const o = makeOsc(ctx, 'sine', base, ts, stop);
      o.frequency.setValueAtTime(base * 1.48, ts);
      o.frequency.exponentialRampToValueAtTime(Math.max(55, base * 0.92), ts + 0.085);
      o.connect(gainNode(ctx, 0.72)).connect(g);
      makeOsc(ctx, 'sine', base * 1.59, ts, ts + 0.16).connect(gainNode(ctx, 0.26)).connect(g);
      g.connect(dst);
      pluckClick(ctx, dst, ts, v * 0.11, 2500);
    });
  },

  nagara(ctx, dst, f, t, dur, v) {
    // Temple Kettle Drum (Nagara / Nakkara): deep iron/copper kettle boom + mallet impact
    const len = clamp(dur * 0.75 + 0.55, 0.55, 1.5);
    const stop = t + len + 0.05;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.58, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);

    const o = makeOsc(ctx, 'sine', f * 0.75, t, stop);
    o.frequency.setValueAtTime(f * 1.15, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(36, f * 0.75), t + 0.11);
    o.connect(gainNode(ctx, 0.78)).connect(g);
    makeOsc(ctx, 'sine', f * 1.52, t, stop).connect(gainNode(ctx, 0.25)).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.12, 1300);
  },

  duff(ctx, dst, f, t, dur, v) {
    // Frame Drum (Duff / Dafli / Bodhran): warm open skin + metallic jingle ring
    const len = clamp(dur * 0.65 + 0.36, 0.36, 1.0);
    const stop = t + len + 0.04;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.5, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const o = makeOsc(ctx, 'sine', f, t, stop);
    o.frequency.setValueAtTime(f * 1.22, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(45, f * 0.88), t + 0.07);
    o.connect(gainNode(ctx, 0.72)).connect(g);
    g.connect(dst);
    // Brass jingle shimmer
    const jn = noiseSrc(ctx, t, 0.18, false);
    const jhp = biq(ctx, 'bandpass', 6400, 2.2);
    const jg = ctx.createGain();
    jg.gain.setValueAtTime(0.0001, t);
    jg.gain.linearRampToValueAtTime(v * 0.07, t + 0.004);
    jg.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    jn.connect(jhp);
    jhp.connect(jg);
    jg.connect(dst);
  },

  ghatam(ctx, dst, f, t, dur, v) {
    // Clay Pot Idiophone (Ghatam / Matki): Helmholtz hollow ceramic knock + belly drop
    const len = clamp(dur * 0.55 + 0.28, 0.28, 0.85);
    const stop = t + len + 0.04;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.52, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const o = makeOsc(ctx, 'sine', f, t, stop);
    o.frequency.setValueAtTime(f * 1.12, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(55, f * 0.82), t + 0.09);
    o.connect(gainNode(ctx, 0.78)).connect(g);
    if (f * 2.4 < 7000) makeOsc(ctx, 'sine', f * 2.4, t, t + 0.09).connect(gainNode(ctx, 0.22)).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.1, 2500);
  },

  kanjira(ctx, dst, f, t, dur, v) {
    // Carnatic Lizard-Skin Frame Drum with single brass zill pair
    PATCHES.duff(ctx, dst, f * 1.12, t, dur * 0.85, v * 0.95);
  },

  manjira(ctx, dst, f, t, dur, v) {
    // Paired Bronze Manjira / Jhanjh / Finger Cymbals: bright pitched bell-metal partials
    const pitch = clamp(f * 2.0, 520, 4800);
    const len = clamp(dur * 1.1 + 0.85, 0.9, 2.2);
    const stop = t + len + 0.06;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.34, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);

    [1, 2.756, 4.18, 5.4].forEach((ratio, idx) => {
      const pf = pitch * ratio;
      if (pf < 11500) {
        makeOsc(ctx, 'sine', pf, t, stop, idx % 2 === 0 ? 1.5 : -1.5)
          .connect(gainNode(ctx, 0.46 / (idx + 1)))
          .connect(g);
      }
    });
    g.connect(dst);
  },

  khartal(ctx, dst, f, t, _dur, v) {
    // Wooden Folk Clappers + Brass Jingles (Khartal / Chimta)
    const len = 0.24;
    const stop = t + len + 0.03;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.44, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.02);

    makeOsc(ctx, 'triangle', clamp(f * 2.2, 420, 2600), t, t + 0.06).connect(gainNode(ctx, 0.55)).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.16, 4200);
    pluckClick(ctx, dst, t + 0.032, v * 0.1, 5100);
  },

  djembe(ctx, dst, f, t, dur, v) {
    // West African Goblet Hand Drum (Djembe / Talking Drum)
    const len = clamp(dur * 0.65 + 0.4, 0.4, 1.1);
    const stop = t + len + 0.04;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.56, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const o = makeOsc(ctx, 'sine', f, t, stop);
    o.frequency.setValueAtTime(f * 1.42, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(44, f), t + 0.055);
    o.connect(gainNode(ctx, 0.72)).connect(g);
    makeOsc(ctx, 'triangle', f * 1.88, t, t + 0.16).connect(gainNode(ctx, 0.25)).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.13, 2150);
  },

  darbuka(ctx, dst, f, t, dur, v) {
    // Middle Eastern / Mediterranean Goblet Drum (Darbuka / Doumbek)
    const len = clamp(dur * 0.55 + 0.3, 0.3, 0.88);
    const stop = t + len + 0.04;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.52, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const o = makeOsc(ctx, 'sine', f * 1.05, t, stop);
    o.frequency.setValueAtTime(f * 1.5, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(55, f * 1.05), t + 0.042);
    o.connect(gainNode(ctx, 0.68)).connect(g);
    makeOsc(ctx, 'sine', f * 2.45, t, t + 0.12).connect(gainNode(ctx, 0.26)).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.14, 3100);
  },

  conga(ctx, dst, f, t, dur, v) {
    // Warm Afro-Cuban Conga / Bongo resonant open slap
    const len = clamp(dur * 0.6 + 0.35, 0.35, 1.0);
    const stop = t + len + 0.04;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.54, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const o = makeOsc(ctx, 'sine', f, t, stop);
    o.frequency.setValueAtTime(f * 1.18, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(55, f * 0.96), t + 0.045);
    o.connect(gainNode(ctx, 0.78)).connect(g);
    makeOsc(ctx, 'triangle', f * 1.72, t, t + 0.1).connect(gainNode(ctx, 0.18)).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.09, 1700);
  },

  gamelan(ctx, dst, f, t, dur, v) {
    // Balinese/Javanese Paired Ombak Bronze Metallophone (Bonang / Saron / Gender)
    const len = clamp(dur * 1.3 + 1.2, 1.3, 3.0);
    const stop = t + len + 0.06;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.42, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);

    // Classic paired Pengumbang/Pengisep beating (~5.5 Hz shimmer)
    makeOsc(ctx, 'sine', f, t, stop, -8.5).connect(gainNode(ctx, 0.48)).connect(g);
    makeOsc(ctx, 'sine', f, t, stop, 8.5).connect(gainNode(ctx, 0.48)).connect(g);
    if (f * 2.75 < 9500) makeOsc(ctx, 'sine', f * 2.75, t, t + len * 0.45).connect(gainNode(ctx, 0.18)).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.075, 2900);
  },

  timpani(ctx, dst, f, t, dur, v) {
    // Orchestral Calfskin Kettle Drum (Timpani): deep pitched fundamental + felt mallet thud
    const pitch = clamp(f * 0.5, 45, 360);
    const len = clamp(dur * 0.9 + 0.95, 1.0, 2.6);
    const stop = t + len + 0.06;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.62, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);

    const o = makeOsc(ctx, 'sine', pitch, t, stop);
    o.frequency.setValueAtTime(pitch * 1.12, t);
    o.frequency.exponentialRampToValueAtTime(pitch, t + 0.065);
    o.connect(gainNode(ctx, 0.78)).connect(g);
    makeOsc(ctx, 'sine', pitch * 1.5, t, stop).connect(gainNode(ctx, 0.26)).connect(g);
    makeOsc(ctx, 'sine', pitch * 2.0, t, t + len * 0.6).connect(gainNode(ctx, 0.14)).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.08, 680);
  },

  taiko(ctx, dst, f, t, dur, v) {
    // Massive Japanese Odaiko Wood-Barrel Drum
    PATCHES.dhol(ctx, dst, clamp(f * 0.68, 40, 320), t, Math.max(dur, 0.65), v * 1.05);
  },

  // === Global Tuned Idiophones, Keyboards, Winds & Electrophones ===
  xylophone(ctx, dst, f, t, _dur, v) {
    // Crisp Hard-Mallet Rosewood Xylophone: snappy bright transient + short resonant knock
    const len = 0.28;
    const stop = t + len + 0.04;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.48, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.02);

    makeOsc(ctx, 'sine', f, t, stop).connect(gainNode(ctx, 0.72)).connect(g);
    if (f * 3 < 11000) makeOsc(ctx, 'sine', f * 3.0, t, t + 0.09).connect(gainNode(ctx, 0.26)).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.12, clamp(f * 3.8, 1600, 5200));
  },

  glockenspiel(ctx, dst, f, t, dur, v) {
    // High Steel-Bar Glockenspiel / Bells: sparkling clear partials
    const pitch = clamp(f * 2, 220, 4800);
    const len = clamp(dur * 1.1 + 0.85, 0.9, 2.2);
    const stop = t + len + 0.06;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.34, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);

    makeOsc(ctx, 'sine', pitch, t, stop).connect(gainNode(ctx, 0.72)).connect(g);
    if (pitch * 2.76 < 12500) makeOsc(ctx, 'sine', pitch * 2.76, t, t + len * 0.35).connect(gainNode(ctx, 0.2)).connect(g);
    g.connect(dst);
  },

  celesta(ctx, dst, f, t, dur, v) {
    // Warm Felt-Hammer Celesta Steel Plate: gentle dreamy chime
    PATCHES.bell(ctx, dst, f, t, dur, v * 0.95);
  },

  glassharmonica(ctx, dst, f, t, dur, v) {
    // Spun-Crystal Glass Harmonica: pure smooth swell + ethereal third harmonic
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.45), 0.11, 0.15, 0.82, 0.55, v * 0.36);
    makeOsc(ctx, 'sine', f, t, stop, -1.5).connect(gainNode(ctx, 0.64)).connect(g);
    makeOsc(ctx, 'sine', f, t, stop, 1.5).connect(gainNode(ctx, 0.3)).connect(g);
    if (f * 3 < 9500) makeOsc(ctx, 'sine', f * 3, t, stop).connect(gainNode(ctx, 0.06)).connect(g);
    g.connect(dst);
  },

  tubularbells(ctx, dst, f, t, dur, v) {
    // Orchestral Tubular Chimes: rich inharmonic bronze bell cluster
    PATCHES.ghanta(ctx, dst, f, t, Math.max(dur, 1.0), v * 0.96);
  },

  theremin(ctx, dst, f, t, dur, v, o = {}) {
    // Pure Singing Continuous Wave Theremin with expressive portamento & vibrato
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.3), 0.085, 0.1, 0.88, 0.28, v * 0.38);
    const o1 = makeOsc(ctx, 'sine', f, t, stop);
    slideTo(o1, f, o.from || f * 0.94, t, 0.11);
    const o2 = makeOsc(ctx, 'triangle', f, t, stop);
    slideTo(o2, f, o.from || f * 0.94, t, 0.11);
    vibrato(ctx, [o1, o2], t, stop, 5.8, 18, 0.16);
    o1.connect(gainNode(ctx, 0.78)).connect(g);
    o2.connect(gainNode(ctx, 0.14)).connect(g);
    g.connect(dst);
  },

  keytar(ctx, dst, f, t, dur, v, o = {}) {
    // Punchy 80s Stage Keytar Lead: bright dual-saw + octave sparkle
    const wave = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.008, 0.1, 0.78, 0.16, v * 0.36);
    const lp = biq(ctx, 'lowpass', clamp(f * 7 + 1200, 1800, 7200), 0.85);
    [-6, 6].forEach((d) => {
      const osc = makeOsc(ctx, wave, f, t, stop, d);
      slideTo(osc, f, o.from, t, 0.04);
      osc.connect(gainNode(ctx, 0.44)).connect(lp);
    });
    makeOsc(ctx, 'square', f * 0.5, t, stop).connect(gainNode(ctx, 0.14)).connect(lp);
    lp.connect(g);
    g.connect(dst);
  },

  clavinet(ctx, dst, f, t, dur, v) {
    // Funky Hohner D6 Clavinet: bright rubber-hammer string bark + snappy mute
    const len = clamp(dur * 0.85 + 0.25, 0.22, 0.95);
    const stop = t + len + 0.04;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.44, t + 0.003);
    g.gain.exponentialRampToValueAtTime(v * 0.2, t + 0.09);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const wave = getWarmWave(ctx, 'pulse25', f);
    const bp = biq(ctx, 'peaking', 1650, 1.4);
    bp.gain.value = 3.2;
    const lp = biq(ctx, 'lowpass', 4800, 0.7);
    makeOsc(ctx, wave, f, t, stop).connect(bp);
    bp.connect(lp);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.11, 2400);
  },

  mellotron(ctx, dst, f, t, dur, v) {
    // Vintage Magnetic-Tape Mellotron Strings/Choir: warm slightly warbled tape flutter
    const wave = getWarmWave(ctx, 'bow', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.35), 0.12, 0.14, 0.85, 0.34, v * 0.34);
    const lp = biq(ctx, 'lowpass', 2450, 0.55);
    [-6, 6].forEach((d) => {
      const osc = makeOsc(ctx, wave, f, t, stop, d);
      vibrato(ctx, [osc], t, stop, 3.2, 7, 0.05);
      osc.connect(gainNode(ctx, 0.44)).connect(lp);
    });
    lp.connect(g);
    g.connect(dst);
  },

  harmonica(ctx, dst, f, t, dur, v, o = {}) {
    // Bluesy Diatonic Harmonica: bright brassy free-reed bend + expressive vibrato
    const wave = getWarmWave(ctx, 'reed', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.024, 0.08, 0.86, 0.14, v * 0.34);
    const mix = ctx.createGain();
    const osc = makeOsc(ctx, wave, f, t, stop);
    slideTo(osc, f, o.from || f * 0.94, t, 0.06);
    osc.connect(gainNode(ctx, 0.78)).connect(mix);
    const lp = biq(ctx, 'lowpass', 3800, 0.7);
    formantBank(ctx, mix, lp, [
      [1150, 2.2, 0.45],
      [2300, 2.4, 0.3],
    ]);
    vibrato(ctx, [osc], t, stop, 5.4, 14, 0.14);
    lp.connect(g);
    g.connect(dst);
  },

  melodica(ctx, dst, f, t, dur, v) {
    // Airy Blow-Organ Keyboard Harmonica (Melodica)
    PATCHES.harmonium(ctx, dst, f, t, dur, v * 0.92);
  },

  duduk(ctx, dst, f, t, dur, v, o = {}) {
    // Deep Soulful Armenian Apricot-Wood Double Reed (Duduk / Balaban / Mey)
    const wave = getWarmWave(ctx, 'hollow', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.38), 0.075, 0.12, 0.86, 0.24, v * 0.42);
    const mix = ctx.createGain();
    const osc = makeOsc(ctx, wave, f, t, stop);
    slideTo(osc, f, o.from || f * 0.93, t, 0.09);
    osc.connect(gainNode(ctx, 0.82)).connect(mix);
    const lp = biq(ctx, 'lowpass', 2100, 0.65);
    formantBank(ctx, mix, lp, [
      [580, 2.4, 0.52],
      [1240, 2.6, 0.34],
    ]);
    vibrato(ctx, [osc], t, stop, 4.9, 13, 0.22);
    lp.connect(g);
    g.connect(dst);
  },

  sheng(ctx, dst, f, t, dur, v) {
    // Chinese Bamboo Mouth Organ / Khaen / Sho: luminous free-reed shimmer with faint fifth halo
    const wave = getWarmWave(ctx, 'organ', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.35), 0.048, 0.1, 0.88, 0.24, v * 0.34);
    const lp = biq(ctx, 'lowpass', 3400, 0.55);
    makeOsc(ctx, wave, f, t, stop, -2.5).connect(gainNode(ctx, 0.58)).connect(lp);
    makeOsc(ctx, wave, f, t, stop, 2.5).connect(gainNode(ctx, 0.34)).connect(lp);
    if (f * 1.498 < 7500) makeOsc(ctx, 'sine', f * 1.498, t, stop).connect(gainNode(ctx, 0.16)).connect(lp);
    lp.connect(g);
    g.connect(dst);
  },

  tuba(ctx, dst, f, t, dur, v) {
    // Deep Conical-Bore Brass Tuba / Sousaphone / Euphonium
    const pitch = clamp(f * 0.5, 32, 340);
    const wave = getWarmWave(ctx, 'brass', pitch);
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.28), 0.055, 0.12, 0.85, 0.18, v * 0.48);
    const lp = biq(ctx, 'lowpass', 950, 0.72);
    lp.frequency.linearRampToValueAtTime(1450, t + 0.09);
    makeOsc(ctx, wave, pitch, t, stop).connect(gainNode(ctx, 0.72)).connect(lp);
    makeOsc(ctx, 'sine', pitch, t, stop).connect(gainNode(ctx, 0.32)).connect(g);
    lp.connect(g);
    g.connect(dst);
  },

  trombone(ctx, dst, f, t, dur, v, o = {}) {
    // Bold Cylindrical Slide Trombone with brassy swell
    const wave = getWarmWave(ctx, 'brass', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.042, 0.12, 0.84, 0.16, v * 0.38);
    const lp = biq(ctx, 'lowpass', 1900, 0.78);
    lp.frequency.linearRampToValueAtTime(2800, t + 0.08);
    const osc = makeOsc(ctx, wave, f, t, stop);
    slideTo(osc, f, o.from || f * 0.94, t, 0.055);
    osc.connect(gainNode(ctx, 0.65)).connect(lp);
    makeOsc(ctx, wave, f, t, stop, 3.5).connect(gainNode(ctx, 0.28)).connect(lp);
    lp.connect(g);
    g.connect(dst);
  },

  bassoon(ctx, dst, f, t, dur, v) {
    // Woody Double-Reed Bassoon / Contrabassoon: dry hollow lower reedy resonance
    const wave = getWarmWave(ctx, 'reed', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.036, 0.1, 0.82, 0.14, v * 0.38);
    const mix = ctx.createGain();
    makeOsc(ctx, wave, f, t, stop).connect(gainNode(ctx, 0.78)).connect(mix);
    const lp = biq(ctx, 'lowpass', 1800, 0.68);
    formantBank(ctx, mix, lp, [
      [440, 2.3, 0.56],
      [1120, 2.5, 0.32],
    ]);
    lp.connect(g);
    g.connect(dst);
  },

  piccolo(ctx, dst, f, t, dur, v, o = {}) {
    // Bright Sparkling Concert Piccolo: airy upper register crystal flute
    const pitch = clamp(f * 2, 260, 5200);
    PATCHES.flute(ctx, dst, pitch, t, dur, v * 0.82, o);
  },

  ocarina(ctx, dst, f, t, dur, v, o = {}) {
    // Warm Ceramic Vessel Flute (Ocarina / Xun): round pure sine + soft breath puff
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.032, 0.08, 0.84, 0.14, v * 0.4);
    const o1 = makeOsc(ctx, 'sine', f, t, stop);
    slideTo(o1, f, o.from, t, 0.045);
    o1.connect(gainNode(ctx, 0.82)).connect(g);
    makeOsc(ctx, 'triangle', f, t, stop).connect(gainNode(ctx, 0.12)).connect(g);
    vibrato(ctx, [o1], t, stop, 4.8, 7, 0.18);
    g.connect(dst);

    const br = noiseSrc(ctx, t, Math.min(dur, 0.25), true);
    const bp = biq(ctx, 'bandpass', clamp(f * 1.4, 700, 2600), 1.8);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.linearRampToValueAtTime(v * 0.03, t + 0.015);
    bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    br.connect(bp);
    bp.connect(bg);
    bg.connect(dst);
  },

  berimbau(ctx, dst, f, t, dur, v) {
    // Brazilian Gourd-Resonated Musical Bow: twangy wire + sweeping wah gourd formant
    PATCHES.morsing(ctx, dst, f, t, dur, v * 1.05);
  },

  toypiano(ctx, dst, f, t, dur, v) {
    // Nostalgic Metal-Rod Toy Piano (Schoenhut): bright percussive steel tine ping
    const len = clamp(dur * 0.8 + 0.55, 0.5, 1.3);
    const stop = t + len + 0.04;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.42, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    makeOsc(ctx, 'sine', f, t, stop).connect(gainNode(ctx, 0.68)).connect(g);
    if (f * 2.95 < 10000) makeOsc(ctx, 'sine', f * 2.95, t, t + len * 0.42).connect(gainNode(ctx, 0.22)).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.1, 3200);
  },

  surbahar(ctx, dst, f, t, dur, v, o = {}) {
    // Deep Bass Sitar (Surbahar): rich deep jawari bridge buzz + long meditative meend glide
    PATCHES.sitar(ctx, dst, f * 0.5, t, Math.max(dur, 0.9), v * 1.05, o);
  },

  ravanahatha(ctx, dst, f, t, dur, v, o = {}) {
    // Rajasthani Coconut-Shell Bowed Fiddle: earthy resonant woody folk bow
    const wave = getWarmWave(ctx, 'bow', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.055, 0.1, 0.8, 0.18, v * 0.36);
    const mix = ctx.createGain();
    const osc = makeOsc(ctx, wave, f, t, stop);
    slideTo(osc, f, o.from || f * 0.94, t, 0.08);
    osc.connect(gainNode(ctx, 0.72)).connect(mix);
    const lp = biq(ctx, 'lowpass', 3000, 0.7);
    formantBank(ctx, mix, lp, [
      [520, 2.4, 0.52],
      [1580, 2.6, 0.36],
    ]);
    vibrato(ctx, [osc], t, stop, 5.5, 13, 0.16);
    lp.connect(g);
    g.connect(dst);
  },

  bulbul(ctx, dst, f, t, dur, v) {
    // Indian Banjo / Bulbul Tarang / Benjo: bright steel double-strung zither twang
    PATCHES.mandolin(ctx, dst, f, t, dur, v * 0.98);
  },

  bassguitar(ctx, dst, f, t, dur, v) {
    // Electric Fingerstyle / Picked Bass Guitar
    const pitch = clamp(f * 0.5, 28, 360);
    const wave = getWarmWave(ctx, 'steel', pitch);
    const len = clamp(dur * 0.95 + 0.35, 0.35, 1.4);
    const stop = t + len + 0.04;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.56, t + 0.005);
    g.gain.exponentialRampToValueAtTime(v * 0.28, t + 0.14);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const lp = biq(ctx, 'lowpass', 1450, 0.7);
    lp.frequency.exponentialRampToValueAtTime(420, t + Math.min(len, 0.35));
    makeOsc(ctx, wave, pitch, t, stop).connect(gainNode(ctx, 0.75)).connect(lp);
    makeOsc(ctx, 'sine', pitch, t, stop).connect(gainNode(ctx, 0.3)).connect(g);
    lp.connect(g);
    g.connect(dst);
  },

  pedalsteel(ctx, dst, f, t, dur, v, o = {}) {
    // Gliding Pedal Steel / Mohan Veena Slide Guitar
    const wave = getWarmWave(ctx, 'steel', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.45), 0.065, 0.12, 0.84, 0.32, v * 0.36);
    const lp = biq(ctx, 'lowpass', 3600, 0.65);
    const o1 = makeOsc(ctx, wave, f, t, stop, -3.5);
    const o2 = makeOsc(ctx, wave, f, t, stop, 3.5);
    slideTo(o1, f, o.from || f * 0.91, t, 0.12);
    slideTo(o2, f, o.from || f * 0.91, t, 0.12);
    vibrato(ctx, [o1, o2], t, stop, 5.2, 10, 0.18);
    o1.connect(gainNode(ctx, 0.46)).connect(lp);
    o2.connect(gainNode(ctx, 0.46)).connect(lp);
    lp.connect(g);
    g.connect(dst);
  },

  cimbalom(ctx, dst, f, t, dur, v) {
    // Hammered Dulcimer / Cimbalom / Yangqin: shimmering steel mallet bounce
    PATCHES.santoor(ctx, dst, f, t, dur, v * 1.02);
  },

  qanun(ctx, dst, f, t, dur, v) {
    // Arabic/Turkish Plucked Trapezoidal Zither (Qanun)
    PATCHES.swarmandal(ctx, dst, f, t, dur, v * 0.98);
  },

  balalaika(ctx, dst, f, t, dur, v) {
    // Crisp Triangular Plucked Folk Lute (Balalaika / Domra)
    PATCHES.mandolin(ctx, dst, f, t, dur * 0.9, v * 0.95);
  },

  saz(ctx, dst, f, t, dur, v, o = {}) {
    // Turkish Long-Necked Bağlama / Saz / Dombra: bright metallic wire + slide
    PATCHES.oud(ctx, dst, f, t, dur, v * 0.98, o);
  },

  charango(ctx, dst, f, t, dur, v) {
    // Shimmering Andean Double-Course Charango / Cuatro
    PATCHES.ukulele(ctx, dst, f, t, dur, v * 0.96);
  },

  recorder(ctx, dst, f, t, dur, v, o = {}) {
    // Sweet Wooden Baroque Recorder / Tin Whistle
    PATCHES.flute(ctx, dst, f, t, dur, v * 0.94, o);
  },

  kazoo(ctx, dst, f, t, dur, v) {
    // Buzzing Membrane Mirliton (Kazoo)
    const wave = getWarmWave(ctx, 'reed', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.015, 0.06, 0.85, 0.08, v * 0.3);
    const bp = biq(ctx, 'bandpass', 1450, 2.4);
    makeOsc(ctx, wave, f, t, stop).connect(bp);
    bp.connect(g);
    g.connect(dst);
  },

  fmkeys(ctx, dst, f, t, dur, v) {
    // Classic DX7 FM Glass Electric Piano: crystalline bell-like FM ratios + silky electric piano bloom
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.18), 0.008, 0.9, 0.32, 0.36, v * 0.34);
    const car = makeOsc(ctx, 'sine', f, t, stop);
    const mod = makeOsc(ctx, 'sine', f * 1, t, stop);
    const modG = ctx.createGain();
    modG.gain.setValueAtTime(f * (1.2 + v * 1.1), t);
    modG.gain.exponentialRampToValueAtTime(f * 0.14, t + 0.45);
    mod.connect(modG).connect(car.frequency);

    const tine = makeOsc(ctx, 'sine', f * 14, t, t + 0.16);
    const tineG = ctx.createGain();
    tineG.gain.setValueAtTime(0.0001, t);
    tineG.gain.linearRampToValueAtTime(v * 0.055, t + 0.004);
    tineG.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    tineG.gain.linearRampToValueAtTime(0, t + 0.14);

    const chorus = makeOsc(ctx, 'sine', f, t, stop, 3.6);
    const lp = biq(ctx, 'lowpass', clamp(f * 6.5 + 1600, 1800, 7600), 0.5);
    car.connect(gainNode(ctx, 0.58)).connect(lp);
    chorus.connect(gainNode(ctx, 0.34)).connect(lp);
    tine.connect(tineG).connect(lp);
    lp.connect(g);
    g.connect(dst);
  },

  feltpiano(ctx, dst, f, t, dur, v) {
    // Warm Intimate Felt Lo-Fi Upright Piano: muffled hammer wool + tender wooden resonance
    const safeF = clamp(f, 32, 3200);
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.2), 0.018, 0.85, 0.26, 0.34, v * 0.42);
    const lp = biq(ctx, 'lowpass', clamp(safeF * 2.8 + 420, 420, 2200), 0.52);
    const wave = getWarmWave(ctx, 'piano', safeF);
    makeOsc(ctx, wave, safeF, t, stop, -1.4).connect(gainNode(ctx, 0.42)).connect(lp);
    makeOsc(ctx, 'triangle', safeF, t, stop, 1.4).connect(gainNode(ctx, 0.36)).connect(lp);
    const thump = noiseSrc(ctx, t, 0.032, true);
    const tlp = biq(ctx, 'lowpass', 380, 0.7);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.0001, t);
    tg.gain.linearRampToValueAtTime(v * 0.05, t + 0.006);
    tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.025);
    thump.connect(tlp).connect(tg).connect(g);
    lp.connect(g);
    g.connect(dst);
  },

  fmbass(ctx, dst, f, t, dur, v) {
    // Solid Punchy FM House / Pop Bass
    const pitch = clamp(f, 28, 320);
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.16), 0.006, 0.22, 0.45, 0.09, v * 0.56);
    const car = makeOsc(ctx, 'sine', pitch, t, stop);
    const mod = makeOsc(ctx, 'sine', pitch * 2, t, stop);
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(pitch * 2.4, t);
    mg.gain.exponentialRampToValueAtTime(pitch * 0.35, t + 0.16);
    mod.connect(mg).connect(car.frequency);
    const lp = biq(ctx, 'lowpass', clamp(pitch * 5.2, 280, 1400), 0.8);
    car.connect(lp).connect(g);
    g.connect(dst);
  },

  slapbass(ctx, dst, f, t, dur, v) {
    // Funk Slap & Thumb Electric Bass: tight percussive snap + scooped low-mid pluck
    const pitch = clamp(f * 0.5, 30, 380);
    const len = clamp(dur * 0.9 + 0.22, 0.22, 1.1);
    const stop = t + len + 0.05;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.58, t + 0.004);
    g.gain.exponentialRampToValueAtTime(v * 0.24, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);
    const wave = getWarmWave(ctx, 'steel', pitch);
    const lp = biq(ctx, 'lowpass', 2600, 1.35);
    lp.frequency.setValueAtTime(clamp(pitch * 9, 800, 3400), t);
    lp.frequency.exponentialRampToValueAtTime(clamp(pitch * 2.4, 240, 820), t + 0.16);
    makeOsc(ctx, wave, pitch, t, stop).connect(gainNode(ctx, 0.72)).connect(lp);
    makeOsc(ctx, 'sine', pitch, t, stop).connect(gainNode(ctx, 0.38)).connect(g);
    lp.connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.14, 2400);
  },

  moogbass(ctx, dst, f, t, dur, v, o = {}) {
    // Fat Analog Ladder Synth Bass (Moog style)
    const pitch = clamp(f, 28, 340);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.009, 0.18, 0.74, 0.12, v * 0.48);
    const saw = getWarmWave(ctx, 'warmSaw', pitch);
    const lp = biq(ctx, 'lowpass', 920, 1.65);
    lp.frequency.setValueAtTime(clamp(pitch * 6.4, 380, 1800), t);
    lp.frequency.exponentialRampToValueAtTime(clamp(pitch * 2.2, 160, 620), t + 0.22);
    const o1 = makeOsc(ctx, saw, pitch, t, stop, -4);
    const o2 = makeOsc(ctx, saw, pitch, t, stop, 4);
    const sub = makeOsc(ctx, 'sine', pitch, t, stop);
    slideTo(o1, pitch, o.from, t, 0.06);
    slideTo(o2, pitch, o.from, t, 0.06);
    slideTo(sub, pitch, o.from, t, 0.06);
    o1.connect(gainNode(ctx, 0.36)).connect(lp);
    o2.connect(gainNode(ctx, 0.36)).connect(lp);
    sub.connect(gainNode(ctx, 0.45)).connect(g);
    lp.connect(g);
    g.connect(dst);
  },

  logdrum(ctx, dst, f, t, dur, v) {
    // Amapiano Hollow Log Drum: iconic woody pitch-envelope thump + warm sine resonance
    const pitch = clamp(f, 45, 420);
    const len = clamp(dur * 0.85 + 0.26, 0.24, 0.95);
    const stop = t + len + 0.05;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.68, t + 0.006);
    g.gain.exponentialRampToValueAtTime(v * 0.24, t + 0.11);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(pitch * 2.45, t);
    o1.frequency.exponentialRampToValueAtTime(pitch, t + 0.038);
    o1.start(t);
    o1.stop(stop);

    const o2 = makeOsc(ctx, 'triangle', pitch * 1.5, t, t + len * 0.45 + 0.06);
    const lp = biq(ctx, 'lowpass', clamp(pitch * 3.6, 260, 1100), 0.9);
    o1.connect(gainNode(ctx, 0.78)).connect(g);
    o2.connect(gainNode(ctx, 0.26)).connect(lp).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.085, 620);
  },

  brasshit(ctx, dst, f, t, dur, v) {
    // Punchy Pop / Funk Studio Horn Section Stabs
    const wave = getWarmWave(ctx, 'brass', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.022, 0.14, 0.76, 0.16, v * 0.34);
    const lp = biq(ctx, 'lowpass', 3600, 0.7);
    lp.frequency.setValueAtTime(820, t);
    lp.frequency.exponentialRampToValueAtTime(clamp(f * 6.5, 1600, 4200), t + 0.04);
    [-6, 0, 6].forEach((d) => {
      makeOsc(ctx, wave, f, t, stop, d).connect(gainNode(ctx, 0.3)).connect(lp);
    });
    lp.connect(g);
    g.connect(dst);
  },

  plucksaw(ctx, dst, f, t, dur, v) {
    // Tropical House / Modern Dancehall Pop Marimba-Saw Pluck
    const wave = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.16), 0.007, 0.2, 0.18, 0.15, v * 0.36);
    const lp = biq(ctx, 'lowpass', 2600, 0.9);
    lp.frequency.setValueAtTime(clamp(f * 6.8 + 850, 1200, 5200), t);
    lp.frequency.exponentialRampToValueAtTime(Math.max(f * 1.4, 340), t + 0.22);
    [-5, 5].forEach((d) => {
      makeOsc(ctx, wave, f, t, stop, d).connect(gainNode(ctx, 0.34)).connect(lp);
    });
    makeOsc(ctx, 'sine', f * 2, t, t + 0.16).connect(gainNode(ctx, 0.14)).connect(lp);
    lp.connect(g);
    g.connect(dst);
  },

  steelpan(ctx, dst, f, t, dur, v) {
    // Sunlit Caribbean Steelpan (Tropical Steel Drum): bright harmonic bell dome + soft rubber mallet
    const len = clamp(dur * 0.95 + 0.55, 0.55, 1.7);
    const stop = t + len + 0.05;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.44, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    makeOsc(ctx, 'sine', f, t, stop).connect(gainNode(ctx, 0.64)).connect(g);
    if (f * 2 < 8500) makeOsc(ctx, 'sine', f * 2, t, stop, 2.5).connect(gainNode(ctx, 0.36)).connect(g);
    if (f * 3 < 9500) makeOsc(ctx, 'sine', f * 3, t, t + len * 0.55).connect(gainNode(ctx, 0.14)).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.055, 1400);
  },

  voxchop(ctx, dst, f, t, dur, v, o = {}) {
    // Modern EDM / Punjabi Pop Pitched Vocal Chop Hook: snappy formant vowel + octave glide
    const saw = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.016, 0.12, 0.8, 0.16, v * 0.36);
    const mix = ctx.createGain();
    const o1 = makeOsc(ctx, saw, f, t, stop, -4);
    const o2 = makeOsc(ctx, saw, f, t, stop, 4);
    slideTo(o1, f, o.from ?? f * 0.92, t, 0.045);
    slideTo(o2, f, o.from ?? f * 0.92, t, 0.045);
    o1.connect(gainNode(ctx, 0.45)).connect(mix);
    o2.connect(gainNode(ctx, 0.45)).connect(mix);
    vibrato(ctx, [o1, o2], t, stop, 5.4, 8, 0.14);
    const lp = biq(ctx, 'lowpass', 3600, 0.6);
    formantBank(ctx, mix, lp, [
      [620, 2.6, 0.48],
      [1350, 2.8, 0.42],
      [2550, 2.4, 0.22],
    ]);
    lp.connect(g);
    g.connect(dst);
  },

  whistlelead(ctx, dst, f, t, dur, v, o = {}) {
    // West-Coast G-Funk & Modern Urban Pop Glide Whistle Lead
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.025, 0.08, 0.88, 0.18, v * 0.32);
    const o1 = makeOsc(ctx, 'sine', f, t, stop);
    const o2 = makeOsc(ctx, 'triangle', f, t, stop, 2);
    slideTo(o1, f, o.from ?? f * 0.88, t, 0.09);
    slideTo(o2, f, o.from ?? f * 0.88, t, 0.09);
    vibrato(ctx, [o1, o2], t, stop, 5.6, 12, 0.18);
    const lp = biq(ctx, 'lowpass', 4200, 0.55);
    o1.connect(gainNode(ctx, 0.72)).connect(lp);
    o2.connect(gainNode(ctx, 0.24)).connect(lp);
    lp.connect(g);
    g.connect(dst);
  },

  distguitar(ctx, dst, f, t, dur, v, o = {}) {
    // Overdriven Rock / Pop Tube-Amp Electric Guitar: warm asymmetrical drive + cab rolloff
    const wave = getWarmWave(ctx, 'warmSaw', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.01, 0.18, 0.78, 0.2, v * 0.34);
    const preLP = biq(ctx, 'lowpass', 2400, 0.7);
    const midBoost = biq(ctx, 'peaking', 1350, 1.2);
    midBoost.gain.value = 5.0;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(257);
    for (let i = 0; i < 257; i++) {
      const x = (i * 2) / 256 - 1;
      curve[i] = Math.tanh(x * 3.2);
    }
    shaper.curve = curve;
    const cabLP = biq(ctx, 'lowpass', 3200, 0.7);

    const o1 = makeOsc(ctx, wave, f, t, stop, -2.5);
    const o2 = makeOsc(ctx, wave, f, t, stop, 2.5);
    slideTo(o1, f, o.from, t, 0.055);
    slideTo(o2, f, o.from, t, 0.055);
    vibrato(ctx, [o1, o2], t, stop, 5.2, 9, 0.25);
    o1.connect(gainNode(ctx, 0.45)).connect(midBoost);
    o2.connect(gainNode(ctx, 0.45)).connect(midBoost);
    midBoost.connect(preLP).connect(shaper).connect(cabLP).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.075, 2200);
  },

  mutedguitar(ctx, dst, f, t, dur, v) {
    // Crisp Palm-Muted Funk / Disco / Pop Rhythm Guitar
    const len = clamp(dur * 0.45 + 0.14, 0.14, 0.48);
    const stop = t + len + 0.04;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.44, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.02);

    const bp = biq(ctx, 'bandpass', clamp(f * 2.5 + 480, 700, 2600), 1.4);
    const lp = biq(ctx, 'lowpass', 3600, 0.6);
    makeOsc(ctx, getWarmWave(ctx, 'steel', f), f, t, stop).connect(gainNode(ctx, 0.65)).connect(bp);
    makeOsc(ctx, 'triangle', f, t, stop).connect(gainNode(ctx, 0.25)).connect(lp);
    bp.connect(lp).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.1, 2400);
  },

  jazzguitar(ctx, dst, f, t, dur, v) {
    // Warm Hollow-Body Archtop Jazz Guitar (Wes / Neo-Soul warmth)
    const len = clamp(dur * 1.1 + 0.4, 0.42, 1.9);
    const stop = t + len + 0.05;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.46, t + 0.009);
    g.gain.exponentialRampToValueAtTime(v * 0.2, t + 0.26);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const lp = biq(ctx, 'lowpass', clamp(f * 3.4 + 420, 750, 2200), 0.55);
    const body = biq(ctx, 'peaking', 260, 1.0);
    body.gain.value = 3.0;
    makeOsc(ctx, 'triangle', f, t, stop).connect(gainNode(ctx, 0.64)).connect(body);
    makeOsc(ctx, getWarmWave(ctx, 'warmSaw', f), f, t, stop, 1.5).connect(gainNode(ctx, 0.22)).connect(body);
    body.connect(lp).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.045, 980);
  },

  tumbi(ctx, dst, f, t, dur, v, o = {}) {
    // High Punjabi Bhangra Tumbi: snappy taut single-string gourd twang & rapid rhythmic flick
    const pitch = clamp(f * 1.0, 220, 1400);
    const len = clamp(dur * 0.65 + 0.32, 0.3, 0.95);
    const stop = t + len + 0.04;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.44, t + 0.003);
    g.gain.exponentialRampToValueAtTime(v * 0.14, t + 0.11);
    g.gain.exponentialRampToValueAtTime(0.00015, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);

    const bp = biq(ctx, 'peaking', clamp(pitch * 2.2, 700, 2800), 1.6);
    bp.gain.value = 4.6;
    const lp = biq(ctx, 'lowpass', 5200, 0.7);
    const o1 = makeOsc(ctx, getWarmWave(ctx, 'jawari', pitch), pitch, t, stop);
    slideTo(o1, pitch, o.from ?? pitch * 0.95, t, 0.04);
    o1.connect(gainNode(ctx, 0.55)).connect(bp);
    makeOsc(ctx, 'triangle', pitch, t, stop).connect(gainNode(ctx, 0.35)).connect(bp);
    bp.connect(lp).connect(g);
    g.connect(dst);
    pluckClick(ctx, dst, t, v * 0.12, 3100);
  },

  rabab(ctx, dst, f, t, dur, v, o = {}) {
    // Kashmiri / Afghan Rabab: warm skin-bellied carved wood plucked lute + sympathetic drone shimmer
    PATCHES.oud(ctx, dst, f, t, dur, v * 0.98, o);
  },

  algoza(ctx, dst, f, t, dur, v, o = {}) {
    // Punjabi / Sindhi Double Folk Flute (Algoza): twin slightly chorused bamboo flutes + airy breath
    const wave = getWarmWave(ctx, 'hollow', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, dur, 0.025, 0.1, 0.84, 0.16, v * 0.36);
    const lp = biq(ctx, 'lowpass', 3600, 0.55);
    const o1 = makeOsc(ctx, wave, f, t, stop, -6);
    const o2 = makeOsc(ctx, 'sine', f, t, stop, 6);
    slideTo(o1, f, o.from ?? f * 0.94, t, 0.06);
    slideTo(o2, f, o.from ?? f * 0.94, t, 0.06);
    vibrato(ctx, [o1, o2], t, stop, 5.4, 11, 0.18);
    o1.connect(gainNode(ctx, 0.46)).connect(lp);
    o2.connect(gainNode(ctx, 0.44)).connect(lp);
    lp.connect(g);
    g.connect(dst);
  },

  bouzouki(ctx, dst, f, t, dur, v) {
    // Greek / Irish Double-Course Bouzouki: bright crisp metallic paired-course ring
    PATCHES.mandolin(ctx, dst, f, t, dur, v * 1.0);
  },

  koto(ctx, dst, f, t, dur, v, o = {}) {
    // Traditional Japanese 13-String Koto: crisp ivory-pick transient + expressive string press bend
    PATCHES.guzheng(ctx, dst, f, t, dur, v * 0.98, o);
  },

  shakuhachi(ctx, dst, f, t, dur, v, o = {}) {
    // Traditional Japanese End-Blown Bamboo Shakuhachi: breathy chiff + soulful pitch scoop
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.3), 0.055, 0.12, 0.82, 0.22, v * 0.38);
    const o1 = makeOsc(ctx, 'sine', f, t, stop);
    const o2 = makeOsc(ctx, getWarmWave(ctx, 'hollow', f), f, t, stop);
    slideTo(o1, f, o.from ?? f * 0.91, t, 0.095);
    slideTo(o2, f, o.from ?? f * 0.91, t, 0.095);
    vibrato(ctx, [o1, o2], t, stop, 4.9, 10, 0.22);
    o1.connect(gainNode(ctx, 0.62)).connect(g);
    o2.connect(gainNode(ctx, 0.26)).connect(g);

    const br = noiseSrc(ctx, t, dur + 0.16, true);
    const bp = biq(ctx, 'bandpass', clamp(f * 2.1, 700, 2800), 1.3);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.linearRampToValueAtTime(v * 0.075, t + 0.025);
    bg.gain.exponentialRampToValueAtTime(v * 0.025, t + Math.min(dur, 0.4) + 0.05);
    bg.gain.linearRampToValueAtTime(0, t + dur + 0.12);
    br.connect(bp).connect(bg).connect(g);
    g.connect(dst);
  },

  bandoneon(ctx, dst, f, t, dur, v) {
    // Argentine Tango Bandoneon: expressive dual-reed bellows swell with gentle musette warmth
    PATCHES.accordion(ctx, dst, f, t, dur, v * 0.98);
  },

  celestapad(ctx, dst, f, t, dur, v) {
    // Dreamy Shimmering Celesta-Pad Blend for ambient, cinematic & lo-fi beds
    const glass = getWarmWave(ctx, 'glass', f);
    const g = ctx.createGain();
    const stop = adsr(g, t, Math.max(dur, 0.5), 0.16, 0.24, 0.86, 0.45, v * 0.24);
    const lp = biq(ctx, 'lowpass', 3400, 0.5);
    [-6, 0, 6].forEach((d) => {
      makeOsc(ctx, glass, f, t, stop, d).connect(gainNode(ctx, 0.26)).connect(lp);
    });
    if (f * 2 < 7500) {
      makeOsc(ctx, 'sine', f * 2, t, stop, 3).connect(gainNode(ctx, 0.14)).connect(lp);
    }
    lp.connect(g);
    g.connect(dst);
  },
};

function lerpScalar(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

export interface LiveVoiceHandle {
  release: (sustainActive?: boolean) => void;
}

const SUSTAINED_LIVE_PATCHES = new Set([
  'piano', 'feltpiano', 'epiano', 'fmkeys', 'organ', 'pipeorgan', 'harmonium', 'shrutibox', 'accordion', 'bandoneon', 'harmonica', 'melodica', 'sheng',
  'brass', 'brasshit', 'trumpet', 'trombone', 'frenchhorn', 'tuba', 'sax', 'clarinet', 'oboe', 'bassoon', 'duduk',
  'flute', 'bansuri', 'algoza', 'shakuhachi', 'piccolo', 'recorder', 'ocarina', 'panflute', 'shehnai', 'nadaswaram', 'pungi', 'shankh', 'bagpipes', 'didgeridoo',
  'strings', 'violin', 'cello', 'sarangi', 'dilruba', 'erhu', 'ravanahatha', 'distguitar',
  'vocalhum', 'voxchop', 'whistlelead', 'choir', 'warmpad', 'glasspad', 'celestapad', 'theremin', 'keytar', 'mellotron', 'pedalsteel',
  'sawlead', 'squarelead', 'supersaw', 'chip', 'acid', 'reese', 'moogbass', 'fmbass', 'sinebass', 'kazoo',
]);

/**
 * Starts a sustained or authentic acoustic voice for live keyboard press-and-hold & sustain pedal.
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
  const maxRing = isPiano ? lerpScalar(6.5, 2.1, registerNorm) : 4.2;

  const masterEnv = ctx.createGain();
  masterEnv.gain.setValueAtTime(0.0001, t);
  const peakGain = isPiano ? clamp(v * 0.56, 0.06, 0.64) : clamp(v * 0.36, 0.05, 0.45);
  masterEnv.gain.linearRampToValueAtTime(peakGain, t + (isPiano ? 0.004 : 0.015));

  const oscs: OscillatorNode[] = [];
  const registerStop = (o: OscillatorNode) => oscs.push(o);

  if (!SUSTAINED_LIVE_PATCHES.has(patchName) && PATCHES[patchName]) {
    // Plucked, hammered, percussion, and idiophone voices use their exact DSP synthesizer
    const gate = ctx.createGain();
    gate.gain.setValueAtTime(1, t);
    gate.connect(dst);
    playPatch(patchName, ctx, gate, safeF, t, 1.4, clamp(v, 0.2, 0.94));
    let releasedPluck = false;
    return {
      release(sustainActive = false) {
        if (releasedPluck || sustainActive) return;
        releasedPluck = true;
        const now = ctx.currentTime;
        try {
          gate.gain.cancelScheduledValues(now);
          gate.gain.setTargetAtTime(0.0001, now, 0.14);
        } catch {
          // ignore
        }
        window.setTimeout(() => {
          try {
            gate.disconnect();
          } catch {
            // ignore
          }
        }, 550);
      },
    };
  }

  if (isPiano) {
    masterEnv.gain.setTargetAtTime(peakGain * 0.48, t + 0.01, lerpScalar(0.45, 0.16, registerNorm));
    masterEnv.gain.setTargetAtTime(0.0002, t + maxRing * 0.45, maxRing * 0.34);

    // Concert spruce soundboard & iron-plate chest resonance
    const lowBody = biq(ctx, 'lowshelf', 190, 0.7);
    lowBody.gain.value = lerpScalar(3.2, 0.8, registerNorm);
    const bodyEQ = biq(ctx, 'peaking', 285, 0.78);
    bodyEQ.gain.value = lerpScalar(2.6, 1.2, registerNorm);
    const bridgeEQ = biq(ctx, 'peaking', 1120, 0.9);
    bridgeEQ.gain.value = lerpScalar(1.4, 2.0, registerNorm);

    const toneLP = biq(ctx, 'lowpass', clamp(safeF * (6.2 + v * 8.0) + 1200, 1400, 13800), 0.52);
    toneLP.frequency.setTargetAtTime(clamp(safeF * 2.6 + 480, 540, 4200), t + 0.012, lerpScalar(0.95, 0.28, registerNorm));

    lowBody.connect(bodyEQ);
    bodyEQ.connect(bridgeEQ);
    bridgeEQ.connect(toneLP);
    toneLP.connect(masterEnv);
    masterEnv.connect(dst);

    // Real string inharmonicity B + 6-partial concert grand spectrum with 3-string unison choir
    const B = 0.00009 + registerNorm * 0.00032;
    const partials: [number, number, number][] = [
      [1, 0.62, 1.0],
      [2, lerpScalar(0.44, 0.26, registerNorm), 0.74],
      [3, lerpScalar(0.26, 0.12, registerNorm) * (0.65 + v * 0.48), 0.48],
      [4, lerpScalar(0.15, 0.055, registerNorm) * (0.5 + v * 0.6), 0.30],
      [5, lerpScalar(0.08, 0.025, registerNorm) * v, 0.18],
      [6, lerpScalar(0.04, 0.012, registerNorm) * v, 0.11],
    ];
    const unisonCents = safeF < 110 ? [-0.6, 0.6] : [-1.2, 0, 1.2];
    const unisonGain = 1 / unisonCents.length;
    partials.forEach(([n, amp, decayFactor]) => {
      const sf = safeF * n * Math.sqrt(1 + B * n * n);
      if (sf > ctx.sampleRate * 0.42) return;
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(amp, t);
      pg.gain.setTargetAtTime(0.0001, t + 0.02, Math.max(0.06, maxRing * decayFactor * 0.34));
      if (n <= 2) {
        unisonCents.forEach((d) => {
          const o = ctx.createOscillator();
          o.type = 'sine';
          o.frequency.setValueAtTime(sf, t);
          o.detune.setValueAtTime(d, t);
          o.connect(gainNode(ctx, unisonGain)).connect(pg);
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
      pg.connect(lowBody);
    });

    // Wool-felt hammer & wooden keybed strike
    const hammer = noiseSrc(ctx, t, 0.026, true);
    const hbp = biq(ctx, 'bandpass', clamp(480 + safeF * 0.95 + v * 620, 440, 2200), 1.05);
    const hg = ctx.createGain();
    hg.gain.setValueAtTime(0.0001, t);
    hg.gain.linearRampToValueAtTime(v * 0.075, t + 0.003);
    hg.gain.exponentialRampToValueAtTime(0.0001, t + 0.017);
    hg.gain.linearRampToValueAtTime(0, t + 0.023);
    hammer.connect(hbp);
    hbp.connect(hg);
    hg.connect(dst);
  } else {
    const waveKind: WarmWaveKind =
      patchName === 'harmonium' || patchName === 'melodica'
        ? 'freeReed'
        : patchName === 'organ' || patchName === 'pipeorgan' || patchName === 'sheng'
          ? 'organ'
          : patchName === 'brass' || patchName === 'brasshit' || patchName === 'trumpet' || patchName === 'trombone' || patchName === 'frenchhorn' || patchName === 'tuba' || patchName === 'sax' || patchName === 'shankh'
            ? 'brass'
            : patchName === 'shehnai' || patchName === 'nadaswaram' || patchName === 'pungi' || patchName === 'oboe' || patchName === 'bassoon' || patchName === 'accordion' || patchName === 'bandoneon' || patchName === 'harmonica' || patchName === 'bagpipes' || patchName === 'kazoo'
              ? 'reed'
              : patchName === 'violin' || patchName === 'cello' || patchName === 'sarangi' || patchName === 'dilruba' || patchName === 'erhu' || patchName === 'ravanahatha' || patchName === 'mellotron'
                ? 'bow'
                : patchName === 'clarinet' || patchName === 'panflute' || patchName === 'duduk' || patchName === 'ocarina' || patchName === 'algoza' || patchName === 'shakuhachi'
                  ? 'hollow'
                  : patchName === 'glasspad' || patchName === 'celestapad' || patchName === 'fmkeys' || patchName === 'theremin'
                    ? 'glass'
                    : patchName === 'pedalsteel' || patchName === 'distguitar'
                      ? 'steel'
                      : 'warmSaw';
    const liveF =
      patchName === 'piccolo'
        ? clamp(safeF * 2, 260, 5200)
        : patchName === 'tuba'
          ? clamp(safeF * 0.5, 32, 340)
          : safeF;
    const wave = getWarmWave(ctx, waveKind, liveF);
    const lp = biq(ctx, 'lowpass', patchName === 'epiano' || patchName === 'duduk' ? 2200 : patchName === 'tuba' ? 1150 : 3400, 0.55);
    const detuneSpread = patchName === 'accordion' ? [-11, 0, 11] : patchName === 'harmonium' ? [-2.8, 2.8] : [-3, 3];
    detuneSpread.forEach((d) => {
      const o = ctx.createOscillator();
      if (patchName === 'epiano' || patchName === 'flute' || patchName === 'bansuri' || patchName === 'piccolo' || patchName === 'recorder' || patchName === 'ocarina' || patchName === 'theremin') {
        o.type = d < 0 ? 'sine' : 'triangle';
      } else {
        o.setPeriodicWave(wave);
      }
      o.frequency.setValueAtTime(liveF, t);
      o.detune.setValueAtTime(d, t);
      o.connect(gainNode(ctx, 0.85 / detuneSpread.length)).connect(lp);
      o.start(t);
      registerStop(o);
    });
    if (patchName === 'bagpipes') {
      const droneOsc = ctx.createOscillator();
      droneOsc.setPeriodicWave(wave);
      droneOsc.frequency.setValueAtTime(liveF * 0.5, t);
      droneOsc.connect(gainNode(ctx, 0.22)).connect(lp);
      droneOsc.start(t);
      registerStop(droneOsc);
    }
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
      const dampDur = isPiano ? lerpScalar(0.24, 0.12, registerNorm) : 0.22;
      try {
        // Smoothly damp from live value with setTargetAtTime (zero abrupt volume jump)
        masterEnv.gain.cancelScheduledValues(now);
        masterEnv.gain.setTargetAtTime(0.0001, now, dampDur * 0.34);
      } catch {
        // ignore
      }
      window.setTimeout(stopAll, dampDur * 1000 + 80);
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
