import type { DrumLaneId } from '../types/music';
import { lerp } from '../music/theory';
import { biq, gainNode, noiseSrc } from './patches';

interface DrumKitDef {
  kick: { f0: number; f1: number; pd: number; dec: number; click: number; lp: number; g: number; type?: string };
  snare: { tone: number; td: number; nf: number; nq: number; nd: number; lp: number; mix: number; g: number; att?: number; type?: string };
  clap: { g: number; f: number; dec: number };
  hat: { hp: number; dec: number; g: number; shimmer: number; type?: string };
  ohat: { hp: number; dec: number; g: number; shimmer: number };
  perc: { type: string; g: number };
}

export const KITS: Record<string, DrumKitDef> = {
  lofi: {
    kick: { f0: 108, f1: 45, pd: 0.056, dec: 0.38, click: 0.08, lp: 580, g: 0.9 },
    snare: { tone: 178, td: 0.095, nf: 1950, nq: 0.72, nd: 0.22, lp: 3800, mix: 0.58, g: 0.66 },
    clap: { g: 0.52, f: 1450, dec: 0.19 },
    hat: { hp: 6600, dec: 0.048, g: 0.21, shimmer: 0.14 },
    ohat: { hp: 5800, dec: 0.22, g: 0.19, shimmer: 0.18 },
    perc: { type: 'rim', g: 0.3 },
  },
  dusty: {
    kick: { f0: 112, f1: 46, pd: 0.05, dec: 0.3, click: 0.14, lp: 1100, g: 0.85 },
    snare: { tone: 192, td: 0.075, nf: 2300, nq: 0.7, nd: 0.17, lp: 4800, mix: 0.62, g: 0.7 },
    clap: { g: 0.56, f: 1500, dec: 0.18 },
    hat: { hp: 7200, dec: 0.038, g: 0.22, shimmer: 0.12 },
    ohat: { hp: 6400, dec: 0.2, g: 0.2, shimmer: 0.16 },
    perc: { type: 'shaker', g: 0.26 },
  },
  electro: {
    kick: { f0: 148, f1: 47, pd: 0.065, dec: 0.36, click: 0.22, lp: 1650, g: 0.86 },
    snare: { tone: 185, td: 0.11, nf: 2800, nq: 0.6, nd: 0.18, lp: 6800, mix: 0.62, g: 0.65 },
    clap: { g: 0.62, f: 1350, dec: 0.22 },
    hat: { hp: 8000, dec: 0.05, g: 0.22, shimmer: 0.28 },
    ohat: { hp: 6800, dec: 0.26, g: 0.2, shimmer: 0.32 },
    perc: { type: 'rim', g: 0.34 },
  },
  retro: {
    kick: { f0: 152, f1: 48, pd: 0.06, dec: 0.3, click: 0.18, lp: 1450, g: 0.85 },
    snare: { tone: 200, td: 0.14, nf: 2400, nq: 0.55, nd: 0.32, lp: 7000, mix: 0.72, g: 0.7 },
    clap: { g: 0.58, f: 1450, dec: 0.26 },
    hat: { hp: 8200, dec: 0.045, g: 0.22, shimmer: 0.22 },
    ohat: { hp: 7000, dec: 0.24, g: 0.2, shimmer: 0.25 },
    perc: { type: 'tom', g: 0.58 },
  },
  '808': {
    kick: { f0: 94, f1: 42, pd: 0.12, dec: 0.82, click: 0.1, lp: 850, g: 0.86 },
    snare: { tone: 192, td: 0.065, nf: 2600, nq: 0.6, nd: 0.14, lp: 6000, mix: 0.65, g: 0.62 },
    clap: { g: 0.65, f: 1400, dec: 0.24 },
    hat: { hp: 8600, dec: 0.032, g: 0.22, shimmer: 0.16 },
    ohat: { hp: 7600, dec: 0.18, g: 0.2, shimmer: 0.22 },
    perc: { type: 'rim', g: 0.32 },
  },
  chip: {
    kick: { type: 'chip', f0: 200, f1: 46, pd: 0.09, dec: 0.14, click: 0, lp: 850, g: 0.65 },
    snare: { type: 'chip', tone: 0, td: 0.05, nf: 4200, nq: 0.5, nd: 0.12, lp: 6500, mix: 1, g: 0.4 },
    clap: { g: 0.38, f: 2200, dec: 0.1 },
    hat: { hp: 8200, dec: 0.028, g: 0.16, shimmer: 0 },
    ohat: { hp: 7500, dec: 0.11, g: 0.14, shimmer: 0 },
    perc: { type: 'chip', g: 0.26 },
  },
  jazz: {
    kick: { f0: 84, f1: 50, pd: 0.06, dec: 0.26, click: 0, lp: 550, g: 0.55 },
    snare: { tone: 0, td: 0.1, nf: 3000, nq: 0.45, nd: 0.26, lp: 6400, mix: 1, g: 0.42, att: 0.024 },
    clap: { g: 0.28, f: 1500, dec: 0.18 },
    hat: { type: 'ride', hp: 5000, dec: 0.42, g: 0.15, shimmer: 0.36 },
    ohat: { hp: 5600, dec: 0.28, g: 0.15, shimmer: 0.36 },
    perc: { type: 'hatfoot', g: 0.24 },
  },
  cinema: {
    kick: { f0: 78, f1: 36, pd: 0.18, dec: 1.05, click: 0.04, lp: 400, g: 0.88 },
    snare: { tone: 148, td: 0.2, nf: 1650, nq: 0.5, nd: 0.42, lp: 4400, mix: 0.72, g: 0.72 },
    clap: { g: 0.58, f: 1400, dec: 0.28 },
    hat: { type: 'shaker', hp: 5600, dec: 0.07, g: 0.18, shimmer: 0 },
    ohat: { hp: 6200, dec: 0.35, g: 0.16, shimmer: 0.2 },
    perc: { type: 'taiko', g: 0.76 },
  },
  taiko: {
    kick: { f0: 84, f1: 38, pd: 0.2, dec: 1.15, click: 0.08, lp: 420, g: 0.92 },
    snare: { tone: 165, td: 0.18, nf: 1400, nq: 0.55, nd: 0.28, lp: 3800, mix: 0.42, g: 0.74 },
    clap: { g: 0.52, f: 1300, dec: 0.22 },
    hat: { type: 'shaker', hp: 5400, dec: 0.05, g: 0.2, shimmer: 0 },
    ohat: { hp: 5800, dec: 0.3, g: 0.18, shimmer: 0.16 },
    perc: { type: 'taiko', g: 0.84 },
  },
};

function smoothBellPartials(ctx: BaseAudioContext, dst: AudioNode, t: number, dur: number, amt: number) {
  [3100, 4650, 6220].forEach((f, i) => {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f, t);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.linearRampToValueAtTime((0.036 / (i + 1)) * amt, t + 0.003);
    og.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    og.gain.linearRampToValueAtTime(0, t + dur + 0.015);
    o.connect(og);
    og.connect(dst);
    o.start(t);
    o.stop(t + dur + 0.025);
  });
}

function microVar(val: number, pct = 0.035): number {
  return val * (1 + (Math.random() * 2 - 1) * pct);
}

function dKick(ctx: BaseAudioContext, dst: AudioNode, t: number, v: number, k: DrumKitDef['kick']) {
  const o = ctx.createOscillator();
  o.type = k.type === 'chip' ? 'triangle' : 'sine';
  const g = ctx.createGain();
  o.frequency.setValueAtTime(k.f0, t);
  o.frequency.exponentialRampToValueAtTime(k.f1, t + k.pd);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(v * k.g * 0.78, t + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t + k.dec);
  g.gain.linearRampToValueAtTime(0, t + k.dec + 0.02);
  o.connect(g);
  if (k.lp) {
    const f = biq(ctx, 'lowpass', k.lp, 0.7);
    g.connect(f);
    f.connect(dst);
  } else {
    g.connect(dst);
  }
  o.start(t);
  o.stop(t + k.dec + 0.04);

  // Warm analog low-mid chest knock (2nd harmonic punch) for speaker translation
  if (k.type !== 'chip') {
    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(k.f0 * 1.95, t);
    body.frequency.exponentialRampToValueAtTime(k.f1 * 2, t + k.pd * 0.8);
    const blp = biq(ctx, 'lowpass', 240, 0.7);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.linearRampToValueAtTime(v * k.g * 0.16, t + 0.004);
    bg.gain.exponentialRampToValueAtTime(0.0001, t + Math.min(0.11, k.dec * 0.45));
    bg.gain.linearRampToValueAtTime(0, t + Math.min(0.13, k.dec * 0.5));
    body.connect(blp);
    blp.connect(bg);
    bg.connect(dst);
    body.start(t);
    body.stop(t + Math.min(0.15, k.dec * 0.55));
  }

  if (k.click) {
    const n = noiseSrc(ctx, t, 0.03, true);
    const f = biq(ctx, 'bandpass', microVar(1480, 0.05), 0.9);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.0001, t);
    cg.gain.linearRampToValueAtTime(v * k.click * 0.28, t + 0.003);
    cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.015);
    cg.gain.linearRampToValueAtTime(0, t + 0.022);
    n.connect(f);
    f.connect(cg);
    cg.connect(dst);
  }
}

function dSnare(ctx: BaseAudioContext, dst: AudioNode, t: number, v: number, k: DrumKitDef['snare']) {
  const g0 = k.g * v;
  const att = Math.max(0.004, k.att || 0.004);
  if (k.tone) {
    const toneFreq = microVar(k.tone, 0.025);
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(toneFreq * 1.38, t);
    o.frequency.exponentialRampToValueAtTime(toneFreq, t + 0.036);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.0001, t);
    tg.gain.linearRampToValueAtTime(g0 * (1 - k.mix * 0.32) * 0.48, t + 0.004);
    tg.gain.exponentialRampToValueAtTime(0.0001, t + k.td);
    tg.gain.linearRampToValueAtTime(0, t + k.td + 0.02);
    o.connect(tg);
    tg.connect(dst);
    o.start(t);
    o.stop(t + k.td + 0.035);
  }
  const n = noiseSrc(ctx, t, k.nd + 0.04, true);
  const bp = biq(ctx, 'bandpass', microVar(k.nf, 0.04), k.nq);
  const hp = biq(ctx, 'highpass', 680, 0.6);
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.0001, t);
  ng.gain.linearRampToValueAtTime(g0 * k.mix * 0.72, t + att);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + k.nd);
  ng.gain.linearRampToValueAtTime(0, t + k.nd + 0.02);
  n.connect(bp);
  bp.connect(hp);
  if (k.lp) {
    const lp = biq(ctx, 'lowpass', k.lp, 0.7);
    hp.connect(lp);
    lp.connect(ng);
  } else {
    hp.connect(ng);
  }
  ng.connect(dst);
}

function dClap(ctx: BaseAudioContext, dst: AudioNode, t: number, v: number, k: DrumKitDef['clap']) {
  const g0 = k.g * v * 0.65;
  const n = noiseSrc(ctx, t, k.dec + 0.08, true);
  const bp = biq(ctx, 'bandpass', microVar(k.f, 0.04), 1.0);
  const lp = biq(ctx, 'lowpass', 5400, 0.7);
  const eg = ctx.createGain();
  eg.gain.setValueAtTime(0.0001, t);
  eg.gain.linearRampToValueAtTime(g0, t + 0.004);
  eg.gain.exponentialRampToValueAtTime(g0 * 0.36, t + 0.013);
  eg.gain.linearRampToValueAtTime(g0, t + 0.018);
  eg.gain.exponentialRampToValueAtTime(0.0001, t + 0.025 + k.dec);
  eg.gain.linearRampToValueAtTime(0, t + 0.05 + k.dec);
  n.connect(bp);
  bp.connect(lp);
  lp.connect(eg);
  eg.connect(dst);
}

function dHat(ctx: BaseAudioContext, dst: AudioNode, t: number, v: number, k: DrumKitDef['hat']) {
  const dec = microVar(k.dec, 0.06);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(v * k.g * 0.72, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
  g.gain.linearRampToValueAtTime(0, t + dec + 0.018);

  if (k.type === 'shaker') {
    const n = noiseSrc(ctx, t, dec + 0.04, true);
    const bp = biq(ctx, 'bandpass', microVar(5000, 0.05), 1.0);
    n.connect(bp);
    bp.connect(g);
    g.connect(dst);
    return;
  }

  const hp = biq(ctx, 'highpass', microVar(k.hp, 0.04), 0.7);
  const lp = biq(ctx, 'lowpass', 12000, 0.7);
  if (k.shimmer) smoothBellPartials(ctx, hp, t, dec + 0.01, k.shimmer);
  const n = noiseSrc(ctx, t, dec + 0.03, true);
  n.connect(hp);
  hp.connect(lp);
  lp.connect(g);
  g.connect(dst);
}

function dPerc(ctx: BaseAudioContext, dst: AudioNode, t: number, v: number, k: DrumKitDef['perc'], p = 0.5) {
  const g0 = v * k.g * 0.7;
  const sweep = (f1: number, f0: number, dec: number, gain: number) => {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f1, t);
    o.frequency.exponentialRampToValueAtTime(f0, t + 0.06);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
    g.gain.linearRampToValueAtTime(0, t + dec + 0.02);
    o.connect(g);
    g.connect(dst);
    o.start(t);
    o.stop(t + dec + 0.04);
  };

  if (k.type === 'shaker') {
    dHat(ctx, dst, t, v, { type: 'shaker', hp: 5000, dec: 0.06, g: k.g, shimmer: 0 });
  } else if (k.type === 'tom') {
    const f = lerp(215, 102, p);
    sweep(f * 1.42, f, 0.28, g0 * 0.72);
  } else if (k.type === 'taiko') {
    const f = lerp(115, 65, p);
    sweep(f * 1.48, f, 0.75, g0 * 0.8);
  } else if (k.type === 'hatfoot') {
    dHat(ctx, dst, t, v, { hp: 4500, dec: 0.05, g: k.g, shimmer: 0 });
  } else {
    sweep(940, 500, 0.045, g0 * 0.34);
    const n = noiseSrc(ctx, t, 0.045, true);
    const bp = biq(ctx, 'bandpass', 2700, 1.0);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(g0 * 0.34, t + 0.003);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.032);
    ng.gain.linearRampToValueAtTime(0, t + 0.04);
    n.connect(bp);
    bp.connect(ng);
    ng.connect(dst);
  }
}

function damruStrike(
  ctx: BaseAudioContext,
  dst: AudioNode,
  when: number,
  fStart: number,
  fMid: number,
  fEnd: number,
  dec: number,
  gain: number
) {
  // Modal stretched-goatskin hourglass membrane (circular membrane modes 1.0, 1.59, 2.14)
  // with signature cord-squeeze pitch dip & rebound
  const waist = biq(ctx, 'peaking', 490, 1.8);
  waist.gain.value = 4.2;

  const modes: [number, number, number][] = [
    [1.0, 0.72, 1.0],
    [1.59, 0.28, 0.68],
    [2.14, 0.14, 0.45],
  ];

  modes.forEach(([ratio, amp, decScale]) => {
    const mDec = dec * decScale;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(fStart * ratio, when);
    o.frequency.exponentialRampToValueAtTime(fMid * ratio, when + 0.032);
    o.frequency.exponentialRampToValueAtTime(fEnd * ratio, when + Math.min(mDec, 0.13));

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(gain * amp, when + 0.0022);
    g.gain.exponentialRampToValueAtTime(0.00015, when + mDec);
    g.gain.linearRampToValueAtTime(0, when + mDec + 0.016);

    o.connect(g);
    g.connect(waist);
    o.start(when);
    o.stop(when + mDec + 0.028);
  });

  waist.connect(dst);

  // Crisp knotted cotton-cord pellet snap against dry goatskin
  const n = noiseSrc(ctx, when, 0.022, true);
  const hp = biq(ctx, 'highpass', 1100, 0.7);
  const f = biq(ctx, 'bandpass', 2550, 1.45);
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0.0001, when);
  ng.gain.linearRampToValueAtTime(gain * 0.44, when + 0.0015);
  ng.gain.exponentialRampToValueAtTime(0.0001, when + 0.014);
  ng.gain.linearRampToValueAtTime(0, when + 0.018);
  n.connect(hp);
  hp.connect(f);
  f.connect(ng);
  ng.connect(dst);
}

function damruStroke(ctx: BaseAudioContext, dst: AudioNode, t: number, v: number, lane: DrumLaneId) {
  if (lane === 'kick') {
    // Deep squeezing Ge stroke (hourglass pitch dip & rebound)
    damruStrike(ctx, dst, t, 315, 172, 224, 0.21, v * 0.86);
  } else if (lane === 'snare') {
    // Open resonant Dha stroke
    damruStrike(ctx, dst, t, 385, 260, 288, 0.16, v * 0.78);
  } else if (lane === 'clap') {
    // Signature Damru twin-pellet double tap (~38ms asymmetric front/back head bounce)
    damruStrike(ctx, dst, t, 435, 305, 342, 0.105, v * 0.72);
    damruStrike(ctx, dst, t + 0.038, 478, 342, 378, 0.098, v * 0.64);
  } else if (lane === 'hat') {
    // Crisp knotted pellet tap
    damruStrike(ctx, dst, t, 560, 410, 432, 0.06, v * 0.58);
  } else if (lane === 'ohat') {
    // Open hourglass woody ring
    damruStrike(ctx, dst, t, 425, 352, 368, 0.24, v * 0.64);
  } else {
    // Rapid Shiva wrist-roll triple flutter
    damruStrike(ctx, dst, t, 420, 312, 338, 0.08, v * 0.52);
    damruStrike(ctx, dst, t + 0.036, 462, 344, 372, 0.08, v * 0.64);
    damruStrike(ctx, dst, t + 0.074, 512, 384, 408, 0.105, v * 0.76);
  }
}

function tablaStroke(ctx: BaseAudioContext, dst: AudioNode, t: number, v: number, lane: DrumLaneId) {
  // Bayan (left copper/clay kettle bass drum): upward palm-heel pressure slide ("Ge" / "Ghe")
  const bayanGe = (when: number, gain: number, slideTop = 144, rest = 92, dec = 0.36) => {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(84, when);
    o.frequency.exponentialRampToValueAtTime(slideTop, when + 0.058);
    o.frequency.exponentialRampToValueAtTime(rest, when + 0.21);

    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(168, when);
    o2.frequency.exponentialRampToValueAtTime(slideTop * 1.96, when + 0.055);
    o2.frequency.exponentialRampToValueAtTime(rest * 1.92, when + 0.18);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(gain, when + 0.009);
    g.gain.exponentialRampToValueAtTime(gain * 0.48, when + 0.085);
    g.gain.exponentialRampToValueAtTime(0.00015, when + dec);
    g.gain.linearRampToValueAtTime(0, when + dec + 0.02);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, when);
    g2.gain.linearRampToValueAtTime(gain * 0.22, when + 0.008);
    g2.gain.exponentialRampToValueAtTime(0.0001, when + dec * 0.65);

    o.connect(g).connect(dst);
    o2.connect(g2).connect(dst);
    o.start(when);
    o.stop(when + dec + 0.03);
    o2.start(when);
    o2.stop(when + dec * 0.72);

    // Warm heel-of-hand parchment thud
    const thud = noiseSrc(ctx, when, 0.024, true);
    const lpf = biq(ctx, 'bandpass', 420, 1.1);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.0001, when);
    tg.gain.linearRampToValueAtTime(gain * 0.2, when + 0.004);
    tg.gain.exponentialRampToValueAtTime(0.0001, when + 0.02);
    thud.connect(lpf).connect(tg).connect(dst);
  };

  // Dry muted Bayan slap ("Ka" / "Kat")
  const bayanKa = (when: number, gain: number) => {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(195, when);
    o.frequency.exponentialRampToValueAtTime(118, when + 0.028);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(gain * 0.45, when + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.055);
    o.connect(g).connect(dst);
    o.start(when);
    o.stop(when + 0.07);

    const n = noiseSrc(ctx, when, 0.026, true);
    const hp = biq(ctx, 'bandpass', 1850, 1.3);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, when);
    ng.gain.linearRampToValueAtTime(gain * 0.56, when + 0.002);
    ng.gain.exponentialRampToValueAtTime(0.0001, when + 0.022);
    n.connect(hp).connect(ng).connect(dst);
  };

  // Dayan (right sheesham-wood drum with black Syahi iron paste giving bell-like harmonic 2f & 3f ring)
  const dayanStroke = (
    when: number,
    fBase: number,
    dec: number,
    gain: number,
    mode: 'na' | 'tin' | 'te'
  ) => {
    // Syahi suppresses mode 1f on rim-struck Na/Ta while making harmonic 2f & 3f sing clearly!
    const partials: [number, number, number][] =
      mode === 'na'
        ? [
            [1.0, 0.34, 0.55],
            [2.0, 0.62, 1.0],
            [2.98, 0.24, 0.72],
            [4.02, 0.08, 0.4],
          ]
        : mode === 'tin'
          ? [
              [1.0, 0.56, 0.92],
              [2.0, 0.44, 0.88],
              [2.97, 0.16, 0.58],
            ]
          : [
              [1.0, 0.42, 0.24],
              [1.82, 0.24, 0.18],
            ];

    partials.forEach(([ratio, amp, dScale]) => {
      const pDec = Math.max(0.035, dec * dScale);
      const pf = fBase * ratio;
      if (pf > 9500) return;
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(pf * 1.05, when);
      o.frequency.exponentialRampToValueAtTime(pf, when + 0.018);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(gain * amp, when + 0.002);
      g.gain.exponentialRampToValueAtTime(0.00015, when + pDec);
      g.gain.linearRampToValueAtTime(0, when + pDec + 0.016);
      o.connect(g).connect(dst);
      o.start(when);
      o.stop(when + pDec + 0.025);
    });

    // Crisp fingertip kinar / syahi skin snap
    const snapHz = mode === 'na' ? 3100 : mode === 'tin' ? 2450 : 1950;
    const n = noiseSrc(ctx, when, 0.02, true);
    const bp = biq(ctx, 'bandpass', snapHz, 1.5);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, when);
    ng.gain.linearRampToValueAtTime(gain * (mode === 'te' ? 0.34 : 0.24), when + 0.0015);
    ng.gain.exponentialRampToValueAtTime(0.0001, when + 0.013);
    n.connect(bp).connect(ng).connect(dst);
  };

  if (lane === 'kick') {
    // Open Bayan Ge bass bounce
    bayanGe(t, v * 0.9, 142, 92, 0.38);
  } else if (lane === 'snare') {
    // Classic Dha: resonant Bayan Ge + crisp ringing Dayan Na
    bayanGe(t, v * 0.72, 134, 90, 0.32);
    dayanStroke(t, 294, 0.32, v * 0.82, 'na');
  } else if (lane === 'clap') {
    // Sharp Dayan Ta / Na rim stroke (signature bright harmonic ring)
    dayanStroke(t, 312, 0.3, v * 0.8, 'na');
  } else if (lane === 'hat') {
    // Crisp dry left-hand Ka / muted fingertip Te
    bayanKa(t, v * 0.62);
  } else if (lane === 'ohat') {
    // Singing open Dayan Tin / Tun
    dayanStroke(t, 294, 0.4, v * 0.72, 'tin');
  } else {
    // Classic Ti-Re-Ki-Ta / Na-Ka rapid bol ornament
    dayanStroke(t, 330, 0.088, v * 0.58, 'te');
    bayanKa(t + 0.042, v * 0.56);
  }
}

// Indian Percussion Kits (authentic membrane + syahi harmonic overtones + skin snap)
function indianStroke(
  ctx: BaseAudioContext,
  dst: AudioNode,
  t: number,
  v: number,
  kitName: string,
  lane: DrumLaneId
) {
  if (kitName === 'damru') {
    damruStroke(ctx, dst, t, v, lane);
    return;
  }
  if (kitName === 'tabla') {
    tablaStroke(ctx, dst, t, v, lane);
    return;
  }

  const mkMembrane = (f1: number, f0: number, dec: number, gain: number, syahiRatio = 2.0, snapHz = 1800) => {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f1, t);
    o.frequency.exponentialRampToValueAtTime(f0, t + 0.048);

    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(f1 * syahiRatio, t);
    o2.frequency.exponentialRampToValueAtTime(f0 * syahiRatio, t + 0.048);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.00015, t + dec);
    g.gain.linearRampToValueAtTime(0, t + dec + 0.02);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.linearRampToValueAtTime(gain * 0.24, t + 0.003);
    g2.gain.exponentialRampToValueAtTime(0.00015, t + dec * 0.68);
    g2.gain.linearRampToValueAtTime(0, t + dec * 0.72);

    o.connect(g);
    o2.connect(g2);
    g.connect(dst);
    g2.connect(dst);
    o.start(t);
    o.stop(t + dec + 0.03);
    o2.start(t);
    o2.stop(t + dec + 0.03);

    const n = noiseSrc(ctx, t, 0.018, true);
    const f = biq(ctx, 'bandpass', snapHz, 1.2);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(gain * 0.16, t + 0.002);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);
    ng.gain.linearRampToValueAtTime(0, t + 0.015);
    n.connect(f);
    f.connect(ng);
    ng.connect(dst);
  };

  const bronzeCymbalRing = (baseHz: number, dec: number, gain: number) => {
    [1, 1.49, 2.18].forEach((ratio, idx) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(baseHz * ratio, t);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.0001, t);
      og.gain.linearRampToValueAtTime((gain * 0.42) / (idx + 1), t + 0.0025);
      og.gain.exponentialRampToValueAtTime(0.0001, t + dec * (1 - idx * 0.15));
      o.connect(og).connect(dst);
      o.start(t);
      o.stop(t + dec + 0.03);
    });
  };

  // Bronze temple cymbals (Manjira / Jhanjh / Elathalam)
  if (kitName === 'manjira') {
    if (lane === 'kick' || lane === 'ohat') {
      bronzeCymbalRing(2860, 0.44, v * 0.42);
    } else if (lane === 'clap') {
      bronzeCymbalRing(3380, 0.14, v * 0.36);
      dHat(ctx, dst, t, v * 0.7, { hp: 5800, dec: 0.12, g: 0.2, shimmer: 0.42 });
    } else {
      bronzeCymbalRing(3520, lane === 'snare' ? 0.24 : 0.08, v * 0.32);
    }
    return;
  }

  // Wooden clackers + brass jingles (Khartal / Chimta)
  if (kitName === 'khartal') {
    const clack = noiseSrc(ctx, t, 0.032, true);
    const bp = biq(ctx, 'bandpass', lane === 'kick' ? 1480 : 2150, 1.8);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.0001, t);
    cg.gain.linearRampToValueAtTime(v * 0.56, t + 0.002);
    cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.025);
    clack.connect(bp).connect(cg).connect(dst);
    if (lane === 'clap' || lane === 'ohat') {
      bronzeCymbalRing(4650, 0.11, v * 0.22);
    }
    return;
  }

  // Terracotta Ghatam (clay pot with signature Helmholtz gumki air-cavity slide & ceramic slap)
  if (kitName === 'ghatam') {
    if (lane === 'kick') {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(220, t);
      o.frequency.exponentialRampToValueAtTime(98, t + 0.065);
      o.frequency.exponentialRampToValueAtTime(142, t + 0.18);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(v * 0.68, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      o.connect(g).connect(dst);
      o.start(t);
      o.stop(t + 0.31);
    } else if (lane === 'snare' || lane === 'clap') {
      mkMembrane(520, 445, 0.11, v * 0.48, 1.62, 2600);
    } else {
      mkMembrane(780, 690, 0.055, v * 0.36, 1.48, 3400);
    }
    return;
  }

  // Kanjira / Duff / Dafli (frame drums with metallic jingles)
  if (kitName === 'kanjira' || kitName === 'duff') {
    const isDuff = kitName === 'duff';
    if (lane === 'kick') {
      mkMembrane(isDuff ? 142 : 165, isDuff ? 64 : 76, 0.28, v * 0.62, 1.56, 1300);
    } else if (lane === 'snare' || lane === 'clap') {
      mkMembrane(290, 245, 0.14, v * 0.45, 1.85, 2200);
      dHat(ctx, dst, t, v * 0.7, { hp: 6200, dec: 0.085, g: 0.2, shimmer: 0.38 });
    } else {
      dHat(ctx, dst, t, v * 0.65, { hp: 6800, dec: lane === 'ohat' ? 0.2 : 0.055, g: 0.22, shimmer: 0.36 });
    }
    return;
  }

  // Nagara / Nakkara / Chaughada (deep ceremonial temple kettle drums)
  if (kitName === 'nagara') {
    if (lane === 'kick') {
      mkMembrane(118, 56, 0.52, v * 0.74, 1.5, 820);
    } else if (lane === 'snare' || lane === 'clap') {
      mkMembrane(168, 112, 0.32, v * 0.6, 1.68, 1450);
    } else if (lane === 'ohat') {
      bronzeCymbalRing(2480, 0.38, v * 0.24);
    } else {
      mkMembrane(340, 295, 0.085, v * 0.36, 1.8, 2200);
    }
    return;
  }

  // Authentic Punjabi & Folk Dhol: deep mango-wood barrel Dagga + modal goatskin bamboo-cane Tilli
  if (kitName === 'dhol') {
    const barrelHit = (f1: number, f0: number, dec: number, gain: number, chestHz: number, slapHz: number) => {
      // Heavy buffalo-skin Dagga pitch-drop boom + 2nd skin mode
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(f1, t);
      o.frequency.exponentialRampToValueAtTime(f0, t + 0.058);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.00015, t + dec);
      g.gain.linearRampToValueAtTime(0, t + dec + 0.02);
      o.connect(g).connect(dst);
      o.start(t);
      o.stop(t + dec + 0.035);

      // Mango-wood barrel cavity resonance (curved membrane partial instead of synthetic triangle)
      const chest = ctx.createOscillator();
      chest.type = 'sine';
      chest.frequency.setValueAtTime(chestHz * 1.28, t);
      chest.frequency.exponentialRampToValueAtTime(chestHz, t + 0.048);
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(0.0001, t);
      cg.gain.linearRampToValueAtTime(gain * 0.34, t + 0.004);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + Math.min(0.18, dec * 0.52));
      chest.connect(cg).connect(dst);
      chest.start(t);
      chest.stop(t + Math.min(0.2, dec * 0.58));

      // Khundi curved wooden mallet thwack
      const n = noiseSrc(ctx, t, 0.028, true);
      const bp = biq(ctx, 'bandpass', slapHz, 1.5);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, t);
      ng.gain.linearRampToValueAtTime(gain * 0.36, t + 0.002);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.021);
      n.connect(bp).connect(ng).connect(dst);
    };

    const tilliWhip = (when: number, pitch: number, dec: number, gain: number) => {
      // Circular stretched goatskin partials (1.0, 1.58, 2.13) + snappy pitch tension release
      const skinRes = biq(ctx, 'peaking', pitch * 1.45, 1.4);
      skinRes.gain.value = 3.2;

      const modes: [number, number, number][] = [
        [1.0, 0.64, 1.0],
        [1.58, 0.32, 0.65],
        [2.13, 0.16, 0.42],
      ];
      modes.forEach(([ratio, amp, dScale]) => {
        const mDec = dec * dScale;
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(pitch * ratio * 1.38, when);
        o.frequency.exponentialRampToValueAtTime(pitch * ratio, when + 0.022);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, when);
        g.gain.linearRampToValueAtTime(gain * amp, when + 0.0018);
        g.gain.exponentialRampToValueAtTime(0.00015, when + mDec);
        g.gain.linearRampToValueAtTime(0, when + mDec + 0.015);
        o.connect(g).connect(skinRes);
        o.start(when);
        o.stop(when + mDec + 0.025);
      });
      skinRes.connect(dst);

      // Sharp split-bamboo cane snap on crisp treble goatskin
      const n = noiseSrc(ctx, when, 0.036, true);
      const hp = biq(ctx, 'highpass', 1050, 0.7);
      const bp = biq(ctx, 'bandpass', 2550, 1.65);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, when);
      ng.gain.linearRampToValueAtTime(gain * 0.66, when + 0.0016);
      ng.gain.exponentialRampToValueAtTime(0.0001, when + 0.03);
      n.connect(hp).connect(bp).connect(ng).connect(dst);
    };

    if (lane === 'kick') {
      // Heavy Dagga bass thump (khundi mallet stroke + 168Hz barrel bloom)
      barrelHit(150, 56, 0.46, v * 0.94, 162, 680);
    } else if (lane === 'snare') {
      // Resonant Dagga + whip Tilli unison accent (Dha!)
      barrelHit(142, 62, 0.32, v * 0.64, 154, 760);
      tilliWhip(t, 360, 0.145, v * 0.84);
    } else if (lane === 'clap') {
      // Signature Bhangra double tilli snap (Ta-Ka)
      tilliWhip(t, 435, 0.105, v * 0.78);
      tilliWhip(t + 0.029, 488, 0.095, v * 0.64);
    } else if (lane === 'hat') {
      // Steady tilli rim / bamboo stick click
      tilliWhip(t, 635, 0.056, v * 0.58);
    } else if (lane === 'ohat') {
      // Open barrel overtone + bright tilli ring
      barrelHit(168, 74, 0.3, v * 0.64, 174, 1080);
      tilliWhip(t, 412, 0.17, v * 0.62);
    } else {
      // Festive Punjabi dhol triplet chhaal stick roll
      tilliWhip(t, 425, 0.082, v * 0.58);
      tilliWhip(t + 0.036, 478, 0.082, v * 0.68);
      tilliWhip(t + 0.072, 538, 0.105, v * 0.8);
    }
    return;
  }

  const isDeep = kitName === 'pakhawaj';
  const pitchMul = isDeep ? 0.8 : kitName === 'mridangam' ? 0.92 : kitName === 'dholak' ? 1.06 : 1;

  if (lane === 'kick') {
    mkMembrane(150 * pitchMul, 74 * pitchMul, isDeep ? 0.42 : 0.32, v * 0.64, 1.54, 950);
  } else if (lane === 'snare') {
    mkMembrane(145 * pitchMul, 78 * pitchMul, 0.28, v * 0.48, 1.54, 1100);
    mkMembrane(342 * pitchMul, 318 * pitchMul, 0.22, v * 0.32, 2.0, 2200);
  } else if (lane === 'clap') {
    mkMembrane(318 * pitchMul, 298 * pitchMul, 0.26, v * 0.44, 2.0, 2100);
  } else if (lane === 'hat') {
    mkMembrane(530 * pitchMul, 485 * pitchMul, 0.085, v * 0.32, 1.98, 2800);
  } else if (lane === 'ohat') {
    mkMembrane(405 * pitchMul, 390 * pitchMul, 0.25, v * 0.36, 2.0, 2400);
  } else {
    dPerc(ctx, dst, t, v * 0.6, { type: 'rim', g: 0.28 });
  }
}

function worldStroke(
  ctx: BaseAudioContext,
  dst: AudioNode,
  t: number,
  v: number,
  kitName: string,
  lane: DrumLaneId
) {
  const skinHit = (f1: number, f0: number, dec: number, gain: number, slapHz = 1800) => {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f1, t);
    o.frequency.exponentialRampToValueAtTime(f0, t + 0.045);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.00015, t + dec);
    o.connect(g).connect(dst);
    o.start(t);
    o.stop(t + dec + 0.03);

    const n = noiseSrc(ctx, t, 0.022, true);
    const bp = biq(ctx, 'bandpass', slapHz, 1.2);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(gain * 0.24, t + 0.002);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.015);
    n.connect(bp).connect(ng).connect(dst);
  };

  if (kitName === 'djembe') {
    if (lane === 'kick') skinHit(155, 76, 0.32, v * 0.72, 850);
    else if (lane === 'snare') skinHit(265, 225, 0.16, v * 0.56, 1750);
    else if (lane === 'clap') skinHit(480, 410, 0.095, v * 0.5, 2800);
    else if (lane === 'perc') skinHit(330, 290, 0.12, v * 0.45, 2100);
    else dHat(ctx, dst, t, v, { type: 'shaker', hp: 5200, dec: lane === 'ohat' ? 0.18 : 0.055, g: 0.22, shimmer: 0 });
    return;
  }

  if (kitName === 'darbuka') {
    // Middle Eastern Darbuka / Doumbek / Tombak: deep Doum + sharp metallic Tek slap
    if (lane === 'kick') skinHit(145, 68, 0.34, v * 0.72, 920);
    else if (lane === 'snare' || lane === 'clap') skinHit(460, 405, 0.085, v * 0.52, 3100);
    else dHat(ctx, dst, t, v * 0.7, { hp: 6400, dec: lane === 'ohat' ? 0.18 : 0.045, g: 0.22, shimmer: 0.32 });
    return;
  }

  if (kitName === 'latin') {
    // Conga / Bongo / Cajon / Clave ensemble
    if (lane === 'kick') skinHit(132, 62, 0.26, v * 0.7, 900);
    else if (lane === 'snare') skinHit(275, 235, 0.17, v * 0.55, 1900);
    else if (lane === 'clap') skinHit(2450, 2320, 0.055, v * 0.38, 2600); // Crisp Clave
    else if (lane === 'perc') skinHit(385, 340, 0.14, v * 0.48, 2200);
    else dHat(ctx, dst, t, v, { type: 'shaker', hp: 5400, dec: lane === 'ohat' ? 0.18 : 0.05, g: 0.24, shimmer: 0 });
    return;
  }

  if (kitName === 'gamelan') {
    // Indonesian Bronze Gamelan (Kendang + Gong Ageng + Metallophone shimmer)
    if (lane === 'kick') {
      skinHit(92, 54, 0.75, v * 0.72, 640);
    } else if (lane === 'snare' || lane === 'clap') {
      skinHit(220, 178, 0.18, v * 0.52, 1500);
    } else {
      const f = lane === 'ohat' ? 740 : 1240;
      [1, 2.02].forEach((r, idx) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(f * r, t);
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.0001, t);
        og.gain.linearRampToValueAtTime((v * 0.28) / (idx + 1), t + 0.004);
        og.gain.exponentialRampToValueAtTime(0.0001, t + (lane === 'ohat' ? 0.65 : 0.22));
        o.connect(og).connect(dst);
        o.start(t);
        o.stop(t + 0.7);
      });
    }
    return;
  }

  // Concert Orchestral Timpani
  if (lane === 'kick') skinHit(115, 65, 0.85, v * 0.76, 620);
  else if (lane === 'snare') dSnare(ctx, dst, t, v, KITS.cinema.snare);
  else if (lane === 'clap') dHat(ctx, dst, t, v * 0.7, { hp: 4600, dec: 0.85, g: 0.28, shimmer: 0.36 });
  else if (lane === 'perc') skinHit(165, 98, 0.58, v * 0.64, 720);
  else dHat(ctx, dst, t, v * 0.55, { type: 'shaker', hp: 5200, dec: 0.06, g: 0.16, shimmer: 0 });
}

const INDIAN_KIT_SET = new Set([
  'damru', 'dhol', 'tabla', 'pakhawaj', 'mridangam', 'dholak', 'ghatam', 'kanjira', 'manjira', 'khartal',
  'nagara', 'duff',
]);
const WORLD_KIT_SET = new Set(['djembe', 'darbuka', 'latin', 'gamelan', 'timpani']);

export function playDrumHit(
  kitName: string,
  lane: DrumLaneId,
  ctx: BaseAudioContext,
  dst: AudioNode,
  t: number,
  v: number,
  p?: number
) {
  if (INDIAN_KIT_SET.has(kitName)) {
    indianStroke(ctx, dst, t, v, kitName, lane);
    return;
  }
  if (WORLD_KIT_SET.has(kitName)) {
    worldStroke(ctx, dst, t, v, kitName, lane);
    return;
  }
  const kit = KITS[kitName] || KITS.lofi;
  if (lane === 'kick') dKick(ctx, dst, t, v, kit.kick);
  else if (lane === 'snare') dSnare(ctx, dst, t, v, kit.snare);
  else if (lane === 'clap') dClap(ctx, dst, t, v, kit.clap);
  else if (lane === 'hat') dHat(ctx, dst, t, v, kit.hat);
  else if (lane === 'ohat') dHat(ctx, dst, t, v, kit.ohat);
  else dPerc(ctx, dst, t, v, kit.perc, p);
}

const rawDrumHitCache = new Map<string, { pcm: Float32Array; len: number; sr: number }>();

function estimateDrumHitDuration(kitName: string, lane: DrumLaneId): number {
  if (kitName === 'cinema' || kitName === 'taiko' || kitName === 'timpani' || kitName === 'gamelan') {
    if (lane === 'kick' || lane === 'perc' || lane === 'ohat' || lane === 'clap') return 1.12;
    return 0.48;
  }
  if (kitName === '808' && lane === 'kick') return 0.94;
  if (lane === 'ohat') return 0.5;
  if (lane === 'kick') return 0.54;
  if (lane === 'snare' || lane === 'clap') return 0.44;
  if (lane === 'perc') return 0.36;
  return 0.25;
}

export async function prewarmDrumBuffers(
  ctx: BaseAudioContext,
  events: { kit?: string; lane?: DrumLaneId; p?: number }[],
  defaultKit: string
): Promise<Map<string, AudioBuffer>> {
  const sr = ctx.sampleRate;
  const out = new Map<string, AudioBuffer>();
  if (typeof OfflineAudioContext === 'undefined' || !events.length) return out;

  const unique = new Map<string, { kit: string; lane: DrumLaneId; p?: number }>();
  for (const ev of events) {
    const kit = ev.kit || defaultKit;
    const lane: DrumLaneId = ev.lane || 'kick';
    const pKey = ev.p !== undefined ? ev.p.toFixed(1) : '';
    const key = `${sr}:${kit}:${lane}:${pKey}`;
    if (!unique.has(key)) {
      unique.set(key, { kit, lane, p: pKey ? Number(pKey) : undefined });
    }
  }

  const pending = [...unique.entries()].filter(([key]) => !rawDrumHitCache.has(key));
  if (pending.length > 0) {
    await Promise.all(
      pending.map(async ([key, spec]) => {
        const dur = estimateDrumHitDuration(spec.kit, spec.lane);
        const len = Math.max(1024, Math.ceil(dur * sr));
        const off = new OfflineAudioContext(1, len, sr);
        playDrumHit(spec.kit, spec.lane, off, off.destination, 0.002, 1.0, spec.p);
        const rendered = await off.startRendering();
        rawDrumHitCache.set(key, {
          pcm: new Float32Array(rendered.getChannelData(0)),
          len: rendered.length,
          sr,
        });
      })
    );
  }

  for (const [key] of unique) {
    const cached = rawDrumHitCache.get(key);
    if (!cached) continue;
    const buf = ctx.createBuffer(1, cached.len, cached.sr);
    buf.getChannelData(0).set(cached.pcm);
    out.set(key, buf);
  }
  return out;
}

export function playCachedDrumBuffer(
  ctx: BaseAudioContext,
  dst: AudioNode,
  buf: AudioBuffer,
  t: number,
  v: number,
  rateJitter = 1
) {
  const src = ctx.createBufferSource();
  src.buffer = buf;
  if (rateJitter !== 1) {
    src.playbackRate.setValueAtTime(rateJitter, Math.max(0, t - 0.002));
  }
  const g = ctx.createGain();
  g.gain.setValueAtTime(v, Math.max(0, t - 0.002));
  src.connect(g);
  g.connect(dst);
  src.start(Math.max(0, t - 0.002));
}

export function playFxEvent(
  kind: 'riser' | 'impact' | 'down' | 'crash' | 'swell',
  ctx: BaseAudioContext,
  dst: AudioNode,
  t: number,
  durSec: number,
  v: number
) {
  if (kind === 'impact') {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(92, t);
    o.frequency.exponentialRampToValueAtTime(34, t + 0.55);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v * 0.5, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.88);
    g.gain.linearRampToValueAtTime(0, t + 0.94);
    o.connect(g);
    g.connect(dst);
    o.start(t);
    o.stop(t + 0.98);
  } else if (kind === 'crash') {
    dHat(ctx, dst, t, v * 0.65, { hp: 4600, dec: 1.35, g: 0.3, shimmer: 0.36 });
  } else if (kind === 'swell') {
    // Silky reverse-cymbal / breathy pre-drop crescendo
    const len = Math.max(0.4, durSec);
    const n = noiseSrc(ctx, t, len + 0.1, true);
    const hp = biq(ctx, 'highpass', 1400, 0.6);
    const lp = biq(ctx, 'lowpass', 1600, 0.8);
    lp.frequency.setValueAtTime(950, t);
    lp.frequency.exponentialRampToValueAtTime(6400, t + len * 0.95);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v * 0.24, t + len * 0.94);
    g.gain.linearRampToValueAtTime(0, t + len + 0.04);
    n.connect(hp);
    hp.connect(lp);
    lp.connect(g);
    g.connect(dst);
  } else {
    const n = noiseSrc(ctx, t, durSec + 0.12, true);
    const bp = biq(ctx, 'bandpass', kind === 'riser' ? 350 : 2600, 1.3);
    bp.frequency.setValueAtTime(kind === 'riser' ? 320 : 2600, t);
    bp.frequency.exponentialRampToValueAtTime(kind === 'riser' ? 3200 : 220, t + durSec);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    if (kind === 'riser') {
      g.gain.linearRampToValueAtTime(v * 0.22, t + durSec * 0.9);
      g.gain.exponentialRampToValueAtTime(0.0001, t + durSec + 0.04);
      g.gain.linearRampToValueAtTime(0, t + durSec + 0.08);
    } else {
      g.gain.linearRampToValueAtTime(v * 0.24, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + durSec);
      g.gain.linearRampToValueAtTime(0, t + durSec + 0.04);
    }
    n.connect(bp);
    bp.connect(g);
    g.connect(dst);
  }
}
