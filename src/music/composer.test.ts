import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDrumEdits,
  computeTrackKeyboardDefaults,
  defaultSectionsForBars,
  diatonicChordsForSpec,
  generateBarMotifNotes,
  generateSectionChordChart,
  generateSong,
  pickPrimaryEditableTrack,
  scaleNotesInRange,
  songDurationSeconds,
  transposeManualNotes,
} from './composer';
import { buildMidi, decodeShareCode, encodeShareCode, makeZip } from './exportUtils';
import { normalizeSpec, parsePrompt } from './promptParser';
import { buildChord, mod12, swingWarp } from './theory';
import { midiToTunedFreq } from '../audio/engine';

test('buildChord constructs seventh and ninth chords accurately', () => {
  const cMaj9 = buildChord(0, 'major', 0, 2, false);
  assert.equal(cMaj9.name, 'Cmaj9');
  assert.deepEqual(cMaj9.ints, [0, 4, 7, 11, 14]);

  const dMin7 = buildChord(0, 'major', 1, 1, false);
  assert.equal(dMin7.name, 'Dm7');
  assert.equal(dMin7.rootPc, 2);

  const domTurn = buildChord(0, 'major', 5, 1, true);
  assert.equal(domTurn.ints[1], 4); // raised 3rd for dominant turnaround
});

test('swingWarp preserves bar boundaries while offsetting upbeat subdivisions', () => {
  assert.equal(swingWarp(0, 0.5, 2), 0);
  assert.equal(swingWarp(2, 0.5, 2), 2);
  assert.ok(swingWarp(1, 0.6, 2) > 1);
  assert.equal(swingWarp(1, 0, 2), 1);
});

test('generateSong produces bespoke leadPhrase, obeys drumless flag, and overlays manual notes', () => {
  const spec = parsePrompt('Warm neo-soul groove at 96 BPM in F dorian, Rhodes chords, vocal hum');
  spec.bars = 16;
  spec.leadPhrase = [
    { step: 0, degreeOffset: 0, durSteps: 4, vel: 0.9 },
    { step: 8, degreeOffset: 2, durSteps: 4, vel: 0.85 },
  ];

  const song = generateSong(spec, 'seed-123', {}, {}, [
    { id: 'n1', track: 'lead', t: 3, d: 2, n: 72, v: 0.95 },
  ]);

  assert.equal(song.bars, 16);
  assert.equal(song.T, 256);
  assert.ok(song.tracks.chords.length > 0);
  assert.ok(song.tracks.bass.length > 0);
  assert.ok(song.tracks.lead.some((e) => e.t === 3 && e.n === 72));

  // Verify drumless removes drum events when no manual drum edits exist
  const drumlessSpec = { ...spec, drums: false };
  const drumlessSong = generateSong(drumlessSpec, 'seed-123');
  assert.equal(drumlessSong.tracks.drums.length, 0);
});

test('applyDrumEdits updates target section steps cleanly', () => {
  const spec = parsePrompt('House groove at 124 BPM');
  spec.bars = 16;
  const song = generateSong(spec, 'seed-drum');
  applyDrumEdits(song, {
    '0': { kick: { '1': 0.95 } },
  });
  assert.equal(song.sections[0].drums.base.kick[1], 0.95);
  assert.equal(song.sections[0].drums.alt.kick[1], 0.95);
});

test('scaleNotesInRange returns only notes belonging to requested scale', () => {
  const notes = scaleNotesInRange(2, 'dorian', 60, 72);
  // D dorian pitch classes: D(2), E(4), F(5), G(7), A(9), B(11), C(0)
  const expectedPcs = new Set([0, 2, 4, 5, 7, 9, 11]);
  assert.ok(notes.length > 0);
  for (const m of notes) {
    assert.ok(expectedPcs.has(mod12(m)), `Unexpected pitch ${m}`);
  }
});

test('MIDI, ZIP, and Share Code serialization roundtrip cleanly', () => {
  const spec = parsePrompt('Bossa nova at 120 BPM with nylon guitar and flute');
  spec.bars = 8;
  const song = generateSong(spec, 'export-seed');

  const midi = buildMidi(song);
  assert.equal(String.fromCharCode(midi[0], midi[1], midi[2], midi[3]), 'MThd');

  const zip = makeZip([
    { name: 'track/song.mid', data: midi },
    { name: 'track/notes.txt', data: new TextEncoder().encode('hello') },
  ]);
  // ZIP local file header starts with PK\x03\x04
  assert.equal(zip[0], 0x50);
  assert.equal(zip[1], 0x4b);

  const code = encodeShareCode({
    v: 2,
    spec,
    seed: 'export-seed',
    variants: { drums: 0 },
    locks: {},
    mix: {
      drums: { vol: 0.85, pan: 0, mute: false, solo: false },
      bass: { vol: 0.8, pan: 0, mute: false, solo: false },
      chords: { vol: 0.78, pan: -0.1, mute: false, solo: false },
      pad: { vol: 0.6, pan: 0.1, mute: false, solo: false },
      arp: { vol: 0.6, pan: 0.15, mute: false, solo: false },
      lead: { vol: 0.85, pan: 0, mute: false, solo: false },
      fx: { vol: 0.6, pan: 0, mute: false, solo: false },
    },
    master: 0.86,
    tex: 0.5,
    eq: { bass: 1, mid: 0, treble: 1, preset: 'warm' },
    edits: {},
    manualNotes: [],
  });
  assert.ok(code.startsWith('TW2:'));
  const decoded = decodeShareCode(code);
  assert.equal(decoded.spec.bpm, spec.bpm);
  assert.equal(decoded.seed, 'export-seed');
  assert.equal(songDurationSeconds(32, 120), 64);
});

test('generateSong honors explicitLayers and sectionOverrides dynamic arcs', () => {
  const spec = parsePrompt(
    'Classical piano piece in C minor at 80 BPM with harp arpeggios and strings pad, starting quiet with no drums in intro before full chorus'
  );
  spec.bars = 32;
  spec.verseLeadPhrase = [{ step: 0, degreeOffset: 0, durSteps: 4, vel: 0.65 }];
  spec.chorusLeadPhrase = [
    { step: 0, degreeOffset: 4, durSteps: 4, vel: 0.95 },
    { step: 6, degreeOffset: 5, durSteps: 4, vel: 0.9 },
  ];

  const song = generateSong(spec, 'arc-seed');
  const intro = song.sections.find((s) => s.type === 'intro');
  const chorus = song.sections.find((s) => s.type === 'chorus');
  assert.ok(intro && chorus);
  assert.equal(intro.layers.drums, false);
  // Explicit harp/strings requested even inside classical preset
  assert.ok(song.tracks.arp.length > 0, 'Expected requested harp arpeggios');
  assert.ok(song.tracks.pad.length > 0, 'Expected requested strings pad');

  // Chorus lead notes should reflect chorusLeadPhrase rather than identical verse motif
  const chorusStart = chorus.start * 16;
  const chorusEnd = (chorus.start + chorus.bars) * 16;
  const chorusLeads = song.tracks.lead.filter((e) => e.t >= chorusStart && e.t < chorusEnd);
  assert.ok(chorusLeads.length > 0);
});

test('neosoul song emits pre-chorus swell FX, stereo pan spreads, and structured local lead motifs', () => {
  const spec = parsePrompt('Warm neo-soul groove at 96 BPM with Rhodes chords and vocal hum');
  spec.bars = 32;
  spec.chordBars = 1;
  const song = generateSong(spec, 'neosoul-quality-seed');

  const chorus = song.sections.find((s) => s.type === 'chorus');
  assert.ok(chorus, 'Expected chorus section');
  const expectedSwellStart = chorus.start * 16 - 16;
  assert.ok(
    song.tracks.fx.some((e) => e.kind === 'swell' && e.t === expectedSwellStart),
    'Expected pre-chorus reverse cymbal swell FX 1 bar before chorus'
  );

  // Chords and pads must carry stereo spread pan offsets
  assert.ok(
    song.tracks.chords.some((e) => typeof e.pan === 'number' && Math.abs(e.pan) > 0.05),
    'Expected stereo pan spread across chord voicings'
  );
  assert.ok(
    song.tracks.pad.some((e) => typeof e.pan === 'number' && Math.abs(e.pan) > 0.1),
    'Expected stereo pan spread across pad voicings'
  );

  // Algorithmic local lead (without AI leadPhrase) should produce structured 2-bar motif rhythm
  assert.ok(song.tracks.lead.length >= 6, 'Expected coherent algorithmic lead notes across verse/chorus');
  const verse = song.sections.find((s) => s.type === 'verse');
  assert.ok(verse && verse.bars >= 4);
  const vStart = verse.start * 16;
  const firstTwoBarSteps = song.tracks.lead
    .filter((e) => e.t >= vStart && e.t < vStart + 32)
    .map((e) => e.t - vStart);
  const secondTwoBarSteps = song.tracks.lead
    .filter((e) => e.t >= vStart + 32 && e.t < vStart + 64)
    .map((e) => e.t - (vStart + 32));
  assert.deepEqual(secondTwoBarSteps, firstTwoBarSteps, 'Expected 2-bar call-and-response motif rhythm reuse across phrase');
});

test('customSections, sectionIndexOverrides, diatonic chords, chord chart, transpose, and motif generation', () => {
  const spec = parsePrompt('Deep house groove in C minor at 124 BPM');
  spec.customSections = [
    { type: 'intro', bars: 4 },
    { type: 'chorus', bars: 8 },
    { type: 'outro', bars: 2 },
  ];
  spec.sectionIndexOverrides = {
    0: { drums: false, lead: true, intensity: 0.9 },
  };
  spec.lyricConcept = 'Midnight lights over the water';

  const song = generateSong(spec, 'custom-sec-seed');
  assert.equal(song.bars, 14);
  assert.equal(song.T, 14 * 16);
  assert.equal(song.sections.length, 3);
  assert.equal(song.sections[0].layers.drums, false);
  assert.equal(song.sections[0].layers.lead, true);

  assert.equal(defaultSectionsForBars(16).reduce((s, b) => s + b.bars, 0), 16);

  const chords = diatonicChordsForSpec(spec);
  assert.equal(chords.length, 7);
  assert.equal(chords[0].roman, 'i');

  const chart = generateSectionChordChart(song);
  assert.ok(chart.includes('124 BPM'));
  assert.ok(chart.includes('Midnight lights over the water'));

  const motif = generateBarMotifNotes(song, spec, 1, 'lead');
  assert.ok(motif.length >= 4);
  const shifted = transposeManualNotes(motif, 12, 'lead');
  assert.equal(shifted[0].n, Math.min(108, motif[0].n + 12));
});

test('generateSong renders exactMelody fidelity and suppresses pitch glides on piano/brass leads', () => {
  const anthem = parsePrompt('indian national anthem');
  const song = generateSong(anthem, 'anthem-seed');

  assert.equal(song.bars, 16);
  assert.ok(song.tracks.lead.length >= 40);
  // First 3 melody events match C4(60), D4(62), E4(64) with zero pitch wobble (`from === undefined`)
  const sortedLeads = [...song.tracks.lead].sort((a, b) => a.t - b.t);
  assert.deepEqual(
    sortedLeads.slice(0, 3).map((e) => e.n),
    [60, 62, 64]
  );
  assert.ok(
    sortedLeads.every((e) => e.from === undefined),
    'Brass/piano lead should never emit unstable pitch bends'
  );

  // Solo damru focuses audio cleanly on drums without unrelated Western bass/chords or synthetic FX
  const damru = parsePrompt('shivji damru', { mixModern: false });
  const damruSong = generateSong(damru, 'damru-seed');
  assert.ok(damruSong.tracks.drums.length > 0, 'Damru should emit drum percussion events');
  assert.equal(damruSong.tracks.bass.length, 0, 'Solo damru should mute unrelated bass');
  assert.equal(damruSong.tracks.chords.length, 0, 'Solo damru should mute unrelated Western chords');
  assert.equal(damruSong.tracks.fx.length, 0, 'Pure devotional damru should omit electronic FX sweeps');

  // Sitar relaxation omits synthetic drums/bass/FX sweeps in Original Only mode
  const sitarRelax = parsePrompt('sitar for deep and mental relaxation', { mixModern: false });
  const sitarSong = generateSong(sitarRelax, 'sitar-seed');
  assert.ok(sitarSong.tracks.lead.length > 0, 'Sitar relaxation should generate sitar melody');
  assert.equal(sitarSong.tracks.drums.length, 0, 'Sitar relaxation should omit drums in Original Only mode');
  assert.equal(sitarSong.tracks.bass.length, 0, 'Sitar relaxation should omit synthetic bass in Original Only mode');
  assert.equal(sitarSong.tracks.fx.length, 0, 'Sitar relaxation should omit noise FX sweeps');
});

import { INSTRUMENT_CATEGORY_TABS, STUDIO_INSTRUMENTS, findInstrumentItem } from './instrumentCatalog';
import { buildSoloMidi } from './exportUtils';
import { PATCH_LABEL } from './styles';
import { PATCHES } from '../audio/patches';

test('STUDIO_INSTRUMENTS covers all Indian & Global categories with valid synthesizer patches', () => {
  assert.ok(STUDIO_INSTRUMENTS.length >= 100, `Expected 100+ studio instruments, got ${STUDIO_INSTRUMENTS.length}`);
  const categories = new Set(STUDIO_INSTRUMENTS.map((item) => item.category));
  for (const tab of INSTRUMENT_CATEGORY_TABS) {
    if (tab.id !== 'all') {
      assert.ok(categories.has(tab.id), `Missing instruments for category ${tab.id}`);
    }
  }
  for (const item of STUDIO_INSTRUMENTS) {
    assert.ok(PATCH_LABEL[item.patchId], `Missing PATCH_LABEL for ${item.id} (${item.patchId})`);
    assert.ok(PATCHES[item.patchId], `Missing audio synth PATCHES[${item.patchId}] for ${item.id}`);
  }
  const requiredNames = ['Surbahar', 'Mohan Veena', 'Tabla', 'Damru', 'Mridangam', 'Ghatam', 'Theremin', 'Clavinet', 'Duduk', 'Gamelan', 'Oud', 'Kora'];
  for (const req of requiredNames) {
    assert.ok(
      STUDIO_INSTRUMENTS.some((i) => i.name.toLowerCase().includes(req.toLowerCase())),
      `Expected catalog to include ${req}`
    );
  }
  assert.equal(findInstrumentItem('tabla')?.patchId, 'tabla');
});

test('buildSoloMidi encodes valid MThd MIDI header and tempo track for solo instrument notes', () => {
  const bytes = buildSoloMidi(
    [
      { step: 0, midi: 60, durSteps: 2, vel: 0.8 },
      { step: 2, midi: 64, durSteps: 2, vel: 0.85 },
      { step: 4, midi: 67, durSteps: 4, vel: 0.9 },
    ],
    108
  );
  assert.equal(String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]), 'MThd');
  assert.ok(bytes.length > 40);
});

test('generateSong honors 3/4 and 6/8 12-step bars and keeps solo acoustic cultural leads audible in intro/outro', () => {
  const waltzSpec = parsePrompt('Classical piano waltz in 3/4 time, 12 bars at 90 BPM', { mixModern: false });
  const waltzSong = generateSong(waltzSpec, 'waltz-seed');
  assert.equal(waltzSong.bars, 12);
  assert.equal(waltzSong.stepsPerBar, 12);
  assert.equal(waltzSong.T, 12 * 12);
  assert.equal(songDurationSeconds(12, 90, '3/4'), 24);

  const soloBansuri = parsePrompt('Pure traditional bansuri meditation over tanpura drone', { mixModern: false });
  const bansuriSong = generateSong(soloBansuri, 'bansuri-seed');
  const intro = bansuriSong.sections[0];
  const outro = bansuriSong.sections[bansuriSong.sections.length - 1];
  const spb = bansuriSong.stepsPerBar || 16;
  const introLeads = bansuriSong.tracks.lead.filter((e) => e.t >= intro.start * spb && e.t < (intro.start + intro.bars) * spb);
  const outroLeads = bansuriSong.tracks.lead.filter((e) => e.t >= outro.start * spb && e.t < (outro.start + outro.bars) * spb);
  assert.ok(introLeads.length > 0, 'Expected solo bansuri lead to remain audible in intro');
  assert.ok(outroLeads.length > 0, 'Expected solo bansuri lead to remain audible in outro');
  assert.equal(bansuriSong.tracks.fx.length, 0, 'Pure bansuri meditation must not emit synthetic EDM FX');
});

test('generateSong aligns multi-bar exactChords onto 4-bar phrases without drifting to 3-bar cycles', () => {
  const base = parsePrompt('Pop song at 100 BPM', { mixModern: false });
  const merged = normalizeSpec({
    ...base,
    bars: 8,
    exactChords: [
      { bar: 0, rootPc: 2, ints: [0, 3, 7], name: 'Dm' },
      { bar: 2, rootPc: 10, ints: [0, 4, 7], name: 'Bb' },
    ],
  });
  const song = generateSong(merged, 'chord-align-seed');
  assert.equal(song.chordAt(0).name, 'Dm');
  assert.equal(song.chordAt(16).name, 'Dm');
  assert.equal(song.chordAt(32).name, 'Bb');
  assert.equal(song.chordAt(48).name, 'Bb');
  assert.equal(song.chordAt(64).name, 'Dm');
});

test('computeTrackKeyboardDefaults and pickPrimaryEditableTrack auto-select instrument, octave 1-6, snap, and active lane', () => {
  const synthSpec = parsePrompt('House dance anthem at 126 BPM with Rhodes chords, 808 bass, bansuri flute lead');
  synthSpec.bars = 8;
  synthSpec.exactMelody = [
    { step: 0, midi: 74, durSteps: 2, vel: 0.9 }, // D5 (Oct 5)
    { step: 2, midi: 76, durSteps: 2, vel: 0.88 }, // E5
    { step: 4, midi: 79, durSteps: 4, vel: 0.9 }, // G5
  ];
  const song = generateSong(synthSpec, 'auto-detect-seed');

  assert.equal(pickPrimaryEditableTrack(synthSpec, song), 'lead');

  const leadDefaults = computeTrackKeyboardDefaults(synthSpec, song, 'lead');
  assert.equal(leadDefaults.patchId, 'bansuri');
  assert.equal(leadDefaults.instrumentId, 'bansuri');
  assert.ok(leadDefaults.mobileOctave >= 4 && leadDefaults.mobileOctave <= 6);
  assert.ok(leadDefaults.baseOctave >= 1 && leadDefaults.baseOctave <= 5);

  // Smooth legato glide applied between adjacent exactMelody notes on bansuri
  assert.ok(song.tracks.lead.some((e) => typeof e.from === 'number'), 'Expected legato pitch glide on bansuri exactMelody');

  const bassDefaults = computeTrackKeyboardDefaults(synthSpec, song, 'bass');
  assert.equal(bassDefaults.patchId, 'sub808');
  assert.equal(bassDefaults.instrumentId, 'sub808');
  assert.ok(bassDefaults.mobileOctave >= 1 && bassDefaults.mobileOctave <= 3);

  const arpDefaults = computeTrackKeyboardDefaults(synthSpec, song, 'arp');
  assert.equal(arpDefaults.quantizeSteps, 1);

  const chordsOnlySpec = parsePrompt('Warm Rhodes electric piano chords at 84 BPM with no drums');
  chordsOnlySpec.explicitLayers = { chords: true, bass: false, lead: false, arp: false, drums: false };
  const chordsSong = generateSong(chordsOnlySpec, 'chords-only-seed');
  assert.equal(pickPrimaryEditableTrack(chordsOnlySpec, chordsSong), 'chords');
  const chordDefaults = computeTrackKeyboardDefaults(chordsOnlySpec, chordsSong, 'chords');
  assert.equal(chordDefaults.instrumentId, 'epiano');
});

test('generateSong renders exactBass, midiToTunedFreq applies concert pitch cents, and new patches auto-adopt cleanly', () => {
  const base = parsePrompt('Bhangra track with tumbi, log drum bass, and dx7 fm keys at 120 BPM');
  base.bars = 8;
  base.exactBass = [
    { step: 0, midi: 36, durSteps: 4, vel: 0.9 },
    { step: 6, midi: 43, durSteps: 2, vel: 0.86 },
    { step: 8, midi: 39, durSteps: 4, vel: 0.88 },
  ];
  const song = generateSong(base, 'exact-bass-seed');

  const bassSection = song.sections.find((s) => s.layers.bass);
  assert.ok(bassSection, 'Expected at least one section with bass active');
  const secStartStep = bassSection.start * (song.stepsPerBar || 16);
  const bassSteps = song.tracks.bass.filter((e) => e.t >= secStartStep && e.t < secStartStep + 16);
  assert.deepEqual(
    bassSteps.map((e) => [e.t - secStartStep, e.n]),
    [
      [0, 36],
      [6, 43],
      [8, 39],
    ]
  );

  // Concert pitch tuning math: A4 (MIDI 69) at 0 cents = 440 Hz; -32 cents ~= 432 Hz
  assert.equal(midiToTunedFreq(69, 0), 440);
  const tuned432 = midiToTunedFreq(69, -32);
  assert.ok(tuned432 > 431.5 && tuned432 < 432.5, `Expected ~432 Hz, got ${tuned432}`);

  const newPatches = [
    'fmkeys', 'feltpiano', 'fmbass', 'slapbass', 'moogbass', 'logdrum', 'brasshit',
    'plucksaw', 'steelpan', 'voxchop', 'whistlelead', 'distguitar', 'mutedguitar',
    'jazzguitar', 'tumbi', 'rabab', 'algoza', 'bouzouki', 'koto', 'shakuhachi',
    'bandoneon', 'celestapad',
  ];
  for (const pid of newPatches) {
    assert.ok(PATCH_LABEL[pid], `Missing PATCH_LABEL for ${pid}`);
    assert.ok(PATCHES[pid], `Missing synth PATCHES[${pid}]`);
    assert.ok(findInstrumentItem(pid), `Missing catalog entry for ${pid}`);
  }

  const tumbiDefaults = computeTrackKeyboardDefaults(base, song, 'lead');
  assert.equal(tumbiDefaults.patchId, 'tumbi');
  assert.equal(tumbiDefaults.instrumentId, 'tumbi');
  const bassDefaults = computeTrackKeyboardDefaults(base, song, 'bass');
  assert.equal(bassDefaults.patchId, 'logdrum');
  assert.equal(bassDefaults.instrumentId, 'logdrum');
});

test('generateSong weaves dhol/damru/tabla kits and renders centered acoustic shehnai/sitar/harmonium/tanpura ensemble without FX', () => {
  const spec = parsePrompt('dhol , harmonium ,damru , shenai ,tabla tanpura , sitar', { mixModern: false });
  spec.bars = 8;
  const song = generateSong(spec, 'indian-ensemble-seed');

  const emittedKits = new Set(song.tracks.drums.map((e) => e.kit || song.spec.kit));
  assert.ok(emittedKits.has('dhol'), 'Expected dhol drum hits');
  assert.ok(emittedKits.has('damru'), 'Expected damru drum hits');
  assert.ok(emittedKits.has('tabla'), 'Expected tabla drum hits');

  assert.ok(song.tracks.lead.length > 0, 'Expected shehnai lead events');
  assert.ok(song.tracks.chords.length > 0, 'Expected sitar accompaniment events');
  assert.ok(song.tracks.pad.length > 0, 'Expected harmonium drone events');
  assert.ok(song.tracks.arp.length > 0, 'Expected tanpura drone events');
  assert.equal(song.tracks.fx.length, 0, 'Expected zero modern EDM FX sweeps');
  assert.ok(song.tracks.arp.every((e) => (e.pan || 0) === 0), 'Expected centered tanpura resonance');
  assert.ok(song.tracks.pad.every((e) => (e.pan || 0) === 0), 'Expected centered harmonium drone');
});

test('generateSong plays explicit leads in intro, isolates spotlight instruments, and shapes distinct backgrounds per prompt', () => {
  const trumpetPop = parsePrompt('happy pop with trumpet', { mixModern: false });
  trumpetPop.bars = 16;
  const trumpetSong = generateSong(trumpetPop, 'shared-seed');
  assert.ok(
    trumpetSong.tracks.lead.some((e) => e.t < trumpetSong.stepsPerBar * 4),
    'Expected explicitly requested trumpet lead to play during intro instead of silent intro'
  );

  const guitarSolo = parsePrompt('electric guitar', { mixModern: false });
  guitarSolo.bars = 16;
  const guitarSong = generateSong(guitarSolo, 'shared-seed');
  assert.ok(guitarSong.tracks.lead.length > 0, 'Expected electric guitar lead events');
  assert.equal(guitarSong.tracks.drums.length, 0, 'Spotlight electric guitar should not trigger unrequested drums');
  assert.equal(guitarSong.tracks.pad.length, 0, 'Spotlight electric guitar should not trigger unrequested warmpad');
  assert.equal(guitarSong.tracks.fx.length, 0, 'Spotlight electric guitar should omit EDM sweeps');

  const happyBand = parsePrompt('happy energetic pop groove with synthesizer lead');
  const darkBand = parsePrompt('dark brooding cinematic orchestra with cello and strings');
  const happySong = generateSong(happyBand, 'shared-seed');
  const darkSong = generateSong(darkBand, 'shared-seed');
  assert.notDeepEqual(
    happySong.tracks.bass.slice(0, 8).map((e) => [e.t, e.n]),
    darkSong.tracks.bass.slice(0, 8).map((e) => [e.t, e.n]),
    'Expected distinct prompts to produce distinct musical basslines and chordal backgrounds'
  );
});

import { encodeWav } from './exportUtils';

test('encodeWav produces valid 16-bit stereo PCM headers/samples and makeZip computes accurate CRC32', () => {
  const sr = 44100;
  const left = new Float32Array([0, 0.5, -0.5, 1.5, -1.5, 0.25]);
  const right = new Float32Array([0, -0.25, 0.5, -1.2, 0.75, -0.5]);
  const fakeBuf = {
    numberOfChannels: 2,
    length: left.length,
    sampleRate: sr,
    getChannelData: (c: number) => (c === 0 ? left : right),
  } as unknown as AudioBuffer;

  const { bytes: rawWav, peak } = encodeWav(fakeBuf, false);
  assert.equal(peak, 1.5);
  const view = new DataView(rawWav.buffer);
  assert.equal(String.fromCharCode(rawWav[0], rawWav[1], rawWav[2], rawWav[3]), 'RIFF');
  assert.equal(String.fromCharCode(rawWav[8], rawWav[9], rawWav[10], rawWav[11]), 'WAVE');
  assert.equal(view.getUint32(24, true), sr);
  assert.equal(view.getUint32(40, true), left.length * 4);
  assert.equal(view.getInt16(44, true), 0);
  assert.equal(view.getInt16(48, true), Math.round(0.5 * 32767));
  assert.equal(view.getInt16(50, true), Math.round(-0.25 * 32767));
  assert.equal(view.getInt16(56, true), 32767);
  assert.equal(view.getInt16(60, true), -32767);

  // Known IEEE 802.3 CRC32("123456789") = 0xCBF43926
  const crcSample = new TextEncoder().encode('123456789');
  const zip = makeZip([{ name: 'crc.txt', data: crcSample }]);
  const zipView = new DataView(zip.buffer);
  assert.equal(zipView.getUint32(14, true), 0xcbf43926);
  assert.equal(zipView.getUint32(18, true), 9);
});

import { buildStandardOpusHead, buildWebmFromPackets, computeSpectrumBars } from './visualizerExport';

test('visualizerExport computes accurate FFT spectrum peaks and builds valid EBML WebM mux', () => {
  const sr = 48000;
  const mono = new Float32Array(2048);
  // 440 Hz pure tone
  for (let i = 0; i < mono.length; i++) {
    mono[i] = 0.8 * Math.sin((2 * Math.PI * 440 * i) / sr);
  }
  const bars = new Float32Array(72);
  computeSpectrumBars(mono, sr, 1024, bars);
  let maxBar = 0;
  let maxIdx = 0;
  for (let i = 0; i < bars.length; i++) {
    if (bars[i] > maxBar) {
      maxBar = bars[i];
      maxIdx = i;
    }
  }
  // 440 Hz maps around bar ~28 of 72 on 45..14000 Hz log scale
  assert.ok(maxBar > 0.65, `Expected strong FFT peak for 440 Hz, got ${maxBar}`);
  assert.ok(maxIdx >= 23 && maxIdx <= 34, `Expected peak near ~440 Hz log bin, got bar ${maxIdx}`);

  const opusHead = buildStandardOpusHead(2, 48000);
  assert.equal(opusHead.length, 19);
  assert.equal(String.fromCharCode(...opusHead.slice(0, 8)), 'OpusHead');

  const webm = buildWebmFromPackets({
    width: 960,
    height: 540,
    sampleRate: 48000,
    channels: 2,
    durationMs: 2500,
    packets: [
      { trackNumber: 1, timestampMs: 0, isKey: true, data: new Uint8Array([0x10, 0x20, 0x30]) },
      { trackNumber: 2, timestampMs: 0, isKey: true, data: new Uint8Array([0xaa, 0xbb]) },
      { trackNumber: 1, timestampMs: 2000, isKey: true, data: new Uint8Array([0x40, 0x50]) },
    ],
  });
  // EBML header starts with 0x1A 0x45 0xDF 0xA3 and contains "webm" + V_VP8 + A_OPUS
  assert.deepEqual(Array.from(webm.slice(0, 4)), [0x1a, 0x45, 0xdf, 0xa3]);
  const ascii = Array.from(webm, (b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('');
  assert.ok(ascii.includes('webm'), 'Expected DocType webm');
  assert.ok(ascii.includes('V_VP8'), 'Expected video track V_VP8');
  assert.ok(ascii.includes('A_OPUS'), 'Expected audio track A_OPUS');

  const vp9Webm = buildWebmFromPackets({
    width: 640,
    height: 360,
    sampleRate: 48000,
    channels: 2,
    durationMs: 1200,
    videoCodecId: 'V_VP9',
    packets: [{ trackNumber: 1, timestampMs: 0, isKey: true, data: new Uint8Array([0x01, 0x02]) }],
  });
  const vp9Ascii = Array.from(vp9Webm, (b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : '.')).join('');
  assert.ok(vp9Ascii.includes('V_VP9'), 'Expected video track V_VP9 when selected');
});

import { applyMixModeToSpec, mergeAISpec } from './promptParser';

test('generateSong emits ONLY the requested solo instrument in Pure Only mode (even with AI sectionOverrides) and blends when Mix Instruments is enabled', () => {
  for (const name of ['sitar', 'bansuri', 'trumpet', 'violin']) {
    const base = parsePrompt(name, { mixModern: false });
    base.bars = 16;
    const merged = mergeAISpec(base, {
      drums: true,
      bass: 'sub808',
      chords: 'brass',
      pad: 'warmpad',
      arp: 'tanpura',
      lead: name,
      sectionOverrides: [
        { sectionType: 'chorus', drums: true, bass: true, chords: true, pad: true, arp: true, lead: true },
      ],
    });
    const pureSong = generateSong(merged, `pure-${name}-seed`);
    assert.ok(pureSong.tracks.lead.length > 0, `Expected ${name} lead track notes`);
    assert.equal(pureSong.tracks.drums.length, 0, `Expected zero drums for pure ${name}`);
    assert.equal(pureSong.tracks.bass.length, 0, `Expected zero bass for pure ${name}`);
    assert.equal(pureSong.tracks.chords.length, 0, `Expected zero unrequested chords for pure ${name}`);
    assert.equal(pureSong.tracks.pad.length, 0, `Expected zero unrequested pad for pure ${name}`);
    assert.equal(pureSong.tracks.arp.length, 0, `Expected zero unrequested arp/tanpura for pure ${name}`);
    assert.equal(pureSong.tracks.fx.length, 0, `Expected zero FX sweeps for pure ${name}`);

    const mixedSpec = applyMixModeToSpec(merged, true);
    const mixedSong = generateSong(mixedSpec, `pure-${name}-seed`);
    assert.ok(mixedSong.tracks.lead.length > 0, `Mixed ${name} keeps lead`);
    assert.ok(mixedSong.tracks.drums.length > 0, `Mixed ${name} enables drums`);
    assert.ok(mixedSong.tracks.chords.length > 0, `Mixed ${name} enables chords`);
  }
});
