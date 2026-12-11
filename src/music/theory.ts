import type { ChordInfo, ScaleId } from '../types/music';

export const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);
export const mod12 = (n: number): number => ((n % 12) + 12) % 12;

export function hashStr(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(a: number) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Rng {
  (): number;
  pick<T>(arr: readonly T[]): T;
  range(a: number, b: number): number;
  int(a: number, b: number): number;
  chance(p: number): boolean;
  weighted(obj: Record<string, number>): string;
}

export function makeRng(seed: string, name: string, variant = 0): Rng {
  const core = mulberry32(hashStr(`${seed}|${name}|${variant}`));
  const r = (() => core()) as Rng;
  r.pick = <T,>(arr: readonly T[]): T => arr[Math.floor(core() * arr.length)];
  r.range = (a: number, b: number) => a + (b - a) * core();
  r.int = (a: number, b: number) => Math.floor(a + (b - a + 1) * core());
  r.chance = (p: number) => core() < p;
  r.weighted = (obj: Record<string, number>) => {
    const keys = Object.keys(obj);
    let tot = 0;
    for (const k of keys) tot += obj[k];
    let x = core() * tot;
    for (const k of keys) {
      x -= obj[k];
      if (x <= 0) return k;
    }
    return keys[keys.length - 1];
  };
  return r;
}

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export const SCALES: Record<ScaleId, number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  harmonic: [0, 2, 3, 5, 7, 8, 11],
  pentatonic_maj: [0, 2, 4, 7, 9, 12, 14].map((x) => x % 12),
  pentatonic_min: [0, 3, 5, 7, 10, 12, 15].map((x) => x % 12),
  bhairav: [0, 1, 4, 5, 7, 8, 11],
  todi: [0, 1, 3, 6, 7, 8, 11],
  purvi: [0, 1, 4, 6, 7, 8, 11],
};

export const SCALE_LABEL: Record<ScaleId, string> = {
  major: 'Major (Bilawal)',
  minor: 'Minor (Asavari)',
  dorian: 'Dorian (Kafi)',
  phrygian: 'Phrygian (Bhairavi)',
  lydian: 'Lydian (Yaman)',
  mixolydian: 'Mixolydian (Khamaj)',
  harmonic: 'Harmonic Minor',
  pentatonic_maj: 'Major Pentatonic',
  pentatonic_min: 'Minor Pentatonic',
  bhairav: 'Raga Bhairav',
  todi: 'Raga Todi',
  purvi: 'Raga Purvi',
};

const MINORISH: Partial<Record<ScaleId, number>> = {
  minor: 1,
  dorian: 1,
  phrygian: 1,
  harmonic: 1,
  todi: 1,
  pentatonic_min: 1,
};

const PENT_MAJ = [0, 2, 4, 7, 9];
const PENT_MIN = [0, 3, 5, 7, 10];

export function pentFor(scaleName: ScaleId): number[] {
  const sc = SCALES[scaleName] || SCALES.minor;
  const base = MINORISH[scaleName] ? PENT_MIN : PENT_MAJ;
  const inter = base.filter((x) => sc.includes(x));
  return inter.length >= 4 ? inter : Array.from(new Set(sc));
}

export function scaleDegree(sc: number[], i: number): number {
  const n = sc.length;
  return sc[((i % n) + n) % n] + 12 * Math.floor(i / n);
}

export function chordName(rootPc: number, ints: number[], ext: number): string {
  const r = NOTE_NAMES[rootPc];
  const third = ints[1];
  const fifth = ints[2];
  if (ints.length === 3) {
    if (third === 4) return r + (fifth === 8 ? 'aug' : '');
    if (third === 2 || third === 5) return r + (third === 2 ? 'sus2' : 'sus4');
    return r + (fifth === 6 ? 'dim' : 'm');
  }
  const sev = ints[3];
  let s: string;
  if (third === 3 && fifth === 6) return r + (sev === 9 ? 'dim7' : 'm7b5');
  if (third === 4) s = sev === 11 ? 'maj7' : '7';
  else s = sev === 11 ? 'mMaj7' : 'm7';
  if (ext >= 2 && s !== 'mMaj7') s = s.replace('7', '9');
  return r + s;
}

export function buildChord(
  keyPc: number,
  scaleName: ScaleId,
  deg: number,
  ext: number,
  dominant = false
): ChordInfo {
  const sc = SCALES[scaleName] || SCALES.minor;
  const take = ext === 0 ? [0, 2, 4] : ext === 1 ? [0, 2, 4, 6] : [0, 2, 4, 6, 8];
  const base = scaleDegree(sc, deg);
  const ints = take.map((k) => scaleDegree(sc, deg + k) - base);
  if (dominant && ints[1] === 3) ints[1] = 4;
  const rootPc = mod12(keyPc + sc[((deg % sc.length) + sc.length) % sc.length]);
  return {
    deg,
    rootPc,
    ints,
    pcs: ints.map((i) => mod12(rootPc + i)),
    name: chordName(rootPc, ints, ext),
    dominant,
  };
}

export function nearestMidi(pc: number, target: number): number {
  const up = target + mod12(pc - target);
  const down = up - 12;
  return up - target <= target - down ? up : down;
}

export function voiceChord(
  ints: number[],
  rootPc: number,
  center: number,
  prev: { avg: number } | null
): { notes: number[]; avg: number } {
  const n = ints.length;
  const base = nearestMidi(rootPc, center - 7);
  let best: { notes: number[]; avg: number } | null = null;
  let bestCost = Infinity;
  for (let inv = 0; inv < n; inv++) {
    let notes = ints.map((i) => base + i);
    for (let k = 0; k < inv; k++) notes[k] += 12;
    notes.sort((a, b) => a - b);
    const avg = notes.reduce((a, b) => a + b, 0) / n;
    const shift = Math.round((center - avg) / 12) * 12;
    notes = notes.map((x) => x + shift);
    const avg2 = avg + shift;
    const cost = Math.abs(avg2 - (prev ? prev.avg : center)) + inv * 0.01;
    if (cost < bestCost) {
      bestCost = cost;
      best = { notes, avg: avg2 };
    }
  }
  return best || { notes: [center], avg: center };
}

export function notePool(keyPc: number, semis: number[], lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let m = lo; m <= hi; m++) {
    if (semis.includes(mod12(m - keyPc))) out.push(m);
  }
  return out;
}

export function nearestIdx(arr: number[], target: number): number {
  let bi = 0;
  let bd = Infinity;
  for (let i = 0; i < arr.length; i++) {
    const d = Math.abs(arr[i] - target);
    if (d < bd) {
      bd = d;
      bi = i;
    }
  }
  return bi;
}

export function swingWarp(p: number, amount: number, period: number): number {
  if (!amount) return p;
  const half = period / 2;
  const s = amount * (period / 6);
  const q = p - Math.floor(p / period) * period;
  const base = p - q;
  const q2 =
    q < half ? (q * (half + s)) / half : half + s + ((q - half) * (half - s)) / half;
  return base + q2;
}

export function midiToName(midi: number): string {
  const pc = mod12(midi);
  const oct = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[pc]}${oct}`;
}

const LETTER_PC: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

/** Parse scientific pitch like "C4", "F#5", "Bb3", "Eb4" into MIDI (60 = C4). */
export function parseNoteNameToMidi(raw: string, fallbackOctave = 4): number | null {
  const s = (raw || '').trim();
  const m = s.match(/^([A-Ga-g])([#♯b♭]?)(-?\d)?$/);
  if (!m) return null;
  const letter = m[1].toUpperCase();
  let pc = LETTER_PC[letter];
  if (pc === undefined) return null;
  if (m[2] === '#' || m[2] === '♯') pc += 1;
  else if (m[2] === 'b' || m[2] === '♭') pc -= 1;
  const oct = m[3] !== undefined ? clamp(parseInt(m[3], 10), 1, 7) : fallbackOctave;
  return clamp((oct + 1) * 12 + mod12(pc), 24, 108);
}

/** Parse chord symbol like "C", "Am", "Fmaj7", "G7", "Dm9", "Bdim" into rootPc + intervals. */
export function parseChordSymbol(raw: string): { rootPc: number; ints: number[]; name: string } | null {
  const s = (raw || '').trim();
  const m = s.match(/^([A-Ga-g])([#♯b♭]?)(.*)$/);
  if (!m) return null;
  const letter = m[1].toUpperCase();
  let pc = LETTER_PC[letter];
  if (pc === undefined) return null;
  if (m[2] === '#' || m[2] === '♯') pc += 1;
  else if (m[2] === 'b' || m[2] === '♭') pc -= 1;
  const rootPc = mod12(pc);
  const q = (m[3] || '').trim().toLowerCase();

  let ints: number[];
  if (q.startsWith('dim7')) ints = [0, 3, 6, 9];
  else if (q.startsWith('dim') || q.includes('m7b5')) ints = [0, 3, 6];
  else if (q.startsWith('aug')) ints = [0, 4, 8];
  else if (q.startsWith('sus2')) ints = [0, 2, 7];
  else if (q.startsWith('sus4') || q.startsWith('sus')) ints = [0, 5, 7];
  else if (q.startsWith('maj9')) ints = [0, 4, 7, 11, 14];
  else if (q.startsWith('maj7')) ints = [0, 4, 7, 11];
  else if (q.startsWith('m9') || q.startsWith('min9')) ints = [0, 3, 7, 10, 14];
  else if (q.startsWith('m7') || q.startsWith('min7')) ints = [0, 3, 7, 10];
  else if (q.startsWith('m') && !q.startsWith('maj')) ints = [0, 3, 7];
  else if (q.startsWith('9')) ints = [0, 4, 7, 10, 14];
  else if (q.startsWith('7')) ints = [0, 4, 7, 10];
  else ints = [0, 4, 7];

  return { rootPc, ints, name: s };
}

