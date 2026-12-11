import { clamp, midiToName, mod12, parseNoteNameToMidi } from './theory';

export interface ParsedPianoEvent {
  step: number;
  midis: number[];
  durSteps: number;
  vel: number;
  label: string;
}

const SARGAM_BASE: Record<string, number> = {
  sa: 0,
  s: 0,
  re: 2,
  r: 2,
  ri: 2,
  ga: 4,
  g: 4,
  ma: 5,
  m: 5,
  pa: 7,
  p: 7,
  dha: 9,
  d: 9,
  da: 9,
  ni: 11,
  n: 11,
};

function parseDurationToken(durStr: string | undefined, defaultSteps: number): number {
  if (!durStr) return defaultSteps;
  const d = durStr.trim().toLowerCase();
  if (d === '1/16' || d === 's') return 1;
  if (d === '1/8' || d === 'e') return 2;
  if (d === '1/4' || d === 'q') return 4;
  if (d === '1/2' || d === 'h') return 8;
  if (d === '1' || d === 'w') return 16;
  const num = Number(d);
  if (Number.isFinite(num) && num > 0) {
    return clamp(Math.round(num), 1, 16);
  }
  return defaultSteps;
}

function parseSingleTokenToMidi(
  token: string,
  defaultOctave: number,
  keyPc: number,
  prevMidi: number | null
): number | null {
  const clean = token.trim();
  if (!clean) return null;

  // Numeric MIDI pitch (24..108)
  if (/^\d{2,3}$/.test(clean)) {
    const n = parseInt(clean, 10);
    if (n >= 24 && n <= 108) return n;
  }

  // Standard Western note with optional octave: C4, F#4, Bb3, E, G#
  const m = clean.match(/^([A-Ga-g])([#♯b♭]?)(-?\d)?$/);
  if (m) {
    if (m[3] !== undefined) {
      return parseNoteNameToMidi(clean, defaultOctave);
    }
    const baseMidi = parseNoteNameToMidi(clean, defaultOctave);
    if (baseMidi === null) return null;
    if (prevMidi === null) return baseMidi;
    // Choose nearest octave to previous note for smooth melodic continuity when octave omitted
    const pc = mod12(baseMidi);
    const candidates = [baseMidi - 12, baseMidi, baseMidi + 12].filter((x) => x >= 36 && x <= 96);
    let best = baseMidi;
    let bestDist = Infinity;
    for (const c of candidates) {
      if (mod12(c) !== pc) continue;
      const dist = Math.abs(c - prevMidi);
      if (dist < bestDist) {
        bestDist = dist;
        best = c;
      }
    }
    return best;
  }

  // Indian Sargam notation (Sa, Re, Ga, Ma, Pa, Dha, Ni or S R G M P D N with optional ' / . octave marks)
  const sm = clean.match(/^([A-Za-z]+)([',.]*)$/);
  if (sm) {
    const base = sm[1].toLowerCase();
    const isLowerCaseKomal =
      sm[1].length === 1 && sm[1] === sm[1].toLowerCase() && ['r', 'g', 'd', 'n'].includes(base);
    const isTivraMa = sm[1] === 'M' || base === 'ma#' || base === 'tivrama';
    let offset = SARGAM_BASE[base];
    if (offset !== undefined) {
      if (isLowerCaseKomal) offset -= 1;
      if (isTivraMa && sm[1] === 'M' && clean.includes('#')) offset += 1;
      const marks = sm[2] || '';
      let oct = defaultOctave;
      for (const ch of marks) {
        if (ch === "'") oct += 1;
        if (ch === '.') oct -= 1;
      }
      return clamp((oct + 1) * 12 + keyPc + offset, 36, 96);
    }
  }

  return null;
}

/**
 * Parses pasted piano notes in human-friendly formats:
 * - "C4 D4 E4 E4 | E4 D4 E4 F4"
 * - "C4:1/4 (C4+E4+G4):1/2 - G4:1/8"
 * - "Sa Re Ga Ma Pa Dha Ni Sa'"
 * - "60 62 64 65 67"
 */
export function parsePastedNotes(
  input: string,
  opts: { defaultOctave?: number; stepSize?: number; keyPc?: number } = {}
): ParsedPianoEvent[] {
  const defaultOctave = clamp(opts.defaultOctave ?? 4, 2, 6);
  const stepSize = clamp(opts.stepSize ?? 2, 1, 8);
  const keyPc = mod12(opts.keyPc ?? 0);

  // Normalize bracketed chords with spaces like "(C4 E4 G4)" -> "(C4+E4+G4)"
  const normalized = (input || '')
    .replace(/\(([^)]+)\)/g, (_all, inner: string) => `(${inner.trim().replace(/[\s,]+/g, '+')})`)
    .replace(/\[([^\]]+)\]/g, (_all, inner: string) => `(${inner.trim().replace(/[\s,]+/g, '+')})`)
    .replace(/\|/g, ' ')
    .replace(/,/g, ' ');

  const rawTokens = normalized.split(/\s+/).filter(Boolean);
  const events: ParsedPianoEvent[] = [];
  let cursor = 0;
  let prevMidi: number | null = null;

  for (const tok of rawTokens) {
    // Check rest: "-", "_", ".", "R", "rest"
    const restMatch = tok.match(/^(?:-|_|r|rest)(?::([0-9/a-z]+))?$/i);
    if (restMatch) {
      cursor += parseDurationToken(restMatch[1], stepSize);
      continue;
    }

    // Optional duration suffix `:1/4`, `:2`, or `(2)`
    let body = tok;
    let durSteps = stepSize;
    const colonMatch = tok.match(/^(.+):([0-9/a-z]+)$/i);
    if (colonMatch) {
      body = colonMatch[1];
      durSteps = parseDurationToken(colonMatch[2], stepSize);
    }

    // Strip grouping parens around chord like "(C4+E4+G4)"
    const stripped = body.replace(/^[()[\]]+|[()[\]]+$/g, '');
    const parts = stripped.split('+').filter(Boolean);
    const midis: number[] = [];

    for (const part of parts) {
      const m = parseSingleTokenToMidi(part, defaultOctave, keyPc, prevMidi);
      if (m !== null && !midis.includes(m)) {
        midis.push(m);
      }
    }

    if (midis.length > 0) {
      midis.sort((a, b) => a - b);
      prevMidi = midis[midis.length - 1];
      const label =
        midis.length === 1
          ? midiToName(midis[0])
          : `(${midis.map((m) => midiToName(m)).join('+')})`;
      events.push({
        step: cursor,
        midis,
        durSteps,
        vel: midis.length > 1 ? 0.78 : 0.85,
        label,
      });
      cursor += durSteps;
    }
  }

  return events;
}

export function formatNotesToString(
  notes: { step: number; midi: number; durSteps?: number }[],
  defaultStepSize = 2
): string {
  if (!notes.length) return '';
  const sorted = [...notes].sort((a, b) => a.step - b.step || a.midi - b.midi);

  // Group simultaneous notes into chords
  const groups: { step: number; midis: number[]; durSteps: number }[] = [];
  for (const n of sorted) {
    const last = groups[groups.length - 1];
    if (last && Math.abs(last.step - n.step) < 0.25) {
      if (!last.midis.includes(n.midi)) last.midis.push(n.midi);
    } else {
      groups.push({
        step: Math.round(n.step),
        midis: [n.midi],
        durSteps: clamp(Math.round(n.durSteps ?? defaultStepSize), 1, 16),
      });
    }
  }

  const durLabel = (d: number) => {
    if (d === 1) return ':1/16';
    if (d === 2) return ':1/8';
    if (d === 4) return ':1/4';
    if (d === 8) return ':1/2';
    if (d === 16) return ':1';
    return `:${d}`;
  };

  const parts: string[] = [];
  let lastBar = 0;
  for (const g of groups) {
    const bar = Math.floor(g.step / 16);
    if (bar > lastBar && parts.length > 0) {
      parts.push('|');
      lastBar = bar;
    }
    const pitchStr =
      g.midis.length === 1
        ? midiToName(g.midis[0])
        : `(${g.midis.map((m) => midiToName(m)).join('+')})`;
    const suffix = g.durSteps !== defaultStepSize ? durLabel(g.durSteps) : '';
    parts.push(`${pitchStr}${suffix}`);
  }
  return parts.join(' ');
}

export const SAMPLE_PASTE_MELODIES: { label: string; notes: string; bpm?: number }[] = [
  {
    label: 'Jana Gana Mana (Opening)',
    notes:
      'C4:1/8 D4:1/8 E4:1/8 E4:1/8 E4:1/8 E4:1/8 E4:1/8 E4:1/8 | E4:1/8 E4:1/8 D4:1/8 E4:1/8 F4:1/4 | E4:1/8 E4:1/8 E4:1/8 D4:1/8 D4:1/8 D4:1/8 B3:1/8 D4:1/8 C4:1/2',
    bpm: 92,
  },
  {
    label: 'Für Elise (Opening)',
    notes:
      'E5:1/8 D#5:1/8 E5:1/8 D#5:1/8 E5:1/8 B4:1/8 D5:1/8 C5:1/8 | A4:1/4 -:1/8 C4:1/8 E4:1/8 A4:1/8 | B4:1/4 -:1/8 E4:1/8 G#4:1/8 B4:1/8 | C5:1/2',
    bpm: 112,
  },
  {
    label: 'Warm Piano Arpeggio',
    notes:
      '(C4+E4+G4+B4):1/4 C4:1/8 E4:1/8 G4:1/8 B4:1/8 C5:1/4 | (F3+A3+C4+E4):1/4 F4:1/8 A4:1/8 C5:1/8 A4:1/8 G4:1/2',
    bpm: 96,
  },
];
