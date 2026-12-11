import { Dices, Eraser } from 'lucide-react';
import type { CompositionSpec, DrumLaneId, GeneratedSong } from '../types/music';
import { DRUM_LABEL, DRUM_LANES, KIT_LANES, STYLES } from '../music/styles';

interface BeatLabPanelProps {
  spec: CompositionSpec;
  song: GeneratedSong;
  selectedSecIdx: number;
  beatHalf: number;
  followPlayback: boolean;
  currentPlayingStep: number | null;
  onSelectSec: (idx: number) => void;
  onSelectHalf: (half: number) => void;
  onSetFollow: (val: boolean) => void;
  onToggleStep: (lane: DrumLaneId, step: number) => void;
  onRerollDrums: () => void;
  onClearSection: () => void;
}

export function BeatLabPanel({
  spec,
  song,
  selectedSecIdx,
  beatHalf,
  followPlayback,
  currentPlayingStep,
  onSelectSec,
  onSelectHalf,
  onSetFollow,
  onToggleStep,
  onRerollDrums,
  onClearSection,
}: BeatLabPanelProps) {
  const sec = song.sections[selectedSecIdx] || song.sections[0];
  const kitName = spec.kit || STYLES[spec.genre].kit;
  const bolMap = KIT_LANES[kitName];
  const pat = sec.drums.twoBar && beatHalf === 1 ? sec.drums.alt : sec.drums.base;

  return (
    <div className="space-y-4" data-testid="beat-lab-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Section selector">
          {song.sections.map((s) => (
            <button
              key={s.idx}
              type="button"
              aria-pressed={s.idx === sec.idx}
              onClick={() => onSelectSec(s.idx)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                s.idx === sec.idx
                  ? 'bg-[var(--tw-accent-soft)] border-[var(--tw-accent)] text-[var(--tw-fg)]'
                  : 'bg-[var(--tw-panel2)] border-[var(--tw-line)] text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
              }`}
            >
              {s.name}
            </button>
          ))}
        </div>

        {sec.drums.twoBar && (
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--tw-panel2)] border border-[var(--tw-line)]">
            {[0, 1].map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => onSelectHalf(h)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  beatHalf === h
                    ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                    : 'text-[var(--tw-fg2)]'
                }`}
              >
                {bolMap ? `Bar ${h + 1} · Matras ${h === 0 ? '1–8' : '9–16'}` : `Bar ${h + 1} of 2`}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2 overflow-x-auto">
        <div className="min-w-[580px] space-y-1.5">
          {DRUM_LANES.map((lane) => {
            const label = bolMap ? bolMap[lane] : DRUM_LABEL[lane];
            const row = pat[lane] || [];
            return (
              <div key={lane} className="grid grid-cols-[78px_minmax(0,1fr)] gap-2 items-center">
                <span className="font-mono-tab text-xs text-[var(--tw-fg2)] truncate">{label}</span>
                <div className="grid grid-cols-16 gap-1">
                  {Array.from({ length: 16 }, (_, s) => {
                    const v = row[s] || 0;
                    const active = v > 0;
                    const ghost = v > 0 && v < 0.5;
                    const isNow = currentPlayingStep === s;

                    return (
                      <button
                        key={s}
                        type="button"
                        aria-pressed={active}
                        aria-label={`${label} step ${s + 1}`}
                        onClick={() => onToggleStep(lane, s)}
                        className={`h-9 rounded-md border transition-colors ${
                          s % 4 === 0 && s > 0 ? 'ml-0.5 border-l-2 border-l-[var(--tw-line2)]' : ''
                        } ${
                          active
                            ? ghost
                              ? 'bg-[var(--t-drums)]/55 border-[var(--t-drums)]'
                              : 'bg-[var(--t-drums)] border-[var(--t-drums)]'
                            : 'bg-[var(--tw-panel2)] border-[var(--tw-line)] hover:border-[var(--tw-fg2)]'
                        } ${isNow ? 'ring-2 ring-[var(--tw-accent)]' : ''}`}
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="button"
          onClick={onRerollDrums}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-fg2)] whitespace-nowrap"
        >
          <Dices className="w-3.5 h-3.5" />
          New drums
        </button>
        <button
          type="button"
          onClick={onClearSection}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg2)] hover:text-[var(--tw-fg)] whitespace-nowrap"
        >
          <Eraser className="w-3.5 h-3.5" />
          Clear section
        </button>
        <label className="inline-flex items-center gap-2 text-xs text-[var(--tw-fg2)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={followPlayback}
            onChange={(e) => onSetFollow(e.target.checked)}
            className="w-4 h-4 rounded"
          />
          Follow playback section
        </label>
      </div>
    </div>
  );
}
