import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyVisualFeatures,
  decodeNotesFromSamples,
  encodeMonoWavBase64,
  formatDecodedNotesSummary,
  type VisualFrameStats,
} from './mediaAnalyzer';

function synthesizeToneSequence(
  freqs: number[],
  noteSec: number,
  sampleRate: number,
  opts: {
    gains?: number[];
    noiseAmp?: number;
    rumbleAmp?: number;
    dcOffset?: number;
  } = {}
): Float32Array {
  const totalSamples = Math.floor(freqs.length * noteSec * sampleRate);
  const out = new Float32Array(totalSamples);
  const perNote = Math.floor(noteSec * sampleRate);
  const fade = Math.floor(sampleRate * 0.015);
  const gap = Math.floor(sampleRate * 0.04);

  let seed = 1337;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  for (let idx = 0; idx < freqs.length; idx++) {
    const f = freqs[idx];
    const g = opts.gains ? opts.gains[idx] ?? 0.35 : 0.35;
    const start = idx * perNote;
    const activeEnd = perNote - gap;
    for (let i = 0; i < activeEnd; i++) {
      const pos = start + i;
      if (pos >= out.length) break;
      let env = 1;
      if (i < fade) env = i / fade;
      else if (i > activeEnd - fade) env = (activeEnd - i) / fade;
      const t = pos / sampleRate;
      // Add slight second harmonic for realistic acoustic timbre
      const wave = 0.85 * Math.sin(2 * Math.PI * f * t) + 0.15 * Math.sin(4 * Math.PI * f * t);
      out[pos] = wave * g * env;
    }
  }

  for (let i = 0; i < out.length; i++) {
    const t = i / sampleRate;
    const rumble = opts.rumbleAmp ? opts.rumbleAmp * Math.sin(2 * Math.PI * 42 * t) : 0;
    const noise = opts.noiseAmp ? opts.noiseAmp * nextRand() : 0;
    out[i] += rumble + noise + (opts.dcOffset ?? 0);
  }

  return out;
}

test('decodeNotesFromSamples extracts exact MIDI pitches from clean melody', () => {
  const sr = 22050;
  // C4, D4, E4, G4
  const samples = synthesizeToneSequence([261.63, 293.66, 329.63, 392.0], 0.5, sr);
  const decoded = decodeNotesFromSamples(samples, sr);

  assert.equal(decoded.hasAudio, true);
  assert.ok(decoded.notes.length >= 4, `Expected >= 4 decoded notes, got ${decoded.notes.length}`);

  const uniqueMidis: number[] = [];
  for (const n of decoded.notes) {
    if (uniqueMidis[uniqueMidis.length - 1] !== n.midi) {
      uniqueMidis.push(n.midi);
    }
  }
  assert.deepEqual(uniqueMidis, [60, 62, 64, 67]);
  assert.ok(decoded.exactChords.length >= 4);
  assert.ok(decoded.notationText.includes('C4'));
  assert.ok(decoded.notationText.includes('G4'));
});

test('decodeNotesFromSamples accurately decodes rough, noisy, uneven, DC-biased recordings', () => {
  const sr = 22050;
  // Uneven dynamics (very soft -> loud -> very soft -> medium), 42Hz rumble, DC offset, and noise
  const samples = synthesizeToneSequence([261.63, 293.66, 329.63, 392.0], 0.55, sr, {
    gains: [0.045, 0.58, 0.05, 0.44],
    noiseAmp: 0.012,
    rumbleAmp: 0.09,
    dcOffset: 0.14,
  });
  const decoded = decodeNotesFromSamples(samples, sr);

  assert.equal(decoded.hasAudio, true);
  const midis = decoded.notes.map((n) => n.midi);
  for (const expectedMidi of [60, 62, 64, 67]) {
    assert.ok(
      midis.includes(expectedMidi),
      `Expected rough audio decoder to recover MIDI ${expectedMidi}, got [${midis.join(', ')}]`
    );
  }
});

test('decodeNotesFromSamples detects silent audio or videos with no soundtrack', () => {
  const sr = 22050;
  const silence = new Float32Array(sr * 2);
  const decoded = decodeNotesFromSamples(silence, sr);
  assert.equal(decoded.hasAudio, false);
  assert.equal(decoded.notes.length, 0);
});

test('encodeMonoWavBase64 produces valid 16kHz PCM RIFF/WAVE payload', () => {
  const sr = 44100;
  const buf = new Float32Array(sr);
  for (let i = 0; i < sr; i++) {
    buf[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / sr);
  }
  const b64 = encodeMonoWavBase64(buf, sr, 16000, 5);
  const raw = Buffer.from(b64, 'base64');

  assert.equal(raw.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(raw.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.equal(raw.readUInt16LE(22), 1); // mono
  assert.equal(raw.readUInt32LE(24), 16000); // 16kHz
});

test('classifyVisualFeatures scores visual scenes across lighting, color, and motion', () => {
  const baseStats: VisualFrameStats = {
    avgLuminance: 0.5,
    contrast: 0.3,
    warmRatio: 0.2,
    coolRatio: 0.2,
    greenRatio: 0.1,
    saturation: 0.3,
    edgeEnergy: 0.2,
    motionScore: 0.05,
    dominantHex: '#665544',
    aspectRatio: 16 / 9,
    width: 1280,
    height: 720,
  };

  const neonNight = classifyVisualFeatures({
    ...baseStats,
    avgLuminance: 0.2,
    saturation: 0.72,
    motionScore: 0.42,
    contrast: 0.65,
  });
  assert.equal(neonNight.genre, 'synthwave');
  assert.equal(neonNight.drums, true);
  assert.ok(neonNight.bpm >= 108);

  const forest = classifyVisualFeatures({
    ...baseStats,
    avgLuminance: 0.48,
    greenRatio: 0.58,
    motionScore: 0.04,
  });
  assert.equal(forest.genre, 'ambient');
  assert.equal(forest.drums, false);
  assert.equal(forest.patches.lead, 'flute');

  const goldenDusk = classifyVisualFeatures({
    ...baseStats,
    avgLuminance: 0.45,
    warmRatio: 0.65,
    coolRatio: 0.08,
    motionScore: 0.03,
  });
  assert.equal(goldenDusk.genre, 'hindustani');
  assert.equal(goldenDusk.patches.lead, 'sitar');
  assert.equal(goldenDusk.patches.pad, 'shrutibox');

  const mistNight = classifyVisualFeatures({
    ...baseStats,
    avgLuminance: 0.22,
    coolRatio: 0.55,
    warmRatio: 0.1,
    saturation: 0.25,
    motionScore: 0.05,
  });
  assert.equal(mistNight.genre, 'ambient');
  assert.equal(mistNight.texture, 'rain');
  assert.equal(mistNight.patches.lead, 'bansuri');
});

test('formatDecodedNotesSummary renders concise note names, tempo, and key', () => {
  const sr = 22050;
  const samples = synthesizeToneSequence([261.63, 329.63, 392.0], 0.45, sr);
  const decoded = decodeNotesFromSamples(samples, sr);
  const summary = formatDecodedNotesSummary(decoded);
  assert.ok(summary.includes('BPM'));
  assert.ok(summary.includes('C4'));
});

test('classifyVisualFeatures differentiates distinct subjects that share identical color and luminance', () => {
  const sharedColorBase: VisualFrameStats = {
    avgLuminance: 0.34,
    contrast: 0.32,
    warmRatio: 0.42,
    coolRatio: 0.14,
    greenRatio: 0.12,
    saturation: 0.4,
    edgeEnergy: 0.25,
    motionScore: 0.04,
    dominantHex: '#7a5a42',
    aspectRatio: 4 / 3,
    width: 1024,
    height: 768,
  };

  // Portrait focused tightly in center with quiet background
  const portraitScene = classifyVisualFeatures({
    ...sharedColorBase,
    centerEdgeDensity: 0.38,
    peripheryEdgeDensity: 0.08,
    verticalEdgeRatio: 0.14,
    horizontalEdgeRatio: 0.12,
    topLuminance: 0.36,
    bottomLuminance: 0.3,
    hueEntropy: 0.28,
  });

  // Tall architectural colonnade / temple structure with strong vertical lines
  const cathedralScene = classifyVisualFeatures({
    ...sharedColorBase,
    centerEdgeDensity: 0.22,
    peripheryEdgeDensity: 0.2,
    verticalEdgeRatio: 0.36,
    horizontalEdgeRatio: 0.12,
    topLuminance: 0.46,
    bottomLuminance: 0.2,
    hueEntropy: 0.3,
  });

  // Vast horizontal horizon with calm sky/water split
  const horizonScene = classifyVisualFeatures({
    ...sharedColorBase,
    centerEdgeDensity: 0.14,
    peripheryEdgeDensity: 0.14,
    verticalEdgeRatio: 0.09,
    horizontalEdgeRatio: 0.34,
    topLuminance: 0.56,
    bottomLuminance: 0.18,
    hueEntropy: 0.2,
  });

  assert.notEqual(
    portraitScene.title,
    cathedralScene.title,
    'Portrait vs tall architecture sharing a warm tint should produce distinct scores'
  );
  assert.notEqual(
    cathedralScene.genre,
    horizonScene.genre,
    'Vertical architecture vs open horizontal horizon sharing a warm tint should classify into distinct musical idioms'
  );
  assert.notEqual(
    portraitScene.patches.lead,
    horizonScene.patches.lead,
    'Distinct subjects with similar color palette should select tailored lead instruments'
  );

  const monochromeStudy = classifyVisualFeatures({
    ...sharedColorBase,
    warmRatio: 0.05,
    coolRatio: 0.05,
    greenRatio: 0.04,
    saturation: 0.08,
    contrast: 0.34,
    centerEdgeDensity: 0.18,
    peripheryEdgeDensity: 0.16,
  });
  assert.equal(monochromeStudy.genre, 'classical');
  assert.equal(monochromeStudy.patches.lead, 'piano');
  assert.equal(monochromeStudy.texture, 'none');

  const warmCourtyard = classifyVisualFeatures({
    ...sharedColorBase,
    avgLuminance: 0.54,
    centerEdgeDensity: 0.2,
    peripheryEdgeDensity: 0.19,
    gridVariance: 0.075,
    topLuminance: 0.52,
    bottomLuminance: 0.49,
  });
  assert.equal(warmCourtyard.genre, 'bossa');
  assert.equal(warmCourtyard.patches.lead, 'acousticguitar');
});

test('decodeNotesFromSamples generates distinct audioProfile instrumentation by register and dynamics', () => {
  const sr = 22050;
  // Deep slow cello-range notes (G2, A2, C3, D3)
  const lowSlow = synthesizeToneSequence([98.0, 110.0, 130.81, 146.83], 0.9, sr);
  const lowDecoded = decodeNotesFromSamples(lowSlow, sr);
  assert.ok(lowDecoded.audioProfile, 'Expected audioProfile on decoded low audio');

  // High rapid bright melody (C5, E5, G5, B5, D6, C6, A5, G5)
  const highFast = synthesizeToneSequence(
    [523.25, 659.25, 783.99, 987.77, 1174.66, 1046.5, 880.0, 783.99],
    0.22,
    sr
  );
  const highDecoded = decodeNotesFromSamples(highFast, sr);
  assert.ok(highDecoded.audioProfile, 'Expected audioProfile on decoded bright fast audio');

  assert.ok(
    highDecoded.audioProfile!.spectralBrightness > lowDecoded.audioProfile!.spectralBrightness,
    'Bright high melody must measure higher spectralBrightness than low warm melody'
  );
  assert.notEqual(
    highDecoded.audioProfile!.title,
    lowDecoded.audioProfile!.title,
    'Distinct audio timbres and registers should produce distinct audioProfile titles'
  );
});

