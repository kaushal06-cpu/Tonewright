import { useEffect, useRef } from 'react';
import { Lock, Shuffle, Unlock } from 'lucide-react';
import { DrumKitSymbol, InstrumentSymbol } from './InstrumentIcons';
import type { GeneratedSong, TrackId, TrackMixState } from '../types/music';
import {
  INDIAN_PATCHES,
  PATCH_LABEL,
  PATCH_OPTIONS,
  STYLES,
  TRACKS,
  TRACK_COLOR_VAR,
  TRACK_LABEL,
} from '../music/styles';

interface ArrangementPanelProps {
  song: GeneratedSong;
  patches: Partial<Record<'bass' | 'chords' | 'pad' | 'arp' | 'lead', string>>;
  mix: Record<TrackId, TrackMixState>;
  locks: Partial<Record<TrackId, boolean>>;
  playheadRef: React.MutableRefObject<number>;
  currentSectionIdx: number;
  onSeek: (step: number) => void;
  onToggleMute: (t: TrackId) => void;
  onToggleSolo: (t: TrackId) => void;
  onChangeVol: (t: TrackId, vol: number) => void;
  onChangePan: (t: TrackId, pan: number) => void;
  onChangePatch: (t: 'bass' | 'chords' | 'pad' | 'arp' | 'lead', patch: string) => void;
  onRerollLane: (t: TrackId) => void;
  onToggleLock: (t: TrackId) => void;
}

const LANE_HEX: Record<TrackId, string> = {
  drums: '#ff7a59',
  bass: '#35c9a5',
  chords: '#f2c14e',
  pad: '#8aa4ff',
  arp: '#d98cff',
  lead: '#ff6fa5',
  fx: '#6fd3ff',
};

export function ArrangementPanel({
  song,
  patches,
  mix,
  locks,
  playheadRef,
  currentSectionIdx,
  onSeek,
  onToggleMute,
  onToggleSolo,
  onChangeVol,
  onChangePan,
  onChangePatch,
  onRerollLane,
  onToggleLock,
}: ArrangementPanelProps) {
  const canvasRefs = useRef<Partial<Record<TrackId, HTMLCanvasElement | null>>>({});
  const playheadEls = useRef<Partial<Record<TrackId, HTMLDivElement | null>>>({});

  // Redraw lane canvases whenever song or mix dims change
  useEffect(() => {
    const anySolo = TRACKS.some((t) => mix[t]?.solo);

    for (const t of TRACKS) {
      const cv = canvasRefs.current[t];
      if (!cv) continue;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      if (!w || !h) continue;

      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }

      const c = cv.getContext('2d');
      if (!c) continue;
      const W = cv.width;
      const H = cv.height;
      c.clearRect(0, 0, W, H);

      const isDark = document.documentElement.classList.contains('dark');
      c.fillStyle = isDark ? '#0b0e13' : '#f4f1ea';
      c.fillRect(0, 0, W, H);

      const spb = song.stepsPerBar || 16;
      const px = (step: number) => (step / Math.max(1, song.T)) * W;
      song.sections.forEach((sec, i) => {
        if (i % 2 === 1) {
          c.fillStyle = isDark ? '#121720' : '#fbf9f4';
          c.fillRect(px(sec.start * spb), 0, px(sec.bars * spb), H);
        }
      });

      c.strokeStyle = isDark ? '#232b39' : '#dcd6c8';
      c.lineWidth = 1;
      for (let b = 0; b <= song.bars; b += 4) {
        const x = Math.round(px(b * spb)) + 0.5;
        c.beginPath();
        c.moveTo(x, 0);
        c.lineTo(x, H);
        c.stroke();
      }

      const m = mix[t];
      const dim = m?.mute || (anySolo && !m?.solo);
      c.fillStyle = LANE_HEX[t];
      const evs = song.tracks[t];
      const pad = 5 * dpr;

      if (t === 'drums') {
        const lanes = ['kick', 'snare', 'clap', 'hat', 'ohat', 'perc'];
        const rh = (H - pad * 2) / lanes.length;
        for (const e of evs) {
          const row = lanes.indexOf(e.lane || 'kick');
          const y = pad + Math.max(0, row) * rh;
          c.globalAlpha = dim ? 0.2 : 0.4 + 0.58 * e.v;
          c.fillRect(px(e.t), y + rh * 0.15, Math.max(2 * dpr, px(0.75)), rh * 0.7);
        }
      } else if (t === 'fx') {
        for (const e of evs) {
          c.globalAlpha = dim ? 0.2 : 0.85;
          const x = px(e.t);
          c.beginPath();
          c.moveTo(x, H * 0.22);
          c.lineTo(x + 5 * dpr, H * 0.5);
          c.lineTo(x, H * 0.78);
          c.lineTo(x - 5 * dpr, H * 0.5);
          c.closePath();
          c.fill();
        }
      } else if (evs.length) {
        let lo = 127;
        let hi = 0;
        for (const e of evs) {
          if (e.n < lo) lo = e.n;
          if (e.n > hi) hi = e.n;
        }
        const span = Math.max(11, hi - lo);
        const nh = Math.max(2 * dpr, (H - pad * 2) / (span + 2));
        for (const e of evs) {
          const y = pad + (1 - (e.n - lo) / span) * (H - pad * 2 - nh);
          c.globalAlpha = dim ? 0.2 : 0.48 + 0.5 * e.v;
          c.fillRect(px(e.t), y, Math.max(2 * dpr, px(e.d)), nh);
        }
      }
      c.globalAlpha = 1;
    }
  }, [song, mix]);

  // Smooth playhead animation without React re-renders
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const frac = Math.min(1, Math.max(0, playheadRef.current / Math.max(1, song.T)));
      for (const t of TRACKS) {
        const ph = playheadEls.current[t];
        const cv = canvasRefs.current[t];
        if (ph && cv) {
          ph.style.transform = `translateX(${frac * cv.clientWidth}px)`;
        }
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [song.T, playheadRef]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.min(0.999, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
    onSeek(Math.floor((frac * song.T) / 4) * 4);
  };

  const anySolo = TRACKS.some((t) => mix[t]?.solo);

  return (
    <div className="space-y-2.5" data-testid="arrangement-panel">
      {/* Section Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-3 items-center px-1">
        <span className="font-mono-tab text-[11px] uppercase tracking-wider text-[var(--tw-muted)]">
          Sections
        </span>
        <div className="flex gap-1 h-8">
          {song.sections.map((sec) => {
            const active = sec.idx === currentSectionIdx;
            const spb = song.stepsPerBar || 16;
            return (
              <button
                key={sec.idx}
                type="button"
                onClick={() => onSeek(sec.start * spb)}
                style={{ flexGrow: sec.bars, flexBasis: 0 }}
                className={`min-w-0 px-2 rounded-md text-left font-mono-tab text-[11px] truncate transition-colors border ${
                  active
                    ? 'bg-[var(--tw-accent-soft)] border-[var(--tw-accent)] text-[var(--tw-fg)] font-semibold'
                    : 'bg-[var(--tw-panel2)] border-transparent text-[var(--tw-muted)] hover:text-[var(--tw-fg)]'
                }`}
                title={`${sec.name} · bars ${sec.start + 1}–${sec.start + sec.bars}`}
              >
                {sec.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* 7 Instrument Lanes */}
      {TRACKS.map((t) => {
        const patchable = t !== 'drums' && t !== 'fx';
        const m = mix[t] || { vol: 0.8, pan: 0, mute: false, solo: false };
        const dimmed = m.mute || (anySolo && !m.solo);
        const locked = Boolean(locks[t]);
        const patchList = patchable ? PATCH_OPTIONS[t] : [];
        const westPatches = patchList.filter((p) => !INDIAN_PATCHES.has(p));
        const indPatches = patchList.filter((p) => INDIAN_PATCHES.has(p));

        return (
          <div
            key={t}
            className={`grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-3 items-center rounded-xl border border-[var(--tw-line)] bg-[var(--tw-panel2)] p-2.5 transition-opacity ${
              dimmed ? 'opacity-55' : 'opacity-100'
            }`}
          >
            <div className="space-y-2 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: TRACK_COLOR_VAR[t] }}
                  />
                  {t === 'drums' ? (
                    <DrumKitSymbol
                      kit={song.spec.kit || STYLES[song.spec.genre].kit}
                      className="w-4 h-4 shrink-0 text-[var(--tw-fg2)]"
                    />
                  ) : patchable ? (
                    <InstrumentSymbol
                      patch={patches[t] || patchList[0]}
                      className="w-4 h-4 shrink-0 text-[var(--tw-fg2)]"
                    />
                  ) : null}
                  <span className="font-semibold text-sm text-[var(--tw-fg)] truncate">
                    {TRACK_LABEL[t]}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-pressed={m.mute}
                    aria-label={`Mute ${TRACK_LABEL[t]}`}
                    onClick={() => onToggleMute(t)}
                    className={`w-7 h-7 rounded-md text-[11px] font-mono-tab font-semibold border transition-colors ${
                      m.mute
                        ? 'bg-[var(--tw-danger)] border-[var(--tw-danger)] text-white'
                        : 'border-[var(--tw-line2)] text-[var(--tw-fg2)] hover:border-[var(--tw-fg2)]'
                    }`}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    aria-pressed={m.solo}
                    aria-label={`Solo ${TRACK_LABEL[t]}`}
                    onClick={() => onToggleSolo(t)}
                    className={`w-7 h-7 rounded-md text-[11px] font-mono-tab font-semibold border transition-colors ${
                      m.solo
                        ? 'bg-[var(--tw-accent)] border-[var(--tw-accent)] text-[var(--tw-accent-ink)]'
                        : 'border-[var(--tw-line2)] text-[var(--tw-fg2)] hover:border-[var(--tw-fg2)]'
                    }`}
                  >
                    S
                  </button>
                  {t !== 'fx' && (
                    <button
                      type="button"
                      aria-label={`Re-roll ${TRACK_LABEL[t]}`}
                      title={`Re-roll ${TRACK_LABEL[t]}`}
                      onClick={() => onRerollLane(t)}
                      className="w-7 h-7 rounded-md border border-[var(--tw-line2)] text-[var(--tw-fg2)] hover:border-[var(--tw-fg2)] grid place-items-center"
                    >
                      <Shuffle className="w-3.5 h-3.5" />
                    </button>
                  )}
                  {t !== 'fx' && t !== 'pad' && (
                    <button
                      type="button"
                      aria-pressed={locked}
                      aria-label={`Lock ${TRACK_LABEL[t]}`}
                      title="Keep lane locked during variations"
                      onClick={() => onToggleLock(t)}
                      className={`w-7 h-7 rounded-md border grid place-items-center transition-colors ${
                        locked
                          ? 'bg-[var(--tw-accent-soft)] border-[var(--tw-accent)] text-[var(--tw-accent)]'
                          : 'border-[var(--tw-line2)] text-[var(--tw-fg2)] hover:border-[var(--tw-fg2)]'
                      }`}
                    >
                      {locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-[minmax(0,1fr)_80px_54px] gap-2 items-center">
                {patchable ? (
                  <select
                    aria-label={`${TRACK_LABEL[t]} sound`}
                    value={patches[t] || patchList[0]}
                    onChange={(e) => onChangePatch(t, e.target.value)}
                    className="h-7 px-2 text-xs rounded-md bg-[var(--tw-bg)] border border-[var(--tw-line2)] text-[var(--tw-fg)] truncate"
                  >
                    <optgroup label="Studio & Western">
                      {westPatches.map((p) => (
                        <option key={p} value={p}>
                          {PATCH_LABEL[p] || p}
                        </option>
                      ))}
                    </optgroup>
                    {indPatches.length > 0 && (
                      <optgroup label="Indian Classical">
                        {indPatches.map((p) => (
                          <option key={p} value={p}>
                            {PATCH_LABEL[p] || p}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                ) : (
                  <span className="text-xs text-[var(--tw-muted)] truncate">
                    {t === 'drums' ? 'Step & Fill Kit' : 'Transitions'}
                  </span>
                )}

                <input
                  type="range"
                  min={0}
                  max={100}
                  aria-label={`${TRACK_LABEL[t]} volume`}
                  value={Math.round(m.vol * 100)}
                  onChange={(e) => onChangeVol(t, Number(e.target.value) / 100)}
                  className="w-full h-4 cursor-pointer"
                />

                <select
                  aria-label={`${TRACK_LABEL[t]} pan`}
                  value={[-6, -3, -1, 0, 1, 3, 6].reduce((best, cur) =>
                    Math.abs(cur - m.pan * 10) < Math.abs(best - m.pan * 10) ? cur : best
                  )}
                  onChange={(e) => onChangePan(t, Number(e.target.value) / 10)}
                  className="h-7 px-1 text-[11px] font-mono-tab rounded-md bg-[var(--tw-bg)] border border-[var(--tw-line2)] text-[var(--tw-fg2)]"
                >
                  <option value={-6}>L60</option>
                  <option value={-3}>L30</option>
                  <option value={-1}>L10</option>
                  <option value={0}>C</option>
                  <option value={1}>R10</option>
                  <option value={3}>R30</option>
                  <option value={6}>R60</option>
                </select>
              </div>
            </div>

            <div
              onPointerDown={handleCanvasPointerDown}
              className="relative h-14 cursor-ew-resize rounded-lg overflow-hidden border border-[var(--tw-line)]"
              title="Click to jump playhead"
            >
              <canvas
                ref={(el) => {
                  canvasRefs.current[t] = el;
                }}
                className="block w-full h-full"
              />
              <div
                ref={(el) => {
                  playheadEls.current[t] = el;
                }}
                className="pointer-events-none absolute top-0 bottom-0 left-0 w-0.5 bg-[var(--tw-fg)] shadow-sm will-change-transform"
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
