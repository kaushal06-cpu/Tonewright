import { RotateCcw, Timer, Volume2 } from 'lucide-react';
import { DrumKitSymbol } from './InstrumentIcons';
import type { ChordQuality, CompositionSpec, GenreId, ScaleId, TextureId } from '../types/music';
import {
  INDIAN_KITS_LIST,
  KIT_LABEL,
  STYLE_ORDER,
  STYLES,
  TEXTURE_LABEL,
  TEXTURES,
  WESTERN_KITS,
  WORLD_KITS,
} from '../music/styles';
import { NOTE_NAMES, SCALE_LABEL, SCALES } from '../music/theory';

export interface EqState {
  bass: number;
  mid: number;
  treble: number;
  preset: string;
}

const EQ_PRESETS: Record<string, { label: string; bass: number; mid: number; treble: number }> = {
  warm: { label: 'Studio Warm', bass: 2, mid: -1, treble: 2 },
  flat: { label: 'Flat Reference', bass: 0, mid: 0, treble: 0 },
  punch: { label: 'Club Punch', bass: 4, mid: -2, treble: 3 },
  air: { label: 'Silky Air', bass: 1, mid: 1, treble: 4 },
  midnight: { label: 'Midnight Chill', bass: 3, mid: -2, treble: -1 },
};

interface StudioRackPanelProps {
  spec: CompositionSpec;
  master: number;
  texLevel: number;
  playbackRate: number;
  eq: EqState;
  sleepMinutes: number;
  toolStatus: string;
  onUpdateSpec: (patch: Partial<CompositionSpec>, regenerateAudio?: boolean) => void;
  onChangeGenre: (genre: GenreId) => void;
  onChangeMaster: (v: number) => void;
  onChangeTexLevel: (v: number) => void;
  onChangePlaybackRate: (v: number) => void;
  onChangeEq: (eq: EqState) => void;
  onTapTempo: () => void;
  onFadeStop: () => void;
  onChangeSleep: (mins: number) => void;
}

export function StudioRackPanel({
  spec,
  master,
  texLevel,
  playbackRate,
  eq,
  sleepMinutes,
  toolStatus,
  onUpdateSpec,
  onChangeGenre,
  onChangeMaster,
  onChangeTexLevel,
  onChangePlaybackRate,
  onChangeEq,
  onTapTempo,
  onFadeStop,
  onChangeSleep,
}: StudioRackPanelProps) {
  return (
    <section
      id="studio-section"
      aria-label="Studio and Mastering Console"
      className="scroll-mt-16 md:scroll-mt-6 rounded-2xl border border-[var(--tw-line)] bg-[var(--tw-panel)] p-4 sm:p-5 md:p-6 space-y-5 md:space-y-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg font-bold text-[var(--tw-fg)]">Studio &amp; Mastering</h2>
        <p className="text-xs text-[var(--tw-muted)]">
          Tempo, spatial FX, and EQ shape the mix in real time without stopping playback.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-0 lg:divide-x lg:divide-[var(--tw-line)]">
        {/* Column 1: Song Architecture */}
        <div className="space-y-4 lg:pr-6">
          <p className="font-mono-tab text-[11px] uppercase tracking-wider text-[var(--tw-muted)]">
            Song Architecture
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="font-mono-tab text-[11px] uppercase text-[var(--tw-muted)]">Genre</span>
              <select
                aria-label="Genre"
                value={spec.genre}
                onChange={(e) => onChangeGenre(e.target.value as GenreId)}
                className="w-full h-9 px-2.5 text-sm rounded-lg bg-[var(--tw-bg)] border border-[var(--tw-line2)] text-[var(--tw-fg)]"
              >
                {STYLE_ORDER.map((g) => (
                  <option key={g} value={g}>
                    {STYLES[g].label}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 block">
              <span className="font-mono-tab text-[11px] uppercase text-[var(--tw-muted)]">Harmony</span>
              <select
                aria-label="Chord richness"
                value={spec.chordQuality}
                onChange={(e) => onUpdateSpec({ chordQuality: e.target.value as ChordQuality }, true)}
                className="w-full h-9 px-2.5 text-sm rounded-lg bg-[var(--tw-bg)] border border-[var(--tw-line2)] text-[var(--tw-fg)]"
              >
                <option value="triad">Clean Triads</option>
                <option value="seventh">Jazz 7ths</option>
                <option value="ninth">Lush 9ths &amp; Extensions</option>
              </select>
            </label>

            <label className="space-y-1 block">
              <span className="font-mono-tab text-[11px] uppercase text-[var(--tw-muted)]">Key</span>
              <select
                aria-label="Key"
                value={spec.keyPc}
                onChange={(e) => onUpdateSpec({ keyPc: Number(e.target.value) }, true)}
                className="w-full h-9 px-2.5 text-sm rounded-lg bg-[var(--tw-bg)] border border-[var(--tw-line2)] text-[var(--tw-fg)]"
              >
                {NOTE_NAMES.map((n, i) => (
                  <option key={n} value={i}>
                    {n}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 block">
              <span className="font-mono-tab text-[11px] uppercase text-[var(--tw-muted)]">Scale / Raga</span>
              <select
                aria-label="Scale"
                value={spec.scale}
                onChange={(e) => onUpdateSpec({ scale: e.target.value as ScaleId }, true)}
                className="w-full h-9 px-2.5 text-sm rounded-lg bg-[var(--tw-bg)] border border-[var(--tw-line2)] text-[var(--tw-fg)]"
              >
                {(Object.keys(SCALES) as ScaleId[]).map((k) => (
                  <option key={k} value={k}>
                    {SCALE_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono-tab uppercase text-[var(--tw-muted)]">Tempo</span>
              <span className="font-mono-tab font-semibold text-[var(--tw-fg)]">{spec.bpm} BPM</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="range"
                aria-label="Tempo slider"
                min={50}
                max={200}
                step={1}
                value={spec.bpm}
                onChange={(e) => onUpdateSpec({ bpm: Number(e.target.value) }, false)}
                className="flex-1 h-4 cursor-pointer"
              />
              <button
                type="button"
                onClick={onTapTempo}
                className="h-8 px-2.5 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-fg2)] whitespace-nowrap"
              >
                Tap
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <div className="flex justify-between text-xs">
                <span className="font-mono-tab uppercase text-[var(--tw-muted)]">Energy</span>
                <span className="font-mono-tab text-[var(--tw-fg2)]">{Math.round(spec.energy * 100)}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                value={Math.round(spec.energy * 100)}
                onChange={(e) => onUpdateSpec({ energy: Number(e.target.value) / 100 }, true)}
                className="w-full h-4 cursor-pointer"
              />
            </label>

            <label className="space-y-1 block">
              <div className="flex justify-between text-xs">
                <span className="font-mono-tab uppercase text-[var(--tw-muted)]">Complexity</span>
                <span className="font-mono-tab text-[var(--tw-fg2)]">{Math.round(spec.complexity * 100)}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                value={Math.round(spec.complexity * 100)}
                onChange={(e) => onUpdateSpec({ complexity: Number(e.target.value) / 100 }, true)}
                className="w-full h-4 cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* Column 2: Soundstage & Ambience */}
        <div className="space-y-4 lg:px-6">
          <p className="font-mono-tab text-[11px] uppercase tracking-wider text-[var(--tw-muted)]">
            Soundstage &amp; Texture
          </p>

          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ['Space (Reverb)', 'space', spec.space],
                ['Echo (Delay)', 'echo', spec.echo],
                ['Stereo Width', 'width', spec.width],
                ['Tape Warmth', 'warmth', spec.warmth],
                ['Brightness', 'brightness', spec.brightness],
              ] as const
            ).map(([label, key, val]) => (
              <label key={key} className="space-y-1 block">
                <div className="flex justify-between text-xs">
                  <span className="font-mono-tab uppercase text-[var(--tw-muted)] truncate">{label}</span>
                  <span className="font-mono-tab text-[var(--tw-fg2)]">{Math.round(val * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={key === 'warmth' ? 75 : 100}
                  value={Math.round(val * 100)}
                  onChange={(e) => onUpdateSpec({ [key]: Number(e.target.value) / 100 }, false)}
                  className="w-full h-4 cursor-pointer"
                />
              </label>
            ))}

            <label className="space-y-1 block">
              <div className="flex justify-between text-xs">
                <span className="font-mono-tab uppercase text-[var(--tw-muted)]">Ambience</span>
                <span className="font-mono-tab text-[var(--tw-fg2)]">{Math.round(texLevel * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(texLevel * 100)}
                onChange={(e) => onChangeTexLevel(Number(e.target.value) / 100)}
                className="w-full h-4 cursor-pointer"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="font-mono-tab text-[11px] uppercase text-[var(--tw-muted)]">Texture Bed</span>
              <select
                aria-label="Ambience texture"
                value={spec.texture}
                onChange={(e) => onUpdateSpec({ texture: e.target.value as TextureId }, false)}
                className="w-full h-9 px-2.5 text-sm rounded-lg bg-[var(--tw-bg)] border border-[var(--tw-line2)] text-[var(--tw-fg)]"
              >
                {TEXTURES.map((k) => (
                  <option key={k} value={k}>
                    {TEXTURE_LABEL[k]}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 block">
              <span className="inline-flex items-center gap-1.5 font-mono-tab text-[11px] uppercase text-[var(--tw-muted)]">
                <DrumKitSymbol kit={spec.kit || STYLES[spec.genre].kit} className="w-3.5 h-3.5 text-[var(--tw-accent)]" />
                Drum Kit
              </span>
              <select
                aria-label="Percussion kit"
                value={spec.kit || ''}
                onChange={(e) => onUpdateSpec({ kit: e.target.value }, false)}
                className="w-full h-9 px-2.5 text-sm rounded-lg bg-[var(--tw-bg)] border border-[var(--tw-line2)] text-[var(--tw-fg)]"
              >
                <option value="">Genre default</option>
                <optgroup label="Studio & Western">
                  {WESTERN_KITS.map((k) => (
                    <option key={k} value={k}>
                      {KIT_LABEL[k]}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Indian Classical">
                  {INDIAN_KITS_LIST.map((k) => (
                    <option key={k} value={k}>
                      {KIT_LABEL[k]}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Global Percussion">
                  {WORLD_KITS.map((k) => (
                    <option key={k} value={k}>
                      {KIT_LABEL[k]}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
          </div>
        </div>

        {/* Column 3: Mastering & Feel */}
        <div className="space-y-4 lg:pl-6">
          <div className="flex items-center justify-between gap-2">
            <p className="font-mono-tab text-[11px] uppercase tracking-wider text-[var(--tw-muted)]">
              Mastering EQ &amp; Feel
            </p>
            <button
              type="button"
              onClick={() => {
                onChangeEq({ bass: 0, mid: 0, treble: 0, preset: 'flat' });
                onChangePlaybackRate(1);
              }}
              className="inline-flex items-center gap-1 text-xs text-[var(--tw-muted)] hover:text-[var(--tw-fg)] whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              Reset EQ
            </button>
          </div>

          <label className="space-y-1 block">
            <span className="font-mono-tab text-[11px] uppercase text-[var(--tw-muted)]">Master Curve</span>
            <select
              aria-label="Master EQ Preset"
              value={eq.preset}
              onChange={(e) => {
                const p = EQ_PRESETS[e.target.value];
                if (p) onChangeEq({ bass: p.bass, mid: p.mid, treble: p.treble, preset: e.target.value });
              }}
              className="w-full h-9 px-2.5 text-sm rounded-lg bg-[var(--tw-bg)] border border-[var(--tw-line2)] text-[var(--tw-fg)]"
            >
              {Object.entries(EQ_PRESETS).map(([id, p]) => (
                <option key={id} value={id}>
                  {p.label}
                </option>
              ))}
              <option value="custom">Custom</option>
            </select>
          </label>

          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['Bass', 'bass', eq.bass],
                ['Mids', 'mid', eq.mid],
                ['Treble', 'treble', eq.treble],
              ] as const
            ).map(([lbl, key, val]) => (
              <label key={key} className="space-y-1 block">
                <div className="flex justify-between text-[11px]">
                  <span className="font-mono-tab uppercase text-[var(--tw-muted)]">{lbl}</span>
                  <span className="font-mono-tab text-[var(--tw-fg2)]">
                    {val > 0 ? `+${val}` : val}dB
                  </span>
                </div>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={1}
                  value={val}
                  onChange={(e) =>
                    onChangeEq({ ...eq, [key]: Number(e.target.value), preset: 'custom' })
                  }
                  className="w-full h-4 cursor-pointer"
                />
              </label>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <div className="flex justify-between text-xs">
                <span className="font-mono-tab uppercase text-[var(--tw-muted)]">Swing</span>
                <span className="font-mono-tab text-[var(--tw-fg2)]">{Math.round(spec.swing * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(spec.swing * 100)}
                onChange={(e) => onUpdateSpec({ swing: Number(e.target.value) / 100 }, false)}
                className="w-full h-4 cursor-pointer"
              />
            </label>

            <label className="space-y-1 block">
              <div className="flex justify-between text-xs">
                <span className="font-mono-tab uppercase text-[var(--tw-muted)]">Speed</span>
                <span className="font-mono-tab text-[var(--tw-fg2)]">{playbackRate.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={75}
                max={125}
                step={5}
                value={Math.round(playbackRate * 100)}
                onChange={(e) => onChangePlaybackRate(Number(e.target.value) / 100)}
                className="w-full h-4 cursor-pointer"
              />
            </label>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="font-mono-tab uppercase text-[var(--tw-muted)]">Pitch Tuning (A4)</span>
              <div className="flex items-center gap-2">
                <span data-testid="tuning-readout" className="font-mono-tab text-[var(--tw-fg2)]">
                  {(440 * Math.pow(2, (spec.tuningCents || 0) / 1200)).toFixed(1)} Hz
                  {(spec.tuningCents || 0) !== 0
                    ? ` (${(spec.tuningCents || 0) > 0 ? '+' : ''}${spec.tuningCents}c)`
                    : ''}
                </span>
                <button
                  type="button"
                  onClick={() => onUpdateSpec({ tuningCents: -32 }, false)}
                  className="text-[10px] font-mono-tab text-[var(--tw-muted)] hover:text-[var(--tw-accent)]"
                  title="Tune to A4 = 432 Hz"
                >
                  432
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSpec({ tuningCents: 0 }, false)}
                  className="text-[10px] font-mono-tab text-[var(--tw-muted)] hover:text-[var(--tw-accent)]"
                  title="Reset standard concert pitch A4 = 440 Hz"
                >
                  440
                </button>
              </div>
            </div>
            <input
              type="range"
              aria-label="Concert pitch tuning in cents"
              data-testid="tuning-cents-slider"
              min={-50}
              max={50}
              step={1}
              value={spec.tuningCents || 0}
              onChange={(e) => onUpdateSpec({ tuningCents: Number(e.target.value) }, false)}
              className="w-full h-4 cursor-pointer"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-mono-tab uppercase text-[var(--tw-muted)]">
                <Volume2 className="w-3.5 h-3.5" />
                Master Output
              </span>
              <span className="font-mono-tab font-semibold text-[var(--tw-fg)]">
                {Math.round(master * 100)}%
              </span>
            </div>
            <input
              type="range"
              aria-label="Master volume"
              min={0}
              max={100}
              value={Math.round(master * 100)}
              onChange={(e) => onChangeMaster(Number(e.target.value) / 100)}
              className="w-full h-4 cursor-pointer"
            />
          </div>

          <div className="flex items-center gap-2 pt-1 flex-wrap">
            <button
              type="button"
              onClick={onFadeStop}
              className="h-8 px-3 rounded-lg border border-[var(--tw-line2)] bg-[var(--tw-panel2)] text-xs font-semibold text-[var(--tw-fg)] hover:border-[var(--tw-fg2)] whitespace-nowrap"
            >
              Fade out &amp; stop
            </button>
            <label className="inline-flex items-center gap-1.5 text-xs text-[var(--tw-muted)]">
              <Timer className="w-3.5 h-3.5" />
              <select
                aria-label="Sleep timer"
                value={sleepMinutes}
                onChange={(e) => onChangeSleep(Number(e.target.value))}
                className="h-8 px-2 rounded-lg bg-[var(--tw-bg)] border border-[var(--tw-line2)] text-xs text-[var(--tw-fg)]"
              >
                <option value={0}>Sleep: Off</option>
                <option value={5}>Sleep: 5m</option>
                <option value={15}>Sleep: 15m</option>
                <option value={30}>Sleep: 30m</option>
              </select>
            </label>
          </div>
          {toolStatus && (
            <p className="text-xs text-[var(--tw-accent)] font-medium" aria-live="polite">
              {toolStatus}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
