import { useRef, useState } from 'react';
import {
  Activity,
  AudioLines,
  ClipboardPaste,
  Copy,
  Download,
  FileCode,
  FolderOpen,
  Music,
  Trash2,
  Upload,
} from 'lucide-react';
import { ClipboardPasteAssist } from './ClipboardPasteAssist';
import { STYLES } from '../music/styles';
import type { DownloadMediaMode } from '../music/visualizerExport';
import type { LibraryEntry } from '../types/music';
import { readClipboardText } from '../utils/clipboard';

interface LibraryExportPanelProps {
  library: LibraryEntry[];
  shareCodeInput: string;
  includeStems: boolean;
  downloadMode: DownloadMediaMode;
  exporting: boolean;
  exportProgressPct: number;
  exportHint: string;
  onChangeShareCodeInput: (val: string) => void;
  onCopyShareCode: () => void;
  onLoadShareCode: (codeOverride?: string) => void;
  onOpenLibraryItem: (entry: LibraryEntry) => void;
  onDeleteLibraryItem: (id: string) => void;
  onToggleIncludeStems: (val: boolean) => void;
  onChangeDownloadMode: (mode: DownloadMediaMode) => void;
  onExportZip: () => void;
  onExportSelected: (mode?: DownloadMediaMode) => void;
  onExportJson: () => void;
}

export function LibraryExportPanel({
  library,
  shareCodeInput,
  includeStems,
  downloadMode,
  exporting,
  exportProgressPct,
  exportHint,
  onChangeShareCodeInput,
  onCopyShareCode,
  onLoadShareCode,
  onOpenLibraryItem,
  onDeleteLibraryItem,
  onToggleIncludeStems,
  onChangeDownloadMode,
  onExportZip,
  onExportSelected,
  onExportJson,
}: LibraryExportPanelProps) {
  const [pasteAssistOpen, setPasteAssistOpen] = useState(false);
  const [pasteInternalFallback, setPasteInternalFallback] = useState<string | null>(null);
  const shareRef = useRef<HTMLTextAreaElement | null>(null);

  const handlePasteShareCode = async (loadAfter = false) => {
    shareRef.current?.focus();
    const res = await readClipboardText();
    if (res.status === 'ok' && res.text !== null) {
      setPasteAssistOpen(false);
      onChangeShareCodeInput(res.text);
      if (loadAfter) {
        onLoadShareCode(res.text);
      }
      return;
    }
    setPasteInternalFallback(res.internalFallback);
    setPasteAssistOpen(true);
  };

  const primaryButtonLabel = exporting
    ? `Rendering${exportProgressPct > 0 ? ` ${exportProgressPct}%` : '...'}`
    : downloadMode === 'spectrum'
      ? 'Download With Spectrum (.webm)'
      : downloadMode === 'oscilloscope'
        ? 'Download With Oscilloscope (.webm)'
        : 'Download Only Audio (.wav)';

  return (
    <section
      id="library-section"
      aria-label="Library and Export"
      className="scroll-mt-16 md:scroll-mt-6 rounded-2xl border border-[var(--tw-line)] bg-[var(--tw-panel)] p-4 sm:p-5 md:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg font-bold text-[var(--tw-fg)]">Library &amp; Export</h2>
        <p className="text-xs text-[var(--tw-muted)]">
          Saved tracks persist locally in your browser. Share codes recreate any arrangement anywhere.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Saved Library */}
        <div className="space-y-3">
          <p className="font-mono-tab text-[11px] uppercase tracking-wider text-[var(--tw-muted)]">
            Saved Tracks ({library.length})
          </p>

          {library.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--tw-line2)] p-4 text-sm text-[var(--tw-muted)]">
              No saved tracks yet. Click <strong className="text-[var(--tw-fg)]">Save</strong> under the player to store your arrangement here.
            </div>
          ) : (
            <ul className="space-y-2" data-testid="saved-tracks-list">
              {library.map((entry) => {
                const sp = entry.state.spec;
                const genreLabel = STYLES[sp.genre]?.label || sp.genre;
                return (
                  <li
                    key={entry.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--tw-line)] bg-[var(--tw-panel2)] px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--tw-fg)] truncate">{entry.title}</p>
                      <p className="font-mono-tab text-[11px] text-[var(--tw-muted)] truncate">
                        {genreLabel} · {sp.bpm} BPM · {new Date(entry.savedAt).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenLibraryItem(entry)}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-fg2)] whitespace-nowrap"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        Open
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${entry.title}`}
                        onClick={() => onDeleteLibraryItem(entry.id)}
                        className="w-8 h-8 rounded-lg border border-[var(--tw-line2)] text-[var(--tw-muted)] hover:text-[var(--tw-danger)] hover:border-[var(--tw-danger)] grid place-items-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Share Code & Studio Export */}
        <div className="space-y-4">
          <div className="space-y-2">
            <p className="font-mono-tab text-[11px] uppercase tracking-wider text-[var(--tw-muted)]">
              Share Code
            </p>
            <textarea
              ref={shareRef}
              aria-label="Share code"
              value={shareCodeInput}
              onPaste={() => setPasteAssistOpen(false)}
              onChange={(e) => {
                setPasteAssistOpen(false);
                onChangeShareCodeInput(e.target.value);
              }}
              placeholder="Paste a Tonewright TW2:... share code here, or copy the code for the active track."
              rows={3}
              spellCheck={false}
              className="w-full rounded-xl bg-[var(--tw-bg)] border border-[var(--tw-line2)] p-3 font-mono-tab text-xs text-[var(--tw-fg2)] resize-y"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onCopyShareCode}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-fg2)] whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy code
              </button>
              <button
                type="button"
                onClick={() => void handlePasteShareCode(false)}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-fg2)] whitespace-nowrap"
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                Paste
              </button>
              <button
                type="button"
                onClick={() => {
                  if (shareCodeInput.trim()) {
                    onLoadShareCode();
                  } else {
                    void handlePasteShareCode(true);
                  }
                }}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-fg2)] whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Load pasted code
              </button>
            </div>
            <ClipboardPasteAssist
              open={pasteAssistOpen}
              label="Paste TW2:... share code here"
              internalFallback={pasteInternalFallback}
              onPasteText={(txt) => {
                onChangeShareCodeInput(txt);
                if (txt.trim().startsWith('TW')) {
                  onLoadShareCode(txt);
                }
              }}
              onClose={() => setPasteAssistOpen(false)}
            />
          </div>

          <div className="pt-2 border-t border-[var(--tw-line)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-mono-tab text-[11px] uppercase tracking-wider text-[var(--tw-muted)]">
                Studio Export
              </p>
              <div
                role="radiogroup"
                aria-label="Download format"
                data-testid="download-mode-selector"
                className="inline-flex items-center gap-1 p-1 rounded-lg bg-[var(--tw-bg)] border border-[var(--tw-line)]"
              >
                {(
                  [
                    { id: 'audio', label: 'Only Audio', icon: Music },
                    { id: 'spectrum', label: 'With Spectrum', icon: AudioLines },
                    { id: 'oscilloscope', label: 'With Oscilloscope', icon: Activity },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = downloadMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={exporting}
                      onClick={() => onChangeDownloadMode(opt.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                          : 'text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-[var(--tw-fg2)] cursor-pointer">
              <input
                type="checkbox"
                checked={includeStems}
                onChange={(e) => onToggleIncludeStems(e.target.checked)}
                className="w-4 h-4 rounded"
              />
              Include individual stereo WAV stem per instrument in ZIP
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="export-primary-btn"
                disabled={exporting}
                onClick={() => onExportSelected(downloadMode)}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[var(--tw-accent)] text-[var(--tw-accent-ink)] text-xs font-bold hover:brightness-105 disabled:opacity-50 whitespace-nowrap"
              >
                {downloadMode === 'spectrum' ? (
                  <AudioLines className="w-3.5 h-3.5" />
                ) : downloadMode === 'oscilloscope' ? (
                  <Activity className="w-3.5 h-3.5" />
                ) : (
                  <Music className="w-3.5 h-3.5" />
                )}
                {primaryButtonLabel}
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={onExportZip}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-fg2)] disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Audio + MIDI (.zip)
              </button>
              <button
                type="button"
                onClick={onExportJson}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-fg2)] whitespace-nowrap"
              >
                <FileCode className="w-3.5 h-3.5" />
                Project (.json)
              </button>
            </div>
            <p className="text-xs text-[var(--tw-muted)]">{exportHint}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
