import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Copy, Sparkles, Trash2 } from 'lucide-react';
import { computeTrackKeyboardDefaults, scaleNotesInRange } from '../music/composer';
import { clamp, midiToName, mod12 } from '../music/theory';
import type { CompositionSpec, GeneratedSong, ManualNoteEdit } from '../types/music';

interface PianoRollPanelProps {
  spec: CompositionSpec;
  song: GeneratedSong;
  manualNotes: ManualNoteEdit[];
  activeTrack: ManualNoteEdit['track'];
  currentPlayingStep: number | null;
  onChangeActiveTrack: (track: ManualNoteEdit['track']) => void;
  onToggleManualNote: (
    track: ManualNoteEdit['track'],
    step: number,
    midi: number,
    durSteps?: number,
    vel?: number
  ) => void;
  onClearManualNotes: (track?: ManualNoteEdit['track']) => void;
  onTransposeTrack: (track: ManualNoteEdit['track'], semitones: number) => void;
  onCopyBarToNext: (track: ManualNoteEdit['track'], barIdx: number) => void;
  onAutoFillBarMotif: (track: ManualNoteEdit['track'], barIdx: number) => void;
}

const EDITABLE_TRACKS: { id: ManualNoteEdit['track']; label: string }[] = [
  { id: 'lead', label: 'Lead' },
  { id: 'chords', label: 'Chords' },
  { id: 'arp', label: 'Arp' },
  { id: 'bass', label: 'Bass' },
];

const NOTE_LENGTHS: { label: string; steps: number }[] = [
  { label: '1/16', steps: 1 },
  { label: '1/8', steps: 2 },
  { label: '1/4', steps: 4 },
  { label: '1/2', steps: 8 },
];

export function PianoRollPanel({
  spec,
  song,
  manualNotes,
  activeTrack,
  currentPlayingStep,
  onChangeActiveTrack,
  onToggleManualNote,
  onClearManualNotes,
  onTransposeTrack,
  onCopyBarToNext,
  onAutoFillBarMotif,
}: PianoRollPanelProps) {
  const spb = song.stepsPerBar || 16;
  const halfLen = Math.ceil(spb / 2);

  const findFirstActiveBar = (track: ManualNoteEdit['track']) => {
    const firstEv = song.tracks[track][0];
    if (!firstEv) return 0;
    return Math.min(Math.max(0, Math.floor(firstEv.t / spb)), Math.max(0, song.bars - 1));
  };

  const initialDefaults = computeTrackKeyboardDefaults(spec, song, activeTrack);
  const [barOffset, setBarOffset] = useState(() => findFirstActiveBar(activeTrack));
  const [noteLengthSteps, setNoteLengthSteps] = useState<number>(initialDefaults.quantizeSteps);
  const [viewOctave, setViewOctave] = useState<number>(initialDefaults.pianoRollOctave);
  const [accentVel, setAccentVel] = useState(false);
  const [mobilePage, setMobilePage] = useState<0 | 1>(0);

  const lastSyncRef = useRef<string>(`${song.seed}|${activeTrack}`);
  useEffect(() => {
    const key = `${song.seed}|${activeTrack}`;
    if (lastSyncRef.current === key) return;
    lastSyncRef.current = key;
    const next = computeTrackKeyboardDefaults(spec, song, activeTrack);
    setViewOctave(next.pianoRollOctave);
    setNoteLengthSteps(next.quantizeSteps);
    setBarOffset(findFirstActiveBar(activeTrack));
  }, [song, spec, activeTrack]);

  const handleSelectTrack = (track: ManualNoteEdit['track']) => {
    onChangeActiveTrack(track);
    const start = barOffset * spb;
    const hasHere = song.tracks[track].some((e) => e.t >= start && e.t < start + spb);
    if (!hasHere) {
      setBarOffset(findFirstActiveBar(track));
    }
  };

  const maxBars = Math.max(1, song.bars);
  const safeBar = Math.min(barOffset, maxBars - 1);
  const stepStart = safeBar * spb;
  const barChord = song.chordAt(stepStart);
  const chordPcs = new Set(barChord.pcs);

  const playheadInBar =
    currentPlayingStep !== null &&
    currentPlayingStep >= stepStart &&
    currentPlayingStep < stepStart + spb
      ? currentPlayingStep - stepStart
      : null;

  const lo = clamp((viewOctave + 1) * 12 - 4, 24, 84);
  const hi = clamp(lo + 22, 46, 108);
  const scalePitches = scaleNotesInRange(spec.keyPc, spec.scale, lo, hi).slice(-12).reverse();

  const barEvents = song.tracks[activeTrack].filter(
    (e) => e.t >= stepStart && e.t < stepStart + spb
  );

  const manualCount = manualNotes.filter((m) => m.track === activeTrack).length;

  return (
    <div className="space-y-4" data-testid="piano-roll-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--tw-panel2)] border border-[var(--tw-line)]">
          {EDITABLE_TRACKS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => handleSelectTrack(t.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                activeTrack === t.id
                  ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                  : 'text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div
            className="flex items-center gap-0.5 p-0.5 rounded-md bg-[var(--tw-panel2)] border border-[var(--tw-line)]"
            role="group"
            aria-label="Octave range"
          >
            <span className="font-mono-tab text-[10px] uppercase tracking-wider text-[var(--tw-muted)] px-1.5">
              Oct
            </span>
            {[1, 2, 3, 4, 5, 6].map((oct) => (
              <button
                key={oct}
                type="button"
                onClick={() => setViewOctave(oct)}
                className={`w-6 h-6 text-[11px] font-mono-tab font-semibold rounded transition-colors ${
                  viewOctave === oct
                    ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                    : 'text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
                }`}
              >
                {oct}
              </button>
            ))}
          </div>

          <div
            className="flex items-center gap-1 p-0.5 rounded-md bg-[var(--tw-panel2)] border border-[var(--tw-line)]"
            role="group"
            aria-label="Note length"
          >
            <span className="font-mono-tab text-[10px] uppercase tracking-wider text-[var(--tw-muted)] px-1.5">
              Len
            </span>
            {NOTE_LENGTHS.map((nl) => (
              <button
                key={nl.steps}
                type="button"
                onClick={() => setNoteLengthSteps(nl.steps)}
                className={`px-2 py-1 text-[11px] font-mono-tab font-semibold rounded transition-colors ${
                  noteLengthSteps === nl.steps
                    ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                    : 'text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
                }`}
              >
                {nl.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-pressed={accentVel}
            onClick={() => setAccentVel((a) => !a)}
            className={`h-8 px-2.5 rounded-md border text-xs font-semibold transition-colors whitespace-nowrap ${
              accentVel
                ? 'bg-[var(--tw-accent-soft)] border-[var(--tw-accent)] text-[var(--tw-accent)]'
                : 'border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
            }`}
          >
            {accentVel ? 'Velocity: Accent' : 'Velocity: Normal'}
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous bar"
              disabled={safeBar <= 0}
              onClick={() => setBarOffset((b) => Math.max(0, b - 1))}
              className="w-8 h-8 rounded-md border border-[var(--tw-line2)] bg-[var(--tw-panel2)] grid place-items-center text-[var(--tw-fg2)] hover:text-[var(--tw-fg)] disabled:opacity-40"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <select
              aria-label="Piano roll bar"
              value={safeBar}
              onChange={(e) => setBarOffset(Number(e.target.value))}
              className="h-8 px-2 rounded-md bg-[var(--tw-bg)] border border-[var(--tw-line2)] text-xs font-mono-tab text-[var(--tw-fg)]"
            >
              {Array.from({ length: maxBars }, (_, i) => (
                <option key={i} value={i}>
                  Bar {i + 1} · {song.chordAt(i * spb).name}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="Next bar"
              disabled={safeBar >= maxBars - 1}
              onClick={() => setBarOffset((b) => Math.min(maxBars - 1, b + 1))}
              className="w-8 h-8 rounded-md border border-[var(--tw-line2)] bg-[var(--tw-panel2)] grid place-items-center text-[var(--tw-fg2)] hover:text-[var(--tw-fg)] disabled:opacity-40"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Section Jump + Composer Tools Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
        <div className="flex flex-wrap items-center gap-1">
          <span className="font-mono-tab text-[10px] uppercase tracking-wider text-[var(--tw-muted)] mr-1">
            Jump
          </span>
          {song.sections.map((sec) => {
            const active = safeBar >= sec.start && safeBar < sec.start + sec.bars;
            return (
              <button
                key={sec.idx}
                type="button"
                onClick={() => setBarOffset(sec.start)}
                className={`px-2 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[var(--tw-accent)] bg-[var(--tw-accent-soft)] text-[var(--tw-accent)] font-semibold'
                    : 'border-[var(--tw-line)] bg-[var(--tw-panel2)] text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
                }`}
              >
                {sec.name}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onAutoFillBarMotif(activeTrack, safeBar)}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[11px] font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-accent)] whitespace-nowrap"
          >
            <Sparkles className="w-3 h-3 text-[var(--tw-accent)]" />
            Auto Motif
          </button>

          {safeBar < maxBars - 1 && (
            <button
              type="button"
              onClick={() => onCopyBarToNext(activeTrack, safeBar)}
              className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[11px] font-semibold text-[var(--tw-fg2)] hover:text-[var(--tw-fg)] whitespace-nowrap"
            >
              <Copy className="w-3 h-3" />
              Copy to Bar {safeBar + 2}
            </button>
          )}

          {manualCount > 0 && (
            <>
              <button
                type="button"
                onClick={() => onTransposeTrack(activeTrack, -1)}
                className="h-7 px-2 rounded-md border border-[var(--tw-line2)] bg-[var(--tw-panel2)] font-mono-tab text-[11px] text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]"
                title="Transpose custom notes down 1 semitone"
              >
                -1 st
              </button>
              <button
                type="button"
                onClick={() => onTransposeTrack(activeTrack, 1)}
                className="h-7 px-2 rounded-md border border-[var(--tw-line2)] bg-[var(--tw-panel2)] font-mono-tab text-[11px] text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]"
                title="Transpose custom notes up 1 semitone"
              >
                +1 st
              </button>
              <button
                type="button"
                onClick={() => onTransposeTrack(activeTrack, 12)}
                className="h-7 px-2 rounded-md border border-[var(--tw-line2)] bg-[var(--tw-panel2)] font-mono-tab text-[11px] text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]"
                title="Shift custom notes up 1 octave"
              >
                +Oct
              </button>
              <button
                type="button"
                onClick={() => onClearManualNotes(activeTrack)}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[11px] font-semibold text-[var(--tw-fg2)] hover:text-[var(--tw-danger)] whitespace-nowrap"
              >
                <Trash2 className="w-3 h-3" />
                Clear {manualCount} custom
              </button>
            </>
          )}
        </div>
      </div>

      {/* Mobile half-bar pager eliminating phone horizontal scroll */}
      <div className="flex sm:hidden items-center justify-between gap-2">
        <span className="font-mono-tab text-[11px] uppercase text-[var(--tw-accent)] font-semibold">
          {barChord.name} · Bar {safeBar + 1}
        </span>
        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[var(--tw-panel2)] border border-[var(--tw-line)]">
          <button
            type="button"
            onClick={() => setMobilePage(0)}
            className={`px-2.5 py-1 rounded text-[11px] font-mono-tab font-semibold ${
              mobilePage === 0
                ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                : 'text-[var(--tw-fg2)]'
            }`}
          >
            Steps 1–{halfLen}
          </button>
          <button
            type="button"
            onClick={() => setMobilePage(1)}
            className={`px-2.5 py-1 rounded text-[11px] font-mono-tab font-semibold ${
              mobilePage === 1
                ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                : 'text-[var(--tw-fg2)]'
            }`}
          >
            Steps {halfLen + 1}–{spb}
          </button>
        </div>
      </div>

      {/* Zero-scroll phone half-bar Piano Roll */}
      <div className="space-y-1 sm:hidden">
        {scalePitches.map((midi) => {
          const pc = mod12(midi);
          const isRoot = pc === barChord.rootPc;
          const isChordTone = chordPcs.has(pc);
          const colSteps = Array.from(
            { length: mobilePage === 0 ? halfLen : spb - halfLen },
            (_, idx) => (mobilePage === 0 ? idx : halfLen + idx)
          );
          return (
            <div key={midi} className="grid grid-cols-[54px_minmax(0,1fr)] gap-1.5 items-center">
              <span
                className={`font-mono-tab text-[11px] text-right pr-1 truncate ${
                  isRoot
                    ? 'text-[var(--tw-accent)] font-bold'
                    : isChordTone
                      ? 'text-[var(--tw-fg)] font-semibold'
                      : 'text-[var(--tw-muted)]'
                }`}
              >
                {midiToName(midi)}
              </span>
              <div
                className="grid gap-1"
                style={{ gridTemplateColumns: `repeat(${colSteps.length}, minmax(0, 1fr))` }}
              >
                {colSteps.map((s) => {
                  const absStep = stepStart + s;
                  const isPlayCol = playheadInBar === s;
                  const manualNote = manualNotes.find(
                    (m) => m.track === activeTrack && Math.round(m.t) === absStep && m.n === midi
                  );
                  const manualTail =
                    !manualNote &&
                    manualNotes.some(
                      (m) =>
                        m.track === activeTrack &&
                        m.n === midi &&
                        absStep > Math.round(m.t) &&
                        absStep < Math.round(m.t) + Math.round(m.d)
                    );
                  const isAuto =
                    !manualNote &&
                    !manualTail &&
                    barEvents.some((e) => Math.floor(e.t) === absStep && e.n === midi);
                  const isAutoTail =
                    !manualNote &&
                    !manualTail &&
                    !isAuto &&
                    barEvents.some(
                      (e) =>
                        e.n === midi &&
                        absStep > Math.floor(e.t) &&
                        absStep < Math.floor(e.t + Math.max(1, e.d))
                    );

                  return (
                    <button
                      key={s}
                      type="button"
                      aria-label={`${midiToName(midi)} step ${s + 1}`}
                      aria-pressed={Boolean(manualNote || isAuto)}
                      onClick={() =>
                        onToggleManualNote(
                          activeTrack,
                          absStep,
                          midi,
                          noteLengthSteps,
                          accentVel ? 0.96 : 0.8
                        )
                      }
                      className={`h-8 rounded border transition-colors ${
                        isPlayCol ? 'ring-1 ring-[var(--tw-accent)]' : ''
                      } ${
                        manualNote
                          ? 'bg-[var(--tw-accent)] border-[var(--tw-accent)]'
                          : manualTail
                            ? 'bg-[var(--tw-accent)]/45 border-[var(--tw-accent)]/60'
                            : isAuto
                              ? 'bg-[var(--t-lead)]/70 border-[var(--t-lead)]'
                              : isAutoTail
                                ? 'bg-[var(--t-lead)]/25 border-[var(--t-lead)]/40'
                                : isChordTone
                                  ? 'bg-[var(--tw-panel)] border-[var(--tw-line2)]/70'
                                  : 'bg-[var(--tw-panel2)] border-[var(--tw-line)]'
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop / Tablet Full-Bar Piano Roll */}
      <div className="hidden sm:block overflow-x-auto">
        <div className="min-w-[600px] space-y-1">
          {/* Step beat header with live playhead marker */}
          <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-2 items-center pb-0.5">
            <span className="font-mono-tab text-[10px] uppercase text-[var(--tw-accent)] text-right pr-1 truncate">
              {barChord.name}
            </span>
            <div
              className="grid gap-1"
              style={{ gridTemplateColumns: `repeat(${spb}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: spb }, (_, s) => {
                const isNow = playheadInBar === s;
                const beatDiv = spec.timeSignature === '6/8' ? 6 : 4;
                return (
                  <span
                    key={s}
                    className={`font-mono-tab text-[10px] text-center rounded ${
                      isNow
                        ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)] font-bold'
                        : s % beatDiv === 0
                          ? 'font-bold text-[var(--tw-fg2)]'
                          : 'text-[var(--tw-muted)]/70'
                    }`}
                  >
                    {s % beatDiv === 0 ? `${Math.floor(s / beatDiv) + 1}` : '·'}
                  </span>
                );
              })}
            </div>
          </div>

          {scalePitches.map((midi) => {
            const pc = mod12(midi);
            const isRoot = pc === barChord.rootPc;
            const isChordTone = chordPcs.has(pc);
            return (
              <div key={midi} className="grid grid-cols-[72px_minmax(0,1fr)] gap-2 items-center">
                <span
                  className={`font-mono-tab text-[11px] text-right pr-1 flex items-center justify-end gap-1 ${
                    isRoot
                      ? 'text-[var(--tw-accent)] font-bold'
                      : isChordTone
                        ? 'text-[var(--tw-fg)] font-semibold'
                        : 'text-[var(--tw-muted)]'
                  }`}
                >
                  {isChordTone && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isRoot ? 'bg-[var(--tw-accent)]' : 'bg-[var(--tw-fg2)]/70'
                      }`}
                    />
                  )}
                  {midiToName(midi)}
                </span>
                <div
                  className="grid gap-1"
                  style={{ gridTemplateColumns: `repeat(${spb}, minmax(0, 1fr))` }}
                >
                  {Array.from({ length: spb }, (_, s) => {
                    const absStep = stepStart + s;
                    const isPlayCol = playheadInBar === s;
                    const manualNote = manualNotes.find(
                      (m) => m.track === activeTrack && Math.round(m.t) === absStep && m.n === midi
                    );
                    const manualTail =
                      !manualNote &&
                      manualNotes.some(
                        (m) =>
                          m.track === activeTrack &&
                          m.n === midi &&
                          absStep > Math.round(m.t) &&
                          absStep < Math.round(m.t) + Math.round(m.d)
                      );
                    const isAuto =
                      !manualNote &&
                      !manualTail &&
                      barEvents.some((e) => Math.floor(e.t) === absStep && e.n === midi);
                    const isAutoTail =
                      !manualNote &&
                      !manualTail &&
                      !isAuto &&
                      barEvents.some(
                        (e) =>
                          e.n === midi &&
                          absStep > Math.floor(e.t) &&
                          absStep < Math.floor(e.t + Math.max(1, e.d))
                      );

                    return (
                      <button
                        key={s}
                        type="button"
                        aria-label={`${midiToName(midi)} step ${s + 1}`}
                        aria-pressed={Boolean(manualNote || isAuto)}
                        onClick={() =>
                          onToggleManualNote(
                            activeTrack,
                            absStep,
                            midi,
                            noteLengthSteps,
                            accentVel ? 0.96 : 0.8
                          )
                        }
                        className={`h-6 rounded border transition-colors ${
                          s % 4 === 0 ? 'border-l-2 border-l-[var(--tw-line2)]' : ''
                        } ${
                          isPlayCol ? 'ring-1 ring-[var(--tw-accent)]' : ''
                        } ${
                          manualNote
                            ? 'bg-[var(--tw-accent)] border-[var(--tw-accent)]'
                            : manualTail
                              ? 'bg-[var(--tw-accent)]/45 border-[var(--tw-accent)]/60'
                              : isAuto
                                ? 'bg-[var(--t-lead)]/70 border-[var(--t-lead)]'
                                : isAutoTail
                                  ? 'bg-[var(--t-lead)]/25 border-[var(--t-lead)]/40'
                                  : isChordTone
                                    ? 'bg-[var(--tw-panel)] border-[var(--tw-line2)]/70 hover:border-[var(--tw-fg2)]'
                                    : 'bg-[var(--tw-panel2)] border-[var(--tw-line)] hover:border-[var(--tw-fg2)]'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <p className="text-xs text-[var(--tw-muted)]">
        Chord tones for <strong className="text-[var(--tw-fg2)]">{barChord.name}</strong> are highlighted along the pitch ruler. Click any cell to place notes or record live via Studio Keyboard.
      </p>
    </div>
  );
}

