import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Circle, Disc, Piano, Plus } from 'lucide-react';
import { diatonicChordsForSpec } from '../music/composer';
import { clamp, midiToName, mod12, NOTE_NAMES, SCALES, voiceChord } from '../music/theory';
import type { ChordInfo, CompositionSpec, ManualNoteEdit } from '../types/music';

interface ComposerKeyboardPanelProps {
  spec: CompositionSpec;
  activeTrack: ManualNoteEdit['track'];
  playing: boolean;
  getCurrentStep: () => number;
  totalSteps: number;
  onChangeTrack: (track: ManualNoteEdit['track']) => void;
  onAuditionNote: (track: ManualNoteEdit['track'], midi: number, durSteps: number, vel: number) => void;
  onAuditionChord: (midis: number[], durSteps: number, vel: number) => void;
  onRecordNotes: (
    track: ManualNoteEdit['track'],
    notes: { step: number; midi: number; durSteps: number; vel: number }[]
  ) => void;
  onAppendProgressionDegree: (deg: number, chordName: string) => void;
  onToast: (msg: string) => void;
}

const TRACK_OPTIONS: { id: ManualNoteEdit['track']; label: string }[] = [
  { id: 'lead', label: 'Lead' },
  { id: 'chords', label: 'Chords' },
  { id: 'arp', label: 'Arp' },
  { id: 'bass', label: 'Bass' },
];

const QUANTIZE_OPTIONS: { label: string; steps: number }[] = [
  { label: '1/16', steps: 1 },
  { label: '1/8', steps: 2 },
  { label: '1/4', steps: 4 },
];

// Two-octave QWERTY keyboard mapping
const LOWER_KEYS = ['z', 's', 'x', 'd', 'c', 'v', 'g', 'b', 'h', 'n', 'j', 'm'];
const UPPER_KEYS = ['q', '2', 'w', '3', 'e', 'r', '5', 't', '6', 'y', '7', 'u'];

const BLACK_SEMITONES = new Set([1, 3, 6, 8, 10]);

export function ComposerKeyboardPanel({
  spec,
  activeTrack,
  playing,
  getCurrentStep,
  totalSteps,
  onChangeTrack,
  onAuditionNote,
  onAuditionChord,
  onRecordNotes,
  onAppendProgressionDegree,
  onToast,
}: ComposerKeyboardPanelProps) {
  const [baseOctave, setBaseOctave] = useState(4);
  const [quantizeSteps, setQuantizeSteps] = useState(2);
  const [overdubRec, setOverdubRec] = useState(false);
  const [scaleFilter, setScaleFilter] = useState(false);
  const [stepCursor, setStepCursor] = useState(0);
  const [activeMidis, setActiveMidis] = useState<Set<number>>(() => new Set());
  const [midiConnected, setMidiConnected] = useState(false);
  const [midiSupported] = useState(
    () => typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator
  );

  const pressedKeysRef = useRef<Set<string>>(new Set());

  const baseMidi = clamp((baseOctave + 1) * 12, 24, 72); // C4 = 60 when baseOctave=4
  const scaleSet = useMemo(() => {
    const sc = SCALES[spec.scale] || SCALES.minor;
    return new Set(sc.map((iv) => mod12(spec.keyPc + iv)));
  }, [spec.keyPc, spec.scale]);

  const diatonicChords = useMemo(() => diatonicChordsForSpec(spec), [spec]);

  const keys = useMemo(() => {
    return Array.from({ length: 24 }, (_, i) => {
      const midi = baseMidi + i;
      const pc = mod12(midi);
      const isBlack = BLACK_SEMITONES.has(pc);
      const inScale = scaleSet.has(pc);
      const qwerty = i < 12 ? LOWER_KEYS[i] : UPPER_KEYS[i - 12];
      return {
        midi,
        pc,
        isBlack,
        inScale,
        label: midiToName(midi),
        qwerty: qwerty ? qwerty.toUpperCase() : '',
      };
    });
  }, [baseMidi, scaleSet]);

  const whiteKeys = useMemo(() => keys.filter((k) => !k.isBlack), [keys]);
  const blackKeys = useMemo(() => {
    return keys
      .map((k, idx) => {
        if (!k.isBlack) return null;
        const whitesBefore = keys.slice(0, idx).filter((x) => !x.isBlack).length;
        return { ...k, whitesBefore };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [keys]);

  const flashActiveMidi = useCallback((midis: number[]) => {
    setActiveMidis((prev) => {
      const next = new Set(prev);
      midis.forEach((m) => next.add(m));
      return next;
    });
    window.setTimeout(() => {
      setActiveMidis((prev) => {
        const next = new Set(prev);
        midis.forEach((m) => next.delete(m));
        return next;
      });
    }, 180);
  }, []);

  const resolveRecordStep = useCallback(() => {
    if (playing) {
      const raw = getCurrentStep();
      const q = Math.round(raw / quantizeSteps) * quantizeSteps;
      return ((q % Math.max(1, totalSteps)) + Math.max(1, totalSteps)) % Math.max(1, totalSteps);
    }
    const cur = stepCursor % Math.max(1, totalSteps);
    setStepCursor((prev) => (prev + quantizeSteps) % Math.max(1, totalSteps));
    return cur;
  }, [playing, getCurrentStep, quantizeSteps, totalSteps, stepCursor]);

  const triggerSingleNote = useCallback(
    (midi: number, vel = 0.84) => {
      if (scaleFilter && !scaleSet.has(mod12(midi))) return;
      flashActiveMidi([midi]);
      onAuditionNote(activeTrack, midi, Math.max(2, quantizeSteps), vel);
      if (overdubRec) {
        const step = resolveRecordStep();
        onRecordNotes(activeTrack, [{ step, midi, durSteps: quantizeSteps, vel }]);
      }
    },
    [
      scaleFilter,
      scaleSet,
      flashActiveMidi,
      onAuditionNote,
      activeTrack,
      quantizeSteps,
      overdubRec,
      resolveRecordStep,
      onRecordNotes,
    ]
  );

  const triggerChordPad = useCallback(
    (ch: ChordInfo & { roman: string }) => {
      const center = activeTrack === 'bass' ? 42 : 62;
      const voiced = voiceChord(ch.ints, ch.rootPc, center, null);
      flashActiveMidi(voiced.notes);
      onAuditionChord(voiced.notes, Math.max(4, quantizeSteps * 2), 0.72);
      if (overdubRec) {
        const step = resolveRecordStep();
        const targetTrack = activeTrack === 'bass' ? 'chords' : activeTrack;
        onRecordNotes(
          targetTrack,
          voiced.notes.map((m) => ({
            step,
            midi: m,
            durSteps: Math.max(2, quantizeSteps * 2),
            vel: 0.72,
          }))
        );
      }
    },
    [activeTrack, flashActiveMidi, onAuditionChord, quantizeSteps, overdubRec, resolveRecordStep, onRecordNotes]
  );

  // QWERTY Piano Shortcut Listener while dock is visible
  useEffect(() => {
    const keyMap = new Map<string, number>();
    LOWER_KEYS.forEach((k, i) => keyMap.set(k, baseMidi + i));
    UPPER_KEYS.forEach((k, i) => keyMap.set(k, baseMidi + 12 + i));

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      const k = e.key.toLowerCase();
      const midi = keyMap.get(k);
      if (midi === undefined) return;
      if (pressedKeysRef.current.has(k)) return;
      pressedKeysRef.current.add(k);
      e.preventDefault();
      triggerSingleNote(midi, 0.85);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      pressedKeysRef.current.delete(e.key.toLowerCase());
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [baseMidi, triggerSingleNote]);

  const handleEnableMidi = async () => {
    if (!midiSupported || midiConnected) return;
    try {
      const nav = navigator as Navigator & {
        requestMIDIAccess?: () => Promise<{
          inputs: Map<string, { onmidimessage: ((ev: { data: Uint8Array }) => void) | null }>;
        }>;
      };
      const access = await nav.requestMIDIAccess?.();
      if (!access) return;
      let count = 0;
      access.inputs.forEach((input) => {
        count++;
        input.onmidimessage = (ev: { data: Uint8Array | null }) => {
          if (!ev.data || ev.data.length < 3) return;
          const [status, note, velocity] = ev.data;
          const cmd = status & 0xf0;
          if (cmd === 0x90 && velocity > 0) {
            triggerSingleNote(note, clamp(velocity / 127, 0.25, 1));
          }
        };
      });
      setMidiConnected(true);
      onToast(
        count > 0
          ? `MIDI In connected (${count} device${count > 1 ? 's' : ''})`
          : 'MIDI access ready — plug in a USB MIDI controller anytime.'
      );
    } catch {
      onToast('Browser blocked Web MIDI access.');
    }
  };

  return (
    <div
      data-testid="composer-keyboard-panel"
      className="rounded-xl border border-[var(--tw-line)] bg-[var(--tw-bg)] p-4 space-y-4"
    >
      {/* Controls Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 pr-2 text-xs font-semibold text-[var(--tw-fg)]">
            <Piano className="w-4 h-4 text-[var(--tw-accent)]" />
            <span>Studio Keyboard &amp; Chord Pads</span>
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--tw-panel2)] border border-[var(--tw-line)]">
            {TRACK_OPTIONS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeTrack(t.id)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                  activeTrack === t.id
                    ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                    : 'text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-[var(--tw-panel2)] border border-[var(--tw-line)] px-2 py-1">
            <span className="font-mono-tab text-[10px] uppercase text-[var(--tw-muted)]">Oct</span>
            <button
              type="button"
              aria-label="Octave down"
              onClick={() => setBaseOctave((o) => clamp(o - 1, 2, 5))}
              className="px-1.5 text-xs font-bold text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]"
            >
              -
            </button>
            <span className="font-mono-tab text-xs font-semibold text-[var(--tw-fg)] w-6 text-center">
              C{baseOctave}
            </span>
            <button
              type="button"
              aria-label="Octave up"
              onClick={() => setBaseOctave((o) => clamp(o + 1, 2, 5))}
              className="px-1.5 text-xs font-bold text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]"
            >
              +
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--tw-panel2)] border border-[var(--tw-line)]">
            <span className="font-mono-tab text-[10px] uppercase text-[var(--tw-muted)] px-1.5">
              Quantize
            </span>
            {QUANTIZE_OPTIONS.map((q) => (
              <button
                key={q.steps}
                type="button"
                onClick={() => setQuantizeSteps(q.steps)}
                className={`px-2 py-1 text-[11px] font-mono-tab font-semibold rounded transition-colors ${
                  quantizeSteps === q.steps
                    ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                    : 'text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
                }`}
              >
                {q.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-pressed={scaleFilter}
            onClick={() => setScaleFilter((s) => !s)}
            className={`h-8 px-2.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
              scaleFilter
                ? 'bg-[var(--tw-accent-soft)] border-[var(--tw-accent)] text-[var(--tw-accent)]'
                : 'border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
            }`}
          >
            {scaleFilter ? 'Scale Lock: On' : 'Scale Lock: Off'}
          </button>

          <button
            type="button"
            data-testid="overdub-rec-btn"
            aria-pressed={overdubRec}
            onClick={() => setOverdubRec((r) => !r)}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-bold transition-colors whitespace-nowrap ${
              overdubRec
                ? 'bg-[var(--tw-danger)] border-[var(--tw-danger)] text-white'
                : 'border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[var(--tw-fg)] hover:border-[var(--tw-danger)]'
            }`}
          >
            {overdubRec ? <Disc className="w-3.5 h-3.5" /> : <Circle className="w-3.5 h-3.5 text-[var(--tw-danger)]" />}
            {overdubRec
              ? playing
                ? 'Rec Live'
                : `Step Rec · ${Math.floor(stepCursor / 16) + 1}.${Math.floor((stepCursor % 16) / 4) + 1}`
              : 'Rec Overdub'}
          </button>

          {midiSupported && (
            <button
              type="button"
              onClick={() => void handleEnableMidi()}
              className={`h-8 px-2.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                midiConnected
                  ? 'bg-[var(--tw-accent-soft)] border-[var(--tw-accent)] text-[var(--tw-accent)]'
                  : 'border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
              }`}
            >
              {midiConnected ? 'MIDI Active' : 'Connect MIDI'}
            </button>
          )}
        </div>
      </div>

      {/* Diatonic Chord Pads */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="font-mono-tab text-[10px] uppercase tracking-wider text-[var(--tw-muted)]">
            Diatonic Chord Pads · {NOTE_NAMES[spec.keyPc]} {spec.scale} (click to play, + to add to progression)
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-1.5">
          {diatonicChords.map((ch) => (
            <div
              key={`${ch.deg}-${ch.name}`}
              className="flex items-stretch rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] overflow-hidden"
            >
              <button
                type="button"
                data-testid={`chord-pad-${ch.deg}`}
                onClick={() => triggerChordPad(ch)}
                className="flex-1 px-2.5 py-2 text-left hover:bg-[var(--tw-accent-soft)] transition-colors min-w-0"
                title={`Play ${ch.name} chord`}
              >
                <span className="block font-mono-tab text-[10px] text-[var(--tw-muted)]">
                  {ch.roman}
                </span>
                <span className="block font-mono-tab text-xs font-bold text-[var(--tw-fg)] truncate">
                  {ch.name}
                </span>
              </button>
              <button
                type="button"
                aria-label={`Add ${ch.name} to progression`}
                title={`Add ${ch.name} to progression`}
                onClick={() => onAppendProgressionDegree(ch.deg, ch.name)}
                className="px-2 border-l border-[var(--tw-line)] text-[var(--tw-muted)] hover:text-[var(--tw-accent)] hover:bg-[var(--tw-panel)] transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Playable 2-Octave Piano Keyboard */}
      <div className="overflow-x-auto pb-1">
        <div className="relative min-w-[620px] h-32 select-none">
          <div className="grid grid-cols-14 h-full">
            {whiteKeys.map((k) => {
              const isDown = activeMidis.has(k.midi);
              const disabled = scaleFilter && !k.inScale;
              return (
                <button
                  key={k.midi}
                  type="button"
                  data-testid={`piano-key-${k.midi}`}
                  disabled={disabled}
                  onPointerDown={() => triggerSingleNote(k.midi, 0.85)}
                  className={`relative h-full rounded-b-lg border flex flex-col justify-end items-center pb-2 transition-colors ${
                    isDown
                      ? 'bg-[var(--tw-accent)] border-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                      : disabled
                        ? 'bg-[var(--tw-panel)] border-[var(--tw-line)] opacity-35 cursor-not-allowed'
                        : 'bg-[var(--tw-panel2)] border-[var(--tw-line2)] hover:border-[var(--tw-accent)] text-[var(--tw-fg)]'
                  }`}
                >
                  {k.inScale && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full mb-1 ${
                        isDown ? 'bg-[var(--tw-accent-ink)]' : 'bg-[var(--tw-accent)]'
                      }`}
                    />
                  )}
                  <span className="font-mono-tab text-[10px] font-semibold leading-none">
                    {k.label}
                  </span>
                  {k.qwerty && (
                    <span className="font-mono-tab text-[9px] text-[var(--tw-muted)] mt-0.5">
                      {k.qwerty}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Black Keys Overlay */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[58%]">
            {blackKeys.map((k) => {
              const isDown = activeMidis.has(k.midi);
              const disabled = scaleFilter && !k.inScale;
              const leftPct = (k.whitesBefore / whiteKeys.length) * 100;
              return (
                <button
                  key={k.midi}
                  type="button"
                  data-testid={`piano-key-${k.midi}`}
                  disabled={disabled}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    triggerSingleNote(k.midi, 0.85);
                  }}
                  style={{ left: `calc(${leftPct}% - 2.1%)`, width: '4.2%' }}
                  className={`pointer-events-auto absolute top-0 h-full rounded-b-md border flex flex-col justify-end items-center pb-1.5 shadow-sm transition-colors ${
                    isDown
                      ? 'bg-[var(--tw-accent)] border-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                      : disabled
                        ? 'bg-zinc-900 border-zinc-800 opacity-30 cursor-not-allowed'
                        : 'bg-zinc-900 border-zinc-700 hover:border-[var(--tw-accent)] text-zinc-200'
                  }`}
                >
                  {k.inScale && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full mb-1 ${
                        isDown ? 'bg-[var(--tw-accent-ink)]' : 'bg-[var(--tw-accent)]'
                      }`}
                    />
                  )}
                  {k.qwerty && (
                    <span className="font-mono-tab text-[9px] opacity-75 leading-none">
                      {k.qwerty}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
