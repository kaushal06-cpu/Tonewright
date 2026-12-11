import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ClipboardPaste, Copy, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { ClipboardPasteAssist } from './ClipboardPasteAssist';
import { DrumKitSymbol, InstrumentSymbol } from './InstrumentIcons';
import { generateSectionChordChart } from '../music/composer';
import { KIT_LABEL, PATCH_LABEL, STYLES, TRACK_LABEL } from '../music/styles';
import type {
  CompositionSpec,
  GeneratedSong,
  InstrumentLayerId,
  SectionBlockSpec,
  SectionType,
} from '../types/music';
import { readClipboardText, writeClipboardText } from '../utils/clipboard';

interface SongSheetPanelProps {
  spec: CompositionSpec;
  song: GeneratedSong;
  currentSectionIdx: number;
  onSeek: (step: number) => void;
  onAddSection: (type: SectionType) => void;
  onMoveSection: (idx: number, dir: -1 | 1) => void;
  onDuplicateSection: (idx: number) => void;
  onRemoveSection: (idx: number) => void;
  onResizeSection: (idx: number, bars: number) => void;
  onResetSections: () => void;
  onToggleSectionLayer: (secIdx: number, layer: InstrumentLayerId) => void;
  onChangeSectionIntensity: (secIdx: number, intensity: number) => void;
  onChangeLyricConcept: (text: string) => void;
  onToast: (msg: string) => void;
}

const SECTION_CHOICES: { type: SectionType; label: string }[] = [
  { type: 'intro', label: 'Intro' },
  { type: 'verse', label: 'Verse' },
  { type: 'chorus', label: 'Chorus' },
  { type: 'break', label: 'Break' },
  { type: 'bridge', label: 'Bridge' },
  { type: 'outro', label: 'Outro' },
];

const LAYER_KEYS: { id: InstrumentLayerId; short: string }[] = [
  { id: 'drums', short: 'Drums' },
  { id: 'bass', short: 'Bass' },
  { id: 'chords', short: 'Chords' },
  { id: 'pad', short: 'Pad' },
  { id: 'arp', short: 'Arp' },
  { id: 'lead', short: 'Lead' },
];

export function SongSheetPanel({
  spec,
  song,
  currentSectionIdx,
  onSeek,
  onAddSection,
  onMoveSection,
  onDuplicateSection,
  onRemoveSection,
  onResizeSection,
  onResetSections,
  onToggleSectionLayer,
  onChangeSectionIntensity,
  onChangeLyricConcept,
  onToast,
}: SongSheetPanelProps) {
  const [pasteAssistOpen, setPasteAssistOpen] = useState(false);
  const [pasteInternalFallback, setPasteInternalFallback] = useState<string | null>(null);
  const lyricRef = useRef<HTMLTextAreaElement | null>(null);

  const handleCopyChart = async () => {
    const chart = generateSectionChordChart(song);
    const copied = await writeClipboardText(chart);
    if (copied) {
      onToast('Copied chord chart & section sheet');
    } else {
      onToast('Saved chart to quick clipboard — export ZIP/JSON for full file.');
    }
  };

  const handlePasteLyric = async () => {
    lyricRef.current?.focus();
    const res = await readClipboardText();
    if (res.status === 'ok' && res.text !== null) {
      setPasteAssistOpen(false);
      onChangeLyricConcept(res.text);
      onToast('Pasted notes from clipboard');
      return;
    }
    if (res.status === 'empty' && !res.internalFallback) {
      onToast('Clipboard is empty.');
      return;
    }
    setPasteInternalFallback(res.internalFallback);
    setPasteAssistOpen(true);
  };

  return (
    <div className="space-y-6 pt-2" data-testid="song-sheet-panel">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="space-y-3">
          <h3 className="font-mono-tab text-[11px] uppercase tracking-wider text-[var(--tw-muted)]">
            Active Instrumentation
          </h3>
          <div className="divide-y divide-[var(--tw-line)] border-y border-[var(--tw-line)] text-sm">
            {(['lead', 'chords', 'bass', 'pad', 'arp'] as const).map((k) => {
              const p = spec.patches[k] || STYLES[spec.genre][k].patch[0];
              return (
                <div key={k} className="flex justify-between items-center py-2">
                  <span className="text-[var(--tw-muted)]">{TRACK_LABEL[k]}</span>
                  <span className="inline-flex items-center gap-2 font-medium text-[var(--tw-fg)]">
                    <InstrumentSymbol patch={p} className="w-4 h-4 text-[var(--tw-accent)] shrink-0" />
                    <span>{PATCH_LABEL[p] || p}</span>
                  </span>
                </div>
              );
            })}
            <div className="flex justify-between items-center py-2">
              <span className="text-[var(--tw-muted)]">Drums</span>
              <span className="inline-flex items-center gap-2 font-medium text-[var(--tw-fg)]">
                <DrumKitSymbol
                  kit={spec.drums ? spec.kit || STYLES[spec.genre].kit : ''}
                  className="w-4 h-4 text-[var(--tw-accent)] shrink-0"
                />
                <span>
                  {spec.drums
                    ? KIT_LABEL[spec.kit || STYLES[spec.genre].kit] || spec.kit || STYLES[spec.genre].kit
                    : 'Drumless'}
                </span>
              </span>
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-mono-tab text-[11px] uppercase tracking-wider text-[var(--tw-muted)]">
              Songwriting &amp; Lyric Pad
            </h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handlePasteLyric()}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[11px] font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-accent)] whitespace-nowrap"
              >
                <ClipboardPaste className="w-3 h-3" />
                Paste
              </button>
              <button
                type="button"
                onClick={() => void handleCopyChart()}
                className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[11px] font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-accent)] whitespace-nowrap"
              >
                <Copy className="w-3 h-3" />
                Copy Chord Chart
              </button>
            </div>
          </div>

          <textarea
            ref={lyricRef}
            aria-label="Songwriting and lyric notes"
            data-testid="lyric-sketchpad"
            rows={5}
            value={spec.lyricConcept || ''}
            onPaste={() => setPasteAssistOpen(false)}
            onChange={(e) => {
              setPasteAssistOpen(false);
              onChangeLyricConcept(e.target.value);
            }}
            placeholder="Write lyric lines, vocal hooks, cue notes, or dynamic reminders for each section..."
            className="w-full rounded-xl bg-[var(--tw-bg)] border border-[var(--tw-line2)] p-3 text-sm leading-relaxed text-[var(--tw-fg)] placeholder:text-[var(--tw-muted)] focus:border-[var(--tw-accent)] focus:outline-none resize-y"
          />

          <ClipboardPasteAssist
            open={pasteAssistOpen}
            internalFallback={pasteInternalFallback}
            onPasteText={(txt) => {
              onChangeLyricConcept(txt);
              onToast('Pasted notes from clipboard');
            }}
            onClose={() => setPasteAssistOpen(false)}
          />

          <p className="font-mono-tab text-[11px] text-[var(--tw-muted)]">
            Form: {song.sections.map((s) => `${s.name} (${s.bars}b)`).join(' → ')} · Total {song.bars} bars
          </p>
        </div>
      </div>

      {/* Interactive Arrangement Composer */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-mono-tab text-[11px] uppercase tracking-wider text-[var(--tw-muted)]">
            Arrangement Composer (Add, Reorder, Resize &amp; Toggle Layers)
          </h3>

          <div className="flex flex-wrap items-center gap-1.5">
            {SECTION_CHOICES.map((sc) => (
              <button
                key={sc.type}
                type="button"
                data-testid={`add-section-${sc.type}`}
                onClick={() => onAddSection(sc.type)}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-[11px] font-semibold text-[var(--tw-fg2)] hover:border-[var(--tw-accent)] hover:text-[var(--tw-fg)] whitespace-nowrap"
              >
                <Plus className="w-3 h-3 text-[var(--tw-accent)]" />
                {sc.label}
              </button>
            ))}

            {spec.customSections && spec.customSections.length > 0 && (
              <button
                type="button"
                onClick={onResetSections}
                className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-[var(--tw-line)] bg-[var(--tw-bg)] text-[11px] font-semibold text-[var(--tw-muted)] hover:text-[var(--tw-fg)] whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Form
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {song.sections.map((sec) => {
            const isHere = sec.idx === currentSectionIdx;
            const canRemove = song.sections.length > 1;
            return (
              <div
                key={`${sec.idx}-${sec.type}`}
                data-testid={`section-card-${sec.idx}`}
                className={`rounded-xl border p-3.5 space-y-3 transition-colors ${
                  isHere
                    ? 'border-[var(--tw-accent)] bg-[var(--tw-accent-soft)]'
                    : 'border-[var(--tw-line)] bg-[var(--tw-panel2)]'
                }`}
              >
                {/* Header & Move / Resize Actions */}
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSeek(sec.start * (song.stepsPerBar || 16))}
                    className="text-left min-w-0 hover:underline underline-offset-4"
                    title="Jump playhead to this section"
                  >
                    <span className="text-sm font-bold text-[var(--tw-fg)] block truncate">
                      {sec.name}
                    </span>
                    <span className="font-mono-tab text-[11px] text-[var(--tw-muted)]">
                      Bars {sec.start + 1}–{sec.start + sec.bars}
                    </span>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <select
                      aria-label={`${sec.name} length`}
                      value={sec.bars}
                      onChange={(e) => onResizeSection(sec.idx, Number(e.target.value))}
                      className="h-7 px-1.5 rounded-md bg-[var(--tw-bg)] border border-[var(--tw-line2)] font-mono-tab text-[11px] text-[var(--tw-fg)]"
                    >
                      {[2, 4, 8, 16].map((b) => (
                        <option key={b} value={b}>
                          {b}b
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      aria-label={`Move ${sec.name} earlier`}
                      disabled={sec.idx === 0}
                      onClick={() => onMoveSection(sec.idx, -1)}
                      className="w-7 h-7 rounded-md border border-[var(--tw-line)] bg-[var(--tw-bg)] grid place-items-center text-[var(--tw-fg2)] hover:text-[var(--tw-fg)] disabled:opacity-35"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${sec.name} later`}
                      disabled={sec.idx === song.sections.length - 1}
                      onClick={() => onMoveSection(sec.idx, 1)}
                      className="w-7 h-7 rounded-md border border-[var(--tw-line)] bg-[var(--tw-bg)] grid place-items-center text-[var(--tw-fg2)] hover:text-[var(--tw-fg)] disabled:opacity-35"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Duplicate ${sec.name}`}
                      onClick={() => onDuplicateSection(sec.idx)}
                      className="w-7 h-7 rounded-md border border-[var(--tw-line)] bg-[var(--tw-bg)] grid place-items-center text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${sec.name}`}
                      disabled={!canRemove}
                      onClick={() => onRemoveSection(sec.idx)}
                      className="w-7 h-7 rounded-md border border-[var(--tw-line)] bg-[var(--tw-bg)] grid place-items-center text-[var(--tw-fg2)] hover:text-[var(--tw-danger)] disabled:opacity-35"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Chords */}
                <p className="font-mono-tab text-[11px] text-[var(--tw-fg2)] truncate">
                  {sec.chords.slice(0, 4).map((c) => c.name).join(' · ')}
                </p>

                {/* Intensity Slider */}
                <label className="flex items-center gap-2 text-[11px]">
                  <span className="font-mono-tab text-[var(--tw-muted)] w-14 shrink-0">
                    Energy {Math.round(sec.inten * 100)}%
                  </span>
                  <input
                    type="range"
                    min={20}
                    max={100}
                    value={Math.round(sec.inten * 100)}
                    onChange={(e) => onChangeSectionIntensity(sec.idx, Number(e.target.value) / 100)}
                    className="w-full h-1.5"
                  />
                </label>

                {/* Per-Section Instrument Layer Toggles */}
                <div className="grid grid-cols-3 gap-1">
                  {LAYER_KEYS.map((lk) => {
                    const active = sec.layers[lk.id];
                    return (
                      <button
                        key={lk.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onToggleSectionLayer(sec.idx, lk.id)}
                        className={`px-2 py-1 rounded text-[10px] font-semibold border transition-colors ${
                          active
                            ? 'bg-[var(--tw-accent)] border-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                            : 'bg-[var(--tw-bg)] border-[var(--tw-line)] text-[var(--tw-muted)] hover:text-[var(--tw-fg)]'
                        }`}
                      >
                        {lk.short}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function cloneSectionBlocks(song: GeneratedSong, spec: CompositionSpec): SectionBlockSpec[] {
  if (spec.customSections && spec.customSections.length > 0) {
    return spec.customSections.map((s) => ({ ...s }));
  }
  return song.sections.map((s) => ({ type: s.type, bars: s.bars }));
}
