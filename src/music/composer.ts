import type {
  ChordInfo,
  CompositionSpec,
  DrumEditsMap,
  DrumLaneId,
  GeneratedSong,
  LeadPhraseNote,
  ManualNoteEdit,
  SectionBlockSpec,
  SectionPlan,
  SectionType,
  SongEvent,
  TrackId,
} from '../types/music';
import { fillPatches, normalizeSpec } from './promptParser';
import { findInstrumentItem } from './instrumentCatalog';
import { DRUM_LANES, GLIDE_PATCHES, PROGS, STYLES, TRACKS, type StyleDef } from './styles';
import {
  buildChord,
  clamp,
  lerp,
  makeRng,
  mod12,
  nearestIdx,
  nearestMidi,
  NOTE_NAMES,
  notePool,
  pentFor,
  SCALE_LABEL,
  SCALES,
  voiceChord,
  type Rng,
} from './theory';

const SECTION_PLANS: Record<number, [SectionType, number][]> = {
  8: [
    ['intro', 2],
    ['verse', 2],
    ['chorus', 4],
  ],
  12: [
    ['intro', 2],
    ['verse', 4],
    ['chorus', 4],
    ['outro', 2],
  ],
  16: [
    ['intro', 4],
    ['verse', 4],
    ['chorus', 4],
    ['outro', 4],
  ],
  24: [
    ['intro', 4],
    ['verse', 6],
    ['chorus', 8],
    ['break', 2],
    ['outro', 4],
  ],
  32: [
    ['intro', 4],
    ['verse', 8],
    ['chorus', 8],
    ['break', 4],
    ['chorus', 4],
    ['outro', 4],
  ],
  48: [
    ['intro', 4],
    ['verse', 8],
    ['chorus', 8],
    ['verse', 8],
    ['chorus', 8],
    ['break', 4],
    ['chorus', 4],
    ['outro', 4],
  ],
  64: [
    ['intro', 8],
    ['verse', 8],
    ['chorus', 8],
    ['verse', 8],
    ['bridge', 8],
    ['chorus', 8],
    ['chorus', 8],
    ['outro', 8],
  ],
};

const LAYER_BASE: Record<SectionType, Record<'drums' | 'bass' | 'chords' | 'pad' | 'arp' | 'lead', number>> = {
  intro: { drums: 0.55, bass: 0.35, chords: 0.75, pad: 0.9, arp: 0.5, lead: 0 },
  verse: { drums: 1, bass: 1, chords: 1, pad: 0.6, arp: 0.55, lead: 0.55 },
  chorus: { drums: 1, bass: 1, chords: 1, pad: 0.9, arp: 0.7, lead: 1 },
  break: { drums: 0, bass: 0, chords: 0.75, pad: 1, arp: 0.85, lead: 0.55 },
  bridge: { drums: 0.75, bass: 0.85, chords: 1, pad: 0.85, arp: 0.5, lead: 0.75 },
  outro: { drums: 0.35, bass: 0.25, chords: 0.8, pad: 1, arp: 0.45, lead: 0 },
};

const SECTION_INTENSITY: Record<SectionType, number> = {
  intro: 0.42,
  verse: 0.68,
  chorus: 1,
  break: 0.45,
  bridge: 0.76,
  outro: 0.34,
};

const DRUM_INCLUDE: Record<
  SectionType,
  { kick: number; snare: number; clap: number; hat: 'lite' | 'auto' | 'dense'; ohat: number; perc: number }
> = {
  intro: { kick: 0.85, snare: 0, clap: 0, hat: 'lite', ohat: 0, perc: 0 },
  verse: { kick: 1, snare: 1, clap: 1, hat: 'auto', ohat: 0.55, perc: 0.55 },
  chorus: { kick: 1, snare: 1, clap: 1, hat: 'dense', ohat: 1, perc: 0.85 },
  break: { kick: 0, snare: 0, clap: 0, hat: 'lite', ohat: 0, perc: 0 },
  bridge: { kick: 0.65, snare: 1, clap: 1, hat: 'lite', ohat: 0, perc: 1 },
  outro: { kick: 0.9, snare: 0, clap: 0, hat: 'lite', ohat: 0, perc: 0 },
};

const VEL_CHAR: Record<string, number> = { X: 1, x: 0.82, o: 0.56, g: 0.32 };
const patVel = (str: string, stepsPerBar = 16): number[] =>
  Array.from({ length: stepsPerBar }, (_, i) => VEL_CHAR[str[i]] || 0);
const zerosBar = (stepsPerBar = 16): number[] => Array(stepsPerBar).fill(0);

const WALTZ_PAT: Record<DrumLaneId, string> = {
  kick: 'X...........',
  snare: '....o...o...',
  clap: '............',
  hat: 'x.o.x.o.x.o.',
  ohat: '............',
  perc: '....x...x...',
};

const SIX_EIGHT_PAT: Record<DrumLaneId, string> = {
  kick: 'X.....o.....',
  snare: '......X.....',
  clap: '......o.....',
  hat: 'x.o.o.x.o.o.',
  ohat: '....o.....o.',
  perc: '..x..o..x..o',
};

function secLabel(type: SectionType, seen: Record<string, number>, st: StyleDef): string {
  const n = (seen[type] = (seen[type] || 0) + 1);
  if (st.names?.[type]) {
    const base = st.names[type];
    return type === 'chorus' && n > 1 ? `${base} ${n}` : base;
  }
  const base = st.edm ? ({ verse: 'Build', chorus: 'Drop' } as Record<string, string>)[type] || type : type;
  const cap = base[0].toUpperCase() + base.slice(1);
  return (type === 'verse' || type === 'chorus') && n > 1 ? `${cap} ${n}` : cap;
}

function makeProgression(spec: CompositionSpec, st: StyleDef, rh: Rng, ext: number, forBridge = false): ChordInfo[] {
  const custom = forBridge ? spec.bridgeProgression : spec.progression;
  let degs: number[];
  if (custom && custom.length >= 2) {
    degs = custom.slice();
  } else {
    const pool = (st.progs && st.progs[spec.scale]) || PROGS[spec.scale] || PROGS.minor;
    degs = rh.pick(pool).slice();
  }
  const domLast = Boolean(st.turnaround && !forBridge && degs.length === 4);
  return degs.map((d, i) => buildChord(spec.keyPc, spec.scale, d, ext, domLast && i === degs.length - 1));
}

function makeFill(style: StyleDef, rd: Rng, big: boolean, stepsPerBar = 16) {
  const kind = style.drums.fill;
  if (kind === 'none') return null;
  if (stepsPerBar === 12) {
    const ev = big
      ? [
          { lane: 'snare' as DrumLaneId, t: 8, v: 0.55 },
          { lane: 'perc' as DrumLaneId, t: 9, v: 0.65 },
          { lane: 'snare' as DrumLaneId, t: 10, v: 0.78 },
          { lane: 'perc' as DrumLaneId, t: 11, v: 0.88 },
        ]
      : [
          { lane: 'snare' as DrumLaneId, t: 9, v: 0.5 },
          { lane: 'snare' as DrumLaneId, t: 10, v: 0.68 },
          { lane: 'perc' as DrumLaneId, t: 11, v: 0.82 },
        ];
    return { from: big ? 8 : 9, mute: ['hat', 'ohat'] as DrumLaneId[], events: ev };
  }
  if (kind === 'tabla') {
    const seq: [DrumLaneId, number][] = [
      ['snare', 0.95],
      ['kick', 0.7],
      ['hat', 0.72],
      ['hat', 0.58],
      ['perc', 0.82],
      ['hat', 0.58],
      ['kick', 0.78],
      ['snare', 0.95],
    ];
    const from = big ? 8 : 12;
    return {
      from,
      mute: DRUM_LANES.slice(),
      events: seq.slice(from - 8).map(([lane, v], i) => ({ lane, t: from + i, v })),
    };
  }
  if (kind === 'roll') {
    const lane: DrumLaneId = style.drums.clap.length && !style.drums.snare.length ? 'clap' : 'snare';
    const from = big ? 8 : 12;
    const step = big ? 1 : rd() < 0.5 ? 0.5 : 1;
    const count = Math.floor((16 - from) / step);
    const ev = Array.from({ length: count }, (_, i) => ({
      lane,
      t: from + i * step,
      v: lerp(0.35, 0.92, count === 1 ? 1 : i / (count - 1)),
    }));
    return { from, mute: ['hat', 'ohat'] as DrumLaneId[], events: ev };
  }
  if (kind === 'snare') {
    const ev = big
      ? [
          { lane: 'snare' as DrumLaneId, t: 10, v: 0.48 },
          { lane: 'snare' as DrumLaneId, t: 12, v: 0.62 },
          { lane: 'snare' as DrumLaneId, t: 14, v: 0.55 },
          { lane: 'snare' as DrumLaneId, t: 15, v: 0.45 },
        ]
      : [
          { lane: 'snare' as DrumLaneId, t: 13, v: 0.38 },
          { lane: 'snare' as DrumLaneId, t: 14.5, v: 0.58 },
          { lane: 'snare' as DrumLaneId, t: 15, v: 0.78 },
        ];
    return { from: big ? 10 : 13, mute: [] as DrumLaneId[], events: ev };
  }
  const steps = big ? [8, 10, 12, 13, 14, 15] : [12, 13, 14, 15];
  return {
    from: steps[0],
    mute: ['hat', 'ohat'] as DrumLaneId[],
    events: steps.map((t, i) => ({
      lane: 'perc' as DrumLaneId,
      t,
      v: lerp(0.55, 0.92, i / (steps.length - 1)),
      p: i / (steps.length - 1),
    })),
  };
}

function hitAt(
  pat: string,
  s: number,
  bar: number,
  style: StyleDef,
  rng: Rng,
  complexity: number,
  stepsPerBar = 16
): { v: number; d: number } | null {
  const ch = pat[s];
  if (!ch || ch === '.') return null;
  if (ch === 'o' && bar % 2 === 0 && rng() > 0.35 + complexity * 0.45) return null;
  if (ch === 'g' && rng() > 0.4 + complexity * 0.4) return null;
  let d = 1;
  for (let k = s + 1; k < stepsPerBar && pat[k] === '.'; k++) d++;
  if (style.indian && d > 1) d = Math.max(d, 2);
  return { v: ch === 'X' ? 1 : ch === 'x' ? 0.8 : ch === 'o' ? 0.62 : 0.45, d };
}

function pickBassNote(
  style: StyleDef,
  ch: ChordInfo,
  nextCh: ChordInfo,
  beat: number,
  _bar: number,
  rng: Rng
): number {
  const lo = style.bass.range[0];
  const hi = style.bass.range[1];
  const clampBass = (m: number) => {
    let x = nearestMidi(m % 12, (lo + hi) / 2);
    while (x < lo) x += 12;
    while (x > hi) x -= 12;
    return x;
  };
  if (style.bass.kind === 'walk') {
    if (beat === 0) return clampBass(ch.rootPc);
    if (beat === 3) return clampBass(nextCh.rootPc + (rng.chance(0.5) ? 1 : -1));
    const idx = beat === 1 ? 1 : 2;
    return clampBass(ch.rootPc + (ch.ints[idx] ?? 7));
  }
  if (style.bass.kind === 'oct' && beat % 2 === 1) return clampBass(ch.rootPc) + 12;
  if (beat >= 2 && rng.chance(0.24)) return clampBass(ch.rootPc + 7);
  return clampBass(ch.rootPc);
}

function finalizeSong(song: GeneratedSong): void {
  const spb = song.stepsPerBar || 16;
  const secFade = (step: number) => {
    const bar = Math.floor(step / spb);
    const out = song.sections[song.sections.length - 1];
    if (out && out.type === 'outro' && bar >= out.start) {
      const f = (step - out.start * spb) / Math.max(1, out.bars * spb);
      return 1 - 0.55 * f;
    }
    return 1;
  };
  song.fadeAt = secFade;
  for (const t of TRACKS) {
    song.tracks[t].sort((a, b) => a.t - b.t || a.n - b.n);
  }
}

export function buildDrumEvents(song: GeneratedSong): void {
  const out: SongEvent[] = [];
  const spb = song.stepsPerBar || 16;
  const primaryKit = song.spec.kit || STYLES[song.spec.genre]?.kit;
  const secKits = (song.spec.secondaryKits || []).filter((k) => Boolean(k) && k !== primaryKit);

  const pickKitForEvent = (lane: DrumLaneId, bi: number): string | undefined => {
    if (secKits.length === 0) return undefined;
    if (secKits.length === 1) {
      // 2-kit ensemble: primary drives deep foundation (kick/snare), secondary colors treble/accents
      if (lane === 'clap' || lane === 'perc' || lane === 'ohat' || (lane === 'hat' && bi % 2 === 1)) {
        return secKits[0];
      }
      return primaryKit;
    }
    // 3+ kit ensemble (e.g. dhol + damru + tabla): weave all kits distinctly across rhythm lanes
    if (lane === 'kick') return primaryKit;
    if (lane === 'snare') return bi % 2 === 1 ? secKits[1] : primaryKit;
    if (lane === 'clap' || lane === 'perc') return secKits[0];
    if (lane === 'hat' || lane === 'ohat') return secKits[1];
    return secKits[bi % secKits.length];
  };

  for (const sec of song.sections) {
    if (!sec.layers.drums) continue;
    for (let bi = 0; bi < sec.bars; bi++) {
      const base = (sec.start + bi) * spb;
      const pat = bi % 2 === 1 ? sec.drums.alt : sec.drums.base;
      const fill = sec.drums.fills[bi];
      for (const lane of DRUM_LANES) {
        const arr = pat[lane];
        for (let s = 0; s < spb; s++) {
          const v = arr[s];
          if (!v) continue;
          if (fill && s >= fill.from && fill.mute.includes(lane)) continue;
          const t = base + s;
          const kit = pickKitForEvent(lane, bi);
          out.push({
            t,
            d: 0.5,
            n: 0,
            lane,
            ...(kit ? { kit } : {}),
            v: clamp(v * (lane === 'kick' ? 1 : 0.85 + 0.15 * sec.inten), 0.05, 0.95),
            track: 'drums',
          });
        }
      }
      if (fill) {
        for (const e of fill.events) {
          if (e.t >= spb) continue;
          const kit = pickKitForEvent(e.lane, bi);
          out.push({
            t: base + e.t,
            d: 0.5,
            n: 0,
            lane: e.lane,
            ...(kit ? { kit } : {}),
            v: clamp(e.v, 0.05, 0.95),
            p: e.p,
            track: 'drums',
          });
        }
      }
    }
  }
  song.tracks.drums = out;
}

export function rebuildDrums(song: GeneratedSong): void {
  buildDrumEvents(song);
  finalizeSong(song);
}

export function applyDrumEdits(song: GeneratedSong, edits: DrumEditsMap): void {
  if (!edits) return;
  for (const k of Object.keys(edits)) {
    const parts = k.split(':');
    const sec = song.sections[Number(parts[0])];
    if (!sec) continue;
    const targets: ('base' | 'alt')[] =
      parts[1] === 'a' ? ['alt'] : parts[1] === 'b' ? ['base'] : ['base', 'alt'];
    for (const lane of Object.keys(edits[k])) {
      const dl = lane as DrumLaneId;
      if (!sec.drums.base[dl]) continue;
      for (const st of Object.keys(edits[k][lane])) {
        const v = edits[k][lane][st];
        for (const tg of targets) sec.drums[tg][dl][Number(st)] = v;
        sec.layers.drums = true;
      }
    }
  }
}

const CULTURAL_ACOUSTIC_KITS = new Set([
  'damru', 'dhol', 'tabla', 'pakhawaj', 'mridangam', 'dholak', 'nagara', 'duff',
  'ghatam', 'kanjira', 'manjira', 'khartal', 'djembe', 'darbuka', 'gamelan', 'taiko', 'timpani',
]);

const CULTURAL_ACOUSTIC_LEADS = new Set([
  'sitar', 'surbahar', 'sarod', 'veena', 'rudraveena', 'santoor', 'bansuri', 'shehnai',
  'nadaswaram', 'pungi', 'shankh', 'sarangi', 'dilruba', 'ravanahatha', 'harmonium',
  'oud', 'kora', 'guzheng', 'pipa', 'erhu', 'saz', 'cimbalom', 'qanun', 'duduk', 'sheng',
  'panflute', 'didgeridoo', 'handpan', 'singingbowl', 'kalimba', 'marimba', 'bagpipes', 'nylon',
  'tumbi', 'rabab', 'algoza', 'bouzouki', 'koto', 'shakuhachi', 'bandoneon',
]);

export function generateSong(
  rawSpec: CompositionSpec,
  seed: string,
  variants: Record<string, number> = {},
  drumEdits: DrumEditsMap = {},
  manualNotes: ManualNoteEdit[] = []
): GeneratedSong {
  const spec = fillPatches(normalizeSpec(rawSpec), seed);
  const style = STYLES[spec.genre];
  const stepsPerBar = spec.timeSignature === '3/4' || spec.timeSignature === '6/8' ? 12 : 16;
  const ext = spec.chordQuality === 'ninth' ? 2 : spec.chordQuality === 'seventh' ? 1 : 0;

  const rh = makeRng(`${seed}|${spec.prompt || ''}`, 'harmony', variants.harmony || 0);
  const promptSeed = spec.prompt ? `${seed}|${spec.prompt}` : seed;
  const mainProg = makeProgression(spec, style, rh, ext, false);
  const bridgeProg = makeProgression(spec, style, rh, ext, true);

  const plan: [SectionType, number][] =
    spec.customSections && spec.customSections.length > 0
      ? spec.customSections.map((s) => [s.type, s.bars])
      : SECTION_PLANS[spec.bars] || SECTION_PLANS[32];
  const seen: Record<string, number> = {};
  const sections: SectionPlan[] = [];
  let cursorBar = 0;

  const exp = spec.explicitLayers || {};
  const isSoloOrPureLead =
    exp.chords === false || exp.drums === false || style.indian || spec.genre === 'classical' || Boolean(style.noDrums);

  plan.forEach(([type, bars], idx) => {
    const baseLayers = (style.layers && style.layers[type]) || LAYER_BASE[type];
    const typeOv = spec.sectionOverrides?.[type];
    const idxOv = spec.sectionIndexOverrides?.[idx];
    const secOv = typeOv || idxOv ? { ...(typeOv || {}), ...(idxOv || {}) } : undefined;
    const baseInten = secOv?.intensity ?? SECTION_INTENSITY[type];
    const inten = clamp(baseInten * (0.72 + 0.28 * spec.energy), 0.18, 1);

    const resolveLayer = (k: 'bass' | 'chords' | 'pad' | 'arp' | 'lead') => {
      // Never let genre/AI sectionOverrides re-enable an instrument excluded in Pure mode unless manually overridden per section index
      if (exp[k] === false && idxOv?.[k] !== true) return false;
      if (typeof secOv?.[k] === 'boolean') return secOv[k]!;
      // Never let style.mul === 0 mute an instrument explicitly requested in the prompt!
      if (exp[k] === true) {
        if (k === 'lead' && (type === 'intro' || type === 'outro')) {
          return Boolean(secOv?.lead ?? true);
        }
        return baseLayers[k] > 0.05 || type === 'chorus' || type === 'verse' || Boolean(spec.exactMelody?.length);
      }
      return baseLayers[k] > 0.1 && (style.mul[k] ?? 1) > 0;
    };

    const drumsEnabled =
      typeof secOv?.drums === 'boolean'
        ? spec.drums && secOv.drums
        : spec.drums &&
          exp.drums !== false &&
          baseLayers.drums > 0.15 &&
          ((style.mul.drums ?? 1) > 0 || exp.drums === true);

    const layers = {
      drums: drumsEnabled,
      bass: spec.exactBass?.length && exp.bass !== false ? true : resolveLayer('bass'),
      chords: resolveLayer('chords'),
      pad: resolveLayer('pad'),
      arp: resolveLayer('arp'),
      lead: resolveLayer('lead'),
    };

    const cBars = spec.exactChords?.length
      ? 1
      : spec.chordBars || (type === 'bridge' ? 2 : rh.pick(style.chordBars));
    const prog = type === 'bridge' || type === 'break' ? bridgeProg : mainProg;
    const numChords = Math.max(1, Math.ceil(bars / cBars));
    const lastExactChordBar = spec.exactChords?.length
      ? spec.exactChords[spec.exactChords.length - 1].bar
      : 0;
    const exactChordSpanBars =
      lastExactChordBar <= 1 ? 2 : Math.ceil((lastExactChordBar + 1) / 4) * 4;
    const chords = Array.from({ length: numChords }, (_, i) => {
      if (spec.exactChords?.length) {
        const targetBar = (cursorBar + i) % exactChordSpanBars;
        let ec = spec.exactChords[0];
        for (const cand of spec.exactChords) {
          if (cand.bar <= targetBar) ec = cand;
        }
        return {
          deg: 0,
          rootPc: ec.rootPc,
          ints: ec.ints,
          pcs: ec.ints.map((iv) => mod12(ec.rootPc + iv)),
          name: ec.name,
          dominant: ec.ints.includes(10) && ec.ints.includes(4),
        };
      }
      return prog[i % prog.length];
    });
    sections.push({
      idx,
      type,
      name: secLabel(type, seen, style),
      start: cursorBar,
      bars,
      inten,
      layers,
      chords,
      chordStepBars: cBars,
      drums: { base: {} as Record<DrumLaneId, number[]>, alt: {} as Record<DrumLaneId, number[]>, fills: {}, twoBar: false },
    });
    cursorBar += bars;
  });

  const T = cursorBar * stepsPerBar;
  const tracks: Record<TrackId, SongEvent[]> = {
    drums: [],
    bass: [],
    chords: [],
    pad: [],
    arp: [],
    lead: [],
    fx: [],
  };

  const song: GeneratedSong = {
    spec,
    seed,
    bars: cursorBar,
    stepsPerBar,
    T,
    sections,
    tracks,
    chordAt: (step: number) => {
      const bar = Math.floor(clamp(step, 0, Math.max(0, T - 1)) / stepsPerBar);
      const sec =
        sections.find((s) => bar >= s.start && bar < s.start + s.bars) || sections[sections.length - 1];
      const relBar = Math.max(0, bar - sec.start);
      const ci = Math.floor(relBar / sec.chordStepBars) % sec.chords.length;
      return sec.chords[ci] || mainProg[0];
    },
    fadeAt: () => 1,
  };

  // Generate Drums (respecting time signature 3/4 & 6/8, customDrumPattern, or Damru kit patterns)
  const rd = makeRng(promptSeed, 'drums', variants.drums || 0);
  const useDamruPattern = spec.kit === 'damru' && !spec.customDrumPattern;
  const damruPat = {
    kick: 'X..x..X..x..X.x.',
    snare: '..x...o...x...o.',
    clap: '.x..x..x..x..x..',
    hat: 'xoxoxoxoxoxoxoxo',
    ohat: '......o.......o.',
    perc: '...x.x...x.x.x.x',
  };
  if (stepsPerBar === 12 && !spec.customDrumPattern && !useDamruPattern) {
    const meterMap = spec.timeSignature === '6/8' ? SIX_EIGHT_PAT : WALTZ_PAT;
    const forceFullDrums = exp.drums === true;
    sections.forEach((sec, si) => {
      const inc = DRUM_INCLUDE[sec.type];
      const base: Record<DrumLaneId, number[]> = {
        kick: spec.drums && (forceFullDrums || inc.kick >= 0.5) ? patVel(meterMap.kick, 12) : zerosBar(12),
        snare: spec.drums && (forceFullDrums || inc.snare >= 0.5) ? patVel(meterMap.snare, 12) : zerosBar(12),
        clap: spec.drums && (forceFullDrums || inc.clap >= 0.5) ? patVel(meterMap.clap, 12) : zerosBar(12),
        hat: spec.drums ? patVel(meterMap.hat, 12) : zerosBar(12),
        ohat: spec.drums && (forceFullDrums || inc.ohat >= 0.5) ? patVel(meterMap.ohat, 12) : zerosBar(12),
        perc: spec.drums && (forceFullDrums || inc.perc >= 0.5) ? patVel(meterMap.perc, 12) : zerosBar(12),
      };
      const alt: Record<DrumLaneId, number[]> = {
        kick: base.kick.slice(),
        snare: base.snare.slice(),
        clap: base.clap.slice(),
        hat: base.hat.slice(),
        ohat: base.ohat.slice(),
        perc: base.perc.slice(),
      };
      const fills: SectionPlan['drums']['fills'] = {};
      if (si < sections.length - 1 && sec.type !== 'break' && sec.bars > 0) {
        const f = makeFill(style, rd, sec.bars >= 4, 12);
        if (f) fills[sec.bars - 1] = f;
      }
      sec.drums = { base, alt, fills, twoBar: false };
    });
  } else if (style.drums.sets && !spec.customDrumPattern && !useDamruPattern) {
    const set = rd.pick(style.drums.sets);
    sections.forEach((sec, si) => {
      const base = {} as Record<DrumLaneId, number[]>;
      const alt = {} as Record<DrumLaneId, number[]>;
      for (const l of DRUM_LANES) {
        base[l] = spec.drums ? patVel(set.base[l] || '................', stepsPerBar) : zerosBar(stepsPerBar);
        alt[l] = spec.drums ? (set.alt ? patVel(set.alt[l] || '................', stepsPerBar) : base[l].slice()) : zerosBar(stepsPerBar);
      }
      const fills: SectionPlan['drums']['fills'] = {};
      for (let bi = 0; bi < sec.bars; bi++) {
        if (bi === sec.bars - 1 && si < sections.length - 1 && sec.type !== 'intro') {
          const f = makeFill(style, rd, sec.bars >= 4, stepsPerBar);
          if (f) fills[bi] = f;
        }
      }
      sec.drums = { base, alt, fills, twoBar: Boolean(set.alt) };
    });
  } else {
    const D = style.drums;
    const pickStr = (list: string[], custom?: string) =>
      custom && custom.length >= stepsPerBar ? custom : list.length ? rd.pick(list) : '................';
    const srcCustom = spec.customDrumPattern || (useDamruPattern ? damruPat : undefined);
    const ch = {
      kick: pickStr(D.kick, srcCustom?.kick),
      snare: pickStr(D.snare, srcCustom?.snare),
      clap: pickStr(D.clap, srcCustom?.clap),
      hatL: pickStr(D.hatL, srcCustom?.hat),
      hatD: pickStr(D.hatD, srcCustom?.hat),
      ohat: pickStr(D.ohat, srcCustom?.ohat),
      perc: pickStr(D.perc, srcCustom?.perc),
    };
    sections.forEach((sec, si) => {
      const inc = DRUM_INCLUDE[sec.type];
      const forceFullDrums =
        exp.drums === true ||
        spec.kit === 'damru' ||
        Boolean(spec.secondaryKits?.length) ||
        Boolean(spec.customDrumPattern);
      const hatMode = inc.hat === 'auto' ? (sec.inten > 0.62 ? 'dense' : 'lite') : inc.hat;
      const base: Record<DrumLaneId, number[]> = {
        kick: spec.drums && (forceFullDrums || inc.kick >= 0.5) ? patVel(ch.kick, stepsPerBar) : zerosBar(stepsPerBar),
        snare: spec.drums && (forceFullDrums || inc.snare >= 0.5) ? patVel(ch.snare, stepsPerBar) : zerosBar(stepsPerBar),
        clap: spec.drums && (forceFullDrums || inc.clap >= 0.5) ? patVel(ch.clap, stepsPerBar) : zerosBar(stepsPerBar),
        hat: spec.drums ? patVel(hatMode === 'dense' || forceFullDrums ? ch.hatD : ch.hatL, stepsPerBar) : zerosBar(stepsPerBar),
        ohat: spec.drums && (forceFullDrums || inc.ohat >= 0.5) ? patVel(ch.ohat, stepsPerBar) : zerosBar(stepsPerBar),
        perc: spec.drums && (forceFullDrums || inc.perc >= 0.5) ? patVel(ch.perc, stepsPerBar) : zerosBar(stepsPerBar),
      };
      const alt: Record<DrumLaneId, number[]> = {
        kick: base.kick.slice(),
        snare: base.snare.slice(),
        clap: base.clap.slice(),
        hat: base.hat.slice(),
        ohat: base.ohat.slice(),
        perc: base.perc.slice(),
      };
      if (spec.drums && !forceFullDrums && rd.chance(0.55) && base.kick.some(Boolean)) {
        const cands = [7, 10, 14].filter((s) => s < stepsPerBar && !alt.kick[s]);
        if (cands.length) alt.kick[rd.pick(cands)] = 0.55;
      }
      const fills: SectionPlan['drums']['fills'] = {};
      for (let bi = 0; bi < sec.bars; bi++) {
        const isLast = bi === sec.bars - 1 && si < sections.length - 1;
        if (isLast && sec.type !== 'break') {
          const f = makeFill(style, rd, sec.bars >= 4, stepsPerBar);
          if (f) fills[bi] = f;
        }
      }
      sec.drums = { base, alt, fills, twoBar: false };
    });
  }
  applyDrumEdits(song, drumEdits);
  buildDrumEvents(song);

  // Bass (exact decoded bassline when provided, else groove approach pickups on chord transitions)
  const rb = makeRng(promptSeed, 'bass', variants.bass || 0);
  const bassPat =
    (stepsPerBar === 16 ? spec.bassPattern16 : undefined) ||
    (stepsPerBar === 12 ? 'X...o...o...' : rb.pick(style.bass.rhythms));
  const grooveGenres = new Set(['neosoul', 'lofi', 'jazz', 'bossa', 'afrobeat', 'pop', 'boombap']);
  const bassSlidePatch =
    Boolean(style.bass.slide) ||
    spec.patches.bass === 'sub808' ||
    spec.patches.bass === 'fretless' ||
    spec.patches.bass === 'moogbass';

  if (spec.exactBass && spec.exactBass.length > 0) {
    const rawSortedBass = [...spec.exactBass].sort((a, b) => a.step - b.step);
    const minBassStep = Math.max(0, rawSortedBass[0]?.step ?? 0);
    const bassBarShift = minBassStep >= stepsPerBar ? Math.floor(minBassStep / stepsPerBar) * stepsPerBar : 0;
    const sortedExactBass = rawSortedBass.map((n) => ({
      ...n,
      step: Math.max(0, n.step - bassBarShift),
    }));
    const maxBassStep = Math.max(...sortedExactBass.map((n) => n.step + n.durSteps));
    const rawBassBars = Math.max(1, Math.ceil(maxBassStep / stepsPerBar));
    const spanBars = rawBassBars <= 2 ? rawBassBars : rawBassBars <= 4 ? 4 : Math.ceil(rawBassBars / 2) * 2;
    const spanSteps = spanBars * stepsPerBar;
    let prevExactBassMidi: number | null = null;
    let prevExactBassEnd = -999;

    for (let offset = 0; offset < T; offset += spanSteps) {
      for (let i = 0; i < sortedExactBass.length; i++) {
        const note = sortedExactBass[i];
        const absStep = offset + note.step;
        if (absStep >= T) continue;

        const secForStep =
          sections.find((s) => absStep >= s.start * stepsPerBar && absStep < (s.start + s.bars) * stepsPerBar) ||
          sections[0];
        if (secForStep && !secForStep.layers.bass) continue;

        const nextNote = sortedExactBass[i + 1];
        const nextAbsStep = nextNote ? offset + nextNote.step : offset + spanSteps + (sortedExactBass[0]?.step ?? 0);
        const gapToNext = Math.max(0.5, nextAbsStep - absStep);
        const targetDur = Math.min(note.durSteps * 1.02, gapToNext * 0.96, T - absStep);
        const midi = clamp(Math.round(note.midi), 24, 72);
        const secScale = secForStep ? 0.8 + 0.2 * secForStep.inten : 1;

        const canGlide =
          bassSlidePatch &&
          prevExactBassMidi !== null &&
          prevExactBassMidi !== midi &&
          Math.abs(midi - prevExactBassMidi) <= 5 &&
          absStep - prevExactBassEnd <= 2;

        tracks.bass.push({
          t: absStep,
          d: Math.max(0.5, targetDur),
          n: midi,
          v: clamp(note.vel * secScale, 0.22, 0.9),
          track: 'bass',
          from: canGlide ? prevExactBassMidi ?? undefined : undefined,
        });

        prevExactBassMidi = midi;
        prevExactBassEnd = absStep + Math.max(0.5, targetDur);
      }
    }
  } else {
    for (const sec of sections) {
      if (!sec.layers.bass) continue;
      for (let bi = 0; bi < sec.bars; bi++) {
        const ch = sec.chords[Math.floor(bi / sec.chordStepBars) % sec.chords.length];
        const nextBar = bi + 1;
        const nextCh =
          nextBar < sec.bars
            ? sec.chords[Math.floor(nextBar / sec.chordStepBars) % sec.chords.length]
            : sec.chords[(Math.floor(bi / sec.chordStepBars) + 1) % sec.chords.length];
        let lastBarNote: number | null = null;
        let hasPickupStep = false;
        for (let s = 0; s < stepsPerBar; s++) {
          const h = hitAt(bassPat, s, bi, style, rb, spec.complexity, stepsPerBar);
          if (!h) continue;
          if (s >= stepsPerBar - 2) hasPickupStep = true;
          const note = pickBassNote(style, ch, nextCh, Math.floor(s / 4), bi, rb);
          const from =
            bassSlidePatch && lastBarNote !== null && lastBarNote !== note && Math.abs(note - lastBarNote) <= 5
              ? lastBarNote
              : undefined;
          tracks.bass.push({
            t: (sec.start + bi) * stepsPerBar + s,
            d: Math.max(0.5, h.d * style.bass.gate),
            n: note,
            v: clamp(h.v * (0.7 + 0.24 * sec.inten), 0.15, 0.88),
            track: 'bass',
            from,
          });
          lastBarNote = note;
        }

        if (
          !hasPickupStep &&
          grooveGenres.has(spec.genre) &&
          nextCh.rootPc !== ch.rootPc &&
          sec.type !== 'outro' &&
          rb.chance(0.45)
        ) {
          const lo = style.bass.range[0];
          const hi = style.bass.range[1];
          let nextRoot = nearestMidi(nextCh.rootPc, (lo + hi) / 2);
          while (nextRoot < lo) nextRoot += 12;
          while (nextRoot > hi) nextRoot -= 12;
          const approachOffset = rb.chance(0.6) ? -2 : -1;
          const pickupNote = clamp(nextRoot + approachOffset, lo, hi);
          tracks.bass.push({
            t: (sec.start + bi) * stepsPerBar + (stepsPerBar - 1),
            d: 0.95,
            n: pickupNote,
            v: clamp(0.44 * (0.75 + 0.25 * sec.inten), 0.18, 0.56),
            track: 'bass',
            from: bassSlidePatch && lastBarNote !== null ? lastBarNote : undefined,
          });
        }
      }
    }
  }

  // Chords & Pad (polyphony-scaled velocity; pure Indian acoustic voicing when non-modern)
  const rc = makeRng(promptSeed, 'chords', variants.chords || 0);
  const chordPat =
    (stepsPerBar === 16 ? spec.chordPattern16 : undefined) ||
    (stepsPerBar === 12 ? 'X...o...o...' : rc.pick(style.chords.rhythms));
  const chordsPatch = spec.patches.chords || style.chords.patch[0];
  const padPatch = spec.patches.pad || style.pad.patch[0];
  const isAcousticIndianMix = !spec.mixModern && Boolean(style.indian);
  const isPluckedIndianChords =
    isAcousticIndianMix && (chordsPatch === 'sitar' || chordsPatch === 'sarod' || chordsPatch === 'veena' || chordsPatch === 'santoor');
  let prevVoicing: { avg: number } | null = null;
  let prevChordPluckMidi: number | null = null;

  for (const sec of sections) {
    for (let bi = 0; bi < sec.bars; bi++) {
      const ch = sec.chords[Math.floor(bi / sec.chordStepBars) % sec.chords.length];
      const voiced = voiceChord(ch.ints, ch.rootPc, style.chords.center, prevVoicing);
      prevVoicing = voiced;
      const barStart = (sec.start + bi) * stepsPerBar;
      const voiceGainScale = 1 / Math.sqrt(Math.max(1, voiced.notes.length / 3));

      if (sec.layers.chords) {
        if (isPluckedIndianChords) {
          // Authentic call-and-response sitar/sarod/santoor mizrab accompaniment in raga scale rather than blocky Western chords
          const rootMid = nearestMidi(ch.rootPc, 60);
          const scInts = ch.ints;
          const motifSteps =
            stepsPerBar === 12
              ? [
                  { s: 0, iv: 0, d: 3.2, v: 0.72 },
                  { s: 4, iv: scInts[2] ?? 7, d: 2.6, v: 0.64 },
                  { s: 8, iv: scInts[1] ?? 3, d: 2.8, v: 0.66 },
                ]
              : bi % 2 === 0
                ? [
                    { s: 0, iv: 0, d: 3.4, v: 0.72 },
                    { s: 4, iv: scInts[1] ?? 3, d: 2.5, v: 0.64 },
                    { s: 6, iv: scInts[2] ?? 7, d: 2.8, v: 0.68 },
                    { s: 10, iv: 12, d: 3.2, v: 0.7 },
                    { s: 13, iv: scInts[2] ?? 7, d: 2.2, v: 0.62 },
                  ]
                : [
                    { s: 0, iv: 12, d: 3.2, v: 0.72 },
                    { s: 4, iv: scInts[2] ?? 7, d: 2.6, v: 0.66 },
                    { s: 8, iv: scInts[1] ?? 3, d: 2.6, v: 0.64 },
                    { s: 12, iv: 0, d: 3.4, v: 0.7 },
                  ];
          for (const m of motifSteps) {
            const midi = rootMid + m.iv;
            const from =
              prevChordPluckMidi !== null && prevChordPluckMidi !== midi && Math.abs(midi - prevChordPluckMidi) <= 7
                ? prevChordPluckMidi
                : undefined;
            tracks.chords.push({
              t: barStart + m.s,
              d: m.d,
              n: midi,
              v: clamp(m.v * style.chords.vel * (0.72 + 0.25 * sec.inten), 0.24, 0.76),
              track: 'chords',
              from,
              pan: 0,
            });
            prevChordPluckMidi = midi;
          }
        } else if (style.chords.mode === 'broken') {
          const cell = style.chords.cells ? rc.pick(style.chords.cells) : [0, 2, 1, 2];
          for (let s = 0; s < stepsPerBar; s += 2) {
            const idx = cell[(s / 2) % cell.length] % voiced.notes.length;
            tracks.chords.push({
              t: barStart + s,
              d: 1.8,
              n: voiced.notes[idx],
              v: clamp(style.chords.vel * (0.68 + 0.28 * sec.inten), 0.2, 0.78),
              track: 'chords',
            });
          }
        } else {
          for (let s = 0; s < stepsPerBar; s++) {
            const h = hitAt(chordPat, s, bi, style, rc, spec.complexity, stepsPerBar);
            if (!h) continue;
            const activeNotes =
              isAcousticIndianMix && chordsPatch === 'harmonium'
                ? [nearestMidi(spec.keyPc, 55), nearestMidi(spec.keyPc, 55) + 7]
                : voiced.notes;
            const spread = !isAcousticIndianMix && activeNotes.length > 1 ? 0.24 : 0;
            activeNotes.forEach((n, ni) => {
              const frac = activeNotes.length > 1 ? (ni / (activeNotes.length - 1)) * 2 - 1 : 0;
              tracks.chords.push({
                t: barStart + s + (isAcousticIndianMix ? 0 : ni * style.chords.strum),
                d: Math.max(0.75, h.d * style.chords.gate),
                n,
                v: clamp(h.v * style.chords.vel * voiceGainScale * (0.66 + 0.26 * sec.inten), 0.14, 0.74),
                track: 'chords',
                pan: frac * spread,
              });
            });
          }
        }
      }

      if (sec.layers.pad && bi % sec.chordStepBars === 0) {
        const dur = sec.chordStepBars * stepsPerBar;
        if (isAcousticIndianMix && (padPatch === 'harmonium' || padPatch === 'shrutibox')) {
          // Authentic sustained Harmonium Sa-Pa acoustic drone / swara cushion (centered, zero ping-pong stereo split)
          const sa = nearestMidi(spec.keyPc, 55);
          [sa, sa + 7].forEach((n, ni) => {
            tracks.pad.push({
              t: barStart,
              d: dur * 0.94,
              n,
              v: clamp(style.pad.vel * (ni === 0 ? 0.78 : 0.62) * (0.66 + 0.26 * sec.inten), 0.18, 0.56),
              track: 'pad',
              pan: 0,
            });
          });
        } else {
          const padNotes = voiced.notes.slice(0, 3).map((n) => (n < 54 ? n + 12 : n));
          padNotes.forEach((n, ni) => {
            tracks.pad.push({
              t: barStart,
              d: dur * 0.96,
              n,
              v: clamp(style.pad.vel * (0.62 + 0.28 * sec.inten), 0.14, 0.62),
              track: 'pad',
              pan: isAcousticIndianMix ? 0 : (ni - 1) * 0.35,
            });
          });
        }
      }
    }
  }

  // Arp / Tanpura
  const ra = makeRng(promptSeed, 'arp', variants.arp || 0);
  const arpPatch = spec.patches.arp || style.arp.patch[0];
  for (const sec of sections) {
    if (!sec.layers.arp) continue;
    if (arpPatch === 'tanpura') {
      const sa = nearestMidi(spec.keyPc, 48);
      const pa = sa + 7;
      const tanpuraStride = stepsPerBar === 12 ? 3 : 4;
      for (let bi = 0; bi < sec.bars; bi++) {
        const barStart = (sec.start + bi) * stepsPerBar;
        [pa, sa + 12, sa + 12, sa].forEach((n, i) => {
          tracks.arp.push({
            t: barStart + i * tanpuraStride,
            d: 14,
            n,
            v: clamp(style.arp.vel * 0.78, 0.32, 0.48),
            track: 'arp',
            pan: 0,
          });
        });
      }
      continue;
    }

    const mask =
      spec.arpPattern16 && spec.arpPattern16.length === 16
        ? spec.arpPattern16.toLowerCase()
        : ra.pick(style.arp.masks);
    const rate = style.arp.rate;
    const dir = ra.pick(style.arp.dir);
    for (let bi = 0; bi < sec.bars; bi++) {
      const ch = sec.chords[Math.floor(bi / sec.chordStepBars) % sec.chords.length];
      const pool: number[] = [];
      for (let oct = 0; oct < style.arp.oct; oct++) {
        ch.ints.forEach((iv) => {
          const midi = nearestMidi(ch.rootPc, style.arp.center) + iv + oct * 12;
          pool.push(midi);
        });
      }
      pool.sort((a, b) => a - b);
      if (!pool.length) continue;

      let stepIdx = 0;
      for (let s = 0; s < stepsPerBar; s += rate) {
        if (mask[s] === '.' || (!spec.arpPattern16 && mask[s] !== 'x')) continue;
        if (ra() > style.arp.prob * (0.65 + 0.35 * spec.complexity)) continue;
        let idx = stepIdx % pool.length;
        if (dir === 'updown') {
          const cycle = Math.max(1, pool.length * 2 - 2);
          const m = stepIdx % cycle;
          idx = m < pool.length ? m : cycle - m;
        } else if (dir === 'skip') {
          idx = (stepIdx * 2) % pool.length;
        }
        tracks.arp.push({
          t: (sec.start + bi) * stepsPerBar + s,
          d: Math.max(0.5, rate * style.arp.gate),
          n: pool[idx],
          v: clamp(style.arp.vel * (0.62 + 0.32 * sec.inten), 0.14, 0.72),
          track: 'arp',
          pan: Math.sin((s / stepsPerBar) * Math.PI * 2) * 0.42,
        });
        stepIdx++;
      }
    }
  }

  // Lead (Exact Transcribed Melody OR Section-Aware Verse/Chorus AI Phrases OR Expressive Algorithmic Motifs)
  const rl = makeRng(promptSeed, 'lead', variants.lead || 0);
  const L = style.lead;
  const activeLeadPatch = spec.patches.lead || L.patch[0];
  const allowLeadGlide = GLIDE_PATCHES.has(activeLeadPatch);
  const scSemis = L.pent ? pentFor(spec.scale) : SCALES[spec.scale];
  const pool = notePool(spec.keyPc, scSemis, L.range[0], L.range[1]);

  const emitPhraseSection = (sec: SectionPlan, phrase: LeadPhraseNote[]) => {
    let prevN: number | null = null;
    for (let bi = 0; bi < sec.bars; bi += 2) {
      const ch = sec.chords[Math.floor(bi / sec.chordStepBars) % sec.chords.length];
      const barStart = (sec.start + bi) * stepsPerBar;
      const secEnd = (sec.start + sec.bars) * stepsPerBar;
      const rootIdx = nearestIdx(pool, nearestMidi(ch.rootPc, L.center));
      const isSecondPass = (bi / 2) % 2 === 1;

      for (let ni = 0; ni < phrase.length; ni++) {
        const item = phrase[ni];
        const mappedStep = stepsPerBar === 12 ? Math.round((item.step * 12) / 16) : item.step;
        if (barStart + mappedStep >= secEnd) continue;
        let degOff = item.degreeOffset;
        if (isSecondPass && ni === phrase.length - 1 && rl.chance(0.55)) {
          degOff = Math.round(degOff * 0.5);
        }
        const idx = clamp(rootIdx + degOff, 0, pool.length - 1);
        const midi = pool[idx];
        const from =
          allowLeadGlide && prevN !== null && Math.abs(midi - prevN) <= 7 && Math.abs(midi - prevN) > 0 ? prevN : undefined;
        tracks.lead.push({
          t: barStart + mappedStep,
          d: clamp(item.durSteps * L.legato, 0.5, stepsPerBar),
          n: midi,
          v: clamp(item.vel * L.vel * (0.72 + 0.28 * sec.inten), 0.2, 0.88),
          track: 'lead',
          from,
        });
        prevN = midi;
      }
    }
  };

  if (spec.explicitLayers?.lead === false) {
    // Lead explicitly disabled (e.g. pure solo drum or solo bass spotlight)
  } else if (spec.exactMelody && spec.exactMelody.length > 0) {
    const rawSorted = [...spec.exactMelody].sort((a, b) => a.step - b.step);
    const minStep = Math.max(0, rawSorted[0]?.step ?? 0);
    const barShift = minStep >= stepsPerBar ? Math.floor(minStep / stepsPerBar) * stepsPerBar : 0;
    const sortedExact = rawSorted.map((n) => ({
      ...n,
      step: Math.max(0, n.step - barShift),
    }));
    const maxStep = Math.max(...sortedExact.map((n) => n.step + n.durSteps));
    const rawBars = Math.max(1, Math.ceil(maxStep / stepsPerBar));
    const spanBars = rawBars <= 2 ? rawBars : rawBars <= 4 ? 4 : Math.ceil(rawBars / 2) * 2;
    const spanSteps = spanBars * stepsPerBar;
    let prevExactMidi: number | null = null;
    let prevExactEnd = -999;

    for (let offset = 0; offset < T; offset += spanSteps) {
      for (let i = 0; i < sortedExact.length; i++) {
        const note = sortedExact[i];
        const absStep = offset + note.step;
        if (absStep >= T) continue;

        const nextNote = sortedExact[i + 1];
        const nextAbsStep = nextNote ? offset + nextNote.step : offset + spanSteps + (sortedExact[0]?.step ?? 0);
        const gapToNext = Math.max(0.5, nextAbsStep - absStep);
        const targetDur = Math.min(note.durSteps * 1.04, gapToNext * 0.96, T - absStep);
        const midi = clamp(Math.round(note.midi), 24, 108);

        const secForStep =
          sections.find((s) => absStep >= s.start * stepsPerBar && absStep < (s.start + s.bars) * stepsPerBar) ||
          sections[0];
        const secScale = secForStep ? 0.84 + 0.16 * secForStep.inten : 1;

        const canGlide =
          allowLeadGlide &&
          prevExactMidi !== null &&
          prevExactMidi !== midi &&
          Math.abs(midi - prevExactMidi) <= 5 &&
          absStep - prevExactEnd <= 2;

        tracks.lead.push({
          t: absStep,
          d: Math.max(0.5, targetDur),
          n: midi,
          v: clamp(note.vel * secScale, 0.25, 0.92),
          track: 'lead',
          from: canGlide ? prevExactMidi ?? undefined : undefined,
        });

        prevExactMidi = midi;
        prevExactEnd = absStep + Math.max(0.5, targetDur);
      }
    }
  } else if (pool.length > 0 && (spec.verseLeadPhrase?.length || spec.chorusLeadPhrase?.length || spec.leadPhrase?.length)) {
    for (const sec of sections) {
      if (!sec.layers.lead) continue;
      const phrase =
        sec.type === 'chorus'
          ? spec.chorusLeadPhrase || spec.leadPhrase || spec.verseLeadPhrase!
          : spec.verseLeadPhrase || spec.leadPhrase || spec.chorusLeadPhrase!;
      emitPhraseSection(sec, phrase);
    }
  } else if (pool.length > 0) {
    // Structured 2-bar call-and-response motifs so algorithmic/variation tracks play coherent hooks
    const rPat = rl.pick(L.rhythms);
    const slowPat = L.slow?.length ? rl.pick(L.slow) : rPat;
    type MotifItem = { barOffset: number; step: number; degOff: number; dur: number; vel: number; scoop: boolean };

    const buildMotif = (pat: string, registerLift: number, restScale: number): MotifItem[] => {
      const items: MotifItem[] = [];
      let degOff = registerLift;
      for (let barOffset = 0; barOffset < 2; barOffset++) {
        for (let s = 0; s < stepsPerBar; s++) {
          const h = hitAt(pat, s, barOffset, style, rl, spec.complexity, stepsPerBar);
          if (!h) continue;
          if (barOffset === 1 && s >= stepsPerBar - 4 && items.length >= 3 && rl.chance(0.7)) continue;
          if (items.length > 0 && rl() < L.rest * restScale) continue;

          if (barOffset === 0 && s === 0) {
            degOff = registerLift + rl.pick([0, 2]);
          } else if (barOffset === 1 && s >= Math.floor(stepsPerBar / 2)) {
            degOff = clamp(degOff + rl.pick([-1, 0, 1]), registerLift - 2, registerLift + 3);
          } else {
            const move = rl.chance(L.leap) ? rl.pick([-3, -2, 2, 3]) : rl.pick([-1, -1, 0, 1, 1, 2]);
            degOff = clamp(degOff + move, -3, 6);
          }
          items.push({
            barOffset,
            step: s,
            degOff,
            dur: Math.max(0.75, h.d * L.legato),
            vel: h.v,
            scoop: (s === 0 || h.d >= 3) && rl.chance(0.6),
          });
        }
      }
      if (items.length === 0) {
        const midS = Math.floor(stepsPerBar / 2);
        items.push(
          { barOffset: 0, step: 0, degOff: registerLift, dur: 4 * L.legato, vel: 0.85, scoop: true },
          { barOffset: 0, step: midS, degOff: registerLift + 2, dur: 4 * L.legato, vel: 0.78, scoop: false },
          { barOffset: 1, step: 2, degOff: registerLift + 1, dur: 6 * L.legato, vel: 0.82, scoop: true }
        );
      }
      return items;
    };

    const verseMotif = buildMotif(rPat, 0, 0.7);
    const chorusMotif = buildMotif(rPat, 2, 0.42);
    const slowMotif = buildMotif(slowPat, 1, 0.55);

    for (const sec of sections) {
      if (!sec.layers.lead) continue;
      const motif =
        sec.type === 'chorus'
          ? chorusMotif
          : sec.type === 'break' || sec.type === 'intro' || sec.type === 'outro'
            ? slowMotif
            : verseMotif;
      let prevMidi: number | null = null;
      for (let bi = 0; bi < sec.bars; bi += 2) {
        const isAnswerPass = (bi / 2) % 2 === 1;
        for (let ni = 0; ni < motif.length; ni++) {
          const item = motif[ni];
          const curBar = bi + item.barOffset;
          if (curBar >= sec.bars) continue;
          const ch = sec.chords[Math.floor(curBar / sec.chordStepBars) % sec.chords.length];
          const rootIdx = nearestIdx(pool, nearestMidi(ch.rootPc, L.center));
          let degOff = item.degOff;
          if (isAnswerPass && ni >= motif.length - 2) {
            degOff = ni === motif.length - 1 ? 0 : Math.round(degOff * 0.5);
          }
          let curIdx = clamp(rootIdx + degOff, 0, pool.length - 1);
          if (item.step === 0 || item.step === Math.floor(stepsPerBar / 2)) {
            const cands = pool.filter((m) => ch.pcs.includes(m % 12));
            if (cands.length) {
              const target = pool[curIdx];
              const best = cands[nearestIdx(cands, target)];
              curIdx = pool.indexOf(best);
            }
          }
          const midi = pool[curIdx];
          let from: number | undefined;
          if (allowLeadGlide) {
            if (prevMidi !== null && prevMidi !== midi && Math.abs(midi - prevMidi) <= 7 && (item.scoop || rl.chance(0.42))) {
              from = prevMidi;
            } else if (item.scoop && item.dur >= 2.5 && midi - 2 >= L.range[0]) {
              from = midi - 2;
            }
          }
          tracks.lead.push({
            t: (sec.start + curBar) * stepsPerBar + item.step,
            d: item.dur,
            n: midi,
            v: clamp(item.vel * L.vel * (0.68 + 0.3 * sec.inten), 0.2, 0.86),
            track: 'lead',
            from,
          });
          prevMidi = midi;
        }
      }
    }
  }

  // FX transitions (suppressed in Pure/Original mode for single-instrument, cultural, acoustic, and drumless arrangements)
  const suppressFx =
    !spec.mixModern &&
    (style.indian ||
      CULTURAL_ACOUSTIC_KITS.has(spec.kit || '') ||
      CULTURAL_ACOUSTIC_LEADS.has(activeLeadPatch) ||
      spec.genre === 'classical' ||
      spec.explicitLayers?.drums === false ||
      spec.explicitLayers?.pad === false);
  if (style.fx.length && !suppressFx) {
    sections.forEach((sec, i) => {
      const next = sections[i + 1];
      const start = sec.start * stepsPerBar;
      if (sec.type === 'chorus' && i > 0) {
        if (style.fx.includes('impact')) tracks.fx.push({ t: start, d: stepsPerBar, n: 0, v: 0.72, track: 'fx', kind: 'impact' });
        if (style.fx.includes('crash')) tracks.fx.push({ t: start, d: stepsPerBar, n: 0, v: 0.58, track: 'fx', kind: 'crash' });
      }
      if (next && next.type === 'chorus' && style.fx.includes('riser')) {
        const rbBars = sec.bars >= 8 ? 2 : 1;
        tracks.fx.push({ t: next.start * stepsPerBar - rbBars * stepsPerBar, d: rbBars * stepsPerBar, n: 0, v: 0.58, track: 'fx', kind: 'riser' });
      }
      if (next && next.type === 'chorus' && style.fx.includes('swell')) {
        tracks.fx.push({ t: next.start * stepsPerBar - stepsPerBar, d: stepsPerBar, n: 0, v: 0.62, track: 'fx', kind: 'swell' });
      }
      if (sec.type === 'break' && style.fx.includes('down')) {
        tracks.fx.push({ t: start, d: stepsPerBar, n: 0, v: 0.58, track: 'fx', kind: 'down' });
      }
    });
  }

  // Apply Manual Piano Roll Notes on top
  if (manualNotes && manualNotes.length > 0) {
    for (const mn of manualNotes) {
      if (mn.t >= 0 && mn.t < T) {
        tracks[mn.track].push({
          t: mn.t,
          d: Math.max(0.5, mn.d),
          n: clamp(Math.round(mn.n), 24, 108),
          v: clamp(mn.v, 0.1, 1),
          track: mn.track,
        });
      }
    }
  }

  finalizeSong(song);
  return song;
}

export function scaleNotesInRange(keyPc: number, scaleId: CompositionSpec['scale'], lo = 48, hi = 84): number[] {
  const sc = SCALES[scaleId] || SCALES.minor;
  const out: number[] = [];
  for (let m = lo; m <= hi; m++) {
    if (sc.includes(((m - keyPc) % 12 + 12) % 12)) out.push(m);
  }
  return out;
}

export function chordDegreeAt(spec: CompositionSpec, deg: number): ChordInfo {
  const ext = spec.chordQuality === 'ninth' ? 2 : spec.chordQuality === 'seventh' ? 1 : 0;
  return buildChord(spec.keyPc, spec.scale, deg, ext, false);
}

export function nextChordCycleDegree(deg: number): number {
  return (deg + 1) % 7;
}

export function songDurationSeconds(
  bars: number,
  bpm: number,
  timeSignature?: '4/4' | '3/4' | '6/8'
): number {
  const beatsPerBar = timeSignature === '3/4' || timeSignature === '6/8' ? 3 : 4;
  return (bars * beatsPerBar * 60) / Math.max(40, bpm);
}

export function stepToSeconds(step: number, bpm: number): number {
  return (step * 60) / (bpm * 4);
}

export function defaultSectionsForBars(bars: number): SectionBlockSpec[] {
  const plan = SECTION_PLANS[bars] || SECTION_PLANS[32];
  return plan.map(([type, b]) => ({ type, bars: b }));
}

export function diatonicChordsForSpec(spec: CompositionSpec): (ChordInfo & { roman: string })[] {
  const ext = spec.chordQuality === 'ninth' ? 2 : spec.chordQuality === 'seventh' ? 1 : 0;
  const sc = SCALES[spec.scale] || SCALES.minor;
  const romansUpper = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
  const romansLower = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii'];
  return Array.from({ length: sc.length }, (_, deg) => {
    const ch = buildChord(spec.keyPc, spec.scale, deg, ext, false);
    const isMinor = ch.ints[1] === 3;
    const isDim = ch.ints[1] === 3 && ch.ints[2] === 6;
    const r = (isMinor ? romansLower[deg] : romansUpper[deg]) || String(deg + 1);
    return {
      ...ch,
      roman: isDim ? `${r}°` : r,
    };
  });
}

export function generateSectionChordChart(song: GeneratedSong): string {
  const keyName = `${NOTE_NAMES[song.spec.keyPc]} ${SCALE_LABEL[song.spec.scale]}`;
  const header = `${song.spec.title || 'Untitled'} — ${song.spec.bpm} BPM · ${keyName} · ${song.bars} bars`;
  const lines = song.sections.map((sec) => {
    const chordsStr = sec.chords.map((c) => c.name).join(' | ');
    return `[${sec.name} · ${sec.bars} bars]  ${chordsStr}`;
  });
  const lyrics = song.spec.lyricConcept ? `\n\nNotes / Lyrics:\n${song.spec.lyricConcept}` : '';
  return `${header}\n\n${lines.join('\n')}${lyrics}`;
}

export function transposeManualNotes(
  notes: ManualNoteEdit[],
  semitones: number,
  track?: ManualNoteEdit['track']
): ManualNoteEdit[] {
  return notes.map((n) => {
    if (track && n.track !== track) return n;
    return { ...n, n: clamp(n.n + semitones, 24, 108) };
  });
}

export function generateBarMotifNotes(
  song: GeneratedSong,
  spec: CompositionSpec,
  barIdx: number,
  track: ManualNoteEdit['track']
): ManualNoteEdit[] {
  const spb = song.stepsPerBar || 16;
  const stepStart = clamp(barIdx, 0, Math.max(0, song.bars - 1)) * spb;
  const ch = song.chordAt(stepStart);
  const [lo, hi] = track === 'bass' ? [34, 52] : track === 'chords' ? [52, 72] : [60, 82];
  const pool = scaleNotesInRange(spec.keyPc, spec.scale, lo, hi);
  if (!pool.length) return [];
  const rootMidi = nearestMidi(ch.rootPc, (lo + hi) / 2);
  const rootIdx = nearestIdx(pool, rootMidi);
  const rawSteps = track === 'bass' ? [0, 6, 8, 12] : track === 'chords' ? [0, 8] : [0, 3, 6, 10, 12];
  const steps = spb === 12 ? rawSteps.filter((s) => s < 12) : rawSteps;
  const offsets = track === 'bass' ? [0, 0, 4, 2] : track === 'chords' ? [0, 2] : [0, 2, 4, 3, 1];
  const dur = track === 'chords' ? (spb === 12 ? 4 : 6) : 2;

  return steps.map((s, idx) => {
    const pIdx = clamp(rootIdx + offsets[idx % offsets.length], 0, pool.length - 1);
    return {
      id: `motif-${track}-${stepStart + s}-${pool[pIdx]}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      track,
      t: stepStart + s,
      d: dur,
      n: pool[pIdx],
      v: idx === 0 ? 0.88 : 0.76,
    };
  });
}

export interface TrackKeyboardDefaults {
  instrumentId: string;
  patchId: string;
  baseOctave: number; // 1..5 (spans C1-C4 up to C5-C8 on desktop)
  mobileOctave: number; // 1..6 (Oct 1 .. Oct 6)
  pianoRollOctave: number; // 1..6
  quantizeSteps: 1 | 2 | 4;
}

export function pickPrimaryEditableTrack(
  spec: CompositionSpec,
  song: GeneratedSong
): ManualNoteEdit['track'] {
  if (spec.exactMelody?.length && song.tracks.lead.length > 0) return 'lead';
  const explicitOrder: ManualNoteEdit['track'][] = ['lead', 'chords', 'arp', 'bass'];
  for (const track of explicitOrder) {
    if (spec.explicitLayers?.[track] === true && song.tracks[track].length > 0) {
      return track;
    }
  }
  for (const track of explicitOrder) {
    if (song.tracks[track].length > 0 && spec.explicitLayers?.[track] !== false) {
      return track;
    }
  }
  return 'lead';
}

export function computeTrackKeyboardDefaults(
  spec: CompositionSpec,
  song: GeneratedSong,
  track: ManualNoteEdit['track']
): TrackKeyboardDefaults {
  const genreStyle = STYLES[spec.genre] || STYLES.pop;
  const patchId =
    spec.patches?.[track] ||
    genreStyle[track]?.patch?.[0] ||
    (track === 'bass' ? 'sub808' : 'piano');

  const instrumentItem = findInstrumentItem(patchId) || findInstrumentItem('piano');
  const instrumentId = instrumentItem?.id || 'piano';

  const events = song.tracks[track] || [];
  let mobileOctave: number;
  let quantizeSteps: 1 | 2 | 4;

  if (events.length > 0) {
    const pitches = events.map((e) => clamp(Math.round(e.n), 24, 108)).sort((a, b) => a - b);
    const medianMidi = pitches[Math.floor(pitches.length / 2)];
    mobileOctave = clamp(Math.round((medianMidi - 5) / 12) - 1, 1, 6);

    const sample = [...events].sort((a, b) => a.t - b.t).slice(0, 48);
    const uniqueSteps: number[] = [];
    for (const ev of sample) {
      if (uniqueSteps.length === 0 || Math.abs(ev.t - uniqueSteps[uniqueSteps.length - 1]) > 0.1) {
        uniqueSteps.push(ev.t);
      }
    }
    let oddSubdivCount = 0;
    for (const st of uniqueSteps) {
      if (Math.round(st * 2) % 4 !== 0) oddSubdivCount++;
    }
    const iois: number[] = [];
    for (let i = 1; i < uniqueSteps.length; i++) {
      iois.push(uniqueSteps[i] - uniqueSteps[i - 1]);
    }
    iois.sort((a, b) => a - b);
    const medianIoi = iois.length > 0 ? iois[Math.floor(iois.length / 2)] : 2;
    const durs = sample.map((e) => e.d).sort((a, b) => a - b);
    const medianDur = durs[Math.floor(durs.length / 2)] ?? 2;

    if (
      track === 'arp' ||
      (uniqueSteps.length >= 4 && oddSubdivCount / uniqueSteps.length > 0.24) ||
      medianIoi <= 1.35 ||
      medianDur <= 1.25
    ) {
      quantizeSteps = 1;
    } else if (medianDur >= 3.5 && medianIoi >= 3.5) {
      quantizeSteps = 4;
    } else {
      quantizeSteps = 2;
    }
  } else {
    mobileOctave = track === 'bass' ? 2 : track === 'chords' ? 3 : 4;
    quantizeSteps = track === 'arp' ? 1 : track === 'chords' ? 4 : 2;
  }

  const baseOctave = clamp(mobileOctave - 1, 1, 5);
  return {
    instrumentId,
    patchId,
    baseOctave,
    mobileOctave,
    pianoRollOctave: mobileOctave,
    quantizeSteps,
  };
}


