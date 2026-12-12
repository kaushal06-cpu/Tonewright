import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AudioLines,
  Bookmark,
  ChevronDown,
  ClipboardPaste,
  Download,
  FileText,
  Library,
  Moon,
  Music,
  Music2,
  Pause,
  Piano,
  Play,
  Redo2,
  Repeat,
  Shuffle,
  SlidersHorizontal,
  Square,
  Sun,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  BriefQuillIcon,
  ComposeBatonIcon,
  LoopSectionIcon,
  PrismSurpriseIcon,
} from './components/StudioIcons';
import { ClipboardPasteAssist } from './components/ClipboardPasteAssist';
import { readClipboardText, writeClipboardText } from './utils/clipboard';
import { Engine, renderSongOffline, type StudioStateSnapshot } from './audio/engine';
import { ArrangementPanel } from './components/ArrangementPanel';
import { BeatLabPanel } from './components/BeatLabPanel';
import { ComposerKeyboardPanel, type RecordedTakeNote } from './components/ComposerKeyboardPanel';
import { LibraryExportPanel } from './components/LibraryExportPanel';
import { MediaStudioPanel } from './components/MediaStudioPanel';
import { PianoRollPanel } from './components/PianoRollPanel';
import { cloneSectionBlocks, SongSheetPanel } from './components/SongSheetPanel';
import { StudioRackPanel, type EqState } from './components/StudioRackPanel';
import { VisualizerCanvas } from './components/VisualizerCanvas';
import {
  buildDrumEvents,
  generateBarMotifNotes,
  generateSong,
  nextChordCycleDegree,
  pickPrimaryEditableTrack,
  rebuildDrums,
  songDurationSeconds,
  transposeManualNotes,
} from './music/composer';
import { buildMidi, decodeShareCode, encodeShareCode, encodeWav, makeZip } from './music/exportUtils';
import {
  exportVisualizerVideo,
  type DownloadMediaMode,
} from './music/visualizerExport';
import {
  formatDecodedNotesSummary,
  prepareUploadedMedia,
  renderVideoWithScoredAudio,
  type PreparedMediaPayload,
} from './music/mediaAnalyzer';
import { formatNotesToString } from './music/noteParser';
import {
  applyMixModeToSpec,
  describeSpec,
  fillPatches,
  generateUnlimitedPrompt,
  mergeAISpec,
  newSeed,
  normalizeSpec,
  parsePrompt,
  slug,
  type RawAIPlan,
} from './music/promptParser';
import {
  DEFAULT_PROMPT,
  EXAMPLE_PROMPT_ITEMS,
  LENGTHS,
  PATCH_LABEL,
  STYLES,
  TRACKS,
  TRACK_LABEL,
} from './music/styles';
import { clamp, lerp, NOTE_NAMES, SCALE_LABEL } from './music/theory';
import type {
  CompositionSpec,
  DrumEditsMap,
  DrumLaneId,
  GeneratedSong,
  GenreId,
  InstrumentLayerId,
  LibraryEntry,
  ManualNoteEdit,
  SectionBlockSpec,
  SectionType,
  SerializedState,
  TrackId,
  TrackMixState,
} from './types/music';

interface ComposerHistoryEntry {
  spec: CompositionSpec;
  variants: Record<string, number>;
  drumEdits: DrumEditsMap;
  manualNotes: ManualNoteEdit[];
}

function MetronomePendulumIcon({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M5 20h14L15 4H9L5 20z" />
      <path d="M12 16l5-9" />
      <circle cx="15.5" cy="9.5" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

const LIB_STORAGE_KEY = 'tonewright-library-v2';

function createDefaultMix(): Record<TrackId, TrackMixState> {
  return {
    drums: { vol: 0.9, pan: 0, mute: false, solo: false },
    bass: { vol: 0.88, pan: 0, mute: false, solo: false },
    chords: { vol: 0.84, pan: -0.1, mute: false, solo: false },
    pad: { vol: 0.72, pan: 0.1, mute: false, solo: false },
    arp: { vol: 0.76, pan: 0.1, mute: false, solo: false },
    lead: { vol: 0.92, pan: 0, mute: false, solo: false },
    fx: { vol: 0.68, pan: 0, mute: false, solo: false },
  };
}

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function readLibrary(): LibraryEntry[] {
  try {
    const raw = localStorage.getItem(LIB_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as LibraryEntry[]) : [];
  } catch {
    return [];
  }
}

function writeLibrary(entries: LibraryEntry[]): boolean {
  try {
    localStorage.setItem(LIB_STORAGE_KEY, JSON.stringify(entries.slice(0, 30)));
    return true;
  } catch {
    return false;
  }
}

export default function App() {
  const [dark, setDark] = useState(true);
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [clearedPrompt, setClearedPrompt] = useState<string | null>(null);
  const [useGemini, setUseGemini] = useState(true);
  const [mixModern, setMixModern] = useState(false);
  const [sourceKind, setSourceKind] = useState<'ai' | 'local' | 'loaded'>('local');

  const [seed, setSeed] = useState('tw-studio-seed');
  const [spec, setSpec] = useState<CompositionSpec>(() =>
    parsePrompt(DEFAULT_PROMPT, { salt: 'studio', mixModern: false })
  );
  const [variants, setVariants] = useState<Record<string, number>>({ drums: 0, bass: 0, chords: 0, arp: 0, lead: 0, harmony: 0 });
  const [locks, setLocks] = useState<Partial<Record<TrackId, boolean>>>({});
  const [mix, setMix] = useState<Record<TrackId, TrackMixState>>(createDefaultMix);
  const [master, setMaster] = useState(0.92);
  const [texLevel, setTexLevel] = useState(0.5);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [eq, setEq] = useState<EqState>({ bass: 1, mid: 0, treble: 1, preset: 'warm' });
  const [drumEdits, setDrumEdits] = useState<DrumEditsMap>({});
  const [manualNotes, setManualNotes] = useState<ManualNoteEdit[]>([]);

  const [song, setSong] = useState<GeneratedSong>(() =>
    generateSong(parsePrompt(DEFAULT_PROMPT, { salt: 'studio', mixModern: false }), 'tw-studio-seed')
  );

  // UI Workspace State
  const [mobileTab, setMobileTab] = useState<'compose' | 'play' | 'keys' | 'mix' | 'library'>('compose');
  const [activeTab, setActiveTab] = useState<'arrangement' | 'pianoroll' | 'beatlab' | 'sheet'>('arrangement');
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [pastedNotesText, setPastedNotesText] = useState('');
  const [recordedTake, setRecordedTake] = useState<RecordedTakeNote[]>([]);
  const [pianoRollTrack, setPianoRollTrack] = useState<ManualNoteEdit['track']>('lead');
  const [metronomeOn, setMetronomeOn] = useState(false);
  const [vizMode, setVizMode] = useState<'spectrum' | 'wave'>('spectrum');
  const [playing, setPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [loopSection, setLoopSection] = useState(false);
  const [loopSectionIdx, setLoopSectionIdx] = useState(0);
  const [curTimeSec, setCurTimeSec] = useState(0);
  const [curAbsStep, setCurAbsStep] = useState(0);
  const [curSectionIdx, setCurSectionIdx] = useState(0);
  const [curChordIdx, setCurChordIdx] = useState(0);
  const [curBeatStep, setCurBeatStep] = useState<number | null>(null);

  const [undoStack, setUndoStack] = useState<ComposerHistoryEntry[]>([]);
  const [redoStack, setRedoStack] = useState<ComposerHistoryEntry[]>([]);

  const [selBeatSec, setSelBeatSec] = useState(0);
  const [beatHalf, setBeatHalf] = useState(0);
  const [followBeat, setFollowBeat] = useState(true);

  const [composing, setComposing] = useState(false);
  const [inventing, setInventing] = useState(false);
  const [enhancing, setEnhancing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isErr: boolean }>({ text: '', isErr: false });
  const [toolStatus, setToolStatus] = useState('');
  const [toastMsg, setToastMsg] = useState('');
  const [sleepMinutes, setSleepMinutes] = useState(0);

  // Media-to-Music Studio State (Audio/Video Song Decoder, YouTube URL Decoder, Photo Scorer, Silent Video Frame Scorer)
  const [uploadedMedia, setUploadedMedia] = useState<PreparedMediaPayload | null>(null);
  const [youtubeUrlInput, setYoutubeUrlInput] = useState('');
  const [analyzingMedia, setAnalyzingMedia] = useState(false);
  const [analyzeMediaMsg, setAnalyzeMediaMsg] = useState('');
  const [mediaSceneSummary, setMediaSceneSummary] = useState('');
  const [mediaDetectedStyle, setMediaDetectedStyle] = useState('');
  const [exportingScoredVideo, setExportingScoredVideo] = useState(false);
  const [exportScoredVideoPct, setExportScoredVideoPct] = useState(0);

  const [library, setLibrary] = useState<LibraryEntry[]>(() => readLibrary());
  const [shareCodeInput, setShareCodeInput] = useState('');
  const [includeStems, setIncludeStems] = useState(false);
  const [downloadMode, setDownloadMode] = useState<DownloadMediaMode>('audio');
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportProgressPct, setExportProgressPct] = useState(0);
  const [exportHint, setExportHint] = useState(
    'Download Only Audio (44.1kHz stereo WAV), With Spectrum video, With Oscilloscope video, or stems ZIP.'
  );
  const downloadMenuRef = useRef<HTMLDivElement | null>(null);

  const playheadRef = useRef(0);
  const tapTimesRef = useRef<number[]>([]);
  const sleepTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recentSurprisesRef = useRef<string[]>([]);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const workspaceSectionRef = useRef<HTMLElement | null>(null);
  const promptBoxRef = useRef<HTMLTextAreaElement | null>(null);
  const [promptPasteAssist, setPromptPasteAssist] = useState(false);
  const [promptInternalFallback, setPromptInternalFallback] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(''), 3200);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  useEffect(() => {
    document.title = `${spec.title || 'Untitled'} · Tonewright`;
  }, [spec.title]);

  const snapshot = useMemo<StudioStateSnapshot>(
    () => ({ spec, song, mix, master, tex: texLevel, eq }),
    [spec, song, mix, master, texLevel, eq]
  );

  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const renderedMasterCacheRef = useRef<{
    snap: StudioStateSnapshot;
    buffer: AudioBuffer;
    wavBytes?: Uint8Array;
  } | null>(null);
  const renderInflightRef = useRef<{
    snap: StudioStateSnapshot;
    promise: Promise<{ snap: StudioStateSnapshot; buffer: AudioBuffer; wavBytes?: Uint8Array }>;
  } | null>(null);

  // Keep audio engine live params, metronome, & section loop range synced
  useEffect(() => {
    Engine.playbackRate = playbackRate;
    Engine.loop = loop;
    Engine.metronomeEnabled = metronomeOn;
    const spb = song.stepsPerBar || 16;
    if (loopSection) {
      const targetSec = song.sections[loopSectionIdx] || song.sections[0];
      Engine.loopSectionRange = targetSec
        ? { startStep: targetSec.start * spb, endStep: (targetSec.start + targetSec.bars) * spb }
        : null;
    } else {
      Engine.loopSectionRange = null;
    }
    Engine.updateLive(snapshot);
  }, [snapshot, playbackRate, loop, metronomeOn, loopSection, loopSectionIdx, song.sections, song.stepsPerBar]);

  const regenerateSong = useCallback(
    (
      nextSpec: CompositionSpec,
      nextSeed: string,
      nextVariants: Record<string, number>,
      nextDrumEdits: DrumEditsMap,
      nextManualNotes: ManualNoteEdit[]
    ) => {
      const built = generateSong(nextSpec, nextSeed, nextVariants, nextDrumEdits, nextManualNotes);
      setSong(built);
      return built;
    },
    []
  );

  const pushHistory = useCallback(() => {
    const entry: ComposerHistoryEntry = {
      spec: structuredClone(spec),
      variants: { ...variants },
      drumEdits: structuredClone(drumEdits),
      manualNotes: manualNotes.map((m) => ({ ...m })),
    };
    setUndoStack((prev) => [...prev.slice(-24), entry]);
    setRedoStack([]);
  }, [spec, variants, drumEdits, manualNotes]);

  const handleUndo = useCallback(() => {
    if (!undoStack.length) return;
    const prevEntry = undoStack[undoStack.length - 1];
    const curEntry: ComposerHistoryEntry = {
      spec: structuredClone(spec),
      variants: { ...variants },
      drumEdits: structuredClone(drumEdits),
      manualNotes: manualNotes.map((m) => ({ ...m })),
    };
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r.slice(-24), curEntry]);
    setSpec(prevEntry.spec);
    setVariants(prevEntry.variants);
    setDrumEdits(prevEntry.drumEdits);
    setManualNotes(prevEntry.manualNotes);
    const built = regenerateSong(
      prevEntry.spec,
      seed,
      prevEntry.variants,
      prevEntry.drumEdits,
      prevEntry.manualNotes
    );
    setSelBeatSec((s) => clamp(s, 0, Math.max(0, built.sections.length - 1)));
    showToast('Undid last edit');
  }, [undoStack, spec, variants, drumEdits, manualNotes, regenerateSong, seed, showToast]);

  const handleRedo = useCallback(() => {
    if (!redoStack.length) return;
    const nextEntry = redoStack[redoStack.length - 1];
    const curEntry: ComposerHistoryEntry = {
      spec: structuredClone(spec),
      variants: { ...variants },
      drumEdits: structuredClone(drumEdits),
      manualNotes: manualNotes.map((m) => ({ ...m })),
    };
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s.slice(-24), curEntry]);
    setSpec(nextEntry.spec);
    setVariants(nextEntry.variants);
    setDrumEdits(nextEntry.drumEdits);
    setManualNotes(nextEntry.manualNotes);
    const built = regenerateSong(
      nextEntry.spec,
      seed,
      nextEntry.variants,
      nextEntry.drumEdits,
      nextEntry.manualNotes
    );
    setSelBeatSec((s) => clamp(s, 0, Math.max(0, built.sections.length - 1)));
    showToast('Redid edit');
  }, [redoStack, spec, variants, drumEdits, manualNotes, regenerateSong, seed, showToast]);

  // Playback frame loop for playhead, timer, Bar.Beat.Step, active chord, and beat cursor
  useEffect(() => {
    let raf = 0;
    let lastUiUpdate = 0;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const snap = snapshotRef.current;

      if (Engine.playing && Engine.finished && Engine.ctx && Engine.ctx.currentTime > Engine.endTime) {
        Engine.stop();
        setPlaying(false);
        playheadRef.current = 0;
        setCurAbsStep(0);
        setCurTimeSec(0);
        setCurBeatStep(null);
        return;
      }

      const pos = Engine.playing ? Engine.getPosition(snap) : Engine.cursor;
      playheadRef.current = pos;

      if (now - lastUiUpdate > 65) {
        lastUiUpdate = now;
        const spb = snap.song.stepsPerBar || 16;
        const totalS = songDurationSeconds(snap.song.bars, snap.spec.bpm, snap.spec.timeSignature);
        const frac = clamp(pos / Math.max(1, snap.song.T), 0, 1);
        setCurTimeSec(frac * totalS);
        const absStep = Math.floor(clamp(pos, 0, Math.max(0, snap.song.T - 1)));
        setCurAbsStep(absStep);

        const bar = Math.floor(absStep / spb);
        const sec =
          snap.song.sections.find((s) => bar >= s.start && bar < s.start + s.bars) ||
          snap.song.sections[snap.song.sections.length - 1];
        setCurSectionIdx(sec.idx);

        const relBar = Math.max(0, bar - sec.start);
        const cIdx = Math.floor(relBar / sec.chordStepBars) % Math.max(1, sec.chords.length);
        setCurChordIdx(cIdx);

        const stepInBar = absStep % spb;
        setCurBeatStep(Engine.playing && sec.idx === selBeatSec ? stepInBar : null);

        if (Engine.playing && followBeat && selBeatSec !== sec.idx) {
          setSelBeatSec(sec.idx);
        }
      }
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [followBeat, selBeatSec]);

  // Sync uploaded video playback with studio transport
  useEffect(() => {
    const vid = videoPreviewRef.current;
    if (!vid || uploadedMedia?.kind !== 'video') return;
    if (playing) {
      if (Number.isFinite(vid.duration) && vid.duration > 0) {
        vid.currentTime = curTimeSec % vid.duration;
      }
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
    // Intentionally trigger on play/pause state & uploaded media transitions
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, uploadedMedia]);

  useEffect(() => {
    return () => {
      if (uploadedMedia?.previewUrl) URL.revokeObjectURL(uploadedMedia.previewUrl);
    };
  }, [uploadedMedia]);

  const handlePlayPause = useCallback(() => {
    if (Engine.playing) {
      Engine.pause(snapshotRef.current);
      setPlaying(false);
    } else {
      try {
        void Engine.unlock();
      } catch {
        // audio unlocks on user gesture
      }
      const startAt = Engine.cursor >= song.T - 1 ? 0 : Engine.cursor;
      Engine.play(snapshotRef.current, startAt);
      setPlaying(true);
    }
  }, [song.T]);

  const handleStop = useCallback(() => {
    Engine.stop();
    setPlaying(false);
    playheadRef.current = 0;
    setCurAbsStep(0);
    setCurTimeSec(0);
    setCurBeatStep(null);
    const vid = videoPreviewRef.current;
    if (vid) {
      vid.pause();
      vid.currentTime = 0;
    }
  }, []);

  const handleSeek = useCallback((step: number) => {
    const stepsPerBar = song.stepsPerBar || 16;
    const maxStep = Math.max(0, song.T - 1);
    const absStep = clamp(Math.round(step), 0, maxStep);
    Engine.seek(snapshotRef.current, absStep);
    playheadRef.current = absStep;
    setCurAbsStep(absStep);
    const totalS = songDurationSeconds(song.bars, spec.bpm, spec.timeSignature);
    const targetSec = (absStep / Math.max(1, song.T)) * totalS;
    setCurTimeSec(targetSec);
    const sec =
      song.sections.find((s) => absStep >= s.start * stepsPerBar && absStep < (s.start + s.bars) * stepsPerBar) ||
      song.sections[song.sections.length - 1] ||
      song.sections[0];
    if (sec) {
      setCurSectionIdx(sec.idx);
      const localBar = Math.floor(absStep / stepsPerBar) - sec.start;
      const cIdx = sec.chords.length
        ? Math.floor(Math.max(0, localBar) / (sec.chordStepBars || spec.chordBars || 1)) % sec.chords.length
        : 0;
      setCurChordIdx(cIdx);
    }
    const vid = videoPreviewRef.current;
    if (vid && Number.isFinite(vid.duration) && vid.duration > 0) {
      vid.currentTime = targetSec % vid.duration;
    }
  }, [song.bars, song.T, song.sections, song.stepsPerBar, spec.bpm, spec.timeSignature, spec.chordBars]);

  const runMediaScoring = useCallback(
    async (prepared: PreparedMediaPayload) => {
      setAnalyzingMedia(true);
      const isSilentVideo = prepared.kind === 'video' && !prepared.decodedAudio?.hasAudio;
      setAnalyzeMediaMsg(
        prepared.kind === 'image'
          ? 'Scanning photo lighting, scenery, subjects, and mood...'
          : isSilentVideo
            ? 'No audio track detected — scanning video metadata and all keyframes deeply...'
            : 'Extracting & cleaning audio signal to decode exact musical notes...'
      );

      try {
        void Engine.unlock();
      } catch {
        // audio unlocks on user gesture
      }

      const freshSeed = newSeed();
      let basePrompt = `Musical composition inspired by ${prepared.fileName}`;
      // Clean AI base spec without heuristic explicitLayers/patches so Gemini's genuine visual & audio analysis drives orchestration
      let aiBaseSpec = normalizeSpec({
        prompt: basePrompt,
        bpm: spec.bpm,
        bars: spec.bars,
        mixModern,
      });
      let localFallbackSpec = parsePrompt(basePrompt, { salt: freshSeed, mixModern });

      if (prepared.decodedAudio?.hasAudio && prepared.decodedAudio.notes.length > 0) {
        const da = prepared.decodedAudio;
        const ap = da.audioProfile;
        const cleanFileTitle = prepared.fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 42);
        basePrompt = `Decoded musical arrangement from "${prepared.fileName}" at ${da.bpm} BPM in ${NOTE_NAMES[da.keyPc]} ${SCALE_LABEL[da.scale]} (${da.notes.length} exact decoded notes)`;
        localFallbackSpec = normalizeSpec({
          ...localFallbackSpec,
          prompt: basePrompt,
          title: cleanFileTitle || ap?.title || 'Decoded Track',
          notes: ap?.summary || `Exact note-by-note transcription (${da.notes.length} notes) extracted from uploaded ${prepared.kind}.`,
          genre: ap?.genre || localFallbackSpec.genre,
          kit: ap?.kit || '',
          drums: ap?.drums ?? true,
          bpm: da.bpm,
          keyPc: da.keyPc,
          scale: da.scale,
          bars: da.bars,
          energy: ap?.energy ?? localFallbackSpec.energy,
          brightness: ap?.brightness ?? 0.68,
          space: ap?.space ?? 0.4,
          texture: 'none',
          warmth: 0.14,
          exactMelody: da.notes,
          exactChords: da.exactChords,
          patches: ap?.patches || {
            lead: 'piano',
            chords: 'piano',
            pad: 'strings',
            arp: 'harp',
            bass: 'upright',
          },
        });
        aiBaseSpec = normalizeSpec({
          ...aiBaseSpec,
          prompt: basePrompt,
          bpm: da.bpm,
          keyPc: da.keyPc,
          scale: da.scale,
          bars: da.bars,
          exactMelody: da.notes,
          exactChords: da.exactChords,
        });
      } else if (prepared.visualDirection) {
        const vd = prepared.visualDirection;
        basePrompt = vd.promptText;
        const vidDur = prepared.videoMetadata?.durationSec || 0;
        const autoBars = vidDur > 0
          ? clamp(Math.ceil(((vidDur * vd.bpm) / 60) / 4 / 4) * 4, 8, 64)
          : spec.bars;
        localFallbackSpec = normalizeSpec({
          ...parsePrompt(vd.promptText, { salt: freshSeed, mixModern }),
          prompt: vd.promptText,
          title: vd.title,
          notes: vd.sceneSummary,
          genre: vd.genre,
          bpm: vd.bpm,
          keyPc: vd.keyPc,
          scale: vd.scale,
          texture: vd.texture,
          energy: vd.energy,
          brightness: vd.brightness,
          space: vd.space,
          drums: vd.drums,
          warmth: 0.14,
          bars: autoBars,
          patches: vd.patches,
        });
        aiBaseSpec = normalizeSpec({
          prompt: `Visual soundtrack for "${prepared.fileName}"`,
          bars: autoBars,
          bpm: vd.bpm,
          mixModern,
        });
      }

      let nextSpec = localFallbackSpec;
      let summaryText =
        prepared.decodedAudio?.hasAudio
          ? (prepared.decodedAudio.audioProfile?.summary ||
              `Decoded ${formatDecodedNotesSummary(prepared.decodedAudio)} cleanly from uploaded ${prepared.kind}.`)
          : prepared.visualDirection?.sceneSummary || basePrompt;
      let detectedBadge =
        prepared.kind === 'image'
          ? 'Photo Scene Scan'
          : isSilentVideo
            ? 'Silent Video Frame Scan'
            : 'Audio Note Decoder';

      if (useGemini) {
        try {
          const audioTele = prepared.decodedAudio?.hasAudio
            ? `${formatDecodedNotesSummary(prepared.decodedAudio)}${prepared.decodedAudio.audioProfile ? `\nTimbre telemetry: brightness=${prepared.decodedAudio.audioProfile.spectralBrightness}, bassWeight=${prepared.decodedAudio.audioProfile.bassWeight}, percussiveness=${prepared.decodedAudio.audioProfile.percussiveness}, suggested=${prepared.decodedAudio.audioProfile.genre}` : ''}\nDecoded notes preview: ${prepared.decodedAudio.notationText.slice(0, 700)}`
            : '';
          const visualTele = prepared.visualStats
            ? `Visual telemetry: luminance=${prepared.visualStats.avgLuminance.toFixed(2)}, contrast=${prepared.visualStats.contrast.toFixed(2)}, saturation=${prepared.visualStats.saturation.toFixed(2)}, warm=${prepared.visualStats.warmRatio.toFixed(2)}, cool=${prepared.visualStats.coolRatio.toFixed(2)}, green=${prepared.visualStats.greenRatio.toFixed(2)}, motion=${prepared.visualStats.motionScore.toFixed(2)}, centerFocus=${(prepared.visualStats.centerEdgeDensity ?? 0).toFixed(2)}/${(prepared.visualStats.peripheryEdgeDensity ?? 0).toFixed(2)}`
            : '';
          const dspSummary = [audioTele, visualTele].filter(Boolean).join('\n');

          const resp = await fetch('/api/analyze-media', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              kind: prepared.kind,
              fileName: prepared.fileName,
              wavBase64: prepared.wavBase64,
              audioMimeType: 'audio/wav',
              imageBase64: prepared.imageBase64,
              imageMimeType: prepared.imageMimeType,
              frames: prepared.videoFrames?.map((f) => ({ mimeType: f.mimeType, base64: f.base64 })),
              dspSummary,
              videoMetadata: prepared.videoMetadata,
              bars: aiBaseSpec.bars,
              mixModern,
            }),
          });
          const data = (await resp.json()) as {
            plan?: (RawAIPlan & {
              sceneSummary?: string;
              detectedLanguageOrStyle?: string;
              recommendedMixModern?: boolean;
            }) | null;
            warning?: string;
            error?: string;
          };
          if (!resp.ok) {
            throw new Error(data.error || `Server error (${resp.status})`);
          }
          if (data.plan) {
            const planModern =
              typeof data.plan.recommendedMixModern === 'boolean'
                ? data.plan.recommendedMixModern
                : mixModern;
            if (typeof data.plan.recommendedMixModern === 'boolean') {
              setMixModern(data.plan.recommendedMixModern);
            }
            const merged = mergeAISpec(aiBaseSpec, data.plan);
            nextSpec = applyMixModeToSpec({ ...merged, mixModern: planModern }, planModern);
            if (data.plan.sceneSummary) {
              summaryText = data.plan.sceneSummary;
              nextSpec = { ...nextSpec, notes: data.plan.sceneSummary, prompt: data.plan.sceneSummary };
            }
            if (data.plan.detectedLanguageOrStyle) {
              detectedBadge = data.plan.detectedLanguageOrStyle;
            }
            setSourceKind('ai');
          } else {
            setSourceKind('local');
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Multimodal analyzer fallback used.';
          setStatusMsg({
            text: `Media AI detail unavailable (${msg}); generated directly from signal & visual scan.`,
            isErr: false,
          });
          setSourceKind('local');
        }
      } else {
        setSourceKind('local');
      }

      setPrompt(summaryText);
      setMediaSceneSummary(summaryText);
      setMediaDetectedStyle(detectedBadge);

      const activeMelody = nextSpec.exactMelody?.length
        ? nextSpec.exactMelody
        : prepared.decodedAudio?.notes || [];
      if (activeMelody.length > 0) {
        const formatted = formatNotesToString(activeMelody, 2);
        if (formatted) setPastedNotesText(formatted);
      }

      const freshVariants = { drums: 0, bass: 0, chords: 0, arp: 0, lead: 0, harmony: 0 };
      setSeed(freshSeed);
      setSpec(nextSpec);
      setVariants(freshVariants);
      setDrumEdits({});
      setManualNotes([]);
      setSelBeatSec(0);

      const built = regenerateSong(nextSpec, freshSeed, freshVariants, {}, []);
      setPianoRollTrack(pickPrimaryEditableTrack(nextSpec, built));
      const nextSnap: StudioStateSnapshot = { spec: nextSpec, song: built, mix, master, tex: texLevel, eq };
      Engine.play(nextSnap, 0);
      setPlaying(true);
      setAnalyzingMedia(false);
      setAnalyzeMediaMsg('');
      showToast(
        activeMelody.length > 0
          ? `Decoded ${activeMelody.length} notes & arranged "${nextSpec.title}"`
          : `Scored "${nextSpec.title}" from ${prepared.kind}`
      );
    },
    [useGemini, mixModern, spec.bars, mix, master, texLevel, eq, regenerateSong, showToast]
  );

  const handleUploadMediaFile = useCallback(
    async (file: File) => {
      if (analyzingMedia) return;
      setAnalyzingMedia(true);
      setAnalyzeMediaMsg(`Inspecting "${file.name}"...`);
      try {
        const prepared = await prepareUploadedMedia(file);
        setUploadedMedia((prev) => {
          if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
          return prepared;
        });
        await runMediaScoring(prepared);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Could not inspect uploaded file.';
        setStatusMsg({ text: message, isErr: true });
        showToast(message);
        setAnalyzingMedia(false);
        setAnalyzeMediaMsg('');
      }
    },
    [analyzingMedia, runMediaScoring, showToast]
  );

  const handleAnalyzeYouTubeUrl = useCallback(
    async (urlOverride?: string) => {
      const url = (urlOverride !== undefined ? urlOverride : youtubeUrlInput).trim();
      if (!url || analyzingMedia) return;

      setAnalyzingMedia(true);
      setAnalyzeMediaMsg('Decoding multi-track audio, instruments & notes from YouTube URL...');
      setStatusMsg({ text: 'Decoding YouTube audio tracks...', isErr: false });

      try {
        void Engine.unlock();
      } catch {
        // audio unlocks on user gesture
      }

      try {
        const resp = await fetch('/api/analyze-youtube', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url, bars: spec.bars, mixModern }),
        });
        const data = (await resp.json()) as {
          plan?: (RawAIPlan & {
            sceneSummary?: string;
            detectedLanguageOrStyle?: string;
            recommendedMixModern?: boolean;
          }) | null;
          videoInfo?: {
            videoId: string;
            canonicalUrl: string;
            title: string;
            channel: string;
            thumbnailUrl?: string;
          };
          sources?: { title: string; url: string }[];
          catalogMatch?: { title: string; artist: string; genre?: string; bpm?: number } | null;
          warning?: string;
          error?: string;
        };
        if (!resp.ok) {
          throw new Error(data.error || `YouTube decoder failed (${resp.status})`);
        }

        const vInfo = data.videoInfo;
        const freshSeed = newSeed();
        const seedPrompt = [vInfo?.title, vInfo?.channel].filter(Boolean).join(' by ') || url;
        // When AI decoded the YouTube track, build a clean neutral baseSpec so noisy YouTube titles
        // (e.g. "Blue Eyes | Official HD") never inject accidental explicitLayers/patches before mergeAISpec.
        const rawBase = data.plan
          ? normalizeSpec({
              ...parsePrompt('', { salt: freshSeed, mixModern }),
              prompt: seedPrompt,
              title: vInfo?.title || 'YouTube Track',
              bars: spec.bars,
            })
          : parsePrompt(seedPrompt, { salt: freshSeed, mixModern });
        let nextSpec = {
          ...rawBase,
          bars: spec.bars,
          prompt: seedPrompt,
          title: vInfo?.title || rawBase.title,
        };

        let summaryText = data.plan?.sceneSummary || `Decoded musical structure from ${vInfo?.title || url}.`;
        const detectedBadge = data.plan?.detectedLanguageOrStyle || 'YouTube Multi-Track Decode';
        const hasDecodedTracks = Boolean(
          data.plan &&
            ((Array.isArray(data.plan.exactMelody) && data.plan.exactMelody.length > 0) ||
              (Array.isArray(data.plan.exactBass) && data.plan.exactBass.length > 0) ||
              (Array.isArray(data.plan.exactChords) && data.plan.exactChords.length > 0))
        );

        if (data.plan) {
          const planModern =
            typeof data.plan.recommendedMixModern === 'boolean'
              ? data.plan.recommendedMixModern
              : mixModern;
          if (typeof data.plan.recommendedMixModern === 'boolean') {
            setMixModern(data.plan.recommendedMixModern);
          }
          const merged = mergeAISpec(nextSpec, data.plan);
          nextSpec = applyMixModeToSpec({ ...merged, mixModern: planModern }, planModern);
          if (data.plan.sceneSummary) {
            summaryText = data.plan.sceneSummary;
            nextSpec = { ...nextSpec, notes: data.plan.sceneSummary, prompt: data.plan.sceneSummary };
          }
          if (Array.isArray(data.sources) && data.sources.length > 0 && nextSpec.matchedSong) {
            nextSpec = {
              ...nextSpec,
              matchedSong: {
                ...nextSpec.matchedSong,
                sourceUrl: vInfo?.canonicalUrl || nextSpec.matchedSong.sourceUrl,
                sources: data.sources,
              },
            };
          }
          setSourceKind('ai');
          setStatusMsg(
            hasDecodedTracks
              ? { text: '', isErr: false }
              : {
                  text: 'AI analyzed song metadata; full note-by-note tracks were unavailable for this link.',
                  isErr: true,
                }
          );
        } else {
          if (data.catalogMatch) {
            const cm = data.catalogMatch;
            nextSpec = applyMixModeToSpec(
              fillPatches(
                normalizeSpec({
                  ...nextSpec,
                  title: cm.title || nextSpec.title,
                  bpm: cm.bpm || nextSpec.bpm,
                  arrangementStyle: 'modern_song',
                  matchedSong: {
                    title: cm.title,
                    artist: cm.artist,
                    sourceUrl: vInfo?.canonicalUrl,
                  },
                }),
                `${seedPrompt}|${cm.title}`
              ),
              mixModern
            );
          }
          setSourceKind('local');
          setStatusMsg({
            text: data.warning || 'Could not decode full YouTube audio tracks; composed fallback from metadata.',
            isErr: true,
          });
        }

        const preparedMedia: PreparedMediaPayload = {
          kind: 'video',
          fileName: vInfo?.title || 'YouTube Video',
          mimeType: 'video/youtube',
          sizeBytes: 0,
          previewUrl: '',
          youtubeUrl: vInfo?.canonicalUrl || url,
          thumbnailUrl: vInfo?.thumbnailUrl,
        };
        setUploadedMedia((prev) => {
          if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
          return preparedMedia;
        });

        setPrompt(summaryText);
        setMediaSceneSummary(summaryText);
        setMediaDetectedStyle(detectedBadge);

        if (nextSpec.exactMelody && nextSpec.exactMelody.length > 0) {
          const formatted = formatNotesToString(nextSpec.exactMelody, 2);
          if (formatted) setPastedNotesText(formatted);
        }

        const freshVariants = { drums: 0, bass: 0, chords: 0, arp: 0, lead: 0, harmony: 0 };
        setSeed(freshSeed);
        setSpec(nextSpec);
        setVariants(freshVariants);
        setDrumEdits({});
        setManualNotes([]);
        setSelBeatSec(0);

        const built = regenerateSong(nextSpec, freshSeed, freshVariants, {}, []);
        setPianoRollTrack(pickPrimaryEditableTrack(nextSpec, built));
        const nextSnap: StudioStateSnapshot = { spec: nextSpec, song: built, mix, master, tex: texLevel, eq };
        Engine.play(nextSnap, 0);
        setPlaying(true);
        showToast(
          data.plan && hasDecodedTracks
            ? `Decoded "${nextSpec.title}" from YouTube`
            : data.warning || `Loaded metadata fallback for "${nextSpec.title}"`
        );
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to decode YouTube URL.';
        setStatusMsg({ text: message, isErr: true });
        showToast(message);
      } finally {
        setAnalyzingMedia(false);
        setAnalyzeMediaMsg('');
      }
    },
    [youtubeUrlInput, analyzingMedia, spec.bars, mixModern, mix, master, texLevel, eq, regenerateSong, showToast]
  );

  const handleExportScoredVideo = useCallback(async () => {
    if (!uploadedMedia || uploadedMedia.kind !== 'video' || exportingScoredVideo) return;
    setExportingScoredVideo(true);
    setExportScoredVideoPct(2);
    showToast('Rendering studio music into your video...');
    try {
      const audioBuf = await renderSongOffline(snapshotRef.current, {});
      const { blob, extension } = await renderVideoWithScoredAudio(
        uploadedMedia.previewUrl,
        audioBuf,
        (pct) => setExportScoredVideoPct(pct)
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slug(spec.title || 'scored-video')}.${extension}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      showToast(`Downloaded ${a.download}`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to embed music into video.';
      showToast(msg);
      setStatusMsg({ text: msg, isErr: true });
    } finally {
      setExportingScoredVideo(false);
      setExportScoredVideoPct(0);
    }
  }, [uploadedMedia, exportingScoredVideo, spec.title, showToast]);

  const handleCompose = useCallback(
    async (overridePrompt?: string) => {
      const text = (overridePrompt !== undefined ? overridePrompt : prompt).trim();
      if (!text) {
        setStatusMsg({ text: 'Describe the music first, or choose one of the studio prompts.', isErr: true });
        return;
      }
      if (overridePrompt !== undefined) setPrompt(overridePrompt);

      setComposing(true);
      setStatusMsg({
        text: useGemini
          ? 'Composing arrangement (AI Producer + studio engine)...'
          : 'Generating arrangement from local music engine...',
        isErr: false,
      });

      try {
        void Engine.unlock();
      } catch {
        // audio unlocks on user gesture
      }

      try {
        const freshSeed = newSeed();
        let nextSpec = parsePrompt(text, { salt: freshSeed, mixModern });
        if (!nextSpec.hasExplicitLength && !nextSpec.customSections?.length) {
          nextSpec.bars = spec.bars;
        }
        nextSpec.prompt = text;

        if (useGemini) {
          const ctrl = new AbortController();
          const timer = window.setTimeout(() => ctrl.abort(), 60000);
          try {
            const resp = await fetch('/api/compose-plan', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ prompt: text, bars: nextSpec.bars, mixModern }),
              signal: ctrl.signal,
            });
            const rawBody = await resp.text();
            let data: {
              plan?: RawAIPlan | null;
              sources?: { title: string; url: string }[];
              catalogMatch?: { title: string; artist: string; genre?: string; bpm?: number } | null;
              fallback?: boolean;
              warning?: string;
              error?: string;
            } = {};
            try {
              data = rawBody ? JSON.parse(rawBody) : {};
            } catch {
              throw new Error(`Invalid server response (${resp.status})`);
            }
            if (!resp.ok) {
              throw new Error(data.error || `Server error (${resp.status})`);
            }
            if (data.plan) {
              nextSpec = mergeAISpec(nextSpec, data.plan);
              if (Array.isArray(data.sources) && data.sources.length > 0 && nextSpec.matchedSong) {
                nextSpec = {
                  ...nextSpec,
                  matchedSong: {
                    ...nextSpec.matchedSong,
                    sources: data.sources,
                  },
                };
              }
              if (nextSpec.exactMelody && nextSpec.exactMelody.length > 0) {
                const formatted = formatNotesToString(nextSpec.exactMelody, 2);
                if (formatted) setPastedNotesText(formatted);
              }
              setSourceKind('ai');
              setStatusMsg({ text: '', isErr: false });
            } else {
              if (data.catalogMatch) {
                const cm = data.catalogMatch;
                const catGenreRaw = (cm.genre || '').toLowerCase();
                let mappedGenre = nextSpec.genre;
                if (/hip-?hop|rap/.test(catGenreRaw)) mappedGenre = 'trap';
                else if (/dance|house|edm|electronic/.test(catGenreRaw)) mappedGenre = 'house';
                else if (/r&b|soul/.test(catGenreRaw)) mappedGenre = 'neosoul';
                else if (/jazz/.test(catGenreRaw)) mappedGenre = 'jazz';
                else if (/classical/.test(catGenreRaw)) mappedGenre = 'classical';
                else if (/pop|indian|punjabi|bollywood|regional|world/.test(catGenreRaw) && !/devotional|dakla|bhajan|classical/.test(text.toLowerCase())) {
                  mappedGenre = 'pop';
                }
                const genreChanged = mappedGenre !== nextSpec.genre;
                const exp = nextSpec.explicitLayers;
                const preservedPatches: typeof nextSpec.patches = {};
                if (!genreChanged) {
                  Object.assign(preservedPatches, nextSpec.patches);
                } else if (exp) {
                  for (const slot of ['bass', 'chords', 'pad', 'arp', 'lead'] as const) {
                    if (exp[slot] === true && nextSpec.patches[slot]) {
                      preservedPatches[slot] = nextSpec.patches[slot];
                    }
                  }
                }
                const preservedKit = !genreChanged || exp?.drums === true ? nextSpec.kit : '';
                nextSpec = applyMixModeToSpec(
                  fillPatches(
                    normalizeSpec({
                      ...nextSpec,
                      title: cm.title || nextSpec.title,
                      genre: mappedGenre,
                      bpm: cm.bpm || nextSpec.bpm,
                      patches: preservedPatches,
                      kit: preservedKit,
                      arrangementStyle: 'modern_song',
                      matchedSong: {
                        title: cm.title,
                        artist: cm.artist,
                      },
                    }),
                    `${text}|${cm.title}`
                  ),
                  mixModern
                );
              }
              setSourceKind('local');
              setStatusMsg({
                text: data.warning || 'Composed using instant studio engine.',
                isErr: Boolean(data.warning && /quota|unavailable|empty|invalid|require/i.test(data.warning)),
              });
            }
          } catch (err: unknown) {
            const message =
              err instanceof Error && err.name === 'AbortError'
                ? 'AI request timed out'
                : err instanceof Error
                  ? err.message
                  : 'Composition planner failed.';
            setStatusMsg({
              text: `AI Composer unavailable (${message}). Composed with studio engine.`,
              isErr: true,
            });
            setSourceKind('local');
          } finally {
            window.clearTimeout(timer);
          }
        } else {
          setSourceKind('local');
          setStatusMsg({ text: '', isErr: false });
        }

        const freshVariants = { drums: 0, bass: 0, chords: 0, arp: 0, lead: 0, harmony: 0 };
        setSeed(freshSeed);
        setSpec(nextSpec);
        setVariants(freshVariants);
        setDrumEdits({});
        setManualNotes([]);
        setSelBeatSec(0);

        const built = regenerateSong(nextSpec, freshSeed, freshVariants, {}, []);
        setLoopSectionIdx((idx) => Math.min(idx, Math.max(0, built.sections.length - 1)));
        setPianoRollTrack(pickPrimaryEditableTrack(nextSpec, built));
        const nextSnap: StudioStateSnapshot = { spec: nextSpec, song: built, mix, master, tex: texLevel, eq };
        Engine.play(nextSnap, 0);
        setPlaying(true);
        showToast(`Playing "${nextSpec.title}"`);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to compose arrangement.';
        setStatusMsg({ text: message, isErr: true });
        setPlaying(false);
      } finally {
        setComposing(false);
      }
    },
    [prompt, useGemini, mixModern, spec.bars, mix, master, texLevel, eq, regenerateSong, showToast]
  );

  const handleSurpriseMe = useCallback(async () => {
    if (inventing || composing) return;
    setInventing(true);
    setStatusMsg({
      text: 'Inventing an original musical brief...',
      isErr: false,
    });

    let invented = '';
    if (useGemini) {
      try {
        const resp = await fetch('/api/surprise-prompt', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ recent: recentSurprisesRef.current.slice(-16) }),
        });
        const data = (await resp.json()) as { prompt?: string };
        if (resp.ok && data.prompt && data.prompt.trim().length > 15) {
          invented = data.prompt.trim();
        }
      } catch {
        // seamlessly fall through to unlimited procedural generator
      }
    }

    if (!invented || recentSurprisesRef.current.includes(invented)) {
      invented = generateUnlimitedPrompt(recentSurprisesRef.current);
    }

    recentSurprisesRef.current = [...recentSurprisesRef.current.slice(-28), invented];
    setInventing(false);
    await handleCompose(invented);
  }, [inventing, composing, useGemini, handleCompose]);

  const handleEnhancePrompt = async () => {
    const text = prompt.trim();
    if (!text) {
      setStatusMsg({ text: 'Type a few words first so I can expand them into a full brief.', isErr: true });
      return;
    }
    setEnhancing(true);
    setStatusMsg({ text: 'Expanding your musical brief...', isErr: false });
    try {
      const resp = await fetch('/api/enhance-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: text }),
      });
      const data = (await resp.json()) as { enhanced?: string; error?: string };
      if (!resp.ok || !data.enhanced) {
        throw new Error(data.error || 'Could not expand prompt.');
      }
      setPrompt(data.enhanced);
      setStatusMsg({ text: '', isErr: false });
      showToast('Prompt expanded with musical details');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Prompt expansion failed.';
      setStatusMsg({ text: message, isErr: true });
    } finally {
      setEnhancing(false);
    }
  };

  const handleVariation = useCallback(() => {
    const unlocked = TRACKS.filter((t) => !locks[t]);
    if (!unlocked.length) {
      showToast('Every lane is locked. Unlock one to roll a variation.');
      return;
    }
    pushHistory();
    const nextV = { ...variants };
    unlocked.forEach((t) => {
      nextV[t] = (nextV[t] || 0) + 1;
      if (t === 'chords') nextV.harmony = (nextV.harmony || 0) + 1;
    });
    const nextEdits = locks.drums ? drumEdits : {};
    setVariants(nextV);
    setDrumEdits(nextEdits);
    regenerateSong(spec, seed, nextV, nextEdits, manualNotes);
    showToast('Generated new arrangement variation');
  }, [locks, variants, drumEdits, spec, seed, manualNotes, regenerateSong, showToast, pushHistory]);

  const handleRerollLane = (t: TrackId) => {
    if (t === 'fx') return;
    pushHistory();
    if (t === 'pad') {
      const opts = ['warmpad', 'choir', 'glasspad', 'strings', 'harmonium', 'shrutibox'];
      const idx = opts.indexOf(spec.patches.pad || 'warmpad');
      const nextPad = opts[(idx + 1) % opts.length];
      const nextSpec = { ...spec, patches: { ...spec.patches, pad: nextPad } };
      setSpec(nextSpec);
      showToast(`Pad sound: ${PATCH_LABEL[nextPad] || nextPad}`);
      return;
    }
    const nextV = { ...variants, [t]: (variants[t] || 0) + 1 };
    if (t === 'chords') nextV.harmony = (nextV.harmony || 0) + 1;
    const nextEdits = t === 'drums' ? {} : drumEdits;
    setVariants(nextV);
    setDrumEdits(nextEdits);
    regenerateSong(spec, seed, nextV, nextEdits, manualNotes);
    showToast(`Re-rolled ${TRACK_LABEL[t]}`);
  };

  const handleUpdateSpec = (patch: Partial<CompositionSpec>, regen = false, recordUndo = true) => {
    if (recordUndo) pushHistory();
    const merged: Partial<CompositionSpec> = { ...spec, ...patch };
    if (patch.bars !== undefined && patch.customSections === undefined) {
      merged.customSections = undefined;
    }
    const nextSpec = normalizeSpec(merged);
    setSpec(nextSpec);
    if (regen) {
      const built = regenerateSong(nextSpec, seed, variants, drumEdits, manualNotes);
      setSelBeatSec((s) => clamp(s, 0, Math.max(0, built.sections.length - 1)));
    }
  };

  const handleToggleMixModern = (nextModern: boolean) => {
    if (nextModern === mixModern) return;
    pushHistory();
    setMixModern(nextModern);
    const nextSpec = applyMixModeToSpec({ ...spec, mixModern: nextModern }, nextModern);
    setSpec(nextSpec);
    const built = regenerateSong(nextSpec, seed, variants, drumEdits, manualNotes);
    setSelBeatSec((s) => clamp(s, 0, Math.max(0, built.sections.length - 1)));
    showToast(
      nextModern
        ? 'Mix Instruments: complementary studio backing enabled'
        : 'Pure Only: isolated requested instrument(s)'
    );
  };

  const handleChangeGenre = (genre: GenreId) => {
    pushHistory();
    const st = STYLES[genre];
    const nextSpec = fillPatches(
      normalizeSpec({
        ...spec,
        genre,
        patches: {},
        kit: '',
        bpm: Math.round(lerp(st.bpm[0], st.bpm[1], 0.5)),
        swing: st.swing,
        drums: !st.noDrums,
        progression: null,
        bridgeProgression: null,
        customSections: undefined,
        sectionIndexOverrides: undefined,
        leadPhrase: undefined,
        bassPattern16: undefined,
        chordPattern16: undefined,
        customDrumPattern: undefined,
        brightness: st.def.bright,
        space: st.def.space,
        echo: st.def.echo,
        warmth: st.def.warm,
        width: st.def.width,
        texture: st.texture[0],
        chordQuality: st.ext >= 2 ? 'ninth' : st.ext === 1 ? 'seventh' : 'triad',
      }),
      seed
    );
    nextSpec.notes = describeSpec(nextSpec);
    setSpec(nextSpec);
    setDrumEdits({});
    setSelBeatSec(0);
    regenerateSong(nextSpec, seed, variants, {}, manualNotes);
  };

  const handleCycleChord = (idxInSection: number) => {
    const curProg = spec.progression ? spec.progression.slice() : [0, 4, 5, 3];
    const targetIdx = idxInSection % curProg.length;
    curProg[targetIdx] = nextChordCycleDegree(curProg[targetIdx]);
    handleUpdateSpec({ progression: curProg }, true);
    showToast('Updated chord progression');
  };

  const handleApplyProgressionPreset = (label: string, prog: number[]) => {
    handleUpdateSpec({ progression: prog }, true);
    showToast(`Harmony preset: ${label}`);
  };

  const handleAppendProgressionDegree = (deg: number, chordName: string) => {
    const curProg = spec.progression ? spec.progression.slice() : [0, 4, 5, 3];
    const nextProg = curProg.length >= 6 ? [...curProg.slice(1), deg] : [...curProg, deg];
    handleUpdateSpec({ progression: nextProg }, true);
    showToast(`Added ${chordName} to chord progression`);
  };

  const handleToggleBeatStep = (lane: DrumLaneId, stepIdx: number) => {
    pushHistory();
    const sec = song.sections[selBeatSec] || song.sections[0];
    const two = sec.drums.twoBar;
    const halfKey = two && beatHalf === 1 ? 'alt' : 'base';
    const cur = sec.drums[halfKey][lane][stepIdx] || 0;
    const v = cur > 0 ? 0 : lane === 'hat' || lane === 'perc' ? 0.72 : 0.9;
    const editKey = two ? `${sec.idx}:${beatHalf === 1 ? 'a' : 'b'}` : String(sec.idx);

    const nextEdits: DrumEditsMap = {
      ...drumEdits,
      [editKey]: {
        ...(drumEdits[editKey] || {}),
        [lane]: {
          ...((drumEdits[editKey] && drumEdits[editKey][lane]) || {}),
          [String(stepIdx)]: v,
        },
      },
    };
    setDrumEdits(nextEdits);

    if (two) sec.drums[halfKey][lane][stepIdx] = v;
    else {
      sec.drums.base[lane][stepIdx] = v;
      sec.drums.alt[lane][stepIdx] = v;
    }
    sec.layers.drums = true;
    rebuildDrums(song);
    setSong({ ...song });
    if (v > 0 && !Engine.playing) {
      Engine.previewDrum(snapshotRef.current, lane);
    }
  };

  const handleClearBeatSection = () => {
    pushHistory();
    const spb = song.stepsPerBar || 16;
    const sec = song.sections[selBeatSec] || song.sections[0];
    const keys = sec.drums.twoBar ? [`${sec.idx}:b`, `${sec.idx}:a`] : [String(sec.idx)];
    const nextEdits: DrumEditsMap = { ...drumEdits };
    keys.forEach((k) => {
      nextEdits[k] = {};
      (['kick', 'snare', 'clap', 'hat', 'ohat', 'perc'] as DrumLaneId[]).forEach((l) => {
        nextEdits[k][l] = {};
        for (let s = 0; s < spb; s++) nextEdits[k][l][String(s)] = 0;
      });
    });
    (['kick', 'snare', 'clap', 'hat', 'ohat', 'perc'] as DrumLaneId[]).forEach((l) => {
      for (let s = 0; s < spb; s++) {
        sec.drums.base[l][s] = 0;
        sec.drums.alt[l][s] = 0;
      }
    });
    setDrumEdits(nextEdits);
    buildDrumEvents(song);
    setSong({ ...song });
  };

  const handleToggleManualNote = (
    track: ManualNoteEdit['track'],
    step: number,
    midi: number,
    durSteps = 2,
    vel = 0.82
  ) => {
    pushHistory();
    const idx = manualNotes.findIndex(
      (m) => m.track === track && Math.round(m.t) === step && m.n === midi
    );
    let nextManual: ManualNoteEdit[];
    if (idx >= 0) {
      nextManual = manualNotes.filter((_, i) => i !== idx);
    } else {
      nextManual = [
        ...manualNotes,
        { id: `${track}-${step}-${midi}-${Date.now()}`, track, t: step, d: durSteps, n: midi, v: vel },
      ];
      const patch = spec.patches[track] || STYLES[spec.genre][track].patch[0];
      Engine.previewNote(snapshotRef.current, patch, midi, durSteps, vel);
    }
    setManualNotes(nextManual);
    regenerateSong(spec, seed, variants, drumEdits, nextManual);
  };

  const handleRecordNotes = useCallback(
    (
      track: ManualNoteEdit['track'],
      notes: { step: number; midi: number; durSteps: number; vel: number }[]
    ) => {
      if (!notes.length) return;
      pushHistory();
      const added: ManualNoteEdit[] = notes.map((n, i) => ({
        id: `rec-${track}-${n.step}-${n.midi}-${Date.now()}-${i}`,
        track,
        t: n.step,
        d: n.durSteps,
        n: n.midi,
        v: n.vel,
      }));
      const nextManual = [...manualNotes, ...added];
      setManualNotes(nextManual);
      regenerateSong(spec, seed, variants, drumEdits, nextManual);
    },
    [pushHistory, manualNotes, regenerateSong, spec, seed, variants, drumEdits]
  );

  const handleClearManualNotes = (track?: ManualNoteEdit['track']) => {
    pushHistory();
    const nextManual = track ? manualNotes.filter((m) => m.track !== track) : [];
    setManualNotes(nextManual);
    regenerateSong(spec, seed, variants, drumEdits, nextManual);
  };

  const handleTransposeTrack = (track: ManualNoteEdit['track'], semitones: number) => {
    pushHistory();
    const nextManual = transposeManualNotes(manualNotes, semitones, track);
    setManualNotes(nextManual);
    regenerateSong(spec, seed, variants, drumEdits, nextManual);
    showToast(`Transposed ${TRACK_LABEL[track]} notes ${semitones > 0 ? `+${semitones}` : semitones} st`);
  };

  const handleCopyBarToNext = (track: ManualNoteEdit['track'], barIdx: number) => {
    const spb = song.stepsPerBar || 16;
    const start = barIdx * spb;
    const nextStart = (barIdx + 1) * spb;
    if (nextStart >= song.T) return;
    const barManuals = manualNotes.filter(
      (m) => m.track === track && m.t >= start && m.t < start + spb
    );
    const sourceNotes =
      barManuals.length > 0
        ? barManuals.map((m) => ({ t: m.t - start, d: m.d, n: m.n, v: m.v }))
        : song.tracks[track]
            .filter((e) => e.t >= start && e.t < start + spb)
            .map((e) => ({ t: Math.round(e.t - start), d: e.d, n: e.n, v: e.v }));
    if (!sourceNotes.length) {
      showToast('No notes in this bar to copy.');
      return;
    }
    pushHistory();
    const cleanedNext = manualNotes.filter(
      (m) => !(m.track === track && m.t >= nextStart && m.t < nextStart + spb)
    );
    const copies: ManualNoteEdit[] = sourceNotes.map((n, idx) => ({
      id: `copy-${track}-${nextStart + n.t}-${n.n}-${idx}-${Date.now()}`,
      track,
      t: nextStart + n.t,
      d: n.d,
      n: n.n,
      v: n.v,
    }));
    const nextManual = [...cleanedNext, ...copies];
    setManualNotes(nextManual);
    regenerateSong(spec, seed, variants, drumEdits, nextManual);
    showToast(`Copied Bar ${barIdx + 1} to Bar ${barIdx + 2}`);
  };

  const handleAutoFillBarMotif = (track: ManualNoteEdit['track'], barIdx: number) => {
    const generated = generateBarMotifNotes(song, spec, barIdx, track);
    if (!generated.length) return;
    pushHistory();
    const spb = song.stepsPerBar || 16;
    const start = barIdx * spb;
    const cleaned = manualNotes.filter(
      (m) => !(m.track === track && m.t >= start && m.t < start + spb)
    );
    const nextManual = [...cleaned, ...generated];
    setManualNotes(nextManual);
    regenerateSong(spec, seed, variants, drumEdits, nextManual);
    showToast(`Generated ${TRACK_LABEL[track]} motif in Bar ${barIdx + 1}`);
  };

  // Interactive Song Sheet Arrangement Handlers
  const updateCustomSections = (nextBlocks: SectionBlockSpec[], toast?: string) => {
    const safeBlocks = nextBlocks.slice(0, 16);
    handleUpdateSpec({ customSections: safeBlocks }, true);
    if (toast) showToast(toast);
  };

  const handleAddSection = (type: SectionType) => {
    const blocks = cloneSectionBlocks(song, spec);
    const defaultBars = type === 'chorus' || type === 'verse' ? 8 : 4;
    updateCustomSections([...blocks, { type, bars: defaultBars }], `Added ${type} section`);
  };

  const handleMoveSection = (idx: number, dir: -1 | 1) => {
    const blocks = cloneSectionBlocks(song, spec);
    const target = idx + dir;
    if (target < 0 || target >= blocks.length) return;
    const copy = blocks.slice();
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    updateCustomSections(copy, 'Reordered arrangement sections');
  };

  const handleDuplicateSection = (idx: number) => {
    const blocks = cloneSectionBlocks(song, spec);
    if (!blocks[idx]) return;
    const copy = blocks.slice();
    copy.splice(idx + 1, 0, { ...blocks[idx] });
    updateCustomSections(copy, 'Duplicated section');
  };

  const handleRemoveSection = (idx: number) => {
    const blocks = cloneSectionBlocks(song, spec);
    if (blocks.length <= 1) return;
    const copy = blocks.filter((_, i) => i !== idx);
    updateCustomSections(copy, 'Removed section');
  };

  const handleResizeSection = (idx: number, bars: number) => {
    const blocks = cloneSectionBlocks(song, spec);
    if (!blocks[idx]) return;
    blocks[idx] = { ...blocks[idx], bars };
    updateCustomSections(blocks);
  };

  const handleResetSections = () => {
    handleUpdateSpec({ customSections: undefined, sectionIndexOverrides: undefined }, true);
    showToast('Restored default form');
  };

  const handleToggleSectionLayer = (secIdx: number, layer: InstrumentLayerId) => {
    const sec = song.sections[secIdx];
    if (!sec) return;
    const current = sec.layers[layer];
    const nextOv = {
      ...(spec.sectionIndexOverrides || {}),
      [secIdx]: {
        ...(spec.sectionIndexOverrides?.[secIdx] || {}),
        [layer]: !current,
      },
    };
    handleUpdateSpec({ sectionIndexOverrides: nextOv }, true);
  };

  const handleChangeSectionIntensity = (secIdx: number, intensity: number) => {
    const nextOv = {
      ...(spec.sectionIndexOverrides || {}),
      [secIdx]: {
        ...(spec.sectionIndexOverrides?.[secIdx] || {}),
        intensity: clamp(intensity, 0.2, 1),
      },
    };
    handleUpdateSpec({ sectionIndexOverrides: nextOv }, true, false);
  };

  const serializeCurrent = useCallback((): SerializedState => {
    return {
      v: 2,
      spec,
      seed,
      variants,
      locks,
      mix,
      master,
      tex: texLevel,
      eq,
      edits: drumEdits,
      manualNotes,
    };
  }, [spec, seed, variants, locks, mix, master, texLevel, eq, drumEdits, manualNotes]);

  const loadSerialized = (st: SerializedState) => {
    const norm = fillPatches(normalizeSpec(st.spec), st.seed || seed);
    const nextSeed = st.seed || newSeed();
    const nextV = st.variants || { drums: 0, bass: 0, chords: 0, arp: 0, lead: 0, harmony: 0 };
    const nextLocks = st.locks || {};
    const nextMix = st.mix || createDefaultMix();
    const nextMaster = clamp(Number(st.master ?? 0.92), 0, 1);
    const nextTex = clamp(Number(st.tex ?? 0.5), 0, 1);
    const nextEq = st.eq || { bass: 0, mid: 0, treble: 0, preset: 'flat' };
    const nextEdits = st.edits || {};
    const nextManual = Array.isArray(st.manualNotes) ? st.manualNotes : [];

    setSpec(norm);
    setPrompt(norm.prompt || '');
    setSeed(nextSeed);
    setVariants(nextV);
    setLocks(nextLocks);
    setMix(nextMix);
    setMaster(nextMaster);
    setTexLevel(nextTex);
    setEq(nextEq);
    setDrumEdits(nextEdits);
    setManualNotes(nextManual);
    setSourceKind('loaded');

    const built = regenerateSong(norm, nextSeed, nextV, nextEdits, nextManual);
    Engine.play({ spec: norm, song: built, mix: nextMix, master: nextMaster, tex: nextTex, eq: nextEq }, 0);
    setPlaying(true);
  };

  const handleSaveToLibrary = () => {
    const entry: LibraryEntry = {
      id: `${newSeed()}-${Date.now().toString(36)}`,
      title: spec.title || 'Untitled',
      savedAt: Date.now(),
      source: sourceKind,
      state: serializeCurrent(),
    };
    const nextLib = [entry, ...library];
    if (!writeLibrary(nextLib)) {
      showToast('Browser storage is full. Delete older tracks or copy a share code.');
      return;
    }
    setLibrary(nextLib);
    showToast(`Saved "${entry.title}" to library`);
  };

  const handleDeleteLibrary = (id: string) => {
    const nextLib = library.filter((e) => e.id !== id);
    writeLibrary(nextLib);
    setLibrary(nextLib);
    showToast('Removed track from library');
  };

  const downloadBytes = (filename: string, bytes: Uint8Array, mime = 'application/octet-stream') => {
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
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  useEffect(() => {
    if (!downloadMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(e.target as Node)) {
        setDownloadMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDownloadMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [downloadMenuOpen]);

  const getOrRenderMasterAudio = useCallback(async (): Promise<{
    snap: StudioStateSnapshot;
    buffer: AudioBuffer;
    wavBytes?: Uint8Array;
  }> => {
    const snap = snapshotRef.current;
    const cached = renderedMasterCacheRef.current;
    if (cached && cached.snap === snap) {
      return cached;
    }
    const inflight = renderInflightRef.current;
    if (inflight && inflight.snap === snap) {
      return inflight.promise;
    }
    const promise = renderSongOffline(snap, {})
      .then((buffer) => {
        const entry = { snap, buffer };
        renderedMasterCacheRef.current = entry;
        return entry;
      })
      .finally(() => {
        if (renderInflightRef.current?.promise === promise) {
          renderInflightRef.current = null;
        }
      });
    renderInflightRef.current = { snap, promise };
    return promise;
  }, []);

  useEffect(() => {
    if (!downloadMenuOpen || exporting) return;
    void getOrRenderMasterAudio().catch(() => {});
  }, [downloadMenuOpen, exporting, getOrRenderMasterAudio]);

  const handleExportMedia = async (modeOverride?: DownloadMediaMode) => {
    const mode = modeOverride ?? downloadMode;
    if (exporting) return;
    setDownloadMenuOpen(false);
    setDownloadMode(mode);
    setExporting(true);
    setExportProgressPct(mode === 'audio' ? 0 : 2);
    setExportHint(
      mode === 'audio'
        ? 'Rendering stereo master WAV...'
        : mode === 'spectrum'
          ? 'Rendering audio & Spectrum visualizer video (.webm)...'
          : 'Rendering audio & Oscilloscope visualizer video (.webm)...'
    );
    await new Promise((r) => setTimeout(r, 0));
    try {
      const entry = await getOrRenderMasterAudio();
      if (mode === 'audio') {
        const wavBytes = entry.wavBytes ?? encodeWav(entry.buffer, true).bytes;
        entry.wavBytes = wavBytes;
        downloadBytes(`${slug(spec.title)}.wav`, wavBytes, 'audio/wav');
        showToast('Downloaded Stereo WAV (Only Audio)');
        setExportHint('Rendered clean stereo master WAV.');
      } else {
        setExportProgressPct(8);
        const { bytes, mimeType, extension } = await exportVisualizerVideo({
          audioBuffer: entry.buffer,
          mode,
          spec,
          isPlaying: Engine.playing,
          onProgress: (pct) => setExportProgressPct(pct),
        });
        const label = mode === 'spectrum' ? 'Spectrum' : 'Oscilloscope';
        downloadBytes(`${slug(spec.title)}-${mode}.${extension}`, bytes, mimeType);
        showToast(`Downloaded ${label} video (.${extension})`);
        setExportHint(`Rendered stereo audio + ${label} visualizer video (.${extension}).`);
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Export failed';
      showToast(msg);
      setExportHint(msg);
    } finally {
      setExporting(false);
      setExportProgressPct(0);
    }
  };

  const handleExportZip = async () => {
    if (exporting) return;
    setExporting(true);
    setExportHint('Rendering stereo master WAV + MIDI...');
    await new Promise((r) => setTimeout(r, 0));
    try {
      const name = slug(spec.title);
      const entry = await getOrRenderMasterAudio();
      const wavBytes = entry.wavBytes ?? encodeWav(entry.buffer, true).bytes;
      entry.wavBytes = wavBytes;
      const files: { name: string; data: Uint8Array }[] = [
        { name: `${name}/${name}.wav`, data: wavBytes },
        { name: `${name}/${name}.mid`, data: buildMidi(song) },
        {
          name: `${name}/${name}.tonewright.json`,
          data: new TextEncoder().encode(JSON.stringify(serializeCurrent(), null, 2)),
        },
      ];
      if (includeStems) {
        const stemIds = TRACKS.filter((t) => song.tracks[t].length > 0 && !mix[t].mute);
        const batchSize = Engine.playing ? 1 : 2;
        for (let b = 0; b < stemIds.length; b += batchSize) {
          const batch = stemIds.slice(b, b + batchSize);
          setExportHint(
            `Rendering stems ${b + 1}-${Math.min(b + batch.length, stemIds.length)}/${stemIds.length}: ${batch.map((t) => TRACK_LABEL[t]).join(', ')}...`
          );
          const rendered = await Promise.all(
            batch.map(async (t, offset) => {
              const sb = await renderSongOffline(entry.snap, { only: t });
              return {
                name: `${name}/stems/0${b + offset + 1}-${t}.wav`,
                data: encodeWav(sb, false).bytes,
              };
            })
          );
          files.push(...rendered);
          await new Promise((r) => setTimeout(r, 0));
        }
      }
      setExportHint('Packaging studio ZIP...');
      await new Promise((r) => setTimeout(r, 0));
      const zipBytes = makeZip(files);
      downloadBytes(`${name}.zip`, zipBytes, 'application/zip');
      showToast('Downloaded studio ZIP package');
      setExportHint('ZIP includes stereo WAV mix, multi-track MIDI, and project JSON.');
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  const handleTapTempo = useCallback(() => {
    const now = performance.now();
    const recent = tapTimesRef.current.filter((t) => now - t < 2400);
    recent.push(now);
    tapTimesRef.current = recent;
    if (recent.length < 2) {
      setToolStatus('Keep tapping to set BPM...');
      return;
    }
    const gaps = recent.slice(1).map((t, i) => t - recent[i]);
    const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    const bpm = clamp(Math.round(60000 / avg), 50, 195);
    setSpec((prev) => ({ ...prev, bpm }));
    setToolStatus(`Tempo locked to ${bpm} BPM`);
  }, []);

  const handleFadeStop = useCallback(() => {
    if (!Engine.playing || !Engine.graph) {
      setToolStatus('Playback is currently stopped.');
      return;
    }
    const g = Engine.graph;
    const t = g.ctx.currentTime;
    g.masterGain.gain.cancelScheduledValues(t);
    g.masterGain.gain.setValueAtTime(g.masterGain.gain.value, t);
    g.masterGain.gain.linearRampToValueAtTime(0, t + 3.8);
    setToolStatus('Fading out smoothly...');
    window.setTimeout(() => {
      handleStop();
      setToolStatus('');
    }, 3900);
  }, [handleStop]);

  const handleSleepChange = (mins: number) => {
    if (sleepTimerRef.current) clearTimeout(sleepTimerRef.current);
    setSleepMinutes(mins);
    if (!mins) {
      setToolStatus('Sleep timer disabled.');
      return;
    }
    setToolStatus(`Playback will fade out after ${mins} min.`);
    sleepTimerRef.current = window.setTimeout(() => {
      handleFadeStop();
      setSleepMinutes(0);
    }, mins * 60000);
  };

  // Global Keyboard Shortcuts (including Undo/Redo, Metronome, Keyboard Dock)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'Space') {
        e.preventDefault();
        handlePlayPause();
      } else if (e.key === 'k' || e.key === 'K') {
        setKeyboardOpen((prev) => !prev);
      } else if (!keyboardOpen && (e.key === 'l' || e.key === 'L')) {
        setLoop((prev) => !prev);
      } else if (!keyboardOpen && (e.key === 'r' || e.key === 'R')) {
        handleVariation();
      } else if (!keyboardOpen && (e.key === 't' || e.key === 'T')) {
        handleTapTempo();
      } else if (!keyboardOpen && (e.key === 'm' || e.key === 'M')) {
        setMetronomeOn((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlePlayPause, handleVariation, handleTapTempo, handleUndo, handleRedo, keyboardOpen]);

  const songActiveMidis = useMemo(() => {
    if (!playing) return [];
    const out: number[] = [];
    for (const ev of song.tracks[pianoRollTrack]) {
      if (ev.t <= curAbsStep && ev.t + ev.d > curAbsStep) {
        out.push(ev.n);
      }
    }
    return out;
  }, [playing, song.tracks, pianoRollTrack, curAbsStep]);

  const spb = song.stepsPerBar || 16;
  const beatDiv = spec.timeSignature === '6/8' ? 6 : 4;
  const promptWords = useMemo(() => (prompt.trim().match(/\S+/g) || []).length, [prompt]);
  const totalSec = songDurationSeconds(song.bars, spec.bpm, spec.timeSignature);
  const currentSec = song.sections[curSectionIdx] || song.sections[0];
  const meterBar = Math.floor(curAbsStep / spb) + 1;
  const meterBeat = Math.floor((curAbsStep % spb) / beatDiv) + 1;
  const meterSub = (curAbsStep % beatDiv) + 1;

  const switchMobileTab = (next: 'compose' | 'play' | 'keys' | 'mix' | 'library') => {
    setMobileTab(next);
    if (next === 'keys') {
      setKeyboardOpen(true);
      window.requestAnimationFrame(() => {
        const target =
          document.getElementById('keys-panel') || document.getElementById('workspace-section');
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      return;
    }
    const idMap: Record<Exclude<typeof next, 'keys'>, string> = {
      compose: 'compose-section',
      play: 'player-section',
      mix: 'studio-section',
      library: 'library-section',
    };
    const el = document.getElementById(idMap[next]);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-dvh bg-[var(--tw-bg)] text-[var(--tw-fg)]">
      {/* Strict 1-Row 3-Zone Top Bar + Sticky Mobile Quick-Jump Strip (Exact Preview Parity) */}
      <header className="sticky md:static top-0 z-30 border-b border-[var(--tw-line)] bg-[var(--tw-panel)]/95 md:bg-[var(--tw-panel)] backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-3 sm:px-4 md:px-6 h-14 md:h-16 flex items-center justify-between gap-3 md:gap-8">
          {/* Zone 1: Brand wordmark only */}
          <a
            href="#compose-section"
            onClick={(e) => {
              e.preventDefault();
              switchMobileTab('compose');
            }}
            className="inline-flex items-center gap-2 font-display text-lg md:text-xl font-extrabold tracking-tight text-[var(--tw-fg)] whitespace-nowrap shrink-0"
          >
            <svg width="24" height="24" viewBox="0 0 34 34" fill="none" aria-hidden="true" className="text-[var(--tw-accent)]">
              <rect x="2" y="13" width="3.5" height="8" rx="1.7" fill="currentColor" />
              <rect x="8" y="8" width="3.5" height="18" rx="1.7" fill="currentColor" />
              <rect x="14" y="3" width="3.5" height="28" rx="1.7" fill="currentColor" />
              <rect x="20" y="9" width="3.5" height="16" rx="1.7" fill="currentColor" />
              <rect x="26" y="12" width="3.5" height="10" rx="1.7" fill="currentColor" />
            </svg>
            <span>Tonewright</span>
          </a>

          {/* Zone 2: Clean single-line text nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[var(--tw-fg2)]">
            <a href="#compose-section" className="hover:text-[var(--tw-fg)] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Compose
            </a>
            <a href="#workspace-section" className="hover:text-[var(--tw-fg)] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Workspace
            </a>
            <a href="#studio-section" className="hover:text-[var(--tw-fg)] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Studio
            </a>
            <a href="#library-section" className="hover:text-[var(--tw-fg)] hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Library
            </a>
          </nav>

        {/* Zone 3: Quick Mobile Transport + Primary Export Action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              aria-label={playing ? 'Pause playback' : 'Play current arrangement'}
              onClick={handlePlayPause}
              className="md:hidden inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] whitespace-nowrap"
            >
              {playing ? <Pause className="w-3.5 h-3.5 text-[var(--tw-accent)]" /> : <Play className="w-3.5 h-3.5 text-[var(--tw-accent)]" />}
              <span>{playing ? 'Pause' : 'Play'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportMedia(downloadMode)}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 h-8 md:h-9 px-3 md:px-4 rounded-lg bg-[var(--tw-accent)] text-[var(--tw-accent-ink)] text-xs font-bold hover:brightness-105 disabled:opacity-55 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {exporting
                  ? `Rendering${exportProgressPct > 0 ? ` ${exportProgressPct}%` : '...'}`
                  : downloadMode === 'spectrum'
                    ? 'Export Spectrum'
                    : downloadMode === 'oscilloscope'
                      ? 'Export Oscilloscope'
                      : 'Export Mix'}
              </span>
              <span className="sm:hidden">
                {exporting ? '...' : downloadMode === 'audio' ? 'WAV' : 'WEBM'}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-3 sm:px-4 md:px-6 pt-3 sm:pt-5 pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-8 space-y-4 sm:space-y-5">
        {/* Prompt Composer Panel */}
        <section
          id="compose-section"
          aria-label="Prompt Composer"
          className="scroll-mt-16 md:scroll-mt-6 rounded-2xl border border-[var(--tw-line)] bg-[var(--tw-panel)] p-4 sm:p-5 md:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="prompt-box" className="font-mono-tab text-[11px] uppercase tracking-wider text-[var(--tw-muted)]">
              Describe the music
            </label>
            <span className="font-mono-tab text-xs text-[var(--tw-muted)]">
              {promptWords.toLocaleString()} words · {prompt.length.toLocaleString()} chars
            </span>
          </div>

          <textarea
            ref={promptBoxRef}
            id="prompt-box"
            rows={3}
            value={prompt}
            onPaste={() => setPromptPasteAssist(false)}
            onChange={(e) => {
              setPromptPasteAssist(false);
              setPrompt(e.target.value);
              setClearedPrompt(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void handleCompose();
              }
            }}
            placeholder="Describe any genre, mood, story, BPM, musical key, instruments, vocal hums, or Indian raga..."
            className="w-full rounded-xl bg-[var(--tw-bg)] border border-[var(--tw-line2)] p-3.5 text-base leading-relaxed text-[var(--tw-fg)] placeholder:text-[var(--tw-muted)] focus:border-[var(--tw-accent)] focus:outline-none resize-y"
          />

          <ClipboardPasteAssist
            open={promptPasteAssist}
            label="Paste prompt here (tap box → Paste, or press Ctrl+V)"
            internalFallback={promptInternalFallback}
            onPasteText={(txt) => {
              setPrompt(txt);
              setClearedPrompt(null);
              showToast('Pasted clipboard prompt');
            }}
            onClose={() => setPromptPasteAssist(false)}
          />

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                promptBoxRef.current?.focus();
                const res = await readClipboardText();
                if (res.status === 'ok' && res.text !== null) {
                  setPromptPasteAssist(false);
                  setPrompt(res.text);
                  setClearedPrompt(null);
                  showToast('Pasted clipboard prompt');
                  return;
                }
                if (res.status === 'empty' && !res.internalFallback) {
                  showToast('Clipboard is empty.');
                  return;
                }
                setPromptInternalFallback(res.internalFallback);
                setPromptPasteAssist(true);
              }}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg2)] hover:text-[var(--tw-fg)] whitespace-nowrap"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              Paste
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg2)] hover:text-[var(--tw-fg)] whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              Open .txt
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,text/plain"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => {
                  setPrompt(String(reader.result || ''));
                  showToast(`Loaded ${file.name}`);
                };
                reader.readAsText(file);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={() => {
                if (prompt) {
                  setClearedPrompt(prompt);
                  setPrompt('');
                }
              }}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg2)] hover:text-[var(--tw-fg)] whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>

            {clearedPrompt !== null && (
              <button
                type="button"
                onClick={() => {
                  setPrompt(clearedPrompt);
                  setClearedPrompt(null);
                }}
                className="h-8 px-3 rounded-lg border border-[var(--tw-accent)] text-xs font-semibold text-[var(--tw-accent)] whitespace-nowrap"
              >
                Undo clear
              </button>
            )}

            <button
              type="button"
              disabled={enhancing}
              onClick={handleEnhancePrompt}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-accent)] disabled:opacity-50 whitespace-nowrap"
            >
              <BriefQuillIcon className="w-3.5 h-3.5 text-[var(--tw-accent)]" />
              {enhancing ? 'Expanding...' : 'Expand brief'}
            </button>
          </div>

          {/* Example Quick Prompts + Unlimited Surprise Generator */}
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Example prompts">
            {EXAMPLE_PROMPT_ITEMS.slice(0, 7).map((item) => (
              <button
                key={item.prompt}
                type="button"
                onClick={() => void handleCompose(item.prompt)}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--tw-line)] bg-[var(--tw-panel2)] text-xs text-[var(--tw-fg2)] hover:border-[var(--tw-accent)] hover:text-[var(--tw-fg)] transition-colors whitespace-nowrap"
                title={item.prompt}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              data-testid="surprise-btn"
              disabled={inventing || composing}
              onClick={() => void handleSurpriseMe()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--tw-accent)]/50 bg-[var(--tw-accent-soft)] text-xs font-semibold text-[var(--tw-accent)] hover:border-[var(--tw-accent)] disabled:opacity-55 transition-colors whitespace-nowrap"
              title="Invent a brand-new original musical prompt and compose it"
            >
              <PrismSurpriseIcon className="w-3.5 h-3.5" />
              {inventing ? 'Inventing...' : 'Surprise me'}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs text-[var(--tw-fg2)]">
                <span className="font-mono-tab uppercase text-[var(--tw-muted)]">Length</span>
                <select
                  aria-label="Track length"
                  value={spec.bars}
                  onChange={(e) => handleUpdateSpec({ bars: Number(e.target.value) }, true)}
                  className="h-9 px-2.5 rounded-lg bg-[var(--tw-bg)] border border-[var(--tw-line2)] text-xs font-mono-tab text-[var(--tw-fg)]"
                >
                  {!(LENGTHS as readonly number[]).includes(spec.bars) && (
                    <option value={spec.bars}>
                      {spec.bars} bars · {fmtTime(songDurationSeconds(spec.bars, spec.bpm, spec.timeSignature))} (Custom)
                    </option>
                  )}
                  {LENGTHS.map((n) => (
                    <option key={n} value={n}>
                      {n} bars · {fmtTime(songDurationSeconds(n, spec.bpm, spec.timeSignature))}
                    </option>
                  ))}
                </select>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-[var(--tw-fg2)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={useGemini}
                  onChange={(e) => setUseGemini(e.target.checked)}
                  className="w-4 h-4 rounded"
                />
                <span>Use AI Composer</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-[var(--tw-fg2)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={spec.drums}
                  onChange={(e) => handleUpdateSpec({ drums: e.target.checked }, true)}
                  className="w-4 h-4 rounded"
                />
                <span>Include Drums</span>
              </label>

              <div
                role="group"
                aria-label="Instrument mixing mode"
                className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[var(--tw-panel2)] border border-[var(--tw-line)]"
              >
                <button
                  type="button"
                  data-testid="mode-original-btn"
                  aria-pressed={!mixModern}
                  onClick={() => handleToggleMixModern(false)}
                  title="Play only the requested instrument(s) without mixing unrequested drums, tanpura, or studio backing"
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    !mixModern
                      ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                      : 'text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
                  }`}
                >
                  Pure Only
                </button>
                <button
                  type="button"
                  data-testid="mode-modern-btn"
                  aria-pressed={mixModern}
                  onClick={() => handleToggleMixModern(true)}
                  title="Mix complementary studio instruments (drums, bass, chords, pads) with your requested instrument"
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    mixModern
                      ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                      : 'text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
                  }`}
                >
                  Mix Instruments
                </button>
              </div>
            </div>

            <button
              type="button"
              data-testid="compose-btn"
              disabled={composing || inventing}
              onClick={() => void handleCompose()}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-xl bg-[var(--tw-accent)] text-[var(--tw-accent-ink)] text-sm font-bold shadow-sm hover:brightness-105 disabled:opacity-55 transition-all whitespace-nowrap"
            >
              <ComposeBatonIcon className="w-4 h-4" />
              {composing ? 'Composing...' : 'Compose'}
            </button>
          </div>

          <MediaStudioPanel
            media={uploadedMedia}
            analyzing={analyzingMedia}
            analyzeMessage={analyzeMediaMsg}
            sceneSummary={mediaSceneSummary}
            detectedStyle={mediaDetectedStyle}
            decodedNotesCount={spec.exactMelody?.length || uploadedMedia?.decodedAudio?.notes.length || 0}
            decodedNotationPreview={pastedNotesText}
            exportingVideo={exportingScoredVideo}
            exportVideoPct={exportScoredVideoPct}
            videoElRef={videoPreviewRef}
            youtubeUrlInput={youtubeUrlInput}
            onChangeYoutubeUrl={setYoutubeUrlInput}
            onAnalyzeYoutubeUrl={(url) => void handleAnalyzeYouTubeUrl(url)}
            onClearYoutubeUrl={() => {
              setYoutubeUrlInput('');
              setUploadedMedia((prev) => {
                if (!prev?.youtubeUrl) return prev;
                setMediaSceneSummary('');
                setMediaDetectedStyle('');
                return null;
              });
              setStatusMsg({ text: '', isErr: false });
            }}
            onUploadFile={(file) => void handleUploadMediaFile(file)}
            onReanalyzeMedia={() => {
              if (!uploadedMedia) return;
              if (uploadedMedia.youtubeUrl) {
                void handleAnalyzeYouTubeUrl(uploadedMedia.youtubeUrl);
              } else {
                void runMediaScoring(uploadedMedia);
              }
            }}
            onOpenNotesInKeys={() => {
              setKeyboardOpen(true);
              setMobileTab('keys');
              workspaceSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            onExportScoredVideo={() => void handleExportScoredVideo()}
            onClearMedia={() => {
              setUploadedMedia((prev) => {
                if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
                return null;
              });
              setMediaSceneSummary('');
              setMediaDetectedStyle('');
            }}
          />

          {statusMsg.text && (
            <p
              aria-live="polite"
              className={`text-xs font-medium ${statusMsg.isErr ? 'text-[var(--tw-danger)]' : 'text-[var(--tw-muted)]'}`}
            >
              {statusMsg.text}
            </p>
          )}
        </section>

        {/* Active Track Player & Visualizer */}
        <section
          id="player-section"
          aria-label="Player"
          className="scroll-mt-16 md:scroll-mt-6 rounded-2xl border border-[var(--tw-line)] bg-[var(--tw-panel)] p-4 sm:p-5 md:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5 min-w-0 max-w-3xl">
              <p className="font-mono-tab text-xs text-[var(--tw-muted)]">
                {sourceKind === 'ai'
                  ? 'Composed by AI Producer'
                  : sourceKind === 'loaded'
                    ? 'Loaded Track'
                    : 'Studio Arrangement'}
                <span aria-hidden="true"> · </span>
                <span>{STYLES[spec.genre].label}</span>
                <span aria-hidden="true"> · </span>
                <span>{spec.bpm} BPM</span>
                {spec.timeSignature && spec.timeSignature !== '4/4' && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span>{spec.timeSignature}</span>
                  </>
                )}
                <span aria-hidden="true"> · </span>
                <span>
                  {NOTE_NAMES[spec.keyPc]} {SCALE_LABEL[spec.scale]}
                </span>
                <span aria-hidden="true"> · </span>
                <span>{song.bars} bars</span>
                {(spec.tuningCents || 0) !== 0 && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span>A4={(440 * Math.pow(2, (spec.tuningCents || 0) / 1200)).toFixed(1)} Hz</span>
                  </>
                )}
              </p>

              <h1
                data-testid="track-title"
                className="font-display text-3xl md:text-4xl font-bold tracking-tight text-[var(--tw-fg)] text-balance"
              >
                {spec.title || 'Untitled'}
              </h1>

              <p className="text-sm text-[var(--tw-fg2)] leading-relaxed">{spec.notes}</p>
              {spec.matchedSong && (
                <div
                  data-testid="matched-song-info"
                  className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--tw-muted)]"
                >
                  <span className="text-[var(--tw-accent)] font-semibold">
                    Matched Song: {spec.matchedSong.title}
                    {spec.matchedSong.artist ? ` — ${spec.matchedSong.artist}` : ''}
                  </span>
                  {spec.matchedSong.language && <span>· {spec.matchedSong.language}</span>}
                  {spec.matchedSong.sources && spec.matchedSong.sources.length > 0 && (
                    <span className="inline-flex flex-wrap items-center gap-2">
                      · Sources:{' '}
                      {spec.matchedSong.sources.slice(0, 3).map((src, idx) => (
                        <a
                          key={`${src.url}-${idx}`}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline decoration-[var(--tw-line2)] hover:text-[var(--tw-fg)] truncate max-w-[180px]"
                        >
                          {src.title || 'Reference'}
                        </a>
                      ))}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--tw-panel2)] border border-[var(--tw-line)]">
                <button
                  type="button"
                  onClick={() => setVizMode('spectrum')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    vizMode === 'spectrum'
                      ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                      : 'text-[var(--tw-fg2)]'
                  }`}
                >
                  Spectrum
                </button>
                <button
                  type="button"
                  onClick={() => setVizMode('wave')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    vizMode === 'wave'
                      ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                      : 'text-[var(--tw-fg2)]'
                  }`}
                >
                  Oscilloscope
                </button>
              </div>

              <button
                type="button"
                aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
                onClick={() => setDark((d) => !d)}
                className="w-9 h-9 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] grid place-items-center text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]"
              >
                {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--tw-line)] bg-[var(--tw-bg)] p-2">
            <VisualizerCanvas mode={vizMode} playing={playing} />
          </div>

          {/* Interactive Music Timeline Scrubber + Section Jump Bar */}
          <div data-testid="player-timeline" className="rounded-xl border border-[var(--tw-line)] bg-[var(--tw-panel2)]/70 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 font-mono-tab text-[11px]">
              <span className="text-[var(--tw-fg)] font-semibold">{fmtTime(curTimeSec)}</span>
              <span className="text-[var(--tw-muted)] truncate">
                {currentSec.name} · Bar {String(meterBar).padStart(2, '0')}/{song.bars}
              </span>
              <span className="text-[var(--tw-muted)]">{fmtTime(totalSec)}</span>
            </div>

            <input
              type="range"
              aria-label="Jump to any point on the music timeline"
              data-testid="player-timeline-slider"
              min={0}
              max={Math.max(1, song.T - 1)}
              step={1}
              value={Math.min(Math.max(0, song.T - 1), Math.round(curAbsStep))}
              onChange={(e) => handleSeek(Number(e.target.value))}
              style={{
                background: `linear-gradient(to right, var(--tw-accent) ${(Math.min(curAbsStep, Math.max(1, song.T - 1)) / Math.max(1, song.T - 1)) * 100}%, var(--tw-line2) ${(Math.min(curAbsStep, Math.max(1, song.T - 1)) / Math.max(1, song.T - 1)) * 100}%)`,
              }}
              className="w-full h-2.5 rounded-full appearance-none cursor-pointer accent-[var(--tw-accent)] touch-pan-y"
            />

            {song.sections.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Jump to song section">
                {song.sections.map((sec) => {
                  const active = sec.idx === curSectionIdx;
                  const secStartSec = (sec.start / Math.max(1, song.bars)) * totalSec;
                  return (
                    <button
                      key={`${sec.idx}-${sec.type}`}
                      type="button"
                      data-testid={`timeline-sec-${sec.idx}`}
                      onClick={() => handleSeek(sec.start * spb)}
                      className={`shrink-0 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[var(--tw-accent-soft)] border-[var(--tw-accent)] text-[var(--tw-accent)] font-semibold'
                          : 'bg-[var(--tw-bg)]/80 border-[var(--tw-line)] text-[var(--tw-fg2)] hover:border-[var(--tw-accent)] hover:text-[var(--tw-fg)]'
                      }`}
                    >
                      <span>{sec.name}</span>
                      <span className="font-mono-tab text-[10px] opacity-75 ml-1.5">{fmtTime(secStartSec)}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                aria-label={playing ? 'Pause' : 'Play'}
                onClick={handlePlayPause}
                className="w-12 h-12 rounded-full bg-[var(--tw-accent)] text-[var(--tw-accent-ink)] grid place-items-center hover:brightness-105 shrink-0"
              >
                {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
              </button>

              <button
                type="button"
                aria-label="Stop"
                onClick={handleStop}
                className="w-9 h-9 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] grid place-items-center text-[var(--tw-fg)] hover:border-[var(--tw-fg2)]"
              >
                <Square className="w-4 h-4" />
              </button>

              <button
                type="button"
                aria-label="Loop"
                aria-pressed={loop}
                onClick={() => setLoop((l) => !l)}
                title="Loop entire track (L)"
                className={`w-9 h-9 rounded-lg border grid place-items-center transition-colors ${
                  loop
                    ? 'bg-[var(--tw-accent-soft)] border-[var(--tw-accent)] text-[var(--tw-accent)]'
                    : 'border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[var(--tw-fg2)]'
                }`}
              >
                <Repeat className="w-4 h-4" />
              </button>

              <button
                type="button"
                data-testid="loop-section-btn"
                aria-pressed={loopSection}
                onClick={() => {
                  const next = !loopSection;
                  setLoopSection(next);
                  if (next) {
                    setLoopSectionIdx(curSectionIdx);
                    showToast(`Looping ${currentSec.name} (${currentSec.bars} bars)`);
                  } else {
                    showToast('Full arrangement playback');
                  }
                }}
                title="Loop only the current section"
                className={`inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                  loopSection
                    ? 'bg-[var(--tw-accent-soft)] border-[var(--tw-accent)] text-[var(--tw-accent)]'
                    : 'border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
                }`}
              >
                <LoopSectionIcon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {loopSection ? `Looping ${(song.sections[loopSectionIdx] || currentSec).name}` : 'Loop section'}
                </span>
              </button>

              <button
                type="button"
                data-testid="metronome-btn"
                aria-label="Metronome click"
                aria-pressed={metronomeOn}
                onClick={() => setMetronomeOn((m) => !m)}
                title="Toggle metronome click (M)"
                className={`inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                  metronomeOn
                    ? 'bg-[var(--tw-accent-soft)] border-[var(--tw-accent)] text-[var(--tw-accent)]'
                    : 'border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
                }`}
              >
                <MetronomePendulumIcon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Click</span>
              </button>

              <span data-testid="transport-time" className="font-mono-tab text-sm text-[var(--tw-fg2)] pl-1 whitespace-nowrap">
                <strong className="text-[var(--tw-fg)]">{fmtTime(curTimeSec)}</strong> / {fmtTime(totalSec)}
              </span>

              <span
                data-testid="transport-meter"
                className="hidden sm:inline font-mono-tab text-xs text-[var(--tw-muted)] pl-1 border-l border-[var(--tw-line)] whitespace-nowrap"
              >
                Bar {String(meterBar).padStart(2, '0')} · {meterBeat}.{meterSub}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="undo-btn"
                  aria-label="Undo"
                  disabled={!undoStack.length}
                  onClick={handleUndo}
                  title="Undo last edit (Ctrl+Z)"
                  className="w-9 h-9 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] grid place-items-center text-[var(--tw-fg)] hover:border-[var(--tw-fg2)] disabled:opacity-35"
                >
                  <Undo2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  data-testid="redo-btn"
                  aria-label="Redo"
                  disabled={!redoStack.length}
                  onClick={handleRedo}
                  title="Redo edit (Ctrl+Shift+Z)"
                  className="w-9 h-9 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] grid place-items-center text-[var(--tw-fg)] hover:border-[var(--tw-fg2)] disabled:opacity-35"
                >
                  <Redo2 className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleVariation}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-fg2)] whitespace-nowrap"
              >
                <Shuffle className="w-3.5 h-3.5" />
                New variation
              </button>

              <button
                type="button"
                onClick={handleSaveToLibrary}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-fg2)] whitespace-nowrap"
              >
                <Bookmark className="w-3.5 h-3.5" />
                Save
              </button>

              <div className="relative" ref={downloadMenuRef}>
                <button
                  type="button"
                  data-testid="player-download-btn"
                  disabled={exporting}
                  aria-expanded={downloadMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setDownloadMenuOpen((o) => !o)}
                  className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[var(--tw-accent)] text-[var(--tw-accent-ink)] text-xs font-bold hover:brightness-105 disabled:opacity-55 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{exporting ? `Rendering${exportProgressPct > 0 ? ` ${exportProgressPct}%` : '...'}` : 'Download'}</span>
                  <ChevronDown className="w-3.5 h-3.5 opacity-80" />
                </button>
                {downloadMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Download format options"
                    data-testid="player-download-menu"
                    className="absolute right-0 mt-1.5 w-60 rounded-xl border border-[var(--tw-line2)] bg-[var(--tw-panel)] p-1.5 shadow-xl z-50 space-y-0.5"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleExportMedia('audio')}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left text-xs font-semibold text-[var(--tw-fg)] hover:bg-[var(--tw-panel2)]"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Music className="w-3.5 h-3.5 text-[var(--tw-accent)]" />
                        Only Audio
                      </span>
                      <span className="font-mono-tab text-[10px] text-[var(--tw-muted)]">.WAV</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleExportMedia('spectrum')}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left text-xs font-semibold text-[var(--tw-fg)] hover:bg-[var(--tw-panel2)]"
                    >
                      <span className="inline-flex items-center gap-2">
                        <AudioLines className="w-3.5 h-3.5 text-[var(--tw-accent)]" />
                        With Spectrum
                      </span>
                      <span className="font-mono-tab text-[10px] text-[var(--tw-muted)]">.WEBM</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => void handleExportMedia('oscilloscope')}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left text-xs font-semibold text-[var(--tw-fg)] hover:bg-[var(--tw-panel2)]"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Activity className="w-3.5 h-3.5 text-[var(--tw-accent)]" />
                        With Oscilloscope
                      </span>
                      <span className="font-mono-tab text-[10px] text-[var(--tw-muted)]">.WEBM</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Interactive Chord Strip + Harmonic Presets */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-tab text-[11px] uppercase tracking-wider text-[var(--tw-muted)] mr-1">
                {currentSec.name} Chords
              </span>
              {currentSec.chords.slice(0, 8).map((c, i) => {
                const isNow = playing && i === curChordIdx;
                return (
                  <button
                    key={`${currentSec.idx}-${i}`}
                    type="button"
                    title="Click to cycle chord degree"
                    onClick={() => handleCycleChord(i)}
                    className={`font-mono-tab text-xs px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap ${
                      isNow
                        ? 'bg-[var(--tw-accent)] border-[var(--tw-accent)] text-[var(--tw-accent-ink)] font-bold'
                        : 'bg-[var(--tw-panel2)] border-[var(--tw-line2)] text-[var(--tw-fg2)] hover:border-[var(--tw-accent)]'
                    }`}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Harmony progression presets">
              <span className="font-mono-tab text-[10px] uppercase tracking-wider text-[var(--tw-muted)] mr-1">
                Progression
              </span>
              {(
                [
                  ['Classic', [0, 5, 3, 4]],
                  ['Turnaround', [1, 4, 0, 5]],
                  ['Modal', [0, 6, 5, 4]],
                  ['Uplift', [3, 4, 2, 5]],
                ] as const
              ).map(([label, prog]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => handleApplyProgressionPreset(label, [...prog])}
                  className="px-2 py-1 rounded-md border border-[var(--tw-line)] bg-[var(--tw-panel2)] text-[11px] font-medium text-[var(--tw-fg2)] hover:border-[var(--tw-accent)] hover:text-[var(--tw-fg)] transition-colors whitespace-nowrap"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Multi-Tab Interactive Sequencer & Editing Workspace */}
        <section
          ref={workspaceSectionRef}
          id="workspace-section"
          aria-label="DAW Workspace"
          className="scroll-mt-16 md:scroll-mt-6 rounded-2xl border border-[var(--tw-line)] bg-[var(--tw-panel)] p-4 sm:p-5 md:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Workspace mode"
              className="flex flex-wrap sm:flex-nowrap items-center gap-1 p-1 rounded-xl bg-[var(--tw-panel2)] border border-[var(--tw-line)]"
            >
              {(
                [
                  ['arrangement', 'Arrangement'],
                  ['pianoroll', 'Piano Roll'],
                  ['beatlab', 'Beat Lab'],
                  ['sheet', 'Song Sheet'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  role="tab"
                  aria-selected={activeTab === id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`px-2.5 sm:px-3.5 py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap ${
                    activeTab === id
                      ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                      : 'text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                data-testid="toggle-keyboard-btn"
                aria-pressed={keyboardOpen}
                onClick={() => setKeyboardOpen((k) => !k)}
                title="Open playable Studio Keyboard & Diatonic Chord Pads (K)"
                className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                  keyboardOpen
                    ? 'bg-[var(--tw-accent)] border-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                    : 'border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[var(--tw-fg)] hover:border-[var(--tw-accent)]'
                }`}
              >
                <Piano className="w-3.5 h-3.5" />
                {keyboardOpen ? 'Hide Keys' : 'Studio Keys & Chords'}
              </button>
            </div>
          </div>

          {keyboardOpen && (
            <div id="keys-panel" className="scroll-mt-16 md:scroll-mt-6">
              <ComposerKeyboardPanel
                spec={spec}
                song={song}
                activeTrack={pianoRollTrack}
                eq={eq}
                playing={playing}
                getCurrentStep={() => Engine.getPosition(snapshotRef.current)}
                totalSteps={song.T}
                songActiveMidis={songActiveMidis}
                pastedNotesText={pastedNotesText}
                recordedTake={recordedTake}
                onChangePastedNotesText={setPastedNotesText}
                onChangeRecordedTake={setRecordedTake}
                onChangeTrack={setPianoRollTrack}
                onStartLiveNote={(keyId, patchName, midi, vel) =>
                  Engine.startLiveNote(keyId, snapshotRef.current, patchName, midi, vel)
                }
                onStopLiveNote={(keyId, sustainPedal) => Engine.stopLiveNote(keyId, sustainPedal)}
                onReleaseSustain={() => Engine.releaseSustainedNotes()}
                onAuditionNote={(target, midi, durSteps, vel) => {
                  const patch =
                    target === 'lead' || target === 'chords' || target === 'arp' || target === 'bass'
                      ? spec.patches[target] || STYLES[spec.genre][target].patch[0]
                      : target;
                  Engine.previewNote(snapshotRef.current, patch, midi, durSteps, vel);
                }}
                onAuditionChord={(patchOverride, midis, durSteps, vel) => {
                  const patch =
                    patchOverride || spec.patches.chords || STYLES[spec.genre].chords.patch[0];
                  Engine.previewChord(snapshotRef.current, patch, midis, durSteps, vel);
                }}
                onRecordNotes={handleRecordNotes}
                onAppendProgressionDegree={handleAppendProgressionDegree}
                onToast={showToast}
              />
            </div>
          )}

          <div>
          {activeTab === 'arrangement' && (
            <ArrangementPanel
              song={song}
              patches={spec.patches}
              mix={mix}
              locks={locks}
              playheadRef={playheadRef}
              currentSectionIdx={curSectionIdx}
              onSeek={handleSeek}
              onToggleMute={(t) =>
                setMix((prev) => ({ ...prev, [t]: { ...prev[t], mute: !prev[t].mute } }))
              }
              onToggleSolo={(t) =>
                setMix((prev) => ({ ...prev, [t]: { ...prev[t], solo: !prev[t].solo } }))
              }
              onChangeVol={(t, vol) =>
                setMix((prev) => ({ ...prev, [t]: { ...prev[t], vol } }))
              }
              onChangePan={(t, pan) =>
                setMix((prev) => ({ ...prev, [t]: { ...prev[t], pan } }))
              }
              onChangePatch={(t, patch) => {
                pushHistory();
                const nextSpec = { ...spec, patches: { ...spec.patches, [t]: patch } };
                setSpec(nextSpec);
                if (t === 'arp' || t === 'lead') {
                  regenerateSong(nextSpec, seed, variants, drumEdits, manualNotes);
                }
              }}
              onRerollLane={handleRerollLane}
              onToggleLock={(t) => setLocks((prev) => ({ ...prev, [t]: !prev[t] }))}
            />
          )}

          {activeTab === 'pianoroll' && (
            <PianoRollPanel
              spec={spec}
              song={song}
              manualNotes={manualNotes}
              activeTrack={pianoRollTrack}
              currentPlayingStep={playing ? curAbsStep : null}
              onChangeActiveTrack={setPianoRollTrack}
              onToggleManualNote={handleToggleManualNote}
              onClearManualNotes={handleClearManualNotes}
              onTransposeTrack={handleTransposeTrack}
              onCopyBarToNext={handleCopyBarToNext}
              onAutoFillBarMotif={handleAutoFillBarMotif}
            />
          )}

          {activeTab === 'beatlab' && (
            <BeatLabPanel
              spec={spec}
              song={song}
              selectedSecIdx={selBeatSec}
              beatHalf={beatHalf}
              followPlayback={followBeat}
              currentPlayingStep={curBeatStep}
              onSelectSec={(idx) => {
                setSelBeatSec(idx);
                setFollowBeat(false);
              }}
              onSelectHalf={setBeatHalf}
              onSetFollow={setFollowBeat}
              onToggleStep={handleToggleBeatStep}
              onRerollDrums={() => handleRerollLane('drums')}
              onClearSection={handleClearBeatSection}
            />
          )}

          {activeTab === 'sheet' && (
            <SongSheetPanel
              spec={spec}
              song={song}
              currentSectionIdx={curSectionIdx}
              onSeek={handleSeek}
              onAddSection={handleAddSection}
              onMoveSection={handleMoveSection}
              onDuplicateSection={handleDuplicateSection}
              onRemoveSection={handleRemoveSection}
              onResizeSection={handleResizeSection}
              onResetSections={handleResetSections}
              onToggleSectionLayer={handleToggleSectionLayer}
              onChangeSectionIntensity={handleChangeSectionIntensity}
              onChangeLyricConcept={(text) => handleUpdateSpec({ lyricConcept: text }, false, false)}
              onToast={showToast}
            />
          )}
          </div>
        </section>

        {/* Studio & Mastering Console + Library */}
        <div className="space-y-4 sm:space-y-5">
          <StudioRackPanel
            spec={spec}
            master={master}
            texLevel={texLevel}
            playbackRate={playbackRate}
            eq={eq}
            sleepMinutes={sleepMinutes}
            toolStatus={toolStatus}
            onUpdateSpec={handleUpdateSpec}
            onChangeGenre={handleChangeGenre}
            onChangeMaster={setMaster}
            onChangeTexLevel={setTexLevel}
            onChangePlaybackRate={setPlaybackRate}
            onChangeEq={setEq}
            onTapTempo={handleTapTempo}
            onFadeStop={handleFadeStop}
            onChangeSleep={handleSleepChange}
          />

          {/* Library & Export */}
          <LibraryExportPanel
            library={library}
            shareCodeInput={shareCodeInput}
            includeStems={includeStems}
            downloadMode={downloadMode}
            exporting={exporting}
            exportProgressPct={exportProgressPct}
            exportHint={exportHint}
            onChangeShareCodeInput={setShareCodeInput}
            onCopyShareCode={async () => {
              const code = encodeShareCode(serializeCurrent());
              setShareCodeInput(code);
              const ok = await writeClipboardText(code);
              if (ok) {
                showToast('Copied share code to clipboard');
              } else {
                showToast('Share code placed in box—copy manually.');
              }
            }}
            onLoadShareCode={(codeOverride) => {
              try {
                const decoded = decodeShareCode(codeOverride ?? shareCodeInput);
                loadSerialized(decoded);
                showToast(`Loaded "${decoded.spec.title}"`);
              } catch (e: unknown) {
                showToast(e instanceof Error ? e.message : 'Invalid share code');
              }
            }}
            onOpenLibraryItem={(entry) => {
              loadSerialized(entry.state);
              showToast(`Opened "${entry.title}"`);
            }}
            onDeleteLibraryItem={handleDeleteLibrary}
            onToggleIncludeStems={setIncludeStems}
            onChangeDownloadMode={setDownloadMode}
            onExportZip={handleExportZip}
            onExportSelected={handleExportMedia}
            onExportJson={() => {
              downloadBytes(
                `${slug(spec.title)}.tonewright.json`,
                new TextEncoder().encode(JSON.stringify(serializeCurrent(), null, 2)),
                'application/json'
              );
              showToast('Downloaded project JSON');
            }}
          />
        </div>

        <p className="hidden md:block text-center text-xs text-[var(--tw-muted)] pb-4">
          Shortcuts: <span className="font-mono-tab">Space</span> play/pause ·{' '}
          <span className="font-mono-tab">K</span> studio keys ·{' '}
          <span className="font-mono-tab">M</span> metronome ·{' '}
          <span className="font-mono-tab">Ctrl+Z</span> undo ·{' '}
          <span className="font-mono-tab">R</span> variation ·{' '}
          <span className="font-mono-tab">L</span> loop ·{' '}
          <span className="font-mono-tab">T</span> tap tempo
        </p>
      </main>

      {/* Mobile Fixed Bottom Thumb Dock: Easy one-handed navigation while keeping full desktop parity */}
      <nav
        aria-label="Quick section jump"
        data-testid="mobile-bottom-nav"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-[var(--tw-line)] bg-[var(--tw-panel)]/95 backdrop-blur-md grid grid-cols-5 gap-1 px-1.5 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,0.3)]"
      >
        {(
          [
            { id: 'compose', label: 'Compose', Icon: ComposeBatonIcon },
            { id: 'play', label: 'Player', Icon: Music2 },
            { id: 'keys', label: 'Keys', Icon: Piano },
            { id: 'mix', label: 'Rack', Icon: SlidersHorizontal },
            { id: 'library', label: 'Save', Icon: Library },
          ] as const
        ).map(({ id, label, Icon }) => {
          const active = mobileTab === id;
          return (
            <button
              key={id}
              type="button"
              data-testid={`mobile-nav-${id}`}
              aria-current={active ? 'page' : undefined}
              onClick={() => switchMobileTab(id)}
              className={`flex flex-col items-center justify-center gap-0.5 h-12 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[var(--tw-accent-soft)] text-[var(--tw-accent)]'
                  : 'text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-4 right-4 max-w-[calc(100vw-2rem)] z-50 px-4 py-2.5 rounded-xl bg-[var(--tw-fg)] text-[var(--tw-bg)] text-xs font-bold shadow-lg"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}
