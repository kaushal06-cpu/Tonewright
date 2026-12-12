import { formatNotesToString } from './noteParser';
import { clamp, midiToName, mod12, NOTE_NAMES } from './theory';
import type { ExactChordBar, ExactNoteEvent, GenreId, ScaleId, TextureId } from '../types/music';

export interface AudioCharacterProfile {
  genre: GenreId;
  kit: string;
  drums: boolean;
  patches: {
    lead: string;
    chords: string;
    pad: string;
    arp: string;
    bass: string;
  };
  energy: number;
  brightness: number;
  space: number;
  percussiveness: number;
  spectralBrightness: number;
  bassWeight: number;
  medianMidi: number;
  pitchSpan: number;
  title: string;
  summary: string;
}

export interface DecodedAudioNotesResult {
  hasAudio: boolean;
  rmsLevel: number;
  durationSec: number;
  bpm: number;
  keyPc: number;
  scale: ScaleId;
  notes: ExactNoteEvent[];
  exactChords: ExactChordBar[];
  bars: number;
  notationText: string;
  audioProfile?: AudioCharacterProfile;
}

export interface VisualFrameStats {
  avgLuminance: number; // 0..1
  contrast: number; // 0..1
  warmRatio: number; // 0..1
  coolRatio: number; // 0..1
  greenRatio: number; // 0..1
  saturation: number; // 0..1
  edgeEnergy: number; // 0..1
  motionScore: number; // 0..1 (0 for single photo)
  dominantHex: string;
  aspectRatio: number;
  width: number;
  height: number;
  durationSec?: number;
  // Optional structural, spatial & temporal descriptors so distinct scenes with similar tint diverge cleanly
  topLuminance?: number;
  bottomLuminance?: number;
  centerEdgeDensity?: number;
  peripheryEdgeDensity?: number;
  verticalEdgeRatio?: number;
  horizontalEdgeRatio?: number;
  centerLuminance?: number;
  peripheryLuminance?: number;
  centerWarmRatio?: number;
  peripheryWarmRatio?: number;
  gridVariance?: number;
  pastelRatio?: number;
  hueEntropy?: number;
  temporalContrast?: number;
  luminanceTrend?: number;
  visualSignature?: number;
  fileName?: string;
}

export interface VisualMusicDirection {
  title: string;
  genre: GenreId;
  bpm: number;
  keyPc: number;
  scale: ScaleId;
  texture: TextureId;
  energy: number;
  brightness: number;
  space: number;
  drums: boolean;
  patches: {
    lead: string;
    chords: string;
    pad: string;
    arp: string;
    bass: string;
  };
  sceneSummary: string;
  promptText: string;
}

export interface ExtractedVideoMetadata {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  aspectLabel: 'landscape' | 'portrait' | 'square';
  hasAudio: boolean;
  audioRms: number;
  frameCount: number;
  motionScore: number;
}

export interface PreparedMediaPayload {
  kind: 'audio' | 'image' | 'video';
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  previewUrl: string;
  youtubeUrl?: string;
  thumbnailUrl?: string;
  decodedAudio?: DecodedAudioNotesResult;
  wavBase64?: string;
  imageBase64?: string;
  imageMimeType?: string;
  videoFrames?: { timeSec: number; base64: string; mimeType: string; previewDataUrl: string }[];
  videoMetadata?: ExtractedVideoMetadata;
  visualStats?: VisualFrameStats;
  visualDirection?: VisualMusicDirection;
}

// Krumhansl-Schmuckler pitch-class profiles
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function pearsonCorrelation(a: number[], b: number[]): number {
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < 12; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= 12;
  mb /= 12;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < 12; i++) {
    const xa = a[i] - ma;
    const xb = b[i] - mb;
    num += xa * xb;
    da += xa * xa;
    db += xb * xb;
  }
  const den = Math.sqrt(da * db);
  return den > 1e-9 ? num / den : 0;
}

function estimateKeyAndScale(notes: { midi: number; durSteps: number; vel: number }[]): {
  keyPc: number;
  scale: ScaleId;
} {
  if (!notes.length) return { keyPc: 0, scale: 'major' };
  const hist = new Array(12).fill(0);
  for (const n of notes) {
    hist[mod12(n.midi)] += Math.max(1, n.durSteps) * clamp(n.vel, 0.2, 1);
  }
  let bestScore = -Infinity;
  let bestKey = 0;
  let bestScale: ScaleId = 'major';

  for (let pc = 0; pc < 12; pc++) {
    const rot = new Array(12).fill(0);
    for (let i = 0; i < 12; i++) rot[i] = hist[(pc + i) % 12];
    const maj = pearsonCorrelation(rot, MAJOR_PROFILE);
    if (maj > bestScore) {
      bestScore = maj;
      bestKey = pc;
      bestScale = 'major';
    }
    const min = pearsonCorrelation(rot, MINOR_PROFILE);
    if (min > bestScore) {
      bestScore = min;
      bestKey = pc;
      bestScale = 'minor';
    }
  }

  // Refine modal or Bhairav cues if strong flat-2 / raised-7 or flat-7 profile appears
  const rotBest = new Array(12).fill(0);
  for (let i = 0; i < 12; i++) rotBest[i] = hist[(bestKey + i) % 12];
  if (bestScale === 'minor' && rotBest[9] > rotBest[8] * 1.35 && rotBest[10] > 0.1) {
    bestScale = 'dorian';
  } else if (bestScale === 'minor' && rotBest[1] > rotBest[2] * 1.4 && rotBest[4] > rotBest[3] * 1.3) {
    bestScale = 'bhairav';
  } else if (bestScale === 'minor' && rotBest[1] > rotBest[2] * 1.35) {
    bestScale = 'phrygian';
  } else if (bestScale === 'major' && rotBest[10] > rotBest[11] * 1.35) {
    bestScale = 'mixolydian';
  }

  return { keyPc: bestKey, scale: bestScale };
}

/**
 * Cleans and pre-conditions raw, rough, uneven, or noisy audio samples:
 * - DC removal + 75 Hz high-pass filter to remove rumble/wind/handling thumps
 * - Adaptive 20ms frame RMS normalization (soft compressor) so quiet passages stay clear
 */
function preconditionSamples(input: Float32Array, sampleRate: number): {
  cleaned: Float32Array;
  rms: number;
} {
  const len = input.length;
  const out = new Float32Array(len);
  if (!len) return { cleaned: out, rms: 0 };

  // Cascaded 2-stage 1-pole high-pass at ~80 Hz + DC initialization to remove rumble & thumps without startup spike
  const rc = 1 / (2 * Math.PI * 80);
  const dt = 1 / Math.max(8000, sampleRate);
  const alpha = rc / (rc + dt);

  let prevIn1 = input[0];
  let prevOut1 = 0;
  for (let i = 0; i < len; i++) {
    const x = input[i];
    const y = alpha * (prevOut1 + x - prevIn1);
    prevIn1 = x;
    prevOut1 = y;
    out[i] = y;
  }

  let prevIn2 = out[0];
  let prevOut2 = 0;
  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    const x = out[i];
    const y = alpha * (prevOut2 + x - prevIn2);
    prevIn2 = x;
    prevOut2 = y;
    out[i] = y;
    sumSq += y * y;
  }
  const overallRms = Math.sqrt(sumSq / len);
  if (overallRms < 0.0018) {
    return { cleaned: out, rms: overallRms };
  }

  // Smooth local envelope AGC (200ms window) to stabilize uneven recording dynamics even for soft notes
  const winHalf = Math.max(128, Math.floor(sampleRate * 0.1));
  const step = Math.max(64, Math.floor(sampleRate * 0.02));
  const frameGains: number[] = [];
  for (let i = 0; i < len; i += step) {
    let s = 0;
    let c = 0;
    const end = Math.min(len, i + winHalf);
    for (let j = Math.max(0, i - winHalf); j < end; j += 4) {
      const v = out[j];
      s += v * v;
      c++;
    }
    const localRms = Math.sqrt(s / Math.max(1, c));
    const minSignal = Math.max(0.004, overallRms * 0.05);
    const targetGain = localRms > minSignal ? clamp(0.24 / Math.max(0.012, localRms), 0.35, 8.0) : 0.6;
    frameGains.push(targetGain);
  }

  for (let i = 0; i < len; i++) {
    const fIdx = Math.min(frameGains.length - 1, Math.floor(i / step));
    const g = frameGains[fIdx];
    out[i] = Math.tanh(out[i] * g * 0.9);
  }
  return { cleaned: out, rms: overallRms };
}

/**
 * YIN fundamental frequency estimator over a slice starting at `offset`
 */
function yinPitchEstimate(
  samples: Float32Array,
  offset: number,
  winSize: number,
  sampleRate: number,
  minHz = 65,
  maxHz = 1320
): { freq: number; clarity: number } | null {
  const half = Math.floor(winSize / 2);
  if (offset + winSize >= samples.length) return null;

  const minTau = Math.max(8, Math.floor(sampleRate / maxHz));
  const maxTau = Math.min(half - 2, Math.floor(sampleRate / minHz));
  if (maxTau <= minTau + 2) return null;

  const diff = new Float32Array(maxTau + 1);
  // Check frame energy first
  let energy = 0;
  for (let i = 0; i < half; i++) {
    const v = samples[offset + i];
    energy += v * v;
  }
  const rms = Math.sqrt(energy / half);
  if (rms < 0.014) return null;

  for (let tau = minTau; tau <= maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < half; i++) {
      const d = samples[offset + i] - samples[offset + i + tau];
      sum += d * d;
    }
    diff[tau] = sum;
  }

  // Cumulative mean normalized difference function
  const cmndf = new Float32Array(maxTau + 1);
  cmndf[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    runningSum += diff[tau];
    cmndf[tau] = runningSum > 1e-9 ? (diff[tau] * tau) / runningSum : 1;
  }

  const threshold = 0.24;
  let tauEst = -1;
  for (let tau = minTau; tau < maxTau; tau++) {
    if (cmndf[tau] < threshold) {
      while (tau + 1 <= maxTau && cmndf[tau + 1] < cmndf[tau]) {
        tau++;
      }
      tauEst = tau;
      break;
    }
  }

  // Fallback global minimum if slightly rough/polyphonic
  if (tauEst === -1) {
    let minVal = 1;
    for (let tau = minTau; tau <= maxTau; tau++) {
      if (cmndf[tau] < minVal) {
        minVal = cmndf[tau];
        tauEst = tau;
      }
    }
    if (minVal > 0.36 || tauEst <= minTau) return null;
  }

  // Parabolic interpolation around tauEst
  let betterTau = tauEst;
  if (tauEst > minTau && tauEst < maxTau) {
    const s0 = cmndf[tauEst - 1];
    const s1 = cmndf[tauEst];
    const s2 = cmndf[tauEst + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-9) {
      betterTau = tauEst + (s2 - s0) / denom;
    }
  }

  const freq = sampleRate / Math.max(1, betterTau);
  if (freq < minHz || freq > maxHz) return null;
  return { freq, clarity: clamp(1 - cmndf[tauEst], 0, 1) };
}

function estimateBpmFromOnsets(
  cleaned: Float32Array,
  sampleRate: number
): number {
  const hop = Math.max(256, Math.floor(sampleRate * 0.02)); // ~20ms
  const numFrames = Math.floor(cleaned.length / hop);
  if (numFrames < 30) return 100;

  const env = new Float32Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    const start = f * hop;
    let sum = 0;
    for (let i = 0; i < hop; i++) {
      const v = cleaned[start + i];
      sum += v * v;
    }
    env[f] = Math.sqrt(sum / hop);
  }

  // Half-wave rectified onset flux
  const onset = new Float32Array(numFrames);
  for (let f = 1; f < numFrames; f++) {
    onset[f] = Math.max(0, env[f] - env[f - 1]);
  }

  const fps = sampleRate / hop;
  let bestBpm = 100;
  let bestCorr = -Infinity;

  for (let bpm = 64; bpm <= 168; bpm += 2) {
    const lag = Math.round((60 / bpm) * fps);
    if (lag <= 2 || lag >= numFrames - 2) continue;
    let corr = 0;
    for (let f = lag; f < numFrames; f++) {
      corr += onset[f] * onset[f - lag] + 0.5 * onset[f] * onset[Math.max(0, f - lag * 2)];
    }
    // Gentle bias toward common natural vocal/groove tempos 85..130 BPM
    const tempoPrior = 1 - Math.abs(bpm - 104) * 0.0022;
    const score = corr * tempoPrior;
    if (score > bestCorr) {
      bestCorr = score;
      bestBpm = bpm;
    }
  }
  return bestBpm;
}

function median3(a: number, b: number, c: number): number {
  if ((a <= b && b <= c) || (c <= b && b <= a)) return b;
  if ((b <= a && a <= c) || (c <= a && a <= b)) return a;
  return c;
}

/**
 * Decodes clean musical notes (MIDI pitch, quantized 16th steps, duration, velocity, key, scale, chords)
 * from raw mono audio samples — even rough, noisy, uneven, or multi-language recordings.
 */
export function decodeNotesFromSamples(
  samples: Float32Array,
  sampleRate: number,
  opts: { maxSeconds?: number } = {}
): DecodedAudioNotesResult {
  const maxSamples = Math.min(
    samples.length,
    Math.floor((opts.maxSeconds ?? 42) * sampleRate)
  );
  const sliced = maxSamples < samples.length ? samples.subarray(0, maxSamples) : samples;
  const durationSec = sliced.length / Math.max(8000, sampleRate);

  const { cleaned, rms } = preconditionSamples(sliced, sampleRate);
  if (rms < 0.002 || durationSec < 0.25) {
    return {
      hasAudio: false,
      rmsLevel: rms,
      durationSec,
      bpm: 100,
      keyPc: 0,
      scale: 'major',
      notes: [],
      exactChords: [],
      bars: 8,
      notationText: '',
    };
  }

  const bpm = estimateBpmFromOnsets(cleaned, sampleRate);
  const winSize = sampleRate >= 32000 ? 2048 : 1024;
  const hop = Math.max(256, Math.floor(sampleRate * 0.025)); // 25ms frame resolution

  interface PitchFrame {
    timeSec: number;
    midi: number | null;
    rms: number;
    clarity: number;
  }

  const frames: PitchFrame[] = [];
  for (let off = 0; off + winSize < cleaned.length; off += hop) {
    let e = 0;
    for (let i = 0; i < hop; i++) {
      const v = cleaned[off + i];
      e += v * v;
    }
    const frameRms = Math.sqrt(e / hop);
    const est = yinPitchEstimate(cleaned, off, winSize, sampleRate);
    const midiFloat = est ? 69 + 12 * Math.log2(est.freq / 440) : null;
    const midi = midiFloat !== null && Number.isFinite(midiFloat)
      ? clamp(Math.round(midiFloat), 36, 96)
      : null;
    frames.push({
      timeSec: off / sampleRate,
      midi,
      rms: frameRms,
      clarity: est?.clarity ?? 0,
    });
  }

  // Median-smooth valid MIDI pitches across 3 neighboring voiced frames to strip glitches/vibrato outliers
  const smoothedMidi: (number | null)[] = frames.map((f, i) => {
    if (f.midi === null) return null;
    const prev = frames[i - 1]?.midi;
    const next = frames[i + 1]?.midi;
    if (prev !== null && prev !== undefined && next !== null && next !== undefined) {
      return median3(prev, f.midi, next);
    }
    return f.midi;
  });

  // Group stable pitch runs into note events
  interface RawNote {
    startSec: number;
    endSec: number;
    midi: number;
    vel: number;
  }
  const rawNotes: RawNote[] = [];
  let cur: { startIdx: number; midi: number; peakRms: number; count: number } | null = null;

  for (let i = 0; i < frames.length; i++) {
    const m = smoothedMidi[i];
    const f = frames[i];
    if (m === null) {
      if (cur && cur.count >= 2) {
        rawNotes.push({
          startSec: frames[cur.startIdx].timeSec,
          endSec: frames[i - 1].timeSec + hop / sampleRate,
          midi: cur.midi,
          vel: clamp(0.48 + cur.peakRms * 1.4, 0.45, 0.94),
        });
      }
      cur = null;
      continue;
    }
    if (!cur) {
      cur = { startIdx: i, midi: m, peakRms: f.rms, count: 1 };
    } else if (m === cur.midi) {
      cur.count++;
      if (f.rms > cur.peakRms) cur.peakRms = f.rms;
    } else {
      if (cur.count >= 2) {
        rawNotes.push({
          startSec: frames[cur.startIdx].timeSec,
          endSec: frames[i - 1].timeSec + hop / sampleRate,
          midi: cur.midi,
          vel: clamp(0.48 + cur.peakRms * 1.4, 0.45, 0.94),
        });
      }
      cur = { startIdx: i, midi: m, peakRms: f.rms, count: 1 };
    }
  }
  if (cur && cur.count >= 2) {
    rawNotes.push({
      startSec: frames[cur.startIdx].timeSec,
      endSec: frames[frames.length - 1].timeSec + hop / sampleRate,
      midi: cur.midi,
      vel: clamp(0.48 + cur.peakRms * 1.4, 0.45, 0.94),
    });
  }

  // Merge ultra-brief same-pitch gaps (<70ms) caused by noisy breath/consonants
  const mergedRaw: RawNote[] = [];
  for (const rn of rawNotes) {
    const prev = mergedRaw[mergedRaw.length - 1];
    if (prev && prev.midi === rn.midi && rn.startSec - prev.endSec < 0.075) {
      prev.endSec = rn.endSec;
      prev.vel = Math.max(prev.vel, rn.vel);
    } else if (rn.endSec - rn.startSec >= 0.065) {
      mergedRaw.push({ ...rn });
    }
  }

  // Quantize to 16th-note grid anchored at first note onset
  const stepSec = 60 / (bpm * 4);
  const firstStart = mergedRaw.length ? mergedRaw[0].startSec : 0;
  const quantized: ExactNoteEvent[] = [];

  for (const rn of mergedRaw) {
    const relStart = Math.max(0, rn.startSec - firstStart);
    const step = Math.round(relStart / stepSec);
    const durSteps = clamp(Math.round((rn.endSec - rn.startSec) / stepSec), 1, 16);
    const prev = quantized[quantized.length - 1];
    if (prev && prev.step === step && prev.midi === rn.midi) {
      prev.durSteps = Math.max(prev.durSteps, durSteps);
      continue;
    }
    if (prev && prev.step === step && prev.midi !== rn.midi) {
      // Shift slightly to preserve rapid melodic articulation without overlapping same step
      quantized.push({
        step: step + 1,
        midi: rn.midi,
        durSteps,
        vel: Number(rn.vel.toFixed(2)),
        track: 'lead',
      });
    } else {
      quantized.push({
        step,
        midi: rn.midi,
        durSteps,
        vel: Number(rn.vel.toFixed(2)),
        track: 'lead',
      });
    }
  }

  const trimmed = quantized.slice(0, 128);
  const { keyPc, scale } = estimateKeyAndScale(trimmed);
  const maxStep = trimmed.reduce((m, n) => Math.max(m, n.step + n.durSteps), 16);
  const bars = clamp(Math.ceil(maxStep / 16 / 4) * 4, 8, 32);

  // Build simple diatonic bar-by-bar chord support from melodic pitch classes in each bar
  const exactChords: ExactChordBar[] = [];
  const barCount = Math.max(4, Math.min(bars, Math.ceil(maxStep / 16)));
  for (let b = 0; b < barCount; b++) {
    const barNotes = trimmed.filter((n) => n.step >= b * 16 && n.step < (b + 1) * 16);
    let rootPc = keyPc;
    let isMinor = scale === 'minor' || scale === 'dorian' || scale === 'phrygian';
    if (barNotes.length > 0) {
      const pcWeight = new Array(12).fill(0);
      for (const n of barNotes) pcWeight[mod12(n.midi)] += n.durSteps;
      let bestPc = keyPc;
      let bestW = -1;
      for (let pc = 0; pc < 12; pc++) {
        if (pcWeight[pc] > bestW) {
          bestW = pcWeight[pc];
          bestPc = pc;
        }
      }
      rootPc = bestPc;
      isMinor = mod12(rootPc - keyPc) === 2 || mod12(rootPc - keyPc) === 4 || mod12(rootPc - keyPc) === 9 || (scale === 'minor' && rootPc === keyPc);
    }
    const ints = isMinor ? [0, 3, 7] : [0, 4, 7];
    const name = `${NOTE_NAMES[rootPc]}${isMinor ? 'm' : ''}`;
    exactChords.push({ bar: b, rootPc, ints, name });
  }

  const notationText = formatNotesToString(trimmed, 2);
  const audioProfile = computeAudioProfile(cleaned, sampleRate, bpm, scale, keyPc, trimmed);

  return {
    hasAudio: trimmed.length > 0 || rms >= 0.0025,
    rmsLevel: rms,
    durationSec,
    bpm,
    keyPc,
    scale,
    notes: trimmed,
    exactChords,
    bars,
    notationText,
    audioProfile,
  };
}

function computeAudioProfile(
  cleaned: Float32Array,
  sampleRate: number,
  bpm: number,
  scale: ScaleId,
  keyPc: number,
  notes: ExactNoteEvent[]
): AudioCharacterProfile {
  const len = cleaned.length;
  const dt = 1 / Math.max(8000, sampleRate);
  const rcLp = 1 / (2 * Math.PI * 190);
  const alphaLp = dt / (rcLp + dt);

  let energySum = 0;
  let diffSum = 0;
  let lpSum = 0;
  let lp = 0;
  let zeroCross = 0;
  let prev = len > 0 ? cleaned[0] : 0;

  for (let i = 0; i < len; i++) {
    const x = cleaned[i];
    energySum += x * x;
    const d = x - prev;
    diffSum += d * d;
    lp += alphaLp * (x - lp);
    lpSum += lp * lp;
    if ((x >= 0 && prev < 0) || (x < 0 && prev >= 0)) zeroCross++;
    prev = x;
  }

  const totalEnergy = Math.max(1e-7, energySum);
  const diffRatio = Math.sqrt(diffSum / totalEnergy);
  const zcrHz = (zeroCross / Math.max(1, len)) * (sampleRate * 0.5);
  const spectralBrightness = clamp(diffRatio * 0.45 + clamp(zcrHz / 1800, 0, 1) * 0.55, 0.12, 0.95);
  const bassWeight = clamp((lpSum / totalEnergy) * 1.45, 0.08, 0.95);

  // Measure 20ms onset crest / transient percussiveness
  const hop = Math.max(256, Math.floor(sampleRate * 0.02));
  const numFrames = Math.floor(len / hop);
  let onsetFluxSum = 0;
  let rmsSum = 0;
  let sharpHits = 0;
  let prevRms = 0;
  for (let f = 0; f < numFrames; f++) {
    let s = 0;
    const off = f * hop;
    for (let i = 0; i < hop; i++) {
      const v = cleaned[off + i];
      s += v * v;
    }
    const r = Math.sqrt(s / hop);
    rmsSum += r;
    const flux = Math.max(0, r - prevRms);
    onsetFluxSum += flux;
    if (f > 0 && flux > Math.max(0.028, prevRms * 0.55)) sharpHits++;
    prevRms = r;
  }
  const fluxRatio = rmsSum > 1e-6 ? onsetFluxSum / rmsSum : 0;
  const hitDensity = numFrames > 1 ? sharpHits / numFrames : 0;
  const percussiveness = clamp(fluxRatio * 1.65 + hitDensity * 0.9, 0.08, 0.95);

  const sortedMidis = notes.map((n) => n.midi).sort((a, b) => a - b);
  const medianMidi = sortedMidis.length ? sortedMidis[Math.floor(sortedMidis.length / 2)] : 60;
  const pitchSpan = sortedMidis.length ? sortedMidis[sortedMidis.length - 1] - sortedMidis[0] : 12;
  const noteRate = notes.length / Math.max(1, len / sampleRate);

  let genre: GenreId = 'neosoul';
  let kit = 'lofi';
  let drums = true;
  let title = `Decoded ${NOTE_NAMES[keyPc]} Motif`;
  let patches = {
    lead: 'piano',
    chords: 'piano',
    pad: 'strings',
    arp: 'harp',
    bass: 'upright',
  };

  if (scale === 'bhairav' || scale === 'todi' || scale === 'purvi') {
    genre = 'hindustani';
    kit = percussiveness > 0.34 ? 'tabla' : '';
    drums = percussiveness > 0.32;
    title = `${NOTE_NAMES[keyPc]} Raga Transcription`;
    patches = {
      lead: medianMidi >= 67 ? 'bansuri' : 'sitar',
      chords: 'santoor',
      pad: 'shrutibox',
      arp: 'tanpura',
      bass: 'surbahar',
    };
  } else if (percussiveness >= 0.44 && bassWeight >= 0.4 && bpm >= 102) {
    genre = bpm >= 122 ? 'house' : 'afrobeat';
    kit = bpm >= 122 ? 'electro' : 'djembe';
    drums = true;
    title = bpm >= 122 ? 'Pulse Drive Transcription' : 'Rhythmic Pocket Decode';
    patches =
      bpm >= 122
        ? { lead: spectralBrightness > 0.55 ? 'sawlead' : 'epiano', chords: 'pluck', pad: 'warmpad', arp: 'saw', bass: 'sub808' }
        : { lead: 'marimba', chords: 'clavinet', pad: 'brass', arp: 'kalimba', bass: 'bassguitar' };
  } else if (percussiveness >= 0.42 && bpm < 102) {
    genre = 'boombap';
    kit = 'dusty';
    drums = true;
    title = 'Beat & Chord Decode';
    patches = {
      lead: medianMidi >= 68 ? 'flute' : 'sax',
      chords: 'epiano',
      pad: 'strings',
      arp: 'vibraphone',
      bass: bassWeight > 0.46 ? 'sub808' : 'upright',
    };
  } else if (spectralBrightness >= 0.56 && (bpm >= 112 || noteRate >= 2.2)) {
    genre = scale === 'minor' || scale === 'phrygian' ? 'synthwave' : 'pop';
    kit = genre === 'synthwave' ? 'retro' : 'electro';
    drums = percussiveness > 0.24;
    title = genre === 'synthwave' ? 'Bright Pulse Lead' : 'Radiant Melody Decode';
    patches =
      genre === 'synthwave'
        ? { lead: 'sawlead', chords: 'supersaw', pad: 'warmpad', arp: 'bell', bass: 'reese' }
        : { lead: medianMidi >= 69 ? 'flute' : 'acousticguitar', chords: 'piano', pad: 'choir', arp: 'marimba', bass: 'bassguitar' };
  } else if (percussiveness < 0.28 && spectralBrightness < 0.48 && (bpm <= 96 || bassWeight >= 0.36)) {
    genre = 'classical';
    kit = '';
    drums = false;
    title = medianMidi < 58 ? 'Chamber Cello Study' : 'Acoustic Solo Transcription';
    patches = {
      lead: medianMidi < 58 ? 'cello' : medianMidi >= 68 ? 'violin' : 'nylon',
      chords: 'piano',
      pad: 'strings',
      arp: 'harp',
      bass: 'cello',
    };
  } else if (scale === 'dorian' || scale === 'mixolydian' || bpm < 98) {
    genre = spectralBrightness > 0.48 ? 'jazz' : 'neosoul';
    kit = 'jazz';
    drums = percussiveness > 0.26;
    title = `${NOTE_NAMES[keyPc]} Expressive Session`;
    patches = {
      lead: medianMidi >= 68 ? 'clarinet' : 'sax',
      chords: 'epiano',
      pad: 'warmpad',
      arp: 'vibraphone',
      bass: 'upright',
    };
  } else {
    genre = 'cinematic';
    kit = percussiveness > 0.3 ? 'cinema' : '';
    drums = percussiveness > 0.3;
    title = `${NOTE_NAMES[keyPc]} Theme Arrangement`;
    patches = {
      lead: medianMidi >= 66 ? 'violin' : 'frenchhorn',
      chords: 'strings',
      pad: 'choir',
      arp: 'piano',
      bass: 'cello',
    };
  }

  const energy = clamp(0.28 + percussiveness * 0.48 + clamp((bpm - 68) / 110, 0, 0.28), 0.22, 0.92);
  const brightness = clamp(0.48 + spectralBrightness * 0.36, 0.42, 0.88);
  const space = clamp(0.56 - percussiveness * 0.26, 0.24, 0.72);
  const summary = `${notes.length} decoded notes in ${NOTE_NAMES[keyPc]} ${scale} at ${bpm} BPM (brightness ${Math.round(spectralBrightness * 100)}%, bass ${Math.round(bassWeight * 100)}%, transient punch ${Math.round(percussiveness * 100)}%); arranged for ${patches.lead}, ${patches.chords}, and ${patches.bass}.`;

  return {
    genre,
    kit,
    drums,
    patches,
    energy,
    brightness,
    space,
    percussiveness: Number(percussiveness.toFixed(2)),
    spectralBrightness: Number(spectralBrightness.toFixed(2)),
    bassWeight: Number(bassWeight.toFixed(2)),
    medianMidi,
    pitchSpan,
    title,
    summary,
  };
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

/**
 * Downsamples & normalizes audio into a compact 16kHz mono 16-bit WAV base64 string
 * suitable for fast multimodal analysis by Gemini even when original upload was video or large MP3.
 */
export function encodeMonoWavBase64(
  samples: Float32Array,
  sourceSampleRate: number,
  targetSampleRate = 16000,
  maxSeconds = 24
): string {
  const maxIn = Math.min(samples.length, Math.floor(maxSeconds * sourceSampleRate));
  const ratio = Math.max(1, sourceSampleRate / targetSampleRate);
  const outLen = Math.max(1, Math.floor(maxIn / ratio));
  const { cleaned } = preconditionSamples(samples.subarray(0, maxIn), sourceSampleRate);

  const down = new Float32Array(outLen);
  let peak = 0;
  for (let i = 0; i < outLen; i++) {
    const idx = Math.min(cleaned.length - 1, Math.floor(i * ratio));
    const v = cleaned[idx];
    down[i] = v;
    if (Math.abs(v) > peak) peak = Math.abs(v);
  }
  const norm = peak > 0.01 ? 0.9 / peak : 1;

  const dataSize = outLen * 2;
  const bytes = new Uint8Array(44 + dataSize);
  const view = new DataView(bytes.buffer);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let p = 44;
  for (let i = 0; i < outLen; i++) {
    const s = clamp(down[i] * norm, -1, 1);
    view.setInt16(p, Math.round(s * 32767), true);
    p += 2;
  }

  return uint8ToBase64(bytes);
}

/**
 * Pure heuristic visual-to-music direction generator derived from image / multi-frame video stats
 * (used both as visual context for Gemini and as instant offline/fallback scoring).
 */
export function classifyVisualFeatures(stats: VisualFrameStats): VisualMusicDirection {
  const {
    avgLuminance,
    contrast,
    warmRatio,
    coolRatio,
    greenRatio,
    saturation,
    edgeEnergy,
    motionScore,
    topLuminance,
    bottomLuminance,
    centerEdgeDensity,
    peripheryEdgeDensity,
    verticalEdgeRatio,
    horizontalEdgeRatio,
    centerLuminance,
    peripheryLuminance,
    centerWarmRatio,
    peripheryWarmRatio,
    gridVariance,
    pastelRatio,
    hueEntropy,
    temporalContrast,
    luminanceTrend,
    visualSignature,
  } = stats;

  const isDark = avgLuminance < 0.34;
  const isBright = avgLuminance > 0.62;
  const isVibrant = saturation > 0.48;
  const isWarm = warmRatio > coolRatio + 0.08;
  const isCool = coolRatio > warmRatio + 0.08;
  const isNatureGreen = greenRatio > 0.34;
  const isFast = motionScore > 0.22 || (edgeEnergy > 0.42 && contrast > 0.45);

  const hasSpatialStats =
    centerEdgeDensity !== undefined ||
    verticalEdgeRatio !== undefined ||
    hueEntropy !== undefined ||
    topLuminance !== undefined;

  const focusRatio =
    centerEdgeDensity !== undefined && peripheryEdgeDensity !== undefined
      ? centerEdgeDensity / Math.max(0.04, peripheryEdgeDensity)
      : 1;
  const isSubjectFocused = focusRatio > 1.32 && (centerEdgeDensity ?? 0) > 0.16;
  const isArchitecturalVertical =
    verticalEdgeRatio !== undefined &&
    horizontalEdgeRatio !== undefined &&
    verticalEdgeRatio > horizontalEdgeRatio * 1.25 &&
    edgeEnergy > 0.24;
  const isLayeredHorizon =
    topLuminance !== undefined &&
    bottomLuminance !== undefined &&
    Math.abs(topLuminance - bottomLuminance) > 0.14 &&
    horizontalEdgeRatio !== undefined &&
    horizontalEdgeRatio >= (verticalEdgeRatio ?? 0) * 0.92;
  const isIntricateDetail = edgeEnergy > 0.34 && (hueEntropy ?? 0.5) > 0.52;
  const isDynamicCutVideo = (temporalContrast ?? 0) > 0.09 || motionScore > 0.28;
  const isMonochromeStudy = saturation < 0.15 && contrast > 0.26;
  const isCenterLit =
    centerLuminance !== undefined &&
    peripheryLuminance !== undefined &&
    centerLuminance > peripheryLuminance + 0.09;
  const isWarmSubjectCoolBg =
    centerWarmRatio !== undefined &&
    peripheryWarmRatio !== undefined &&
    centerWarmRatio > peripheryWarmRatio + 0.14;
  const isBusyEnvironment = (gridVariance ?? 0.02) > 0.045;
  const sigOffset = visualSignature !== undefined ? Math.floor(Math.abs(visualSignature)) % 5 : 0;

  let genre: GenreId = 'cinematic';
  let bpm = 92;
  let keyPc = 0;
  let scale: ScaleId = 'major';
  let texture: TextureId = 'none';
  let drums = true;
  let title = 'Visual Reverie';
  let patches = {
    lead: 'piano',
    chords: 'strings',
    pad: 'warmpad',
    arp: 'harp',
    bass: 'upright',
  };
  let sceneSummary = '';

  if (isDark && isVibrant && isFast) {
    if (hasSpatialStats && isSubjectFocused && !isArchitecturalVertical && !isDynamicCutVideo) {
      genre = 'neosoul';
      bpm = 96 + sigOffset * 2;
      keyPc = 5;
      scale = 'minor';
      drums = true;
      title = 'Velvet Spotlight Stage';
      patches = { lead: 'sax', chords: 'epiano', pad: 'strings', arp: 'vibraphone', bass: 'fretless' };
      sceneSummary = 'Focused subject lit against a deep vibrant backdrop; scored with expressive saxophone lead, warm keys, and pocketed bass.';
    } else if (hasSpatialStats && isIntricateDetail && isArchitecturalVertical) {
      genre = 'cinematic';
      bpm = Math.round(clamp(112 + motionScore * 38, 110, 144));
      keyPc = 7;
      scale = 'harmonic';
      drums = true;
      title = 'Metropolis Skyline Pulse';
      patches = { lead: 'violin', chords: 'brass', pad: 'strings', arp: 'marimba', bass: 'cello' };
      sceneSummary = 'Towering structured silhouette lit vibrantly at night; scored with orchestral momentum, crisp rhythmic percussion, and rising strings.';
    } else {
      genre = 'synthwave';
      bpm = Math.round(clamp(108 + motionScore * 42, 108, 134));
      keyPc = 9; // A minor
      scale = 'minor';
      drums = true;
      title = 'Neon Night Motion';
      patches = { lead: 'sawlead', chords: 'supersaw', pad: 'warmpad', arp: 'saw', bass: 'reese' };
      sceneSummary = 'High-contrast vivid night visuals with dynamic visual energy; scored with driving retro-electronic motion and warm analog bass.';
    }
  } else if (isDark && isCool) {
    if (hasSpatialStats && isArchitecturalVertical) {
      genre = 'classical';
      bpm = Math.round(clamp(76 + motionScore * 26, 72, 108));
      keyPc = 0; // C minor
      scale = 'harmonic';
      texture = 'none';
      drums = isDynamicCutVideo;
      title = 'Nocturne Cathedral';
      patches = { lead: 'cello', chords: 'harpsichord', pad: 'pipeorgan', arp: 'harp', bass: 'cello' };
      sceneSummary = 'Tall geometric structure emerging from deep indigo twilight; scored with chamber cello, harpsichord counterpoint, and resonant organ depth.';
    } else if (hasSpatialStats && isSubjectFocused && saturation > 0.25) {
      genre = 'jazz';
      bpm = Math.round(clamp(82 + sigOffset * 3, 78, 104));
      keyPc = 3; // Eb / Dorian
      scale = 'dorian';
      texture = 'none';
      drums = true;
      title = 'Blue Hour Portrait';
      patches = { lead: 'clarinet', chords: 'piano', pad: 'strings', arp: 'vibraphone', bass: 'upright' };
      sceneSummary = 'Intimate foreground subject framed in cool evening light; scored with lyrical clarinet, acoustic piano voicings, and brushed upright bass.';
    } else if (hasSpatialStats && isLayeredHorizon && motionScore > 0.14) {
      genre = 'cinematic';
      bpm = Math.round(clamp(88 + motionScore * 32, 84, 118));
      keyPc = 7; // G minor
      scale = 'minor';
      texture = 'ocean';
      drums = true;
      title = 'Deep Current Drift';
      patches = { lead: 'frenchhorn', chords: 'strings', pad: 'cello', arp: 'piano', bass: 'cello' };
      sceneSummary = 'Sweeping open dark horizon in steady motion; scored with expansive orchestral strings, noble horn lines, and ocean swell.';
    } else {
      genre = 'ambient';
      bpm = Math.round(clamp(68 + motionScore * 30, 66, 88));
      keyPc = 2; // D minor
      scale = 'dorian';
      texture = 'rain';
      drums = motionScore > 0.14;
      title = 'Midnight Mist';
      patches = { lead: 'bansuri', chords: 'epiano', pad: 'glasspad', arp: 'kalimba', bass: 'sinebass' };
      sceneSummary = 'Deep cool nocturnal atmosphere; scored with spacious nocturnal pads, modal melody, and gentle mist ambience.';
    }
  } else if (isNatureGreen && !isFast) {
    if (hasSpatialStats && (isSubjectFocused || isArchitecturalVertical)) {
      genre = 'carnatic';
      bpm = 84 + sigOffset * 2;
      keyPc = 2;
      scale = 'major';
      texture = 'none';
      drums = (hueEntropy ?? 0) > 0.62;
      title = 'Banyan Courtyard';
      patches = { lead: 'veena', chords: 'harmonium', pad: 'shrutibox', arp: 'tanpura', bass: 'surbahar' };
      sceneSummary = 'Distinct focal architecture and intricate detail nestled inside lush greenery; scored with resonant plucked veena, tanpura drone, and acoustic warmth.';
    } else {
      genre = 'ambient';
      bpm = 78;
      keyPc = 7; // G major / lydian
      scale = 'lydian';
      texture = 'wind';
      drums = false;
      title = 'Emerald Canopy';
      patches = { lead: 'flute', chords: 'acousticguitar', pad: 'strings', arp: 'harp', bass: 'upright' };
      sceneSummary = 'Lush natural foliage and calm daylight tone; scored with lyrical acoustic flute, strings, and gentle breeze texture.';
    }
  } else if (isCool && !isDark && saturation > 0.25) {
    if (hasSpatialStats && isSubjectFocused && edgeEnergy > 0.28) {
      genre = 'classical';
      bpm = 88 + sigOffset * 3;
      keyPc = 9;
      scale = 'major';
      texture = 'none';
      drums = false;
      title = 'Cerulean Study';
      patches = { lead: 'violin', chords: 'piano', pad: 'cello', arp: 'harp', bass: 'cello' };
      sceneSummary = 'Crisp central subject surrounded by clear sky or azure framing; scored with expressive solo violin and chamber piano.';
    } else {
      genre = 'bossa';
      bpm = Math.round(clamp(96 + motionScore * 32, 90, 122));
      keyPc = 5; // F major
      scale = 'major';
      texture = 'ocean';
      drums = true;
      title = 'Coastal Horizon';
      patches = { lead: 'panflute', chords: 'nylon', pad: 'warmpad', arp: 'kalimba', bass: 'upright' };
      sceneSummary = 'Open sky or coastal cool tones; scored with breezy nylon guitar chords, melodic wind, and soft shoreline wash.';
    }
  } else if (isWarm && !isFast) {
    if (hasSpatialStats && isArchitecturalVertical) {
      genre = 'jazz';
      bpm = 86 + sigOffset * 3;
      keyPc = 5;
      scale = 'mixolydian';
      texture = 'none';
      drums = true;
      title = 'Terracotta Promenade';
      patches = { lead: 'trumpet', chords: 'nylon', pad: 'accordion', arp: 'oud', bass: 'upright' };
      sceneSummary = 'Sunlit vertical stone architecture bathed in warm amber hues; scored with muted trumpet, acoustic nylon strums, and walking upright bass.';
    } else if (hasSpatialStats && isSubjectFocused && !isLayeredHorizon) {
      genre = 'hindustani';
      bpm = 74 + sigOffset * 2;
      keyPc = 2;
      scale = 'bhairav';
      texture = 'none';
      drums = (hueEntropy ?? 0) > 0.65;
      title = 'Golden Sanctum Portrait';
      patches = { lead: 'bansuri', chords: 'harmonium', pad: 'shrutibox', arp: 'tanpura', bass: 'surbahar' };
      sceneSummary = 'Intimate golden focal subject illuminated in warm light; scored with soulful bamboo bansuri, harmonium breath, and tanpura stillness.';
    } else if (hasSpatialStats && isBusyEnvironment && avgLuminance > 0.45 && !isLayeredHorizon) {
      genre = 'bossa';
      bpm = 96 + sigOffset * 2;
      keyPc = 0;
      scale = 'major';
      texture = 'none';
      drums = true;
      title = 'Sunlit Acoustic Gathering';
      patches = { lead: 'acousticguitar', chords: 'nylon', pad: 'strings', arp: 'marimba', bass: 'upright' };
      sceneSummary = 'Richly textured warm interior or courtyard scene; scored with organic acoustic guitar fingerpicking, warm marimba, and upright bass.';
    } else if (hasSpatialStats && isWarmSubjectCoolBg) {
      genre = 'neosoul';
      bpm = 88 + sigOffset * 2;
      keyPc = 7;
      scale = 'dorian';
      texture = 'none';
      drums = true;
      title = 'Amber Spotlight Mood';
      patches = { lead: 'sax', chords: 'epiano', pad: 'warmpad', arp: 'kalimba', bass: 'fretless' };
      sceneSummary = 'Warm foreground figure set against a cooler ambient field; scored with silky sax phrasing, Rhodes harmony, and fretless bass.';
    } else {
      genre = 'hindustani';
      bpm = 82;
      keyPc = 4; // E
      scale = 'lydian';
      texture = 'none';
      drums = false;
      title = 'Golden Dusk Raga';
      patches = { lead: 'sitar', chords: 'santoor', pad: 'shrutibox', arp: 'tanpura', bass: 'surbahar' };
      sceneSummary = 'Warm amber and golden light; scored with expressive acoustic plucked strings and meditative twilight resonance.';
    }
  } else if (isFast || contrast > 0.48) {
    if (hasSpatialStats && isWarm && isIntricateDetail) {
      genre = 'afrobeat';
      bpm = Math.round(clamp(108 + motionScore * 24, 104, 136));
      keyPc = 7;
      scale = 'mixolydian';
      drums = true;
      title = 'Sunburst Festival Groove';
      patches = { lead: 'kora', chords: 'marimba', pad: 'brass', arp: 'kalimba', bass: 'bassguitar' };
      sceneSummary = 'Vibrant warm rhythmic scene packed with lively detail and movement; scored with cascading kora lines, brass stabs, and interlocking percussion.';
    } else if (hasSpatialStats && isMonochromeStudy) {
      genre = 'jazz';
      bpm = Math.round(clamp(94 + motionScore * 28, 90, 128));
      keyPc = 0;
      scale = 'minor';
      drums = true;
      title = 'Noir Contrast Motion';
      patches = { lead: 'tenor' in patches ? 'sax' : 'trumpet', chords: 'piano', pad: 'strings', arp: 'vibraphone', bass: 'upright' };
      sceneSummary = 'Crisp monochrome silhouette and dramatic shadow contrast; scored with expressive jazz brass, grand piano, and tight upright swing.';
    } else {
      genre = 'cinematic';
      bpm = Math.round(clamp(104 + motionScore * 55, 102, 140));
      keyPc = (luminanceTrend ?? 0) > 0.04 ? 0 : 2;
      scale = (luminanceTrend ?? 0) > 0.04 ? 'major' : 'minor';
      drums = true;
      title = 'Kinetic Horizon';
      patches = { lead: 'violin', chords: 'brass', pad: 'strings', arp: 'piano', bass: 'cello' };
      sceneSummary = 'Bold high-contrast composition with strong visual movement; scored with sweeping orchestral strings, percussion, and dramatic pulse.';
    }
  } else if (isBright) {
    if (hasSpatialStats && isLayeredHorizon && !isSubjectFocused) {
      genre = 'ambient';
      bpm = 76 + sigOffset * 2;
      keyPc = 5;
      scale = 'lydian';
      texture = 'wind';
      drums = false;
      title = 'Highland Alpenglow';
      patches = { lead: 'harp', chords: 'strings', pad: 'choir', arp: 'celesta', bass: 'cello' };
      sceneSummary = 'Open bright sky and panoramic pale horizon; scored with airy harp arpeggios, luminous choir shimmer, and calm harmonic expanse.';
    } else if (hasSpatialStats && (pastelRatio ?? 0) > 0.42 && !isBusyEnvironment) {
      genre = 'bossa';
      bpm = 94 + sigOffset * 2;
      keyPc = 2;
      scale = 'major';
      texture = 'none';
      drums = true;
      title = 'Soft Pastel Morning';
      patches = { lead: 'flute', chords: 'epiano', pad: 'strings', arp: 'kalimba', bass: 'upright' };
      sceneSummary = 'Soft pastel daylight with gentle clarity; scored with breezy flute melody, warm electric piano chords, and unhurried acoustic groove.';
    } else {
      genre = 'pop';
      bpm = 104 + sigOffset * 2;
      keyPc = 0; // C major
      scale = 'major';
      drums = true;
      title = 'Sunlit Canvas';
      patches = { lead: 'piano', chords: 'acousticguitar', pad: 'choir', arp: 'marimba', bass: 'bassguitar' };
      sceneSummary = 'Bright daylight clarity and uplifting colors; scored with crisp piano, acoustic guitar, and radiant major harmony.';
    }
  } else {
    if (hasSpatialStats && isSubjectFocused) {
      genre = 'classical';
      bpm = 74 + sigOffset * 2;
      keyPc = 9;
      scale = 'minor';
      texture = 'none';
      drums = false;
      title = 'Still Life Chamber';
      patches = { lead: 'nylon', chords: 'cello', pad: 'strings', arp: 'harp', bass: 'cello' };
      sceneSummary = 'Focused quiet composition in balanced natural tone; scored with intimate nylon guitar and expressive chamber strings.';
    } else if (hasSpatialStats && isMonochromeStudy) {
      genre = 'classical';
      bpm = 78 + sigOffset * 2;
      keyPc = 2;
      scale = 'minor';
      texture = 'none';
      drums = false;
      title = 'Silver Halide Ballad';
      patches = { lead: 'piano', chords: 'strings', pad: 'cello', arp: 'harp', bass: 'cello' };
      sceneSummary = 'Tonal monochrome study with subtle light falloff; scored with resonant solo concert piano and dark chamber strings.';
    } else if (hasSpatialStats && isCenterLit) {
      genre = 'neosoul';
      bpm = 86 + sigOffset * 2;
      keyPc = 5;
      scale = 'dorian';
      texture = 'none';
      drums = true;
      title = 'Center Frame Groove';
      patches = { lead: 'epiano', chords: 'epiano', pad: 'choir', arp: 'kalimba', bass: 'fretless' };
      sceneSummary = 'Balanced center-illuminated scene with clean visual depth; scored with warm Rhodes chords, choral air, and supple fretless bass.';
    } else {
      genre = 'neosoul';
      bpm = 84 + sigOffset * 2;
      keyPc = 5;
      scale = 'dorian';
      texture = 'none';
      drums = true;
      title = 'Still Frame Story';
      patches = { lead: 'epiano', chords: 'piano', pad: 'strings', arp: 'harp', bass: 'upright' };
      sceneSummary = 'Balanced intimate scene; scored with clean acoustic piano, electric piano voicings, and expressive melodic storytelling.';
    }
  }

  const promptText = `${sceneSummary} Genre: ${genre}, ${bpm} BPM in ${NOTE_NAMES[keyPc]} ${scale}, featuring ${patches.lead}, ${patches.chords}, ${patches.pad}, and ${patches.bass}${drums ? '' : ', no drums'}.`;

  return {
    title,
    genre,
    bpm,
    keyPc,
    scale,
    texture,
    energy: clamp(0.32 + motionScore * 0.55 + contrast * 0.25, 0.2, 0.92),
    brightness: clamp(0.42 + avgLuminance * 0.4, 0.35, 0.88),
    space: clamp(0.38 + (1 - motionScore) * 0.3, 0.25, 0.8),
    drums,
    patches,
    sceneSummary,
    promptText,
  };
}

function sampleCanvasPixelStats(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  prevRgb?: Uint8ClampedArray
): {
  stats: VisualFrameStats;
  rgbSample: Uint8ClampedArray;
  motionDelta: number;
} {
  const data = ctx.getImageData(0, 0, w, h).data;
  const totalPixels = w * h;
  let lumSum = 0;
  let lumSqSum = 0;
  let warmCount = 0;
  let coolCount = 0;
  let greenCount = 0;
  let satSum = 0;
  let edgeSum = 0;
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let motionSum = 0;

  let topLumSum = 0;
  let topCount = 0;
  let botLumSum = 0;
  let botCount = 0;
  let centerEdgeSum = 0;
  let centerCount = 0;
  let periphEdgeSum = 0;
  let periphCount = 0;
  let centerLumSum = 0;
  let periphLumSum = 0;
  let centerWarmCount = 0;
  let periphWarmCount = 0;
  let pastelCount = 0;
  let horizEdgeSum = 0;
  let vertEdgeSum = 0;
  const hueBins = new Array(12).fill(0);
  const gridSum = new Array(16).fill(0);
  const gridCount = new Array(16).fill(0);

  for (let y = 0; y < h; y++) {
    const ny = y / Math.max(1, h - 1);
    const gy = Math.min(3, Math.floor((y / Math.max(1, h)) * 4));
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = data[i] / 255;
      const g = data[i + 1] / 255;
      const b = data[i + 2] / 255;
      rSum += data[i];
      gSum += data[i + 1];
      bSum += data[i + 2];

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      lumSum += lum;
      lumSqSum += lum * lum;
      const sat = maxC > 0.01 ? (maxC - minC) / maxC : 0;
      satSum += sat;

      if (ny < 0.35) {
        topLumSum += lum;
        topCount++;
      } else if (ny > 0.65) {
        botLumSum += lum;
        botCount++;
      }

      const gx = Math.min(3, Math.floor((x / Math.max(1, w)) * 4));
      const gIdx = gy * 4 + gx;
      gridSum[gIdx] += lum;
      gridCount[gIdx]++;

      const isPxWarm = r > b + 0.08 && r >= g - 0.04;
      if (isPxWarm) warmCount++;
      if (b > r + 0.08) coolCount++;
      if (g > r + 0.05 && g > b + 0.03) greenCount++;
      if (lum > 0.65 && sat > 0.08 && sat < 0.45) pastelCount++;

      // Hue bin histogram for colorful/textured complexity differentiation
      if (sat > 0.12 && maxC - minC > 0.04) {
        let hue = 0;
        const delta = maxC - minC;
        if (maxC === r) hue = ((g - b) / delta) % 6;
        else if (maxC === g) hue = (b - r) / delta + 2;
        else hue = (r - g) / delta + 4;
        if (hue < 0) hue += 6;
        hueBins[Math.floor((hue / 6) * 12) % 12]++;
      }

      let localEdge = 0;
      if (x > 0) {
        const li = i - 4;
        const dx =
          (Math.abs(r - data[li] / 255) +
            Math.abs(g - data[li + 1] / 255) +
            Math.abs(b - data[li + 2] / 255)) /
          3;
        edgeSum += dx;
        vertEdgeSum += dx;
        localEdge += dx;
      }
      if (y > 0) {
        const ui = i - w * 4;
        const dy =
          (Math.abs(r - data[ui] / 255) +
            Math.abs(g - data[ui + 1] / 255) +
            Math.abs(b - data[ui + 2] / 255)) /
          3;
        horizEdgeSum += dy;
        localEdge += dy * 0.5;
      }

      const nx = x / Math.max(1, w - 1);
      if (nx >= 0.25 && nx <= 0.75 && ny >= 0.25 && ny <= 0.75) {
        centerEdgeSum += localEdge;
        centerLumSum += lum;
        if (isPxWarm) centerWarmCount++;
        centerCount++;
      } else {
        periphEdgeSum += localEdge;
        periphLumSum += lum;
        if (isPxWarm) periphWarmCount++;
        periphCount++;
      }

      if (prevRgb) {
        motionSum +=
          (Math.abs(data[i] - prevRgb[i]) +
            Math.abs(data[i + 1] - prevRgb[i + 1]) +
            Math.abs(data[i + 2] - prevRgb[i + 2])) /
          (3 * 255);
      }
    }
  }

  const avgLum = lumSum / totalPixels;
  const variance = Math.max(0, lumSqSum / totalPixels - avgLum * avgLum);
  const contrast = clamp(Math.sqrt(variance) * 2.5, 0, 1);

  const avgR = Math.round(rSum / totalPixels);
  const avgG = Math.round(gSum / totalPixels);
  const avgB = Math.round(bSum / totalPixels);
  const dominantHex = `#${avgR.toString(16).padStart(2, '0')}${avgG.toString(16).padStart(2, '0')}${avgB.toString(16).padStart(2, '0')}`;

  const totalHueCount = hueBins.reduce((s, v) => s + v, 0);
  let hueEntropy = 0;
  if (totalHueCount > 0) {
    for (const c of hueBins) {
      if (c > 0) {
        const p = c / totalHueCount;
        hueEntropy -= p * Math.log2(p);
      }
    }
    hueEntropy = clamp(hueEntropy / Math.log2(12), 0, 1);
  }

  let visualSignature = 0;
  let gridVarSum = 0;
  for (let gi = 0; gi < 16; gi++) {
    const gAvg = gridSum[gi] / Math.max(1, gridCount[gi]);
    const q = Math.round(gAvg * 7);
    visualSignature = (visualSignature * 31 + q) % 997;
    const gd = gAvg - avgLum;
    gridVarSum += gd * gd;
  }
  const gridVariance = Math.sqrt(gridVarSum / 16);

  return {
    stats: {
      avgLuminance: avgLum,
      contrast,
      warmRatio: warmCount / totalPixels,
      coolRatio: coolCount / totalPixels,
      greenRatio: greenCount / totalPixels,
      saturation: satSum / totalPixels,
      edgeEnergy: clamp((edgeSum / totalPixels) * 3.5, 0, 1),
      motionScore: prevRgb ? clamp((motionSum / totalPixels) * 3.2, 0, 1) : 0,
      dominantHex,
      aspectRatio: w / Math.max(1, h),
      width: w,
      height: h,
      topLuminance: topLumSum / Math.max(1, topCount),
      bottomLuminance: botLumSum / Math.max(1, botCount),
      centerEdgeDensity: clamp((centerEdgeSum / Math.max(1, centerCount)) * 3.2, 0, 1),
      peripheryEdgeDensity: clamp((periphEdgeSum / Math.max(1, periphCount)) * 3.2, 0, 1),
      verticalEdgeRatio: clamp((vertEdgeSum / totalPixels) * 3.5, 0, 1),
      horizontalEdgeRatio: clamp((horizEdgeSum / totalPixels) * 3.5, 0, 1),
      centerLuminance: centerLumSum / Math.max(1, centerCount),
      peripheryLuminance: periphLumSum / Math.max(1, periphCount),
      centerWarmRatio: centerWarmCount / Math.max(1, centerCount),
      peripheryWarmRatio: periphWarmCount / Math.max(1, periphCount),
      gridVariance,
      pastelRatio: pastelCount / totalPixels,
      hueEntropy,
      visualSignature,
    },
    rgbSample: new Uint8ClampedArray(data),
    motionDelta: prevRgb ? clamp((motionSum / totalPixels) * 3.2, 0, 1) : 0,
  };
}

function mixAudioBufferToMono(buf: AudioBuffer): Float32Array {
  const len = buf.length;
  const ch = buf.numberOfChannels;
  if (ch === 1) return buf.getChannelData(0);
  const mono = new Float32Array(len);
  for (let c = 0; c < ch; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) mono[i] += d[i] / ch;
  }
  return mono;
}

/**
 * Browser helper: prepares audio, video, or image files for deep multimodal & DSP analysis.
 */
export async function prepareUploadedMedia(file: File): Promise<PreparedMediaPayload> {
  const mime = (file.type || '').toLowerCase();
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const isImage = mime.startsWith('image/') || ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif'].includes(ext);
  const isVideo = mime.startsWith('video/') || ['mp4', 'webm', 'mov', 'm4v', 'mkv', 'ogv'].includes(ext);
  const kind: 'audio' | 'image' | 'video' = isImage ? 'image' : isVideo ? 'video' : 'audio';
  const previewUrl = URL.createObjectURL(file);

  if (kind === 'image') {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode uploaded photo.'));
      el.src = previewUrl;
    });

    const maxDim = 960;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(32, Math.round((img.naturalWidth || 320) * scale));
    const h = Math.max(32, Math.round((img.naturalHeight || 240) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable for image scanning.');
    ctx.drawImage(img, 0, 0, w, h);

    // Sample stats at compact 160px canvas for instant precision
    const statCanvas = document.createElement('canvas');
    statCanvas.width = 160;
    statCanvas.height = Math.max(48, Math.round((160 * h) / w));
    const statCtx = statCanvas.getContext('2d', { willReadFrequently: true })!;
    statCtx.drawImage(img, 0, 0, statCanvas.width, statCanvas.height);
    const { stats } = sampleCanvasPixelStats(statCtx, statCanvas.width, statCanvas.height);
    stats.width = img.naturalWidth || w;
    stats.height = img.naturalHeight || h;
    stats.fileName = file.name;

    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const imageBase64 = dataUrl.split(',')[1] || '';

    return {
      kind: 'image',
      fileName: file.name,
      mimeType: file.type || 'image/jpeg',
      sizeBytes: file.size,
      previewUrl,
      imageBase64,
      imageMimeType: 'image/jpeg',
      visualStats: stats,
      visualDirection: classifyVisualFeatures(stats),
    };
  }

  // Try extracting audio track for both audio files and video files
  let decodedAudio: DecodedAudioNotesResult | undefined;
  let wavBase64: string | undefined;
  try {
    const ab = await file.arrayBuffer();
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    try {
      const audioBuf = await ctx.decodeAudioData(ab.slice(0));
      const mono = mixAudioBufferToMono(audioBuf);
      decodedAudio = decodeNotesFromSamples(mono, audioBuf.sampleRate, { maxSeconds: 45 });
      if (decodedAudio.hasAudio) {
        wavBase64 = encodeMonoWavBase64(mono, audioBuf.sampleRate, 16000, 22);
      }
    } finally {
      await ctx.close().catch(() => {});
    }
  } catch {
    // Silent video or video container without audio stream
    decodedAudio = undefined;
  }

  if (kind === 'audio') {
    if (!decodedAudio || !decodedAudio.hasAudio) {
      throw new Error('No pitched audio signal detected in this file. Try uploading an MP3, WAV, M4A, or OGG with audible sound.');
    }
    return {
      kind: 'audio',
      fileName: file.name,
      mimeType: file.type || 'audio/wav',
      sizeBytes: file.size,
      previewUrl,
      decodedAudio,
      wavBase64,
    };
  }

  // Video: ALWAYS read metadata + scan frames across the timeline (essential for silent videos AND enriches scored videos!)
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.src = previewUrl;

  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Timed out loading video metadata.')), 12000);
    video.onloadedmetadata = () => {
      window.clearTimeout(timer);
      resolve();
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('Browser could not read this video format. Try MP4 or WebM.'));
    };
  });

  // Ensure mobile browsers decode the first frame buffer before seeking across keyframes
  if (video.readyState < 2) {
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(() => resolve(), 3500);
      const onReady = () => {
        window.clearTimeout(timer);
        video.removeEventListener('loadeddata', onReady);
        video.removeEventListener('canplay', onReady);
        resolve();
      };
      video.addEventListener('loadeddata', onReady);
      video.addEventListener('canplay', onReady);
      try {
        video.load();
      } catch {
        // already loading
      }
    });
  }

  const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 8;
  const vw = video.videoWidth || 640;
  const vh = video.videoHeight || 360;
  const maxFrameW = 400;
  const scale = Math.min(1, maxFrameW / Math.max(1, vw));
  const fw = Math.max(64, Math.round(vw * scale));
  const fh = Math.max(48, Math.round(vh * scale));

  const frameCanvas = document.createElement('canvas');
  frameCanvas.width = fw;
  frameCanvas.height = fh;
  const fCtx = frameCanvas.getContext('2d')!;

  const statCanvas = document.createElement('canvas');
  statCanvas.width = 128;
  statCanvas.height = Math.max(36, Math.round((128 * vh) / Math.max(1, vw)));
  const sCtx = statCanvas.getContext('2d', { willReadFrequently: true })!;

  const sampleFractions = [0.06, 0.22, 0.38, 0.54, 0.72, 0.88];
  const videoFrames: { timeSec: number; base64: string; mimeType: string; previewDataUrl: string }[] = [];
  const allStats: VisualFrameStats[] = [];
  let prevRgb: Uint8ClampedArray | undefined;
  let motionAccum = 0;
  let motionCount = 0;

  for (const frac of sampleFractions) {
    const t = clamp(durationSec * frac, 0.05, Math.max(0.05, durationSec - 0.05));
    if (Math.abs(video.currentTime - t) >= 0.025 || video.readyState < 2) {
      await new Promise<void>((resolve) => {
        const timeout = window.setTimeout(() => {
          video.removeEventListener('seeked', onSeeked);
          resolve();
        }, 2200);
        const onSeeked = () => {
          window.clearTimeout(timeout);
          video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        video.addEventListener('seeked', onSeeked);
        try {
          video.currentTime = t;
        } catch {
          window.clearTimeout(timeout);
          video.removeEventListener('seeked', onSeeked);
          resolve();
        }
      });
    }

    fCtx.drawImage(video, 0, 0, fw, fh);
    const previewDataUrl = frameCanvas.toDataURL('image/jpeg', 0.72);
    const base64 = previewDataUrl.split(',')[1] || '';
    videoFrames.push({ timeSec: Number(t.toFixed(2)), base64, mimeType: 'image/jpeg', previewDataUrl });

    sCtx.drawImage(video, 0, 0, statCanvas.width, statCanvas.height);
    const { stats, rgbSample, motionDelta } = sampleCanvasPixelStats(
      sCtx,
      statCanvas.width,
      statCanvas.height,
      prevRgb
    );
    if (prevRgb) {
      motionAccum += motionDelta;
      motionCount++;
    }
    prevRgb = rgbSample;
    allStats.push(stats);
  }

  const avgField = (fn: (s: VisualFrameStats) => number) =>
    allStats.reduce((sum, a) => sum + fn(a), 0) / Math.max(1, allStats.length);
  let lumVarianceSum = 0;
  const meanLum = avgField((s) => s.avgLuminance);
  for (const s of allStats) {
    const d = s.avgLuminance - meanLum;
    lumVarianceSum += d * d;
  }
  const temporalContrast = clamp(Math.sqrt(lumVarianceSum / Math.max(1, allStats.length)) * 2.5, 0, 1);
  const luminanceTrend =
    allStats.length >= 2
      ? clamp(allStats[allStats.length - 1].avgLuminance - allStats[0].avgLuminance, -1, 1)
      : 0;

  const avgVisualStats: VisualFrameStats = {
    avgLuminance: meanLum,
    contrast: avgField((a) => a.contrast),
    warmRatio: avgField((a) => a.warmRatio),
    coolRatio: avgField((a) => a.coolRatio),
    greenRatio: avgField((a) => a.greenRatio),
    saturation: avgField((a) => a.saturation),
    edgeEnergy: avgField((a) => a.edgeEnergy),
    motionScore: motionCount > 0 ? clamp(motionAccum / motionCount, 0, 1) : 0.15,
    dominantHex: allStats[Math.floor(allStats.length / 2)]?.dominantHex || '#2a303c',
    aspectRatio: vw / Math.max(1, vh),
    width: vw,
    height: vh,
    durationSec,
    topLuminance: avgField((a) => a.topLuminance ?? meanLum),
    bottomLuminance: avgField((a) => a.bottomLuminance ?? meanLum),
    centerEdgeDensity: avgField((a) => a.centerEdgeDensity ?? a.edgeEnergy),
    peripheryEdgeDensity: avgField((a) => a.peripheryEdgeDensity ?? a.edgeEnergy),
    verticalEdgeRatio: avgField((a) => a.verticalEdgeRatio ?? a.edgeEnergy),
    horizontalEdgeRatio: avgField((a) => a.horizontalEdgeRatio ?? a.edgeEnergy),
    centerLuminance: avgField((a) => a.centerLuminance ?? meanLum),
    peripheryLuminance: avgField((a) => a.peripheryLuminance ?? meanLum),
    centerWarmRatio: avgField((a) => a.centerWarmRatio ?? a.warmRatio),
    peripheryWarmRatio: avgField((a) => a.peripheryWarmRatio ?? a.warmRatio),
    gridVariance: avgField((a) => a.gridVariance ?? 0.02),
    pastelRatio: avgField((a) => a.pastelRatio ?? 0.1),
    hueEntropy: avgField((a) => a.hueEntropy ?? 0.4),
    temporalContrast,
    luminanceTrend,
    visualSignature: allStats.reduce((acc, s) => (acc * 17 + (s.visualSignature ?? 0)) % 997, 7),
    fileName: file.name,
  };

  const aspectLabel: ExtractedVideoMetadata['aspectLabel'] =
    vw > vh * 1.1 ? 'landscape' : vh > vw * 1.1 ? 'portrait' : 'square';

  const videoMetadata: ExtractedVideoMetadata = {
    fileName: file.name,
    mimeType: file.type || 'video/mp4',
    sizeBytes: file.size,
    durationSec: Number(durationSec.toFixed(2)),
    width: vw,
    height: vh,
    aspectLabel,
    hasAudio: Boolean(decodedAudio?.hasAudio),
    audioRms: decodedAudio?.rmsLevel ?? 0,
    frameCount: videoFrames.length,
    motionScore: Number(avgVisualStats.motionScore.toFixed(2)),
  };

  return {
    kind: 'video',
    fileName: file.name,
    mimeType: file.type || 'video/mp4',
    sizeBytes: file.size,
    previewUrl,
    decodedAudio,
    wavBase64,
    videoFrames,
    videoMetadata,
    visualStats: avgVisualStats,
    visualDirection: classifyVisualFeatures(avgVisualStats),
  };
}

/**
 * Muxes an uploaded video (visual frames) + Tonewright generated stereo AudioBuffer
 * into a downloadable video file (.webm) using Canvas captureStream + MediaRecorder.
 */
export async function renderVideoWithScoredAudio(
  videoUrl: string,
  audioBuffer: AudioBuffer,
  onProgress?: (pct: number) => void
): Promise<{ blob: Blob; mimeType: string; extension: string }> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('Your browser does not support in-browser video export (MediaRecorder unavailable).');
  }

  const video = document.createElement('video');
  video.src = videoUrl;
  video.muted = true;
  video.playsInline = true;
  video.crossOrigin = 'anonymous';

  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Video failed to load for export.')), 10000);
    video.onloadedmetadata = () => {
      window.clearTimeout(timer);
      resolve();
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('Could not read video stream for export.'));
    };
  });

  const vw = video.videoWidth || 640;
  const vh = video.videoHeight || 360;
  const maxW = 960;
  const scale = Math.min(1, maxW / Math.max(1, vw));
  const outW = Math.max(64, Math.round((vw * scale) / 2) * 2);
  const outH = Math.max(64, Math.round((vh * scale) / 2) * 2);

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable for video muxing.');

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioCtx();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
  }
  const dest = audioCtx.createMediaStreamDestination();
  const bufSource = audioCtx.createBufferSource();
  bufSource.buffer = audioBuffer;
  bufSource.connect(dest);

  const canvasStream = canvas.captureStream(24);
  const combined = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ]);

  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  const chosenMime = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';
  const recorder = new MediaRecorder(combined, {
    mimeType: chosenMime,
    videoBitsPerSecond: 2_500_000,
    audioBitsPerSecond: 160_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const targetSec = Math.min(
    Math.max(2, Number.isFinite(video.duration) && video.duration > 0 ? video.duration : audioBuffer.duration),
    audioBuffer.duration
  );

  video.currentTime = 0;
  video.loop = false;

  const donePromise = new Promise<{ blob: Blob; mimeType: string; extension: string }>((resolve, reject) => {
    recorder.onstop = () => {
      resolve({
        blob: new Blob(chunks, { type: chosenMime }),
        mimeType: chosenMime,
        extension: 'webm',
      });
    };
    recorder.onerror = () => reject(new Error('Video recording failed during export.'));
  });

  let rafId = 0;
  const drawFrame = () => {
    if (video.readyState >= 2) {
      ctx.drawImage(video, 0, 0, outW, outH);
    }
    if (onProgress) {
      onProgress(clamp(Math.round((video.currentTime / Math.max(0.5, targetSec)) * 100), 1, 99));
    }
    rafId = window.requestAnimationFrame(drawFrame);
  };

  recorder.start(250);
  bufSource.start(0);
  await video.play();
  drawFrame();

  await new Promise<void>((resolve) => {
    const stopAll = () => {
      window.clearInterval(poll);
      window.cancelAnimationFrame(rafId);
      resolve();
    };
    const startedAt = performance.now();
    const poll = window.setInterval(() => {
      const elapsed = (performance.now() - startedAt) / 1000;
      if (video.ended || elapsed >= targetSec) {
        stopAll();
      }
    }, 100);
    video.onended = stopAll;
  });

  try {
    video.pause();
    bufSource.stop();
  } catch {
    // ignore already stopped
  }
  if (recorder.state !== 'inactive') {
    recorder.stop();
  }
  const result = await donePromise;
  onProgress?.(100);
  await audioCtx.close().catch(() => {});
  return result;
}

export function formatDecodedNotesSummary(decoded: DecodedAudioNotesResult): string {
  const keyName = NOTE_NAMES[decoded.keyPc] || 'C';
  const noteNamesPreview = decoded.notes
    .slice(0, 8)
    .map((n) => midiToName(n.midi))
    .join(' ');
  return `${decoded.notes.length} notes (${noteNamesPreview}${decoded.notes.length > 8 ? '…' : ''}) · ${decoded.bpm} BPM · ${keyName} ${decoded.scale}`;
}
