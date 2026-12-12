import type { CompositionSpec } from '../types/music';
import { STYLES } from './styles';
import { clamp, NOTE_NAMES, SCALE_LABEL } from './theory';

export type DownloadMediaMode = 'audio' | 'spectrum' | 'oscilloscope';
export type VisualizerVideoMode = 'spectrum' | 'oscilloscope';

const FFT_SIZE = 1024;
const FFT_HALF = FFT_SIZE >> 1;
const SPECTRUM_BARS = 72;

// Precompute Hann window, bit-reversal, FFT twiddle tables, and log frequency bins once
const HANN_WINDOW = (() => {
  const w = new Float32Array(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i++) {
    w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)));
  }
  return w;
})();

const BIT_REV = (() => {
  const rev = new Uint16Array(FFT_SIZE);
  const bits = Math.round(Math.log2(FFT_SIZE));
  for (let i = 0; i < FFT_SIZE; i++) {
    let x = i;
    let r = 0;
    for (let b = 0; b < bits; b++) {
      r = (r << 1) | (x & 1);
      x >>= 1;
    }
    rev[i] = r;
  }
  return rev;
})();

const TWIDDLE_COS = (() => {
  const t = new Float32Array(FFT_HALF);
  for (let k = 0; k < FFT_HALF; k++) {
    t[k] = Math.cos((-2 * Math.PI * k) / FFT_SIZE);
  }
  return t;
})();

const TWIDDLE_SIN = (() => {
  const t = new Float32Array(FFT_HALF);
  for (let k = 0; k < FFT_HALF; k++) {
    t[k] = Math.sin((-2 * Math.PI * k) / FFT_SIZE);
  }
  return t;
})();

const SPEC_BIN_FREQS = (() => {
  const freqs = new Float32Array(SPECTRUM_BARS + 1);
  for (let i = 0; i <= SPECTRUM_BARS; i++) {
    freqs[i] = 45 * Math.pow(14000 / 45, i / SPECTRUM_BARS);
  }
  return freqs;
})();

const fftRe = new Float32Array(FFT_SIZE);
const fftIm = new Float32Array(FFT_SIZE);

/**
 * Computes 72 normalized logarithmic spectrum bars (45 Hz .. 14 kHz) at sampleCenter
 * using a zero-trig-call Hann-windowed 1024-pt Radix-2 Cooley-Tukey FFT.
 */
export function computeSpectrumBars(
  mono: Float32Array,
  sampleRate: number,
  sampleCenter: number,
  outBars: Float32Array
): void {
  const start = Math.max(0, Math.min(mono.length - FFT_SIZE, Math.floor(sampleCenter - FFT_HALF)));

  for (let i = 0; i < FFT_SIZE; i++) {
    const s = start + i < mono.length ? mono[start + i] : 0;
    const revIdx = BIT_REV[i];
    fftRe[revIdx] = s * HANN_WINDOW[i];
    fftIm[revIdx] = 0;
  }

  for (let size = 2; size <= FFT_SIZE; size <<= 1) {
    const halfSize = size >> 1;
    const twiddleStep = FFT_SIZE / size;
    for (let i = 0; i < FFT_SIZE; i += size) {
      for (let j = 0; j < halfSize; j++) {
        const twIdx = j * twiddleStep;
        const wr = TWIDDLE_COS[twIdx];
        const wi = TWIDDLE_SIN[twIdx];
        const k = i + j;
        const l = k + halfSize;
        const reL = fftRe[l];
        const imL = fftIm[l];
        const tr = wr * reL - wi * imL;
        const ti = wr * imL + wi * reL;
        fftRe[l] = fftRe[k] - tr;
        fftIm[l] = fftIm[k] - ti;
        fftRe[k] += tr;
        fftIm[k] += ti;
      }
    }
  }

  const nyquist = sampleRate * 0.5;
  const magScale = 2.6 / FFT_HALF;
  const nBars = outBars.length;
  const binScale = FFT_HALF / nyquist;

  for (let i = 0; i < nBars; i++) {
    const f0 = i < SPECTRUM_BARS ? SPEC_BIN_FREQS[i] : 45 * Math.pow(14000 / 45, i / nBars);
    const f1 = i + 1 <= SPECTRUM_BARS ? SPEC_BIN_FREQS[i + 1] : 45 * Math.pow(14000 / 45, (i + 1) / nBars);
    const b0 = Math.max(1, Math.floor(f0 * binScale));
    const b1 = Math.min(FFT_HALF - 1, Math.max(b0 + 1, Math.ceil(f1 * binScale)));
    let maxMagSq = 0;
    for (let b = b0; b <= b1; b++) {
      const re = fftRe[b];
      const im = fftIm[b];
      const mSq = re * re + im * im;
      if (mSq > maxMagSq) maxMagSq = mSq;
    }
    const maxMag = Math.sqrt(maxMagSq) * magScale;
    const dbNorm = clamp((20 * Math.log10(Math.max(1e-5, maxMag)) + 64) / 56, 0, 1);
    outBars[i] = Math.pow(dbNorm, 1.32) * (0.82 + 0.24 * (i / nBars));
  }
}

function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export interface VisualizerDrawCache {
  key: string;
  backdrop: HTMLCanvasElement;
  grad: CanvasGradient;
  endStr: string;
  lastSecInt: number;
  lastSecText: string;
}

function getOrBuildDrawCache(opts: {
  cache?: VisualizerDrawCache;
  width: number;
  height: number;
  mode: VisualizerVideoMode;
  durationSec: number;
  spec: CompositionSpec;
  targetCtx: CanvasRenderingContext2D;
}): VisualizerDrawCache {
  const { cache, width: w, height: h, mode, durationSec, spec, targetCtx } = opts;
  const titleText = (spec.title || 'Tonewright Studio').slice(0, 48);
  const genreLabel = STYLES[spec.genre]?.label || spec.genre;
  const keyName = NOTE_NAMES[spec.keyPc] || 'C';
  const scaleName = SCALE_LABEL[spec.scale] || spec.scale;
  const metaLine = `${genreLabel}  ·  ${spec.bpm} BPM  ·  ${keyName} ${scaleName}`;
  const endStr = fmtClock(durationSec);
  const cacheKey = `${w}x${h}|${mode}|${titleText}|${metaLine}|${endStr}`;

  if (cache && cache.key === cacheKey) return cache;

  const pad = 28;
  const plotX = pad;
  const plotY = 82;
  const plotW = w - pad * 2;
  const plotH = h - 138;
  const progY = h - 34;

  const backdrop = document.createElement('canvas');
  backdrop.width = w;
  backdrop.height = h;
  const bctx = backdrop.getContext('2d', { alpha: false }) || backdrop.getContext('2d');
  if (bctx) {
    bctx.fillStyle = '#0b0e13';
    bctx.fillRect(0, 0, w, h);

    const bgGlow = bctx.createRadialGradient(w * 0.5, h * 0.54, 16, w * 0.5, h * 0.54, w * 0.55);
    bgGlow.addColorStop(0, 'rgba(255, 179, 71, 0.08)');
    bgGlow.addColorStop(0.55, 'rgba(53, 201, 165, 0.04)');
    bgGlow.addColorStop(1, 'rgba(11, 14, 19, 0)');
    bctx.fillStyle = bgGlow;
    bctx.fillRect(0, 0, w, h);

    bctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    bctx.lineWidth = 1.5;
    bctx.strokeRect(12, 12, w - 24, h - 24);

    bctx.textBaseline = 'top';
    bctx.fillStyle = '#ece8df';
    bctx.font = '700 19px "Bricolage Grotesque", "Plus Jakarta Sans", system-ui, sans-serif';
    bctx.fillText(titleText, pad, 26);

    bctx.fillStyle = '#9aa3b2';
    bctx.font = '500 11px "JetBrains Mono", ui-monospace, monospace';
    bctx.fillText(metaLine, pad, 52);

    const badgeText = mode === 'spectrum' ? 'SPECTRUM' : 'OSCILLOSCOPE';
    bctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
    const bwTag = bctx.measureText(badgeText).width + 16;
    bctx.fillStyle = 'rgba(255, 179, 71, 0.12)';
    bctx.strokeStyle = 'rgba(255, 179, 71, 0.45)';
    bctx.lineWidth = 1;
    bctx.beginPath();
    if (bctx.roundRect) {
      bctx.roundRect(w - pad - bwTag, 28, bwTag, 20, 4);
    } else {
      bctx.rect(w - pad - bwTag, 28, bwTag, 20);
    }
    bctx.fill();
    bctx.stroke();
    bctx.fillStyle = '#ffb347';
    bctx.fillText(badgeText, w - pad - bwTag + 8, 33.5);

    const midY = plotY + plotH * 0.5;
    bctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
    bctx.lineWidth = 1;
    bctx.beginPath();
    bctx.moveTo(plotX, midY);
    bctx.lineTo(plotX + plotW, midY);
    bctx.moveTo(plotX, plotY + plotH * 0.25);
    bctx.lineTo(plotX + plotW, plotY + plotH * 0.25);
    bctx.moveTo(plotX, plotY + plotH * 0.75);
    bctx.lineTo(plotX + plotW, plotY + plotH * 0.75);
    bctx.stroke();

    bctx.font = '500 10.5px "JetBrains Mono", ui-monospace, monospace';
    bctx.textBaseline = 'middle';
    const endW = bctx.measureText(endStr).width;
    bctx.fillStyle = '#9aa3b2';
    bctx.fillText(endStr, w - pad - endW, progY);
    bctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    bctx.fillRect(74, progY - 2, w - 148, 3.5);
  }

  const grad = targetCtx.createLinearGradient(plotX, 0, plotX + plotW, 0);
  grad.addColorStop(0, '#ff7a59');
  grad.addColorStop(0.28, '#f2c14e');
  grad.addColorStop(0.55, '#35c9a5');
  grad.addColorStop(0.8, '#8aa4ff');
  grad.addColorStop(1, '#ff6fa5');

  targetCtx.font = '500 10.5px "JetBrains Mono", ui-monospace, monospace';
  targetCtx.textBaseline = 'middle';

  return {
    key: cacheKey,
    backdrop,
    grad,
    endStr,
    lastSecInt: -1,
    lastSecText: '0:00',
  };
}

/**
 * Extracts a short mono audio window centered at `centerSample` into `outWindow`
 * without allocating or scanning the entire song's samples upfront.
 */
function fillMonoWindow(
  srcLeft: Float32Array,
  srcRight: Float32Array,
  centerSample: number,
  outWindow: Float32Array
): number {
  const half = outWindow.length >> 1;
  const start = Math.max(0, Math.min(srcLeft.length - outWindow.length, Math.floor(centerSample - half)));
  const avail = Math.min(outWindow.length, srcLeft.length - start);
  for (let i = 0; i < avail; i++) {
    outWindow[i] = (srcLeft[start + i] + srcRight[start + i]) * 0.5;
  }
  for (let i = avail; i < outWindow.length; i++) outWindow[i] = 0;
  return centerSample - start;
}

export function drawVisualizerVideoFrame(opts: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  mode: VisualizerVideoMode;
  srcLeft: Float32Array;
  srcRight: Float32Array;
  monoScratch: Float32Array;
  sampleRate: number;
  timeSec: number;
  durationSec: number;
  spec: CompositionSpec;
  peaks: Float32Array;
  smoothedBars: Float32Array;
  rawBars: Float32Array;
  cache?: VisualizerDrawCache;
}): VisualizerDrawCache {
  const {
    ctx,
    width: w,
    height: h,
    mode,
    srcLeft,
    srcRight,
    monoScratch,
    sampleRate,
    timeSec,
    durationSec,
    spec,
    peaks,
    smoothedBars,
    rawBars,
  } = opts;

  const cache = getOrBuildDrawCache({
    cache: opts.cache,
    width: w,
    height: h,
    mode,
    durationSec,
    spec,
    targetCtx: ctx,
  });

  // Single GPU-accelerated blit of pre-rendered static backdrop, text, and grid lines
  ctx.drawImage(cache.backdrop, 0, 0);

  const pad = 28;
  const plotX = pad;
  const plotY = 82;
  const plotW = w - pad * 2;
  const plotH = h - 138;
  const midY = plotY + plotH * 0.5;
  const centerSample = Math.floor(timeSec * sampleRate);

  if (mode === 'oscilloscope') {
    const winLen = Math.min(monoScratch.length, Math.max(512, Math.round(sampleRate * 0.032)));
    fillMonoWindow(srcLeft, srcRight, centerSample, monoScratch);

    let trigStart = Math.max(0, (monoScratch.length >> 1) - (winLen >> 1));
    const searchMax = Math.min(monoScratch.length - winLen - 1, trigStart + (winLen >> 2));
    for (let i = trigStart + 1; i < searchMax; i++) {
      if (monoScratch[i - 1] <= 0 && monoScratch[i] > 0) {
        trigStart = i;
        break;
      }
    }

    const pts = 180;
    const step = Math.max(1, Math.floor(winLen / pts));
    const ampScale = plotH * 0.44;

    ctx.beginPath();
    for (let p = 0; p < pts; p++) {
      const idx = trigStart + p * step;
      const sample = idx < monoScratch.length ? monoScratch[idx] : 0;
      const x = plotX + (p / (pts - 1)) * plotW;
      const y = midY - clamp(sample, -1, 1) * ampScale;
      if (p === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = cache.grad;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 6;
    ctx.stroke();

    ctx.globalAlpha = 1;
    ctx.lineWidth = 2.4;
    ctx.stroke();
  } else {
    const localCenter = fillMonoWindow(srcLeft, srcRight, centerSample, monoScratch);
    computeSpectrumBars(monoScratch, sampleRate, localCenter, rawBars);
    const n = rawBars.length;
    const gap = 2.5;
    const bw = Math.max(2, (plotW - gap * (n - 1)) / n);
    const maxBarH = plotH - 12;

    ctx.fillStyle = cache.grad;
    ctx.globalAlpha = 0.92;
    for (let i = 0; i < n; i++) {
      const target = rawBars[i];
      const sm = target > smoothedBars[i] ? target : smoothedBars[i] * 0.76 + target * 0.24;
      smoothedBars[i] = sm;
      const pk = Math.max(sm, peaks[i] - 0.018);
      peaks[i] = pk;

      const bh = Math.max(2.5, sm * maxBarH);
      const x = plotX + i * (bw + gap);
      ctx.fillRect(x, midY - bh * 0.5, bw, bh);
    }

    ctx.globalAlpha = 0.78;
    for (let i = 0; i < n; i++) {
      const x = plotX + i * (bw + gap);
      const ph = Math.max(2.5, peaks[i] * maxBarH);
      ctx.fillRect(x, midY - ph * 0.5 - 2.5, bw, 1.8);
      ctx.fillRect(x, midY + ph * 0.5 + 0.7, bw, 1.8);
    }
    ctx.globalAlpha = 1;
  }

  // Dynamic timeline progress & clock
  const progY = h - 34;
  const secInt = Math.max(0, Math.floor(timeSec));
  if (secInt !== cache.lastSecInt) {
    cache.lastSecInt = secInt;
    cache.lastSecText = fmtClock(secInt);
  }
  const pct = clamp(timeSec / Math.max(0.01, durationSec), 0, 1);
  ctx.fillStyle = '#ece8df';
  ctx.fillText(cache.lastSecText, pad, progY);

  ctx.fillStyle = '#ffb347';
  ctx.fillRect(74, progY - 2, (w - 148) * pct, 3.5);

  return cache;
}

// ---------- Minimal Pure-TS WebM (EBML + VP8/VP9 + Opus) Muxer ----------

function ebmlVintSize(size: number): Uint8Array {
  if (size < 0x7f) return new Uint8Array([0x80 | size]);
  if (size < 0x3fff) return new Uint8Array([0x40 | (size >> 8), size & 0xff]);
  if (size < 0x1fffff) return new Uint8Array([0x20 | (size >> 16), (size >> 8) & 0xff, size & 0xff]);
  if (size < 0x0fffffff) {
    return new Uint8Array([0x10 | (size >>> 24), (size >>> 16) & 0xff, (size >>> 8) & 0xff, size & 0xff]);
  }
  const out = new Uint8Array(8);
  out[0] = 0x01;
  let v = Math.floor(size);
  for (let i = 7; i >= 1; i--) {
    out[i] = v & 0xff;
    v = Math.floor(v / 256);
  }
  return out;
}

function ebmlUintBytes(val: number): Uint8Array {
  let v = Math.max(0, Math.floor(val));
  if (v === 0) return new Uint8Array([0]);
  const bytes: number[] = [];
  while (v > 0) {
    bytes.unshift(v & 0xff);
    v = Math.floor(v / 256);
  }
  return new Uint8Array(bytes);
}

function ebmlFloat64Bytes(val: number): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, val, false);
  return b;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let len = 0;
  for (let i = 0; i < parts.length; i++) len += parts[i].length;
  const out = new Uint8Array(len);
  let pos = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

function ebmlEl(id: number[], payload: Uint8Array): Uint8Array {
  const sz = ebmlVintSize(payload.length);
  const out = new Uint8Array(id.length + sz.length + payload.length);
  for (let i = 0; i < id.length; i++) out[i] = id[i];
  out.set(sz, id.length);
  out.set(payload, id.length + sz.length);
  return out;
}

const textEnc = new TextEncoder();
function ebmlStr(str: string): Uint8Array {
  return textEnc.encode(str);
}

export function buildStandardOpusHead(channels = 2, sampleRate = 48000): Uint8Array {
  const b = new Uint8Array(19);
  b.set(textEnc.encode('OpusHead'), 0);
  b[8] = 1;
  b[9] = channels;
  const dv = new DataView(b.buffer);
  dv.setUint16(10, 312, true);
  dv.setUint32(12, sampleRate, true);
  dv.setInt16(16, 0, true);
  b[18] = 0;
  return b;
}

export interface WebmEncodedPacket {
  trackNumber: 1 | 2;
  timestampMs: number;
  isKey: boolean;
  data: Uint8Array;
}

/**
 * Packages encoded VP8/VP9 video frames (track 1) and Opus audio frames (track 2)
 * into a clean, browser/VLC-playable WebM binary in a single flat pass.
 */
export function buildWebmFromPackets(opts: {
  width: number;
  height: number;
  sampleRate: number;
  channels: number;
  durationMs: number;
  videoCodecId?: 'V_VP8' | 'V_VP9';
  opusCodecPrivate?: Uint8Array;
  packets: WebmEncodedPacket[];
}): Uint8Array {
  const {
    width,
    height,
    sampleRate,
    channels,
    durationMs,
    videoCodecId = 'V_VP8',
    opusCodecPrivate,
    packets,
  } = opts;

  const ebmlHeader = ebmlEl(
    [0x1a, 0x45, 0xdf, 0xa3],
    concatBytes([
      ebmlEl([0x42, 0x86], ebmlUintBytes(1)),
      ebmlEl([0x42, 0xf7], ebmlUintBytes(1)),
      ebmlEl([0x42, 0xf2], ebmlUintBytes(4)),
      ebmlEl([0x42, 0xf3], ebmlUintBytes(8)),
      ebmlEl([0x42, 0x82], ebmlStr('webm')),
      ebmlEl([0x42, 0x87], ebmlUintBytes(2)),
      ebmlEl([0x42, 0x85], ebmlUintBytes(2)),
    ])
  );

  const segmentInfo = ebmlEl(
    [0x15, 0x49, 0xa9, 0x66],
    concatBytes([
      ebmlEl([0x2a, 0xd7, 0xb1], ebmlUintBytes(1000000)),
      ebmlEl([0x4d, 0x80], ebmlStr('Tonewright')),
      ebmlEl([0x57, 0x41], ebmlStr('Tonewright')),
      ebmlEl([0x44, 0x89], ebmlFloat64Bytes(Math.max(1, durationMs))),
    ])
  );

  const videoTrack = ebmlEl(
    [0xae],
    concatBytes([
      ebmlEl([0xd7], ebmlUintBytes(1)),
      ebmlEl([0x73, 0xc5], ebmlUintBytes(1)),
      ebmlEl([0x83], ebmlUintBytes(1)),
      ebmlEl([0x86], ebmlStr(videoCodecId)),
      ebmlEl(
        [0xe0],
        concatBytes([
          ebmlEl([0xb0], ebmlUintBytes(width)),
          ebmlEl([0xba], ebmlUintBytes(height)),
        ])
      ),
    ])
  );

  const audioTrack = ebmlEl(
    [0xae],
    concatBytes([
      ebmlEl([0xd7], ebmlUintBytes(2)),
      ebmlEl([0x73, 0xc5], ebmlUintBytes(2)),
      ebmlEl([0x83], ebmlUintBytes(2)),
      ebmlEl([0x86], ebmlStr('A_OPUS')),
      ebmlEl([0x63, 0xa2], opusCodecPrivate || buildStandardOpusHead(channels, sampleRate)),
      ebmlEl(
        [0xe1],
        concatBytes([
          ebmlEl([0xb5], ebmlFloat64Bytes(sampleRate)),
          ebmlEl([0x9f], ebmlUintBytes(channels)),
          ebmlEl([0x62, 0x64], ebmlUintBytes(16)),
        ])
      ),
    ])
  );

  const tracksEl = ebmlEl([0x16, 0x54, 0xae, 0x6b], concatBytes([videoTrack, audioTrack]));

  const sorted = [...packets].sort(
    (a, b) => a.timestampMs - b.timestampMs || a.trackNumber - b.trackNumber
  );

  const segmentParts: Uint8Array[] = [segmentInfo, tracksEl];
  let clusterBlocks: Uint8Array[] = [];
  let clusterStartMs = sorted[0]?.timestampMs ?? 0;

  const flushCluster = () => {
    if (!clusterBlocks.length) return;
    const payload = concatBytes([ebmlEl([0xe7], ebmlUintBytes(clusterStartMs)), ...clusterBlocks]);
    segmentParts.push(ebmlEl([0x1f, 0x43, 0xb6, 0x75], payload));
    clusterBlocks = [];
  };

  for (let i = 0; i < sorted.length; i++) {
    const pkt = sorted[i];
    const startNewCluster =
      clusterBlocks.length > 0 &&
      (pkt.timestampMs - clusterStartMs >= 4500 ||
        (pkt.trackNumber === 1 && pkt.isKey && pkt.timestampMs - clusterStartMs >= 1500));
    if (startNewCluster) {
      flushCluster();
      clusterStartMs = pkt.timestampMs;
    }

    const relMs = Math.max(-32768, Math.min(32767, Math.round(pkt.timestampMs - clusterStartMs)));
    const blockBytes = new Uint8Array(4 + pkt.data.length);
    blockBytes[0] = 0x80 | pkt.trackNumber;
    blockBytes[1] = (relMs >> 8) & 0xff;
    blockBytes[2] = relMs & 0xff;
    blockBytes[3] = pkt.isKey ? 0x80 : 0x00;
    blockBytes.set(pkt.data, 4);
    clusterBlocks.push(ebmlEl([0xa3], blockBytes));
  }
  flushCluster();

  const segmentEl = ebmlEl([0x18, 0x53, 0x80, 0x67], concatBytes(segmentParts));
  return concatBytes([ebmlHeader, segmentEl]);
}

function measureBufferPeakGain(srcLeft: Float32Array, srcRight: Float32Array): number {
  let peak = 0;
  // Stride by 2 samples on long tracks to measure peak 2x faster with negligible accuracy diff
  for (let i = 0; i < srcLeft.length; i += 2) {
    const a = srcLeft[i] < 0 ? -srcLeft[i] : srcLeft[i];
    const b = srcRight[i] < 0 ? -srcRight[i] : srcRight[i];
    if (a > peak) peak = a;
    if (b > peak) peak = b;
  }
  return peak > 0.001 ? Math.min(4.0, 0.94 / peak) : 1;
}

const yieldImmediate = (): Promise<void> => {
  if (typeof MessageChannel !== 'undefined') {
    return new Promise((resolve) => {
      const mc = new MessageChannel();
      mc.port1.onmessage = () => resolve();
      mc.port2.postMessage(null);
    });
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
};

async function pickSupportedVideoConfig(
  width: number,
  height: number,
  fps: number
): Promise<{ config: VideoEncoderConfig; webmCodecId: 'V_VP8' | 'V_VP9' } | null> {
  const candidates: { config: VideoEncoderConfig; webmCodecId: 'V_VP8' | 'V_VP9' }[] = [
    {
      config: {
        codec: 'vp8',
        width,
        height,
        bitrate: 900_000,
        framerate: fps,
        latencyMode: 'realtime',
        hardwareAcceleration: 'prefer-hardware',
      },
      webmCodecId: 'V_VP8',
    },
    {
      config: {
        codec: 'vp8',
        width,
        height,
        bitrate: 900_000,
        framerate: fps,
        latencyMode: 'realtime',
      },
      webmCodecId: 'V_VP8',
    },
    {
      config: { codec: 'vp8', width, height, bitrate: 900_000, framerate: fps },
      webmCodecId: 'V_VP8',
    },
    {
      config: {
        codec: 'vp09.00.10.08',
        width,
        height,
        bitrate: 900_000,
        framerate: fps,
        latencyMode: 'realtime',
      },
      webmCodecId: 'V_VP9',
    },
  ];
  for (const item of candidates) {
    try {
      const res = await VideoEncoder.isConfigSupported(item.config);
      if (res.supported) return { config: res.config || item.config, webmCodecId: item.webmCodecId };
    } catch {
      // try next candidate
    }
  }
  return null;
}

async function pickSupportedAudioConfig(opusSr: number): Promise<AudioEncoderConfig | null> {
  const candidates: AudioEncoderConfig[] = [
    { codec: 'opus', sampleRate: opusSr, numberOfChannels: 2, bitrate: 128_000 },
    { codec: 'opus', sampleRate: opusSr, numberOfChannels: 2 },
  ];
  for (const cfg of candidates) {
    try {
      const res = await AudioEncoder.isConfigSupported(cfg);
      if (res.supported) return res.config || cfg;
    } catch {
      // try next candidate
    }
  }
  return null;
}

async function renderVisualizerWebCodecs(opts: {
  audioBuffer: AudioBuffer;
  mode: VisualizerVideoMode;
  spec: CompositionSpec;
  isPlaying?: boolean;
  onProgress?: (pct: number) => void;
}): Promise<Uint8Array> {
  const { audioBuffer, mode, spec, isPlaying = false, onProgress } = opts;
  const width = 640;
  const height = 360;
  const fps = 15;
  const opusSr = 48000;

  const [videoChoice, audioConfig] = await Promise.all([
    pickSupportedVideoConfig(width, height, fps),
    pickSupportedAudioConfig(opusSr),
  ]);
  if (!videoChoice || !audioConfig) {
    throw new Error('WebCodecs VP8/VP9/Opus unsupported in this browser.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false }) || canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const packets: WebmEncodedPacket[] = [];
  let opusCodecPrivate: Uint8Array | undefined;
  let encodeErr: unknown = null;

  const videoEncoder = new VideoEncoder({
    output: (chunk) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      packets.push({
        trackNumber: 1,
        timestampMs: Math.round(chunk.timestamp / 1000),
        isKey: chunk.type === 'key',
        data,
      });
    },
    error: (err) => {
      encodeErr = err;
    },
  });

  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => {
      if (!opusCodecPrivate && meta?.decoderConfig?.description) {
        const desc = meta.decoderConfig.description;
        opusCodecPrivate =
          desc instanceof ArrayBuffer
            ? new Uint8Array(desc.slice(0))
            : ArrayBuffer.isView(desc)
              ? new Uint8Array(desc.buffer.slice(desc.byteOffset, desc.byteOffset + desc.byteLength))
              : undefined;
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      packets.push({
        trackNumber: 2,
        timestampMs: Math.round(chunk.timestamp / 1000),
        isKey: true,
        data,
      });
    },
    error: (err) => {
      encodeErr = err;
    },
  });

  videoEncoder.configure(videoChoice.config);
  audioEncoder.configure(audioConfig);

  const srcSr = audioBuffer.sampleRate;
  const srcLeft = audioBuffer.getChannelData(0);
  const srcRight = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : srcLeft;
  const normGain = measureBufferPeakGain(srcLeft, srcRight);

  // Stream stereo audio directly in 1-second (48,000-sample) chunks instead of 3,200 tiny chunks
  const ratio = srcSr / opusSr;
  const totalOutSamples = Math.ceil(srcLeft.length / ratio);
  const maxSrcIdx = srcLeft.length - 1;
  const chunkFrames = opusSr; // 1.0s
  const planarScratch = new Float32Array(chunkFrames * 2);

  for (let outPos = 0; outPos < totalOutSamples; outPos += chunkFrames) {
    if (encodeErr) throw encodeErr;
    const count = Math.min(chunkFrames, totalOutSamples - outPos);
    const buf = count === chunkFrames ? planarScratch : new Float32Array(count * 2);
    if (srcSr === opusSr) {
      for (let i = 0; i < count; i++) {
        const sIdx = outPos + i;
        buf[i] = clamp(srcLeft[sIdx] * normGain, -1, 1);
        buf[count + i] = clamp(srcRight[sIdx] * normGain, -1, 1);
      }
    } else {
      for (let i = 0; i < count; i++) {
        const pos = (outPos + i) * ratio;
        const i0 = Math.min(maxSrcIdx, pos | 0);
        const i1 = Math.min(maxSrcIdx, i0 + 1);
        const frac = pos - i0;
        buf[i] = clamp((srcLeft[i0] * (1 - frac) + srcLeft[i1] * frac) * normGain, -1, 1);
        buf[count + i] = clamp((srcRight[i0] * (1 - frac) + srcRight[i1] * frac) * normGain, -1, 1);
      }
    }
    const audioData = new AudioData({
      format: 'f32-planar',
      sampleRate: opusSr,
      numberOfChannels: 2,
      numberOfFrames: count,
      timestamp: Math.round((outPos / opusSr) * 1_000_000),
      data: buf,
    });
    audioEncoder.encode(audioData);
    audioData.close();
  }
  await audioEncoder.flush();
  audioEncoder.close();
  onProgress?.(12);

  // Render & encode video frames at peak speed with MessageChannel yields (zero setTimeout 4ms clamp)
  const durationSec = audioBuffer.duration;
  const totalFrames = Math.max(1, Math.ceil(durationSec * fps));
  const monoScratch = new Float32Array(2048);
  const peaks = new Float32Array(SPECTRUM_BARS);
  const smoothedBars = new Float32Array(SPECTRUM_BARS);
  const rawBars = new Float32Array(SPECTRUM_BARS);
  let drawCache: VisualizerDrawCache | undefined;

  const yieldIntervalMs = isPlaying ? 12 : 42;
  const maxQueueDepth = isPlaying ? 10 : 32;
  let lastYield = performance.now();

  for (let f = 0; f < totalFrames; f++) {
    if (encodeErr) throw encodeErr;
    const timeSec = f / fps;
    drawCache = drawVisualizerVideoFrame({
      ctx,
      width,
      height,
      mode,
      srcLeft,
      srcRight,
      monoScratch,
      sampleRate: srcSr,
      timeSec,
      durationSec,
      spec,
      peaks,
      smoothedBars,
      rawBars,
      cache: drawCache,
    });

    const frame = new VideoFrame(canvas, {
      timestamp: Math.round((f / fps) * 1_000_000),
      duration: Math.round(1_000_000 / fps),
    });
    videoEncoder.encode(frame, { keyFrame: f % (fps * 3) === 0 });
    frame.close();

    if (onProgress && (f & 7) === 0) {
      onProgress(clamp(12 + Math.round((f / totalFrames) * 84), 12, 96));
    }

    if (videoEncoder.encodeQueueSize > maxQueueDepth || performance.now() - lastYield >= yieldIntervalMs) {
      await yieldImmediate();
      lastYield = performance.now();
    }
  }

  await videoEncoder.flush();
  videoEncoder.close();
  if (encodeErr) throw encodeErr;

  onProgress?.(98);
  const webm = buildWebmFromPackets({
    width,
    height,
    sampleRate: opusSr,
    channels: 2,
    durationMs: Math.round(durationSec * 1000),
    videoCodecId: videoChoice.webmCodecId,
    opusCodecPrivate,
    packets,
  });
  onProgress?.(100);
  return webm;
}

async function renderVisualizerMediaRecorderFallback(opts: {
  audioBuffer: AudioBuffer;
  mode: VisualizerVideoMode;
  spec: CompositionSpec;
  onProgress?: (pct: number) => void;
}): Promise<Uint8Array> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('In-browser video export is unavailable in this browser.');
  }
  const { audioBuffer, mode, spec, onProgress } = opts;
  const width = 640;
  const height = 360;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false }) || canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioCtx();
  if (audioCtx.state === 'suspended') await audioCtx.resume();
  const dest = audioCtx.createMediaStreamDestination();
  const src = audioCtx.createBufferSource();
  src.buffer = audioBuffer;
  src.connect(dest);

  const canvasStream = canvas.captureStream(15);
  const combined = new MediaStream([...canvasStream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
  const chosenMime =
    ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm'].find((m) =>
      MediaRecorder.isTypeSupported(m)
    ) || 'video/webm';

  const recorder = new MediaRecorder(combined, {
    mimeType: chosenMime,
    videoBitsPerSecond: 900_000,
    audioBitsPerSecond: 128_000,
  });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const srcLeft = audioBuffer.getChannelData(0);
  const srcRight = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : srcLeft;
  const monoScratch = new Float32Array(2048);
  const peaks = new Float32Array(SPECTRUM_BARS);
  const smoothedBars = new Float32Array(SPECTRUM_BARS);
  const rawBars = new Float32Array(SPECTRUM_BARS);
  const durationSec = audioBuffer.duration;
  let drawCache: VisualizerDrawCache | undefined;

  const done = new Promise<Uint8Array>((resolve, reject) => {
    recorder.onstop = async () => {
      try {
        const ab = await new Blob(chunks, { type: chosenMime }).arrayBuffer();
        resolve(new Uint8Array(ab));
      } catch (e) {
        reject(e);
      }
    };
    recorder.onerror = () => reject(new Error('Visualizer recording failed.'));
  });

  const startCtxTime = audioCtx.currentTime;
  let rafId = 0;
  const tick = () => {
    const t = Math.min(durationSec, Math.max(0, audioCtx.currentTime - startCtxTime));
    drawCache = drawVisualizerVideoFrame({
      ctx,
      width,
      height,
      mode,
      srcLeft,
      srcRight,
      monoScratch,
      sampleRate: audioBuffer.sampleRate,
      timeSec: t,
      durationSec,
      spec,
      peaks,
      smoothedBars,
      rawBars,
      cache: drawCache,
    });
    if (onProgress) onProgress(clamp(Math.round((t / Math.max(0.5, durationSec)) * 98), 1, 98));
    rafId = window.requestAnimationFrame(tick);
  };

  recorder.start(250);
  src.start(0);
  tick();

  await new Promise<void>((resolve) => {
    src.onended = () => resolve();
    window.setTimeout(resolve, Math.ceil(durationSec * 1000) + 120);
  });

  window.cancelAnimationFrame(rafId);
  try {
    src.stop();
  } catch {
    // ignore
  }
  if (recorder.state !== 'inactive') recorder.stop();
  const out = await done;
  onProgress?.(100);
  await audioCtx.close().catch(() => {});
  return out;
}

/**
 * Renders a downloadable HD WebM video pairing the offline-mastered stereo audio
 * with a live-synchronized Tonewright Spectrum or Oscilloscope visualizer.
 * Uses WebCodecs (faster-than-realtime) with seamless MediaRecorder fallback.
 */
export async function exportVisualizerVideo(opts: {
  audioBuffer: AudioBuffer;
  mode: VisualizerVideoMode;
  spec: CompositionSpec;
  isPlaying?: boolean;
  onProgress?: (pct: number) => void;
}): Promise<{ bytes: Uint8Array; mimeType: string; extension: 'webm'; engine: 'webcodecs' | 'mediarecorder' }> {
  const canWebCodecs =
    typeof VideoEncoder === 'function' &&
    typeof AudioEncoder === 'function' &&
    typeof VideoFrame === 'function' &&
    typeof AudioData === 'function';

  if (canWebCodecs) {
    try {
      const bytes = await renderVisualizerWebCodecs(opts);
      return { bytes, mimeType: 'video/webm', extension: 'webm', engine: 'webcodecs' };
    } catch {
      // Fall through to MediaRecorder if codec profile is unsupported in this browser
    }
  }

  const bytes = await renderVisualizerMediaRecorderFallback(opts);
  return { bytes, mimeType: 'video/webm', extension: 'webm', engine: 'mediarecorder' };
}
