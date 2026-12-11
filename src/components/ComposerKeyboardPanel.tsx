import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Circle,
  ClipboardPaste,
  Copy,
  Disc,
  Piano,
  Play,
  Plus,
  Send,
  Square,
  Trash2,
} from 'lucide-react';
import { diatonicChordsForSpec } from '../music/composer';
import {
  formatNotesToString,
  parsePastedNotes,
  SAMPLE_PASTE_MELODIES,
} from '../music/noteParser';
import { clamp, midiToName, mod12, NOTE_NAMES, SCALES, voiceChord } from '../music/theory';
import type { ChordInfo, CompositionSpec, ManualNoteEdit } from '../types/music';

export interface RecordedTakeNote {
  step: number;
  midi: number;
  durSteps: number;
  vel: number;
}

interface ComposerKeyboardPanelProps {
  spec: CompositionSpec;
  activeTrack: ManualNoteEdit['track'];
  playing: boolean;
  getCurrentStep: () => number;
  totalSteps: number;
  songActiveMidis: number[];
  pastedNotesText: string;
  recordedTake: RecordedTakeNote[];
  onChangePastedNotesText: (text: string) => void;
  onChangeRecordedTake: (notes: RecordedTakeNote[]) => void;
  onChangeTrack: (track: ManualNoteEdit['track']) => void;
  onStartLiveNote: (keyId: string, patchName: string, midi: number, vel?: number) => void;
  onStopLiveNote: (keyId: string, sustainPedal?: boolean) => void;
  onReleaseSustain: () => void;
  onAuditionNote: (track: ManualNoteEdit['track'] | 'piano', midi: number, durSteps: number, vel: number) => void;
  onAuditionChord: (patchOverride: string | null, midis: number[], durSteps: number, vel: number) => void;
  onRecordNotes: (track: ManualNoteEdit['track'], notes: RecordedTakeNote[]) => void;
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

// Two playable octaves via QWERTY centered inside our 3-octave keyboard (middle C4..B5 at default baseOctave=3)
const LOWER_KEYS = ['z', 's', 'x', 'd', 'c', 'v', 'g', 'b', 'h', 'n', 'j', 'm'];
const UPPER_KEYS = ['q', '2', 'w', '3', 'e', 'r', '5', 't', '6', 'y', '7', 'u'];
const TOP_KEY = 'i';

const BLACK_SEMITONES = new Set([1, 3, 6, 8, 10]);

export function ComposerKeyboardPanel({
  spec,
  activeTrack,
  playing,
  getCurrentStep,
  totalSteps,
  songActiveMidis,
  pastedNotesText,
  recordedTake,
  onChangePastedNotesText,
  onChangeRecordedTake,
  onChangeTrack,
  onStartLiveNote,
  onStopLiveNote,
  onReleaseSustain,
  onAuditionNote,
  onAuditionChord,
  onRecordNotes,
  onAppendProgressionDegree,
  onToast,
}: ComposerKeyboardPanelProps) {
  const [baseOctave, setBaseOctave] = useState(3); // 3 => C3..C6 (37 keys)
  const [quantizeSteps, setQuantizeSteps] = useState(2);
  const [instrumentMode, setInstrumentMode] = useState<'piano' | 'track'>('piano');
  const [sustainPedal, setSustainPedal] = useState(false);
  const [scaleFilter, setScaleFilter] = useState(false);

  // Live held/active visual states
  const [heldMidis, setHeldMidis] = useState<Set<number>>(() => new Set());
  const [flashMidis, setFlashMidis] = useState<Set<number>>(() => new Set());
  const [autoActiveMidis, setAutoActiveMidis] = useState<Set<number>>(() => new Set());
  const [autoPlayingKind, setAutoPlayingKind] = useState<'none' | 'pasted' | 'take'>('none');
  const [activePasteIdx, setActivePasteIdx] = useState<number | null>(null);

  // Recording state
  const [isRecording, setIsRecording] = useState(false);
  const [liveRecCount, setLiveRecCount] = useState(0);
  const [recSeconds, setRecSeconds] = useState(0);

  // Web MIDI state
  const [midiConnected, setMidiConnected] = useState(false);
  const [midiSupported] = useState(
    () => typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator
  );

  const pressedKeysRef = useRef<Set<string>>(new Set());
  const activeKeyMidisRef = useRef<Map<string, number>>(new Map());
  const sustainRef = useRef(sustainPedal);
  sustainRef.current = sustainPedal;

  const isRecordingRef = useRef(isRecording);
  isRecordingRef.current = isRecording;
  const recBufferRef = useRef<RecordedTakeNote[]>([]);
  const recAnchorMsRef = useRef<number | null>(null);
  const recAnchorStepRef = useRef<number>(0);
  const recOpenNotesRef = useRef<
    Map<string, { midi: number; startMs: number; stepStart: number; vel: number }>
  >(new Map());

  const autoTimersRef = useRef<number[]>([]);

  const activeSoundPatch =
    instrumentMode === 'piano' ? 'piano' : spec.patches[activeTrack] || 'piano';

  const baseMidi = clamp((baseOctave + 1) * 12, 24, 60); // C3 = 48 when baseOctave=3
  const qwertyBaseMidi = baseMidi + 12; // Middle octave C4 when baseOctave=3

  const scaleSet = useMemo(() => {
    const sc = SCALES[spec.scale] || SCALES.minor;
    return new Set(sc.map((iv) => mod12(spec.keyPc + iv)));
  }, [spec.keyPc, spec.scale]);

  const diatonicChords = useMemo(() => diatonicChordsForSpec(spec), [spec]);

  // 37 keys = 3 full octaves (e.g. C3 to C6)
  const keys = useMemo(() => {
    return Array.from({ length: 37 }, (_, i) => {
      const midi = baseMidi + i;
      const pc = mod12(midi);
      const isBlack = BLACK_SEMITONES.has(pc);
      const inScale = scaleSet.has(pc);
      const qwertyOffset = midi - qwertyBaseMidi;
      let qwerty = '';
      if (qwertyOffset >= 0 && qwertyOffset < 12) {
        qwerty = LOWER_KEYS[qwertyOffset].toUpperCase();
      } else if (qwertyOffset >= 12 && qwertyOffset < 24) {
        qwerty = UPPER_KEYS[qwertyOffset - 12].toUpperCase();
      } else if (qwertyOffset === 24) {
        qwerty = TOP_KEY.toUpperCase();
      }
      return {
        midi,
        pc,
        isBlack,
        inScale,
        label: midiToName(midi),
        qwerty,
      };
    });
  }, [baseMidi, qwertyBaseMidi, scaleSet]);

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

  // Parsed pasted notes
  const parsedPastedEvents = useMemo(
    () =>
      parsePastedNotes(pastedNotesText, {
        defaultOctave: baseOctave + 1,
        stepSize: quantizeSteps,
        keyPc: spec.keyPc,
      }),
    [pastedNotesText, baseOctave, quantizeSteps, spec.keyPc]
  );

  const pastedMidiSet = useMemo(() => {
    const s = new Set<number>();
    for (const ev of parsedPastedEvents) {
      for (const m of ev.midis) s.add(m);
    }
    return s;
  }, [parsedPastedEvents]);

  const songMidiSet = useMemo(() => new Set(songActiveMidis), [songActiveMidis]);

  // Combined visual depressed state on keys
  const isMidiActive = useCallback(
    (midi: number) =>
      heldMidis.has(midi) ||
      flashMidis.has(midi) ||
      autoActiveMidis.has(midi) ||
      songMidiSet.has(midi),
    [heldMidis, flashMidis, autoActiveMidis, songMidiSet]
  );

  const flashMidisBriefly = useCallback((midis: number[], durationMs = 200) => {
    setFlashMidis((prev) => {
      const next = new Set(prev);
      midis.forEach((m) => next.add(m));
      return next;
    });
    window.setTimeout(() => {
      setFlashMidis((prev) => {
        const next = new Set(prev);
        midis.forEach((m) => next.delete(m));
        return next;
      });
    }, durationMs);
  }, []);

  const clearAutoPlayback = useCallback(() => {
    for (const id of autoTimersRef.current) {
      window.clearTimeout(id);
    }
    autoTimersRef.current = [];
    setAutoActiveMidis(new Set());
    setAutoPlayingKind('none');
    setActivePasteIdx(null);
  }, []);

  useEffect(() => {
    return () => {
      for (const id of autoTimersRef.current) {
        window.clearTimeout(id);
      }
      for (const keyId of activeKeyMidisRef.current.keys()) {
        onStopLiveNote(keyId, false);
      }
      onReleaseSustain();
    };
  }, [onStopLiveNote, onReleaseSustain]);

  // Recording elapsed timer
  useEffect(() => {
    if (!isRecording) {
      setRecSeconds(0);
      return;
    }
    const startedAt = Date.now();
    const id = window.setInterval(() => {
      setRecSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 250);
    return () => window.clearInterval(id);
  }, [isRecording]);

  const finalizeOpenRecordedNote = useCallback(
    (keyId: string) => {
      const open = recOpenNotesRef.current.get(keyId);
      if (!open) return;
      recOpenNotesRef.current.delete(keyId);
      const stepSec = 60 / (spec.bpm * 4);
      const heldSteps = Math.max(
        1,
        Math.round((performance.now() - open.startMs) / 1000 / Math.max(0.04, stepSec))
      );
      const durSteps = clamp(Math.round(heldSteps / quantizeSteps) * quantizeSteps || quantizeSteps, 1, 16);
      recBufferRef.current.push({
        step: open.stepStart,
        midi: open.midi,
        durSteps,
        vel: open.vel,
      });
      setLiveRecCount(recBufferRef.current.length);
    },
    [spec.bpm, quantizeSteps]
  );

  const pressKeyDown = useCallback(
    (keyId: string, midi: number, vel = 0.85) => {
      if (scaleFilter && !scaleSet.has(mod12(midi))) return;
      if (activeKeyMidisRef.current.has(keyId)) return;

      activeKeyMidisRef.current.set(keyId, midi);
      setHeldMidis(new Set(activeKeyMidisRef.current.values()));
      onStartLiveNote(keyId, activeSoundPatch, midi, vel);

      if (isRecordingRef.current) {
        const nowMs = performance.now();
        let stepStart = 0;
        if (playing) {
          const raw = getCurrentStep();
          stepStart =
            ((Math.round(raw / quantizeSteps) * quantizeSteps) % Math.max(1, totalSteps) +
              Math.max(1, totalSteps)) %
            Math.max(1, totalSteps);
        } else {
          if (recAnchorMsRef.current === null) {
            recAnchorMsRef.current = nowMs;
            recAnchorStepRef.current = 0;
          }
          const stepSec = 60 / (spec.bpm * 4);
          const rawDelta = (nowMs - recAnchorMsRef.current) / 1000 / Math.max(0.04, stepSec);
          stepStart = Math.max(
            0,
            Math.round((recAnchorStepRef.current + rawDelta) / quantizeSteps) * quantizeSteps
          );
        }
        recOpenNotesRef.current.set(keyId, { midi, startMs: nowMs, stepStart, vel });
      }
    },
    [
      scaleFilter,
      scaleSet,
      onStartLiveNote,
      activeSoundPatch,
      playing,
      getCurrentStep,
      quantizeSteps,
      totalSteps,
      spec.bpm,
    ]
  );

  const releaseKeyUp = useCallback(
    (keyId: string) => {
      if (!activeKeyMidisRef.current.has(keyId)) return;
      activeKeyMidisRef.current.delete(keyId);
      setHeldMidis(new Set(activeKeyMidisRef.current.values()));
      onStopLiveNote(keyId, sustainRef.current);

      if (isRecordingRef.current) {
        finalizeOpenRecordedNote(keyId);
      }
    },
    [onStopLiveNote, finalizeOpenRecordedNote]
  );

  const toggleRecording = useCallback(() => {
    if (!isRecording) {
      recBufferRef.current = [];
      recOpenNotesRef.current.clear();
      recAnchorMsRef.current = null;
      recAnchorStepRef.current = 0;
      setLiveRecCount(0);
      setIsRecording(true);
      onToast(
        playing
          ? 'Recording live over playback — play keys or chords!'
          : 'Recording live piano take — start playing any keys!'
      );
    } else {
      for (const keyId of Array.from(recOpenNotesRef.current.keys())) {
        finalizeOpenRecordedNote(keyId);
      }
      setIsRecording(false);
      const captured = recBufferRef.current
        .slice()
        .sort((a, b) => a.step - b.step || a.midi - b.midi);
      if (captured.length > 0) {
        const minStep = playing ? 0 : captured[0].step;
        const normalized = captured.map((n) => ({
          ...n,
          step: Math.max(0, n.step - minStep),
        }));
        onChangeRecordedTake(normalized);
        onToast(`Captured ${normalized.length} recorded piano notes`);
      } else {
        onToast('No notes recorded in that take.');
      }
    }
  }, [isRecording, playing, finalizeOpenRecordedNote, onChangeRecordedTake, onToast]);

  const triggerChordPad = useCallback(
    (ch: ChordInfo & { roman: string }) => {
      const center = activeTrack === 'bass' ? 42 : 60;
      const voiced = voiceChord(ch.ints, ch.rootPc, center, null);
      flashMidisBriefly(voiced.notes, 280);
      const patchOverride = instrumentMode === 'piano' ? 'piano' : null;
      onAuditionChord(patchOverride, voiced.notes, Math.max(4, quantizeSteps * 2), 0.72);

      if (isRecordingRef.current) {
        const nowMs = performance.now();
        let stepStart = 0;
        if (playing) {
          const raw = getCurrentStep();
          stepStart =
            ((Math.round(raw / quantizeSteps) * quantizeSteps) % Math.max(1, totalSteps) +
              Math.max(1, totalSteps)) %
            Math.max(1, totalSteps);
        } else {
          if (recAnchorMsRef.current === null) {
            recAnchorMsRef.current = nowMs;
            recAnchorStepRef.current = 0;
          }
          const stepSec = 60 / (spec.bpm * 4);
          const rawDelta = (nowMs - recAnchorMsRef.current) / 1000 / Math.max(0.04, stepSec);
          stepStart = Math.max(0, Math.round(rawDelta / quantizeSteps) * quantizeSteps);
        }
        for (const m of voiced.notes) {
          recBufferRef.current.push({
            step: stepStart,
            midi: m,
            durSteps: Math.max(2, quantizeSteps * 2),
            vel: 0.72,
          });
        }
        setLiveRecCount(recBufferRef.current.length);
      }
    },
    [
      activeTrack,
      flashMidisBriefly,
      instrumentMode,
      onAuditionChord,
      quantizeSteps,
      playing,
      getCurrentStep,
      totalSteps,
      spec.bpm,
    ]
  );

  // Auto-play a sequence of events while visibly lighting up keys on the piano
  const runAutoSequence = useCallback(
    (
      kind: 'pasted' | 'take',
      events: { step: number; midis: number[]; durSteps: number; vel: number }[]
    ) => {
      if (!events.length) return;
      clearAutoPlayback();
      setAutoPlayingKind(kind);

      const stepMs = (60 / (spec.bpm * 4)) * 1000;
      const startStep = events[0].step;
      const playSoundTarget: ManualNoteEdit['track'] | 'piano' =
        instrumentMode === 'piano' ? 'piano' : activeTrack;

      const midisAtStep = new Map<number, number[]>();
      for (const ev of events) {
        const list = midisAtStep.get(ev.step) || [];
        for (const m of ev.midis) list.push(m);
        midisAtStep.set(ev.step, list);
      }

      let maxEndMs = 0;
      events.forEach((ev, idx) => {
        const delayMs = Math.max(0, (ev.step - startStep) * stepMs);
        const durMs = Math.max(140, ev.durSteps * stepMs * 0.92);
        if (delayMs + durMs > maxEndMs) maxEndMs = delayMs + durMs;

        const onId = window.setTimeout(() => {
          if (kind === 'pasted') setActivePasteIdx(idx);
          setAutoActiveMidis((prev) => {
            const next = new Set(prev);
            for (const m of ev.midis) next.add(m);
            return next;
          });
          for (const m of ev.midis) {
            onAuditionNote(playSoundTarget, m, ev.durSteps, ev.vel);
          }
        }, delayMs);
        autoTimersRef.current.push(onId);

        const offId = window.setTimeout(() => {
          setAutoActiveMidis((prev) => {
            const next = new Set(prev);
            for (const m of ev.midis) next.delete(m);
            return next;
          });
        }, delayMs + durMs);
        autoTimersRef.current.push(offId);
      });

      const endId = window.setTimeout(() => {
        clearAutoPlayback();
      }, maxEndMs + 160);
      autoTimersRef.current.push(endId);
    },
    [clearAutoPlayback, spec.bpm, instrumentMode, activeTrack, onAuditionNote]
  );

  const handlePlayPastedNotes = useCallback(() => {
    if (autoPlayingKind === 'pasted') {
      clearAutoPlayback();
      return;
    }
    if (!parsedPastedEvents.length) {
      onToast('Paste or type notes first (for example: C4 D4 E4 F4 G4).');
      return;
    }
    runAutoSequence('pasted', parsedPastedEvents);
  }, [autoPlayingKind, clearAutoPlayback, parsedPastedEvents, onToast, runAutoSequence]);

  const handlePlayRecordedTake = useCallback(() => {
    if (autoPlayingKind === 'take') {
      clearAutoPlayback();
      return;
    }
    if (!recordedTake.length) return;
    // Group simultaneous notes cleanly
    const grouped = new Map<number, { step: number; midis: number[]; durSteps: number; vel: number }>();
    for (const n of recordedTake) {
      const existing = grouped.get(n.step);
      if (existing) {
        if (!existing.midis.includes(n.midi)) existing.midis.push(n.midi);
      } else {
        grouped.set(n.step, {
          step: n.step,
          midis: [n.midi],
          durSteps: n.durSteps,
          vel: n.vel,
        });
      }
    }
    runAutoSequence(
      'take',
      Array.from(grouped.values()).sort((a, b) => a.step - b.step)
    );
  }, [autoPlayingKind, clearAutoPlayback, recordedTake, runAutoSequence]);

  // QWERTY Piano Listener (including M, R, T when keys open, and Tab sustain pedal)
  useEffect(() => {
    const keyMap = new Map<string, number>();
    LOWER_KEYS.forEach((k, i) => keyMap.set(k, qwertyBaseMidi + i));
    UPPER_KEYS.forEach((k, i) => keyMap.set(k, qwertyBaseMidi + 12 + i));
    keyMap.set(TOP_KEY, qwertyBaseMidi + 24);

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        if (!sustainRef.current) setSustainPedal(true);
        return;
      }
      const k = e.key.toLowerCase();
      const midi = keyMap.get(k);
      if (midi === undefined) return;
      if (pressedKeysRef.current.has(k)) return;
      pressedKeysRef.current.add(k);
      e.preventDefault();
      pressKeyDown(`qwerty-${k}`, midi, 0.86);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        setSustainPedal(false);
        onReleaseSustain();
        return;
      }
      const k = e.key.toLowerCase();
      if (!pressedKeysRef.current.has(k)) return;
      pressedKeysRef.current.delete(k);
      releaseKeyUp(`qwerty-${k}`);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [qwertyBaseMidi, pressKeyDown, releaseKeyUp, onReleaseSustain]);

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
            pressKeyDown(`midi-${note}`, note, clamp(velocity / 127, 0.25, 1));
          } else if (cmd === 0x80 || (cmd === 0x90 && velocity === 0)) {
            releaseKeyUp(`midi-${note}`);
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

  const toggleSustain = () => {
    const next = !sustainPedal;
    setSustainPedal(next);
    if (!next) onReleaseSustain();
  };

  const formattedTakeText = useMemo(
    () => formatNotesToString(recordedTake, quantizeSteps),
    [recordedTake, quantizeSteps]
  );

  return (
    <div
      data-testid="composer-keyboard-panel"
      className="rounded-xl border border-[var(--tw-line)] bg-[var(--tw-bg)] p-3.5 space-y-3"
    >
      {/* Controls Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 pr-1 text-xs font-semibold text-[var(--tw-fg)]">
            <Piano className="w-4 h-4 text-[var(--tw-accent)]" />
            <span>Studio Keys &amp; Chords</span>
          </div>

          <div
            role="group"
            aria-label="Keyboard sound"
            className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--tw-panel2)] border border-[var(--tw-line)]"
          >
            <button
              type="button"
              data-testid="sound-grand-piano-btn"
              onClick={() => setInstrumentMode('piano')}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                instrumentMode === 'piano'
                  ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                  : 'text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
              }`}
            >
              Grand Piano
            </button>
            <button
              type="button"
              data-testid="sound-track-btn"
              onClick={() => setInstrumentMode('track')}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                instrumentMode === 'track'
                  ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                  : 'text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
              }`}
            >
              Track Sound
            </button>
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--tw-panel2)] border border-[var(--tw-line)]">
            {TRACK_OPTIONS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeTrack(t.id)}
                className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                  activeTrack === t.id
                    ? 'bg-[var(--tw-accent-soft)] text-[var(--tw-accent)]'
                    : 'text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-[var(--tw-panel2)] border border-[var(--tw-line)] px-2 py-1">
            <span className="font-mono-tab text-[10px] uppercase text-[var(--tw-muted)]">Range</span>
            <button
              type="button"
              aria-label="Octave down"
              onClick={() => setBaseOctave((o) => clamp(o - 1, 2, 4))}
              className="px-1.5 text-xs font-bold text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]"
            >
              -
            </button>
            <span className="font-mono-tab text-xs font-semibold text-[var(--tw-fg)] px-1 whitespace-nowrap">
              C{baseOctave}–C{baseOctave + 3}
            </span>
            <button
              type="button"
              aria-label="Octave up"
              onClick={() => setBaseOctave((o) => clamp(o + 1, 2, 4))}
              className="px-1.5 text-xs font-bold text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]"
            >
              +
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="sustain-pedal-btn"
            aria-pressed={sustainPedal}
            onClick={toggleSustain}
            title="Hold Damper / Sustain Pedal (or hold Tab)"
            className={`h-8 px-2.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
              sustainPedal
                ? 'bg-[var(--tw-accent-soft)] border-[var(--tw-accent)] text-[var(--tw-accent)]'
                : 'border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
            }`}
          >
            Pedal: {sustainPedal ? 'Down' : 'Up'}
          </button>

          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--tw-panel2)] border border-[var(--tw-line)]">
            <span className="font-mono-tab text-[10px] uppercase text-[var(--tw-muted)] px-1.5">
              Snap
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
            {scaleFilter ? 'Scale Lock' : 'All Keys'}
          </button>

          <button
            type="button"
            data-testid="record-piano-btn"
            aria-pressed={isRecording}
            onClick={toggleRecording}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-bold transition-colors whitespace-nowrap ${
              isRecording
                ? 'bg-rose-600 border-rose-500 text-white'
                : 'border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[var(--tw-fg)] hover:border-rose-500'
            }`}
          >
            {isRecording ? (
              <Disc className="w-3.5 h-3.5 animate-pulse" />
            ) : (
              <Circle className="w-3.5 h-3.5 text-rose-500 fill-rose-500" />
            )}
            {isRecording
              ? `Stop Rec (${liveRecCount} · ${recSeconds}s)`
              : 'Record Piano'}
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
              {midiConnected ? 'MIDI Ready' : 'MIDI In'}
            </button>
          )}
        </div>
      </div>

      {/* Recorded Take Workbench */}
      {(isRecording || recordedTake.length > 0) && (
        <div
          data-testid="recorded-take-bar"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] px-3 py-2"
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-xs font-semibold text-[var(--tw-fg)]">
              {isRecording
                ? `Recording live take… ${liveRecCount} note${liveRecCount === 1 ? '' : 's'} captured`
                : `Recorded Take (${recordedTake.length} notes)`}
            </p>
            {!isRecording && formattedTakeText && (
              <p
                data-testid="recorded-take-notation"
                className="font-mono-tab text-[11px] text-[var(--tw-fg2)] truncate"
                title={formattedTakeText}
              >
                {formattedTakeText}
              </p>
            )}
          </div>

          {!isRecording && recordedTake.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 max-w-full">
              <button
                type="button"
                data-testid="play-take-btn"
                onClick={handlePlayRecordedTake}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md bg-[var(--tw-accent)] text-[var(--tw-accent-ink)] text-[11px] font-bold whitespace-nowrap"
              >
                {autoPlayingKind === 'take' ? (
                  <>
                    <Square className="w-3 h-3" />
                    Stop
                  </>
                ) : (
                  <>
                    <Play className="w-3 h-3" />
                    Play Take
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="save-take-btn"
                onClick={() => {
                  onRecordNotes(activeTrack, recordedTake);
                  onToast(`Added ${recordedTake.length} recorded notes to ${activeTrack}`);
                }}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-[var(--tw-line2)] bg-[var(--tw-bg)] text-[11px] font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-accent)] whitespace-nowrap"
              >
                <Send className="w-3 h-3" />
                Send to {activeTrack}
              </button>

              <button
                type="button"
                onClick={async () => {
                  onChangePastedNotesText(formattedTakeText);
                  try {
                    await navigator.clipboard.writeText(formattedTakeText);
                    onToast('Copied notes to Paste Box & clipboard');
                  } catch {
                    onToast('Loaded take into Paste Notes box');
                  }
                }}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-[var(--tw-line2)] bg-[var(--tw-bg)] text-[11px] font-semibold text-[var(--tw-fg2)] hover:text-[var(--tw-fg)] whitespace-nowrap"
              >
                <Copy className="w-3 h-3" />
                To Paste Box
              </button>

              <button
                type="button"
                aria-label="Clear recorded take"
                onClick={() => onChangeRecordedTake([])}
                className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-[var(--tw-line2)] bg-[var(--tw-bg)] text-[11px] text-[var(--tw-muted)] hover:text-[var(--tw-danger)]"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Diatonic Chord Pads */}
      <div className="space-y-1.5">
        <span className="font-mono-tab text-[10px] uppercase tracking-wider text-[var(--tw-muted)] block">
          Chord Pads · {NOTE_NAMES[spec.keyPc]} {spec.scale} (click to play, + to add to progression)
        </span>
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
                className="flex-1 px-2.5 py-1.5 text-left hover:bg-[var(--tw-accent-soft)] transition-colors min-w-0"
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

      {/* Playable 3-Octave Concert Grand Piano Keyboard (C3–C6 default) */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono-tab text-[var(--tw-muted)]">
          <span>
            Press &amp; hold keys with mouse or keyboard (middle octave{' '}
            <strong className="text-[var(--tw-fg2)]">Z–M</strong>, upper{' '}
            <strong className="text-[var(--tw-fg2)]">Q–I</strong>, hold{' '}
            <strong className="text-[var(--tw-fg2)]">Tab</strong> for sustain)
          </span>
          {(heldMidis.size > 0 || autoActiveMidis.size > 0 || songMidiSet.size > 0) && (
            <span data-testid="active-piano-notes-readout" className="text-[var(--tw-accent)] font-semibold">
              Active:{' '}
              {Array.from(
                new Set([
                  ...Array.from(heldMidis),
                  ...Array.from(autoActiveMidis),
                  ...Array.from(songMidiSet),
                ])
              )
                .sort((a, b) => a - b)
                .map((m) => midiToName(m))
                .join(' · ')}
            </span>
          )}
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="relative min-w-[780px] h-32 select-none rounded-b-lg bg-zinc-950/20 p-[1px]">
            <div
              className="grid h-full"
              style={{ gridTemplateColumns: `repeat(${whiteKeys.length}, minmax(0, 1fr))` }}
            >
              {whiteKeys.map((k) => {
                const isDown = isMidiActive(k.midi);
                const isPastedTarget = pastedMidiSet.has(k.midi);
                const disabled = scaleFilter && !k.inScale;
                return (
                  <button
                    key={k.midi}
                    type="button"
                    data-testid={`piano-key-${k.midi}`}
                    data-note={k.label}
                    data-qwerty={k.qwerty || undefined}
                    data-active={isDown ? 'true' : 'false'}
                    aria-pressed={isDown}
                    disabled={disabled}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      pressKeyDown(`ptr-${k.midi}`, k.midi, 0.86);
                    }}
                    onPointerUp={() => releaseKeyUp(`ptr-${k.midi}`)}
                    onPointerLeave={() => releaseKeyUp(`ptr-${k.midi}`)}
                    onPointerCancel={() => releaseKeyUp(`ptr-${k.midi}`)}
                    className={`relative h-full rounded-b-lg border flex flex-col justify-end items-center pb-2 transition-all ${
                      isDown
                        ? 'bg-[var(--tw-accent)] border-[var(--tw-accent)] text-[var(--tw-accent-ink)] translate-y-[2px] shadow-inner'
                        : disabled
                          ? 'bg-[var(--tw-panel)] border-[var(--tw-line)] opacity-35 cursor-not-allowed'
                          : isPastedTarget
                            ? 'bg-gradient-to-b from-[#fffaf0] to-[#fae7c4] dark:from-[#262b36] dark:to-[#2e2618] border-[var(--tw-accent)]/60 text-[var(--tw-fg)]'
                            : 'bg-gradient-to-b from-[#fdfcf9] to-[#ebe6da] dark:from-[#222937] dark:to-[#181e29] border-[var(--tw-line2)] hover:border-[var(--tw-accent)] text-[var(--tw-fg)] shadow-sm'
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
                      <span
                        className={`font-mono-tab text-[9px] mt-0.5 leading-none ${
                          isDown ? 'opacity-90' : 'text-[var(--tw-muted)]'
                        }`}
                      >
                        {k.qwerty}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Black Keys Overlay */}
            <div className="pointer-events-none absolute inset-x-[1px] top-[1px] h-[58%]">
              {blackKeys.map((k) => {
                const isDown = isMidiActive(k.midi);
                const isPastedTarget = pastedMidiSet.has(k.midi);
                const disabled = scaleFilter && !k.inScale;
                const blackW = (100 / whiteKeys.length) * 0.64;
                const leftPct = (k.whitesBefore / whiteKeys.length) * 100 - blackW / 2;
                return (
                  <button
                    key={k.midi}
                    type="button"
                    data-testid={`piano-key-${k.midi}`}
                    data-note={k.label}
                    data-qwerty={k.qwerty || undefined}
                    data-active={isDown ? 'true' : 'false'}
                    aria-pressed={isDown}
                    disabled={disabled}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      pressKeyDown(`ptr-${k.midi}`, k.midi, 0.86);
                    }}
                    onPointerUp={() => releaseKeyUp(`ptr-${k.midi}`)}
                    onPointerLeave={() => releaseKeyUp(`ptr-${k.midi}`)}
                    onPointerCancel={() => releaseKeyUp(`ptr-${k.midi}`)}
                    style={{ left: `${leftPct}%`, width: `${blackW}%` }}
                    className={`pointer-events-auto absolute top-0 h-full rounded-b-md border flex flex-col justify-end items-center pb-1.5 shadow-md transition-all ${
                      isDown
                        ? 'bg-[var(--tw-accent)] border-[var(--tw-accent)] text-[var(--tw-accent-ink)] translate-y-[2px]'
                        : disabled
                          ? 'bg-zinc-900 border-zinc-800 opacity-30 cursor-not-allowed'
                          : isPastedTarget
                            ? 'bg-gradient-to-b from-zinc-800 to-zinc-900 border-[var(--tw-accent)] text-amber-200'
                            : 'bg-gradient-to-b from-zinc-800 to-zinc-950 border-zinc-700 hover:border-[var(--tw-accent)] text-zinc-200'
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
                      <span className="font-mono-tab text-[9px] opacity-85 leading-none">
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

      {/* Paste Piano Notes & Auto-Click Player */}
      <div
        data-testid="paste-notes-panel"
        className="rounded-lg border border-[var(--tw-line)] bg-[var(--tw-panel)] p-3 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <span className="font-mono-tab text-[11px] uppercase tracking-wider text-[var(--tw-fg)] font-semibold">
              Paste Piano Notes (Auto-Clicks Keys &amp; Plays Grand Piano)
            </span>
            <p className="text-[11px] text-[var(--tw-muted)]">
              Accepts note names (C4 D4 E4), chords (C4+E4+G4), durations (:1/8 :1/4 :1/2), rests (-), MIDI (60 64), or Sargam (Sa Re Ga Ma).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {SAMPLE_PASTE_MELODIES.map((sample) => (
              <button
                key={sample.label}
                type="button"
                onClick={() => {
                  clearAutoPlayback();
                  onChangePastedNotesText(sample.notes);
                }}
                className="px-2 py-1 rounded-md border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[11px] text-[var(--tw-fg2)] hover:border-[var(--tw-accent)] hover:text-[var(--tw-fg)] whitespace-nowrap"
              >
                {sample.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto] gap-2.5 items-start">
          <textarea
            data-testid="paste-notes-input"
            aria-label="Paste piano notes"
            rows={2}
            value={pastedNotesText}
            onChange={(e) => {
              clearAutoPlayback();
              onChangePastedNotesText(e.target.value);
            }}
            placeholder="Paste notes e.g.: C4:1/8 D4:1/8 E4:1/8 E4:1/8 | (C4+E4+G4):1/4 D4:1/8 E4:1/4"
            className="w-full rounded-lg bg-[var(--tw-bg)] border border-[var(--tw-line2)] px-3 py-2 font-mono-tab text-xs text-[var(--tw-fg)] placeholder:text-[var(--tw-muted)] focus:border-[var(--tw-accent)] focus:outline-none resize-y"
          />

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={async () => {
                try {
                  const txt = await navigator.clipboard.readText();
                  if (txt) {
                    clearAutoPlayback();
                    onChangePastedNotesText(txt);
                    onToast('Pasted notes from clipboard');
                  }
                } catch {
                  onToast('Press Ctrl+V inside the note box to paste.');
                }
              }}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg2)] hover:text-[var(--tw-fg)] whitespace-nowrap"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              Paste
            </button>

            <button
              type="button"
              data-testid="play-pasted-notes-btn"
              onClick={handlePlayPastedNotes}
              disabled={!parsedPastedEvents.length}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--tw-accent)] text-[var(--tw-accent-ink)] text-xs font-bold hover:brightness-105 disabled:opacity-45 whitespace-nowrap"
            >
              {autoPlayingKind === 'pasted' ? (
                <>
                  <Square className="w-3.5 h-3.5" />
                  Stop Notes
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  Play Notes ({parsedPastedEvents.length})
                </>
              )}
            </button>

            <button
              type="button"
              data-testid="commit-pasted-notes-btn"
              disabled={!parsedPastedEvents.length}
              onClick={() => {
                const flat: RecordedTakeNote[] = [];
                for (const ev of parsedPastedEvents) {
                  for (const m of ev.midis) {
                    flat.push({ step: ev.step, midi: m, durSteps: ev.durSteps, vel: ev.vel });
                  }
                }
                onRecordNotes(activeTrack, flat);
                onToast(`Added ${flat.length} pasted notes to ${activeTrack}`);
              }}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-accent)] disabled:opacity-45 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              Add to {activeTrack}
            </button>

            {pastedNotesText && (
              <button
                type="button"
                aria-label="Clear pasted notes"
                onClick={() => {
                  clearAutoPlayback();
                  onChangePastedNotesText('');
                }}
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[var(--tw-muted)] hover:text-[var(--tw-danger)]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Parsed Sequence Preview Strip showing active auto-clicked node */}
        {parsedPastedEvents.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 pt-0.5" data-testid="pasted-notes-sequence">
            {parsedPastedEvents.slice(0, 28).map((ev, idx) => {
              const isCurrent = autoPlayingKind === 'pasted' && activePasteIdx === idx;
              return (
                <button
                  key={`${ev.step}-${idx}`}
                  type="button"
                  onClick={() => {
                    flashMidisBriefly(ev.midis, 260);
                    const target: ManualNoteEdit['track'] | 'piano' =
                      instrumentMode === 'piano' ? 'piano' : activeTrack;
                    for (const m of ev.midis) onAuditionNote(target, m, ev.durSteps, ev.vel);
                  }}
                  className={`px-2 py-0.5 rounded font-mono-tab text-[11px] border transition-colors ${
                    isCurrent
                      ? 'bg-[var(--tw-accent)] border-[var(--tw-accent)] text-[var(--tw-accent-ink)] font-bold'
                      : 'bg-[var(--tw-panel2)] border-[var(--tw-line)] text-[var(--tw-fg2)] hover:border-[var(--tw-accent)]'
                  }`}
                >
                  {ev.label}
                </button>
              );
            })}
            {parsedPastedEvents.length > 28 && (
              <span className="font-mono-tab text-[11px] text-[var(--tw-muted)] px-1">
                +{parsedPastedEvents.length - 28} more
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
