import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Circle,
  ClipboardPaste,
  Copy,
  Disc,
  Download,
  Piano,
  Play,
  Plus,
  Search,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { ClipboardPasteAssist } from './ClipboardPasteAssist';
import { InstrumentSymbol } from './InstrumentIcons';
import { renderSoloNotesOffline, type SoloOfflineRenderNote } from '../audio/engine';
import { writeClipboardText, readClipboardText } from '../utils/clipboard';
import { computeTrackKeyboardDefaults, diatonicChordsForSpec } from '../music/composer';
import { buildSoloMidi, encodeWav } from '../music/exportUtils';
import {
  findInstrumentItem,
  INSTRUMENT_CATEGORY_TABS,
  STUDIO_INSTRUMENTS,
  type InstrumentStudioCategory,
} from '../music/instrumentCatalog';
import {
  formatNotesToString,
  parsePastedNotes,
  SAMPLE_PASTE_MELODIES,
} from '../music/noteParser';
import { slug } from '../music/promptParser';
import { PATCH_LABEL } from '../music/styles';
import { clamp, midiToName, mod12, NOTE_NAMES, SCALES, voiceChord } from '../music/theory';
import type { ChordInfo, CompositionSpec, GeneratedSong, ManualNoteEdit } from '../types/music';

export interface RecordedTakeNote {
  step: number;
  midi: number;
  durSteps: number;
  vel: number;
}

interface ComposerKeyboardPanelProps {
  spec: CompositionSpec;
  song: GeneratedSong;
  activeTrack: ManualNoteEdit['track'];
  eq?: { bass: number; mid: number; treble: number };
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
  onAuditionNote: (target: string, midi: number, durSteps: number, vel: number) => void;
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

// Full 37-key (3-octave C3..C6 at default range) non-conflicting QWERTY mapping
const SEMITONE_TO_QWERTY: Record<number, string> = {
  // Lower octave (C3..B3 at default range)
  0: 'a', 1: '1', 2: 's', 3: '2', 4: 'd', 5: 'f', 6: '3', 7: 'g', 8: '4', 9: 'h', 10: '5', 11: 'j',
  // Middle octave (C4..B4 at default range; M triggers B4)
  12: 'z', 13: '6', 14: 'x', 15: '7', 16: 'c', 17: 'v', 18: '8', 19: 'b', 20: '9', 21: 'n', 22: '0', 23: 'm',
  // Upper octave + top C (C5..C6 at default range)
  24: 'q', 25: 'o', 26: 'w', 27: 'p', 28: 'e', 29: 'r', 30: ',', 31: 't', 32: '.', 33: 'y', 34: '/', 35: 'u', 36: 'i',
};

const BLACK_SEMITONES = new Set([1, 3, 6, 8, 10]);

function triggerBlobDownload(bytes: Uint8Array, mime: string, filename: string) {
  const part: ArrayBuffer =
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength &&
    bytes.buffer instanceof ArrayBuffer
      ? bytes.buffer
      : new Uint8Array(bytes).buffer;
  const blob = new Blob([part], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function ComposerKeyboardPanel({
  spec,
  song,
  activeTrack,
  eq,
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
  const initialDefaults = computeTrackKeyboardDefaults(spec, song, activeTrack);
  const [baseOctave, setBaseOctave] = useState(initialDefaults.baseOctave); // 1..5 => C1..C4 up to C5..C8
  const [quantizeSteps, setQuantizeSteps] = useState<number>(initialDefaults.quantizeSteps);
  const [instrumentMode, setInstrumentMode] = useState<'studio' | 'track'>('studio');
  const [selectedInstrumentId, setSelectedInstrumentId] = useState(initialDefaults.instrumentId);
  const [browserOpen, setBrowserOpen] = useState(true);
  const [browserCategory, setBrowserCategory] = useState<InstrumentStudioCategory>('all');
  const [instrumentQuery, setInstrumentQuery] = useState('');
  const [exportingKind, setExportingKind] = useState<'none' | 'take-wav' | 'pasted-wav'>('none');
  const [sustainPedal, setSustainPedal] = useState(false);
  const [scaleFilter, setScaleFilter] = useState(false);
  const [mobileKeyMode, setMobileKeyMode] = useState<'alphabet' | 'piano'>('alphabet');
  const [mobileOctave, setMobileOctave] = useState(initialDefaults.mobileOctave); // 1..6
  const [showMobileSharps, setShowMobileSharps] = useState(true);

  const lastAutoSyncKeyRef = useRef<string>(
    `${song.seed}|${activeTrack}|${spec.patches[activeTrack] || ''}`
  );
  useEffect(() => {
    const syncKey = `${song.seed}|${activeTrack}|${spec.patches[activeTrack] || ''}`;
    if (lastAutoSyncKeyRef.current === syncKey) return;
    lastAutoSyncKeyRef.current = syncKey;
    const next = computeTrackKeyboardDefaults(spec, song, activeTrack);
    setSelectedInstrumentId(next.instrumentId);
    setBaseOctave(next.baseOctave);
    setMobileOctave(next.mobileOctave);
    setQuantizeSteps(next.quantizeSteps);
  }, [song, spec, activeTrack]);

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
  const [pasteNotesAssist, setPasteNotesAssist] = useState(false);
  const [pasteInternalFallback, setPasteInternalFallback] = useState<string | null>(null);
  const pasteNotesRef = useRef<HTMLTextAreaElement | null>(null);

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

  const selectedInstrument = useMemo(
    () => findInstrumentItem(selectedInstrumentId) || STUDIO_INSTRUMENTS[0],
    [selectedInstrumentId]
  );

  const activeSoundPatch =
    instrumentMode === 'studio' ? selectedInstrument.patchId : spec.patches[activeTrack] || 'piano';

  const activeInstrumentDisplayName =
    instrumentMode === 'studio'
      ? selectedInstrument.name
      : PATCH_LABEL[activeSoundPatch] || activeSoundPatch;

  const filteredInstruments = useMemo(() => {
    const q = instrumentQuery.trim().toLowerCase();
    return STUDIO_INSTRUMENTS.filter((item) => {
      if (browserCategory !== 'all' && item.category !== browserCategory) return false;
      if (!q) return true;
      const hay = `${item.name} ${item.family} ${item.origin} ${item.patchId} ${item.aliases || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [browserCategory, instrumentQuery]);

  const baseMidi = clamp((baseOctave + 1) * 12, 24, 72); // C1 = 24 up to C5 = 72 (C5..C8)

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
      const mapped = SEMITONE_TO_QWERTY[i];
      const qwerty = mapped ? mapped.toUpperCase() : '';
      return {
        midi,
        pc,
        isBlack,
        inScale,
        label: midiToName(midi),
        qwerty,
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
        onToast(`Captured ${normalized.length} ${activeInstrumentDisplayName} notes`);
      } else {
        onToast('No notes recorded in that take.');
      }
    }
  }, [isRecording, playing, finalizeOpenRecordedNote, onChangeRecordedTake, onToast, activeInstrumentDisplayName]);

  const triggerChordPad = useCallback(
    (ch: ChordInfo & { roman: string }) => {
      const center = activeTrack === 'bass' ? 42 : 60;
      const voiced = voiceChord(ch.ints, ch.rootPc, center, null);
      flashMidisBriefly(voiced.notes, 280);
      const patchOverride = instrumentMode === 'studio' ? activeSoundPatch : null;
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
      activeSoundPatch,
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
      const playSoundTarget = instrumentMode === 'studio' ? activeSoundPatch : activeTrack;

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
    [clearAutoPlayback, spec.bpm, instrumentMode, activeSoundPatch, activeTrack, onAuditionNote]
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

  // QWERTY Piano Listener (covers all 37 keys C3..C6 including A-J, Z-M, Q-I, plus Tab sustain pedal)
  useEffect(() => {
    const keyMap = new Map<string, number>();
    for (const [offsetStr, keyChar] of Object.entries(SEMITONE_TO_QWERTY)) {
      keyMap.set(keyChar, baseMidi + Number(offsetStr));
    }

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
  }, [baseMidi, pressKeyDown, releaseKeyUp, onReleaseSustain]);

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

  const flatPastedNotes: SoloOfflineRenderNote[] = useMemo(() => {
    const out: SoloOfflineRenderNote[] = [];
    for (const ev of parsedPastedEvents) {
      for (const m of ev.midis) {
        out.push({ step: ev.step, midi: m, durSteps: ev.durSteps, vel: ev.vel });
      }
    }
    return out;
  }, [parsedPastedEvents]);

  const handleDownloadSoloWav = async (kind: 'take' | 'pasted') => {
    const notes = kind === 'take' ? recordedTake : flatPastedNotes;
    if (!notes.length || exportingKind !== 'none') return;
    setExportingKind(kind === 'take' ? 'take-wav' : 'pasted-wav');
    try {
      const buf = await renderSoloNotesOffline({
        notes,
        patchName: activeSoundPatch,
        bpm: spec.bpm,
        eq,
        tuningCents: spec.tuningCents,
      });
      const { bytes } = encodeWav(buf, true);
      const baseName = slug(activeInstrumentDisplayName || activeSoundPatch) || 'instrument';
      triggerBlobDownload(bytes, 'audio/wav', `${baseName}-${kind}.wav`);
      onToast(`Downloaded ${activeInstrumentDisplayName} WAV`);
    } catch (err: unknown) {
      onToast(err instanceof Error ? err.message : 'Instrument WAV export failed');
    } finally {
      setExportingKind('none');
    }
  };

  const handleDownloadSoloMidi = (kind: 'take' | 'pasted') => {
    const notes = kind === 'take' ? recordedTake : flatPastedNotes;
    if (!notes.length) return;
    const midiBytes = buildSoloMidi(notes, spec.bpm);
    const baseName = slug(activeInstrumentDisplayName || activeSoundPatch) || 'instrument';
    triggerBlobDownload(midiBytes, 'audio/midi', `${baseName}-${kind}.mid`);
    onToast(`Downloaded ${activeInstrumentDisplayName} MIDI`);
  };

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

          <button
            type="button"
            data-testid="instrument-browser-toggle"
            aria-expanded={browserOpen}
            onClick={() => setBrowserOpen((o) => !o)}
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
              browserOpen
                ? 'bg-[var(--tw-accent-soft)] border-[var(--tw-accent)] text-[var(--tw-accent)]'
                : 'border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[var(--tw-fg)] hover:border-[var(--tw-accent)]'
            }`}
          >
            <InstrumentSymbol patch={selectedInstrument.patchId} className="w-4 h-4 shrink-0" />
            <span className="max-w-[160px] sm:max-w-[180px] truncate" data-testid="active-studio-instrument-name">
              {selectedInstrument.name}
            </span>
            {browserOpen ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          <div
            role="group"
            aria-label="Keyboard sound"
            className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--tw-panel2)] border border-[var(--tw-line)]"
          >
            <button
              type="button"
              data-testid="sound-studio-instrument-btn"
              onClick={() => setInstrumentMode('studio')}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                instrumentMode === 'studio'
                  ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                  : 'text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
              }`}
            >
              Chosen Instrument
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
              onClick={() => {
                setMobileOctave((o) => {
                  const next = clamp(o - 1, 1, 6);
                  setBaseOctave(clamp(next - 1, 1, 5));
                  return next;
                });
              }}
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
              onClick={() => {
                setMobileOctave((o) => {
                  const next = clamp(o + 1, 1, 6);
                  setBaseOctave(clamp(next - 1, 1, 5));
                  return next;
                });
              }}
              className="px-1.5 text-xs font-bold text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]"
            >
              +
            </button>
            <span className="h-3.5 w-px bg-[var(--tw-line)] mx-0.5 hidden sm:inline-block" />
            <span className="font-mono-tab text-[10px] uppercase text-[var(--tw-muted)] hidden sm:inline">
              Oct
            </span>
            <div className="hidden sm:flex items-center gap-0.5">
              {[1, 2, 3, 4, 5, 6].map((oct) => (
                <button
                  key={oct}
                  type="button"
                  data-testid={`desktop-oct-${oct}`}
                  onClick={() => {
                    setMobileOctave(oct);
                    setBaseOctave(clamp(oct - 1, 1, 5));
                  }}
                  className={`w-6 h-5 rounded text-[11px] font-mono-tab font-semibold transition-colors ${
                    mobileOctave === oct
                      ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                      : 'text-[var(--tw-fg2)] hover:text-[var(--tw-fg)] hover:bg-[var(--tw-panel)]'
                  }`}
                >
                  {oct}
                </button>
              ))}
            </div>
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
              : 'Record'}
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

      {/* All-Instruments Studio Browser (Indian Tantu/Sushir/Avanaddha/Ghana/Modern + Global Families) */}
      {browserOpen && (
        <div
          data-testid="instrument-browser-panel"
          className="rounded-lg border border-[var(--tw-line)] bg-[var(--tw-panel)] p-3 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-[var(--tw-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                data-testid="instrument-search-input"
                aria-label="Search all instruments"
                value={instrumentQuery}
                onChange={(e) => setInstrumentQuery(e.target.value)}
                placeholder="Search any Indian or global instrument (Sitar, Damru, Tabla, Bansuri, Sarangi, Piano, Theremin, Kora...)"
                className="w-full h-8 pl-8 pr-7 rounded-md bg-[var(--tw-bg)] border border-[var(--tw-line2)] text-xs text-[var(--tw-fg)] placeholder:text-[var(--tw-muted)] focus:border-[var(--tw-accent)] focus:outline-none"
              />
              {instrumentQuery && (
                <button
                  type="button"
                  aria-label="Clear instrument search"
                  onClick={() => setInstrumentQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--tw-muted)] hover:text-[var(--tw-fg)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <span className="font-mono-tab text-[11px] text-[var(--tw-muted)] whitespace-nowrap">
              Playing: <strong className="text-[var(--tw-accent)]">{activeInstrumentDisplayName}</strong> ({filteredInstruments.length} shown)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {INSTRUMENT_CATEGORY_TABS.map((tab) => {
              const active = browserCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`instrument-cat-${tab.id}`}
                  onClick={() => setBrowserCategory(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                      : 'bg-[var(--tw-panel2)] border border-[var(--tw-line)] text-[var(--tw-fg2)] hover:border-[var(--tw-accent)] hover:text-[var(--tw-fg)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {filteredInstruments.length === 0 ? (
            <p className="text-xs text-[var(--tw-muted)] py-2">
              No matching instruments found — try clearing your search or switching to All Instruments.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-1.5 max-h-44 overflow-y-auto pr-1">
              {filteredInstruments.map((item) => {
                const isSelected = instrumentMode === 'studio' && selectedInstrument.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`instrument-option-${item.id}`}
                    title={`${item.name} — ${item.family} (${item.origin})`}
                    onClick={() => {
                      setSelectedInstrumentId(item.id);
                      setInstrumentMode('studio');
                      flashMidisBriefly([60], 220);
                      onAuditionNote(item.patchId, 60, 2, 0.78);
                    }}
                    className={`text-left px-2.5 py-2 rounded-lg border transition-colors min-w-0 flex items-center gap-2 ${
                      isSelected
                        ? 'bg-[var(--tw-accent-soft)] border-[var(--tw-accent)] text-[var(--tw-fg)]'
                        : 'bg-[var(--tw-panel2)] border-[var(--tw-line)] text-[var(--tw-fg2)] hover:border-[var(--tw-accent)] hover:text-[var(--tw-fg)]'
                    }`}
                  >
                    <InstrumentSymbol
                      patch={item.patchId}
                      className={`w-4 h-4 shrink-0 ${isSelected ? 'text-[var(--tw-accent)]' : 'text-[var(--tw-fg2)]'}`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[11px] font-semibold truncate text-[var(--tw-fg)]">
                        {item.name}
                      </span>
                      <span className="block font-mono-tab text-[10px] truncate text-[var(--tw-muted)]">
                        {item.family} · {item.origin}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Recorded Take Workbench */}
      {(isRecording || recordedTake.length > 0) && (
        <div
          data-testid="recorded-take-bar"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] px-3 py-2"
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-xs font-semibold text-[var(--tw-fg)]">
              {isRecording
                ? `Recording live take (${activeInstrumentDisplayName})… ${liveRecCount} note${liveRecCount === 1 ? '' : 's'} captured`
                : `Recorded Take (${recordedTake.length} notes · ${activeInstrumentDisplayName})`}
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
                data-testid="download-take-wav-btn"
                disabled={exportingKind !== 'none'}
                onClick={() => void handleDownloadSoloWav('take')}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-[var(--tw-line2)] bg-[var(--tw-bg)] text-[11px] font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-accent)] disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="w-3 h-3" />
                {exportingKind === 'take-wav' ? 'Rendering...' : 'Download WAV'}
              </button>

              <button
                type="button"
                data-testid="download-take-midi-btn"
                onClick={() => handleDownloadSoloMidi('take')}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-[var(--tw-line2)] bg-[var(--tw-bg)] text-[11px] font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-accent)] whitespace-nowrap"
              >
                <Download className="w-3 h-3" />
                MIDI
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
                  const ok = await writeClipboardText(formattedTakeText);
                  if (ok) {
                    onToast('Copied notes to Paste Box & clipboard');
                  } else {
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

      {/* Mobile Zero-Scroll Touch Keyboard: Alphabet Grid Pads OR Full-Width 1-Octave Piano */}
      <div className="md:hidden space-y-2.5" data-testid="mobile-touch-keyboard">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--tw-panel2)] border border-[var(--tw-line)]">
            <button
              type="button"
              data-testid="mobile-keys-alphabet-tab"
              onClick={() => setMobileKeyMode('alphabet')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap ${
                mobileKeyMode === 'alphabet'
                  ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                  : 'text-[var(--tw-fg2)]'
              }`}
            >
              Alphabet Keys
            </button>
            <button
              type="button"
              data-testid="mobile-keys-piano-tab"
              onClick={() => setMobileKeyMode('piano')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap ${
                mobileKeyMode === 'piano'
                  ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                  : 'text-[var(--tw-fg2)]'
              }`}
            >
              1-Oct Piano
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {mobileKeyMode === 'alphabet' && (
              <button
                type="button"
                onClick={() => setShowMobileSharps((s) => !s)}
                className={`h-7 px-2 rounded-md border text-[11px] font-mono-tab font-semibold ${
                  showMobileSharps
                    ? 'bg-[var(--tw-accent-soft)] border-[var(--tw-accent)] text-[var(--tw-accent)]'
                    : 'bg-[var(--tw-panel2)] border-[var(--tw-line)] text-[var(--tw-muted)]'
                }`}
              >
                # Sharps
              </button>
            )}
            <div className="flex items-center gap-0.5 rounded-lg bg-[var(--tw-panel2)] border border-[var(--tw-line)] px-1 py-0.5">
              <button
                type="button"
                aria-label="Mobile octave down"
                onClick={() => {
                  setMobileOctave((o) => {
                    const next = clamp(o - 1, 1, 6);
                    setBaseOctave(clamp(next - 1, 1, 5));
                    return next;
                  });
                }}
                className="w-6 h-6 text-xs font-bold text-[var(--tw-fg2)]"
              >
                -
              </button>
              {[1, 2, 3, 4, 5, 6].map((oct) => (
                <button
                  key={oct}
                  type="button"
                  data-testid={`mobile-oct-${oct}`}
                  onClick={() => {
                    setMobileOctave(oct);
                    setBaseOctave(clamp(oct - 1, 1, 5));
                  }}
                  className={`px-1.5 h-6 rounded text-[11px] font-mono-tab font-bold transition-colors ${
                    mobileOctave === oct
                      ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                      : 'text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
                  }`}
                >
                  {oct}
                </button>
              ))}
              <button
                type="button"
                aria-label="Mobile octave up"
                onClick={() => {
                  setMobileOctave((o) => {
                    const next = clamp(o + 1, 1, 6);
                    setBaseOctave(clamp(next - 1, 1, 5));
                    return next;
                  });
                }}
                className="w-6 h-6 text-xs font-bold text-[var(--tw-fg2)]"
              >
                +
              </button>
            </div>
          </div>
        </div>

        {(() => {
          const mobBase = (mobileOctave + 1) * 12; // e.g. C4 = 60
          const naturals = [
            { semi: 0, alpha: 'A', note: 'C', sargam: 'Sa' },
            { semi: 2, alpha: 'S', note: 'D', sargam: 'Re' },
            { semi: 4, alpha: 'D', note: 'E', sargam: 'Ga' },
            { semi: 5, alpha: 'F', note: 'F', sargam: 'Ma' },
            { semi: 7, alpha: 'G', note: 'G', sargam: 'Pa' },
            { semi: 9, alpha: 'H', note: 'A', sargam: 'Dha' },
            { semi: 11, alpha: 'J', note: 'B', sargam: 'Ni' },
            { semi: 12, alpha: 'K', note: 'C', sargam: "Sa'" },
          ];
          const sharps = [
            { semi: 1, alpha: '1', label: 'C#', whiteIdx: 0 },
            { semi: 3, alpha: '2', label: 'D#', whiteIdx: 1 },
            { semi: 6, alpha: '3', label: 'F#', whiteIdx: 3 },
            { semi: 8, alpha: '4', label: 'G#', whiteIdx: 4 },
            { semi: 10, alpha: '5', label: 'A#', whiteIdx: 5 },
          ];

          if (mobileKeyMode === 'alphabet') {
            return (
              <div className="space-y-2" data-testid="mobile-alphabet-pad-grid">
                {showMobileSharps && (
                  <div className="grid grid-cols-5 gap-1.5">
                    {sharps.map((sh) => {
                      const midi = mobBase + sh.semi;
                      const pc = mod12(midi);
                      const inScale = scaleSet.has(pc);
                      const disabled = scaleFilter && !inScale;
                      const isDown = isMidiActive(midi);
                      const oct = Math.floor(midi / 12) - 1;
                      return (
                        <button
                          key={sh.semi}
                          type="button"
                          disabled={disabled}
                          data-testid={`mob-alpha-key-${sh.alpha}`}
                          aria-pressed={isDown}
                          onPointerDown={(e) => {
                            e.preventDefault();
                            pressKeyDown(`mob-${midi}`, midi, 0.86);
                          }}
                          onPointerUp={() => releaseKeyUp(`mob-${midi}`)}
                          onPointerLeave={() => releaseKeyUp(`mob-${midi}`)}
                          onPointerCancel={() => releaseKeyUp(`mob-${midi}`)}
                          className={`min-h-[44px] rounded-lg border flex flex-col items-center justify-center select-none ${
                            isDown
                              ? 'bg-[var(--tw-accent)] border-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                              : disabled
                                ? 'bg-zinc-900/60 border-[var(--tw-line)] opacity-35'
                                : 'bg-zinc-900 border-zinc-700 text-zinc-100'
                          }`}
                        >
                          <span className="font-mono-tab text-[10px] opacity-70">{sh.alpha}</span>
                          <span className="font-mono-tab text-xs font-bold leading-tight">
                            {sh.label}{oct}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-4 gap-2">
                  {naturals.map((nt) => {
                    const midi = mobBase + nt.semi;
                    const pc = mod12(midi);
                    const inScale = scaleSet.has(pc);
                    const disabled = scaleFilter && !inScale;
                    const isDown = isMidiActive(midi);
                    const oct = Math.floor(midi / 12) - 1;
                    return (
                      <button
                        key={nt.semi}
                        type="button"
                        disabled={disabled}
                        data-testid={`mob-alpha-key-${nt.alpha}`}
                        aria-pressed={isDown}
                        onPointerDown={(e) => {
                          e.preventDefault();
                          pressKeyDown(`mob-${midi}`, midi, 0.88);
                        }}
                        onPointerUp={() => releaseKeyUp(`mob-${midi}`)}
                        onPointerLeave={() => releaseKeyUp(`mob-${midi}`)}
                        onPointerCancel={() => releaseKeyUp(`mob-${midi}`)}
                        className={`min-h-[58px] rounded-xl border p-1.5 flex flex-col items-center justify-between select-none shadow-sm ${
                          isDown
                            ? 'bg-[var(--tw-accent)] border-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                            : disabled
                              ? 'bg-[var(--tw-panel)] border-[var(--tw-line)] opacity-35'
                              : 'bg-[var(--tw-panel2)] border-[var(--tw-line2)] text-[var(--tw-fg)] hover:border-[var(--tw-accent)]'
                        }`}
                      >
                        <div className="w-full flex items-center justify-between px-0.5">
                          <span className="font-mono-tab text-[10px] font-semibold opacity-75">
                            {nt.note}{oct}
                          </span>
                          {inScale && (
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                isDown ? 'bg-[var(--tw-accent-ink)]' : 'bg-[var(--tw-accent)]'
                              }`}
                            />
                          )}
                        </div>
                        <span className="font-display text-lg font-extrabold leading-none">
                          {nt.alpha}
                        </span>
                        <span className="font-mono-tab text-[10px] opacity-75 leading-none">
                          {nt.sargam}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          }

          // Zero-scroll 1-Octave Fit Piano across full phone width with finger slide glissando
          return (
            <div
              className="relative w-full h-36 select-none rounded-b-xl bg-zinc-950/20 p-[1px]"
              data-testid="mobile-fit-piano"
            >
              <div className="grid grid-cols-8 h-full">
                {naturals.map((nt) => {
                  const midi = mobBase + nt.semi;
                  const pc = mod12(midi);
                  const inScale = scaleSet.has(pc);
                  const disabled = scaleFilter && !inScale;
                  const isDown = isMidiActive(midi);
                  const oct = Math.floor(midi / 12) - 1;
                  return (
                    <button
                      key={nt.semi}
                      type="button"
                      disabled={disabled}
                      aria-pressed={isDown}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        pressKeyDown(`mobp-${midi}`, midi, 0.88);
                      }}
                      onPointerEnter={(e) => {
                        if (e.buttons === 1) pressKeyDown(`mobp-${midi}`, midi, 0.88);
                      }}
                      onPointerUp={() => releaseKeyUp(`mobp-${midi}`)}
                      onPointerLeave={() => releaseKeyUp(`mobp-${midi}`)}
                      onPointerCancel={() => releaseKeyUp(`mobp-${midi}`)}
                      className={`h-full rounded-b-lg border flex flex-col justify-end items-center pb-2 ${
                        isDown
                          ? 'bg-[var(--tw-accent)] border-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                          : disabled
                            ? 'bg-[var(--tw-panel)] border-[var(--tw-line)] opacity-35'
                            : 'bg-gradient-to-b from-[#fdfcf9] to-[#ebe6da] dark:from-[#222937] dark:to-[#181e29] border-[var(--tw-line2)] text-[var(--tw-fg)]'
                      }`}
                    >
                      <span className="font-mono-tab text-[10px] font-bold leading-none">
                        {nt.alpha}
                      </span>
                      <span className="font-mono-tab text-[9px] opacity-75 mt-0.5 leading-none">
                        {nt.note}{oct}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="pointer-events-none absolute inset-x-[1px] top-[1px] h-[56%]">
                {sharps.map((sh) => {
                  const midi = mobBase + sh.semi;
                  const pc = mod12(midi);
                  const inScale = scaleSet.has(pc);
                  const disabled = scaleFilter && !inScale;
                  const isDown = isMidiActive(midi);
                  const bw = (100 / 8) * 0.66;
                  const leftPct = ((sh.whiteIdx + 1) / 8) * 100 - bw / 2;
                  return (
                    <button
                      key={sh.semi}
                      type="button"
                      disabled={disabled}
                      aria-pressed={isDown}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        pressKeyDown(`mobp-${midi}`, midi, 0.88);
                      }}
                      onPointerUp={() => releaseKeyUp(`mobp-${midi}`)}
                      onPointerLeave={() => releaseKeyUp(`mobp-${midi}`)}
                      onPointerCancel={() => releaseKeyUp(`mobp-${midi}`)}
                      style={{ left: `${leftPct}%`, width: `${bw}%` }}
                      className={`pointer-events-auto absolute top-0 h-full rounded-b-md border flex flex-col justify-end items-center pb-1.5 shadow-md ${
                        isDown
                          ? 'bg-[var(--tw-accent)] border-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                          : disabled
                            ? 'bg-zinc-900 border-zinc-800 opacity-30'
                            : 'bg-gradient-to-b from-zinc-800 to-zinc-950 border-zinc-700 text-zinc-200'
                      }`}
                    >
                      <span className="font-mono-tab text-[9px] leading-none">{sh.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Desktop Playable 3-Octave Concert Grand Piano Keyboard (C3–C6 default) */}
      <div className="hidden md:block space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono-tab text-[var(--tw-muted)]">
          <span>
            Press &amp; hold keys with mouse or keyboard (low{' '}
            <strong className="text-[var(--tw-fg2)]">A–J</strong>, middle{' '}
            <strong className="text-[var(--tw-fg2)]">Z–M</strong>, upper{' '}
            <strong className="text-[var(--tw-fg2)]">Q–I</strong>,{' '}
            <strong className="text-[var(--tw-fg2)]">Tab</strong> sustain)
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

      {/* Paste Instrument Notes & Auto-Click Player */}
      <div
        data-testid="paste-notes-panel"
        className="rounded-lg border border-[var(--tw-line)] bg-[var(--tw-panel)] p-3 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <span className="font-mono-tab text-[11px] uppercase tracking-wider text-[var(--tw-fg)] font-semibold">
              Paste Notes (Auto-Clicks Keys &amp; Plays {activeInstrumentDisplayName})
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
          <div className="space-y-2">
            <textarea
              ref={pasteNotesRef}
              data-testid="paste-notes-input"
              aria-label="Paste instrument notes"
              rows={2}
              value={pastedNotesText}
              onPaste={() => setPasteNotesAssist(false)}
              onChange={(e) => {
                setPasteNotesAssist(false);
                clearAutoPlayback();
                onChangePastedNotesText(e.target.value);
              }}
              placeholder="Paste notes e.g.: C4:1/8 D4:1/8 E4:1/8 E4:1/8 | (C4+E4+G4):1/4 D4:1/8 E4:1/4"
              className="w-full rounded-lg bg-[var(--tw-bg)] border border-[var(--tw-line2)] px-3 py-2 font-mono-tab text-xs text-[var(--tw-fg)] placeholder:text-[var(--tw-muted)] focus:border-[var(--tw-accent)] focus:outline-none resize-y"
            />
            <ClipboardPasteAssist
              open={pasteNotesAssist}
              label="Paste notes here (Ctrl+V / Cmd+V or tap Paste)"
              internalFallback={pasteInternalFallback}
              onPasteText={(txt) => {
                clearAutoPlayback();
                onChangePastedNotesText(txt);
                onToast('Pasted notes from clipboard');
              }}
              onClose={() => setPasteNotesAssist(false)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={async () => {
                pasteNotesRef.current?.focus();
                const res = await readClipboardText();
                if (res.status === 'ok' && res.text !== null) {
                  setPasteNotesAssist(false);
                  clearAutoPlayback();
                  onChangePastedNotesText(res.text);
                  onToast('Pasted notes from clipboard');
                  return;
                }
                if (res.status === 'empty' && !res.internalFallback) {
                  onToast('Clipboard is empty.');
                  return;
                }
                setPasteInternalFallback(res.internalFallback);
                setPasteNotesAssist(true);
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
              data-testid="download-pasted-wav-btn"
              disabled={!flatPastedNotes.length || exportingKind !== 'none'}
              onClick={() => void handleDownloadSoloWav('pasted')}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-accent)] disabled:opacity-45 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              {exportingKind === 'pasted-wav' ? 'Rendering...' : 'Download WAV'}
            </button>

            <button
              type="button"
              data-testid="download-pasted-midi-btn"
              disabled={!flatPastedNotes.length}
              onClick={() => handleDownloadSoloMidi('pasted')}
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-accent)] disabled:opacity-45 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              MIDI
            </button>

            <button
              type="button"
              data-testid="commit-pasted-notes-btn"
              disabled={!parsedPastedEvents.length}
              onClick={() => {
                onRecordNotes(activeTrack, flatPastedNotes);
                onToast(`Added ${flatPastedNotes.length} pasted notes to ${activeTrack}`);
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
                    const target = instrumentMode === 'studio' ? activeSoundPatch : activeTrack;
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
