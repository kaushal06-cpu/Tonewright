import { useState } from 'react';
import { Dices, Eraser } from 'lucide-react';
import { DrumKitSymbol } from './InstrumentIcons';
import type { CompositionSpec, DrumLaneId, GeneratedSong } from '../types/music';
import { DRUM_LABEL, DRUM_LANES, KIT_LABEL, KIT_LANES, STYLES } from '../music/styles';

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
  const [mobilePage, setMobilePage] = useState<0 | 1>(0);
  const sec = song.sections[selectedSecIdx] || song.sections[0];
  const kitName = spec.kit || STYLES[spec.genre].kit;
  const bolMap = KIT_LANES[kitName];
  const pat = sec.drums.twoBar && beatHalf === 1 ? sec.drums.alt : sec.drums.base;
  const spb = song.stepsPerBar || 16;
  const halfLen = Math.ceil(spb / 2);

  return (
    <div className="space-y-4" data-testid="beat-lab-panel">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Section selector">
          <span className="inline-flex items-center gap-1.5 pr-1 text-xs font-semibold text-[var(--tw-fg)]">
            <DrumKitSymbol kit={kitName} className="w-4 h-4 text-[var(--tw-accent)]" />
            <span className="hidden sm:inline">{KIT_LABEL[kitName] || kitName}</span>
          </span>
          {song.sections.map((s) => (
            <button
              key={s.idx}
              type="button"
              aria-pressed={s.idx === sec.idx}
              onClick={() => onSelectSec(s.idx)}
              className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                s.idx === sec.idx
                  ? 'bg-[var(--tw-accent-soft)] border-[var(--tw-accent)] text-[var(--tw-fg)]'
                  : 'bg-[var(--tw-panel2)] border-[var(--tw-line)] text-[var(--tw-fg2)] hover:text-[var(--tw-fg)]'
              }`}
            >
              {s.name}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Mobile half-bar step pager so 16 steps never force left-right scrolling on phones */}
          <div className="flex sm:hidden items-center gap-1 p-0.5 rounded-lg bg-[var(--tw-panel2)] border border-[var(--tw-line)]">
            <button
              type="button"
              onClick={() => setMobilePage(0)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-mono-tab font-semibold transition-colors whitespace-nowrap ${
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
              className={`px-2.5 py-1 rounded-md text-[11px] font-mono-tab font-semibold transition-colors whitespace-nowrap ${
                mobilePage === 1
                  ? 'bg-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                  : 'text-[var(--tw-fg2)]'
              }`}
            >
              Steps {halfLen + 1}–{spb}
            </button>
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
      </div>

      {/* Zero-scroll phone half-bar view + full desktop bar view */}
      <div className="space-y-2">
        {DRUM_LANES.map((lane) => {
          const label = bolMap ? bolMap[lane] : DRUM_LABEL[lane];
          const row = pat[lane] || [];
          return (
            <div key={lane} className="grid grid-cols-[68px_minmax(0,1fr)] sm:grid-cols-[84px_minmax(0,1fr)] gap-2 items-center">
              <span className="font-mono-tab text-[11px] sm:text-xs text-[var(--tw-fg2)] truncate">{label}</span>

              {/* Mobile: half-bar zero-scroll pads */}
              <div
                className="grid sm:hidden gap-1.5"
                style={{ gridTemplateColumns: `repeat(${mobilePage === 0 ? halfLen : spb - halfLen}, minmax(0, 1fr))` }}
              >
                {Array.from(
                  { length: mobilePage === 0 ? halfLen : spb - halfLen },
                  (_, idx) => (mobilePage === 0 ? idx : halfLen + idx)
                ).map((s) => {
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
                      className={`h-10 rounded-md border transition-colors ${
                        active
                          ? ghost
                            ? 'bg-[var(--t-drums)]/55 border-[var(--t-drums)]'
                            : 'bg-[var(--t-drums)] border-[var(--t-drums)]'
                          : 'bg-[var(--tw-panel2)] border-[var(--tw-line)]'
                      } ${isNow ? 'ring-2 ring-[var(--tw-accent)]' : ''}`}
                    />
                  );
                })}
              </div>

              {/* Desktop / Tablet: Full bar steps */}
              <div
                className="hidden sm:grid gap-1"
                style={{ gridTemplateColumns: `repeat(${spb}, minmax(0, 1fr))` }}
              >
                {Array.from({ length: spb }, (_, s) => {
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
