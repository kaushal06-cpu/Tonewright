export type TrackId = 'drums' | 'bass' | 'chords' | 'pad' | 'arp' | 'lead' | 'fx';

export type DrumLaneId = 'kick' | 'snare' | 'clap' | 'hat' | 'ohat' | 'perc';

export type TextureId = 'none' | 'vinyl' | 'rain' | 'wind' | 'ocean';

export type ScaleId =
  | 'major'
  | 'minor'
  | 'dorian'
  | 'phrygian'
  | 'lydian'
  | 'mixolydian'
  | 'harmonic'
  | 'pentatonic_maj'
  | 'pentatonic_min'
  | 'bhairav'
  | 'todi'
  | 'purvi';

export type GenreId =
  | 'lofi'
  | 'neosoul'
  | 'house'
  | 'techno'
  | 'synthwave'
  | 'ambient'
  | 'cinematic'
  | 'jazz'
  | 'trap'
  | 'boombap'
  | 'dnb'
  | 'pop'
  | 'chiptune'
  | 'classical'
  | 'trance'
  | 'bossa'
  | 'afrobeat'
  | 'hindustani'
  | 'carnatic';

export type SectionType = 'intro' | 'verse' | 'chorus' | 'break' | 'bridge' | 'outro';

export type ChordQuality = 'triad' | 'seventh' | 'ninth';

export interface LeadPhraseNote {
  step: number; // 0..31 within 2 bars
  degreeOffset: number; // scale degree offset from chord root
  durSteps: number; // 1..16
  vel: number; // 0.2..1.0
}

export interface CustomDrumPattern {
  kick?: string;
  snare?: string;
  clap?: string;
  hat?: string;
  ohat?: string;
  perc?: string;
}

export interface TrackPatches {
  bass: string;
  chords: string;
  pad: string;
  arp: string;
  lead: string;
}

export type InstrumentLayerId = 'drums' | 'bass' | 'chords' | 'pad' | 'arp' | 'lead';

export type SectionLayerOverride = Partial<Record<InstrumentLayerId, boolean>> & {
  intensity?: number;
};

export interface SectionBlockSpec {
  type: SectionType;
  bars: number;
}

export interface ExactNoteEvent {
  step: number; // absolute 16th-note step from bar 0
  midi: number; // exact MIDI pitch (e.g., 60 = C4)
  durSteps: number; // duration in 16th-note steps
  vel: number; // 0.1..1.0
  track?: 'lead' | 'chords' | 'bass' | 'arp';
}

export interface ExactChordBar {
  bar: number; // 0-indexed bar
  rootPc: number; // 0..11
  ints: number[]; // chord intervals from root
  name: string;
}

export interface CompositionSpec {
  prompt: string;
  title: string;
  notes: string;
  lyricConcept?: string;
  genre: GenreId;
  bpm: number;
  keyPc: number;
  scale: ScaleId;
  chordQuality: ChordQuality;
  timeSignature?: '4/4' | '3/4' | '6/8';
  energy: number; // 0..1
  complexity: number; // 0..1
  brightness: number; // 0..1
  space: number; // 0..1
  echo: number; // 0..1
  warmth: number; // 0..1
  width: number; // 0..1
  swing: number; // 0..1
  humanize: number; // 0..1
  texture: TextureId;
  drums: boolean;
  bars: number;
  hasExplicitLength?: boolean;
  chordBars?: 1 | 2 | 4;
  progression: number[] | null;
  bridgeProgression?: number[] | null;
  customSections?: SectionBlockSpec[];
  patches: Partial<TrackPatches>;
  kit: string;
  secondaryKits?: string[];
  mixModern?: boolean;
  moods?: string[];
  explicitLayers?: Partial<Record<InstrumentLayerId, boolean>>;
  sectionOverrides?: Partial<Record<SectionType, SectionLayerOverride>>;
  sectionIndexOverrides?: Record<number, SectionLayerOverride>;
  // AI bespoke composition hooks
  leadPhrase?: LeadPhraseNote[];
  verseLeadPhrase?: LeadPhraseNote[];
  chorusLeadPhrase?: LeadPhraseNote[];
  exactMelody?: ExactNoteEvent[];
  exactChords?: ExactChordBar[];
  exactBass?: ExactNoteEvent[];
  bassPattern16?: string;
  chordPattern16?: string;
  arpPattern16?: string;
  customDrumPattern?: CustomDrumPattern;
  arrangementStyle?: 'modern_song' | 'traditional_folk' | 'classical' | 'studio';
  tuningCents?: number; // -100..+100 cents relative to A4=440 Hz (-32 ≈ 432 Hz)
  matchedSong?: {
    title: string;
    artist: string;
    language?: string;
    sourceUrl?: string;
    sources?: { title: string; url: string }[];
  };
}

export interface ChordInfo {
  deg: number;
  rootPc: number;
  ints: number[];
  pcs: number[];
  name: string;
  dominant: boolean;
}

export interface DrumPatternBlock {
  base: Record<DrumLaneId, number[]>;
  alt: Record<DrumLaneId, number[]>;
  fills: Record<number, { from: number; mute: DrumLaneId[]; events: { lane: DrumLaneId; t: number; v: number; p?: number }[] }>;
  twoBar: boolean;
}

export interface SectionPlan {
  idx: number;
  type: SectionType;
  name: string;
  start: number; // bar index
  bars: number;
  inten: number;
  layers: Record<'drums' | 'bass' | 'chords' | 'pad' | 'arp' | 'lead', boolean>;
  chords: ChordInfo[];
  chordStepBars: number;
  drums: DrumPatternBlock;
}

export interface SongEvent {
  t: number; // step (16ths)
  d: number; // duration in steps
  n: number; // MIDI note (0 for drums/fx)
  v: number; // velocity 0..1
  track: TrackId;
  lane?: DrumLaneId;
  kit?: string;
  p?: number;
  from?: number; // glide from MIDI note
  kind?: 'riser' | 'impact' | 'down' | 'crash' | 'swell';
  pan?: number; // -1..1
}

export interface GeneratedSong {
  spec: CompositionSpec;
  seed: string;
  bars: number;
  stepsPerBar: number;
  T: number; // total steps
  sections: SectionPlan[];
  tracks: Record<TrackId, SongEvent[]>;
  chordAt: (step: number) => ChordInfo;
  fadeAt: (step: number) => number;
}

export interface TrackMixState {
  vol: number; // 0..1
  pan: number; // -1..1
  mute: boolean;
  solo: boolean;
}

export type DrumEditsMap = Record<string, Record<string, Record<string, number>>>;

export interface ManualNoteEdit {
  id: string;
  track: 'bass' | 'chords' | 'arp' | 'lead';
  t: number; // step
  d: number; // duration steps
  n: number; // MIDI note
  v: number; // velocity
}

export interface SerializedState {
  v: number;
  spec: CompositionSpec;
  seed: string;
  variants: Record<string, number>;
  locks: Partial<Record<TrackId, boolean>>;
  mix: Record<TrackId, TrackMixState>;
  master: number;
  tex: number;
  eq: { bass: number; mid: number; treble: number; preset: string };
  edits: DrumEditsMap;
  manualNotes: ManualNoteEdit[];
}

export interface LibraryEntry {
  id: string;
  title: string;
  savedAt: number;
  source: 'ai' | 'local' | 'loaded';
  state: SerializedState;
}
