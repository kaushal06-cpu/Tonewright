import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMixModeToSpec,
  describeSpec,
  generateUnlimitedPrompt,
  mergeAISpec,
  normalizeSpec,
  parseKey,
  parsePrompt,
  slug,
} from './promptParser';
import { STUDIO_INSTRUMENTS } from './instrumentCatalog';
import { EXAMPLE_PROMPTS } from './styles';

test('parseKey extracts note pitch class, accidentals, and scale quality', () => {
  assert.deepEqual(parseKey('melancholy track in F# minor'), { pc: 6, quality: 'minor' });
  assert.deepEqual(parseKey('smooth jam in D dorian'), { pc: 2, quality: 'dorian' });
  assert.deepEqual(parseKey('bright song in Bb major'), { pc: 10, quality: 'major' });
  assert.equal(parseKey('just vibes with no key'), null);
});

test('parsePrompt honors explicit BPM, genre, instruments, texture, and drumless cue', () => {
  const spec = parsePrompt(
    'Warm neo-soul groove at 96 BPM in E dorian with Rhodes electric piano, humming vocal melody, upright bass, gentle rain, no drums'
  );
  assert.equal(spec.genre, 'neosoul');
  assert.equal(spec.bpm, 96);
  assert.equal(spec.keyPc, 4);
  assert.equal(spec.scale, 'dorian');
  assert.equal(spec.patches.chords, 'epiano');
  assert.equal(spec.patches.lead, 'vocalhum');
  assert.equal(spec.patches.bass, 'upright');
  assert.equal(spec.texture, 'rain');
  assert.equal(spec.drums, false);
  assert.equal(spec.chordQuality, 'ninth');

  const neoPrompt = parsePrompt(
    'Warm neo-soul groove at 96 BPM with lush Rhodes electric piano, mellow brass swells, humming vocal melody, deep clean sub bass'
  );
  assert.equal(neoPrompt.patches.chords, 'epiano');
  assert.equal(neoPrompt.patches.lead, 'vocalhum');
  assert.equal(neoPrompt.patches.bass, 'sub808');
});

test('parsePrompt recognizes Hindustani raga and tabla percussion', () => {
  const spec = parsePrompt('Raga Yaman at dusk, sitar and tabla over a tanpura drone, slow alap into teental');
  assert.equal(spec.genre, 'hindustani');
  assert.equal(spec.scale, 'lydian');
  assert.equal(spec.patches.lead, 'sitar');
  assert.equal(spec.patches.arp, 'tanpura');
  assert.equal(spec.kit, 'tabla');
  assert.equal(spec.drums, true);
});

test('mergeAISpec converts 1-indexed progressions, clamps warmth/patterns, and preserves bespoke leadPhrase', () => {
  const base = parsePrompt('Chill neo-soul track at 90 BPM');
  const merged = mergeAISpec(base, {
    title: 'Velvet Horizon',
    genre: 'neosoul',
    bpm: 94,
    key: 'F',
    scale: 'dorian',
    chordQuality: 'ninth',
    progression: [2, 5, 1, 6],
    bridgeProgression: [4, 3, 2, 5],
    energy: 55,
    complexity: 68,
    brightness: 72,
    space: 48,
    echo: 28,
    warmth: 99, // intentionally excessive -> should cap cleanly
    width: 70,
    swing: 52,
    texture: 'vinyl',
    drums: true,
    bass: 'fretless',
    chords: 'epiano',
    pad: 'choir',
    arp: 'kalimba',
    lead: 'vocalhum',
    bassPattern16: 'X..x..o...X..o..',
    chordPattern16: 'X.....o...x.....',
    customDrumPattern: {
      kick: 'X.....o...X.....',
      snare: '....X.......X...',
    },
    leadPhrase: [
      { step: 0, degreeOffset: 0, durSteps: 4, vel: 0.9 },
      { step: 6, degreeOffset: 2, durSteps: 6, vel: 0.8 },
    ],
  });

  assert.equal(merged.title, 'Velvet Horizon');
  assert.equal(merged.keyPc, 5);
  assert.equal(merged.scale, 'dorian');
  assert.deepEqual(merged.progression, [1, 4, 0, 5]);
  assert.deepEqual(merged.bridgeProgression, [3, 2, 1, 4]);
  assert.ok(merged.warmth <= 0.65);
  assert.equal(merged.patches.lead, 'vocalhum');
  assert.equal(merged.patches.bass, 'fretless');
  assert.equal(merged.bassPattern16?.length, 16);
  assert.equal(merged.leadPhrase?.length, 2);
  assert.equal(merged.customDrumPattern?.kick, 'X.....o...X.....');
});

test('mergeAISpec locks explicit user BPM, key, and drumless request even if AI drifts', () => {
  const base = parsePrompt('Melancholy jazz waltz in F# minor at 112 BPM with upright bass, tenor sax, no drums');
  const merged = mergeAISpec(base, {
    bpm: 138,
    key: 'C',
    scale: 'major',
    drums: true,
    verseLeadPhrase: [{ step: 0, degreeOffset: 0, durSteps: 4, vel: 0.72 }],
    chorusLeadPhrase: [{ step: 0, degreeOffset: 4, durSteps: 6, vel: 0.92 }],
    sectionOverrides: [{ sectionType: 'intro', drums: false, bass: false, intensity: 30 }],
  });

  assert.equal(merged.bpm, 112);
  assert.equal(merged.keyPc, 6);
  assert.equal(merged.scale, 'minor');
  assert.equal(merged.drums, false);
  assert.equal(merged.verseLeadPhrase?.length, 1);
  assert.equal(merged.chorusLeadPhrase?.length, 1);
  assert.equal(merged.sectionOverrides?.intro?.bass, false);
});

test('generateUnlimitedPrompt synthesizes fresh original prompts not drawn from EXAMPLE_PROMPTS', () => {
  const exampleSet = new Set(EXAMPLE_PROMPTS.map((p) => p.trim().toLowerCase()));
  const seen = new Set<string>();
  const recent: string[] = [];

  for (let i = 0; i < 18; i++) {
    const p = generateUnlimitedPrompt(recent);
    assert.ok(p.length > 35, `Expected descriptive prompt, got "${p}"`);
    assert.ok(/\b\d{2,3}\s*BPM\b/.test(p), `Expected explicit BPM in "${p}"`);
    assert.ok(!exampleSet.has(p.trim().toLowerCase()), `Must not return static EXAMPLE_PROMPTS item: "${p}"`);
    seen.add(p);
    recent.push(p);
  }
  assert.ok(seen.size >= 15, `Expected high uniqueness across 18 runs, got ${seen.size}`);
});

test('normalizeSpec validates bar lengths, keyPc bounds, and invalid patches', () => {
  const s = normalizeSpec({
    bpm: 999,
    keyPc: -2,
    bars: 99,
    patches: { lead: 'nonexistent_patch', bass: 'sub808' },
  });
  assert.equal(s.bpm, 210);
  assert.equal(s.keyPc, 10);
  assert.equal(s.bars, 32);
  assert.equal(s.patches.bass, 'sub808');
  assert.equal(s.patches.lead, undefined);
});

test('describeSpec and slug produce readable summaries and clean filenames', () => {
  const spec = parsePrompt('Warm lo-fi in C minor');
  const desc = describeSpec(spec);
  assert.ok(desc.includes('BPM'));
  assert.equal(slug('Velvet Horizon! #2'), 'velvet-horizon-2');
});

test('parsePrompt accurately scores indian national anthem in C major with official opening contour', () => {
  const spec = parsePrompt('indian national anthem');
  assert.equal(spec.title, 'Jana Gana Mana');
  assert.equal(spec.genre, 'cinematic');
  assert.equal(spec.keyPc, 0);
  assert.equal(spec.scale, 'major');
  assert.equal(spec.bpm, 88);
  assert.equal(spec.texture, 'none');
  assert.ok(spec.exactMelody && spec.exactMelody.length > 40);
  // Opening notes: C4 (60), D4 (62), E4 (64)
  assert.deepEqual(
    spec.exactMelody.slice(0, 3).map((n) => n.midi),
    [60, 62, 64]
  );
  assert.ok(spec.exactChords && spec.exactChords.length === 16);
});

test('parsePrompt activates focused damru percussion mode with custom twin-pellet rhythm', () => {
  const spec = parsePrompt('damru');
  assert.equal(spec.kit, 'damru');
  assert.equal(spec.drums, true);
  assert.equal(spec.scale, 'bhairav');
  assert.equal(spec.texture, 'none');
  assert.equal(spec.explicitLayers?.drums, true);
  assert.equal(spec.explicitLayers?.bass, false);
  assert.equal(spec.explicitLayers?.chords, false);
  assert.ok(spec.customDrumPattern?.kick && spec.customDrumPattern?.perc);
});

test('parsePrompt preserves pure Indian acoustic isolation in Original Only mode and blends in Mix Modern mode', () => {
  const sitarRelax = parsePrompt('sitar for deep and mental relaxation', { mixModern: false });
  assert.equal(sitarRelax.genre, 'hindustani');
  assert.equal(sitarRelax.drums, false);
  assert.equal(sitarRelax.patches.lead, 'sitar');
  assert.equal(sitarRelax.patches.arp, 'tanpura');
  assert.equal(sitarRelax.explicitLayers?.bass, false);
  assert.equal(sitarRelax.explicitLayers?.chords, false);

  const sitarModern = applyMixModeToSpec(sitarRelax, true);
  assert.equal(sitarModern.mixModern, true);
  assert.equal(sitarModern.patches.lead, 'sitar');
  assert.equal(sitarModern.drums, true);
  assert.equal(sitarModern.explicitLayers?.bass, true);
  assert.equal(sitarModern.explicitLayers?.chords, true);

  const shivji = parsePrompt('shivji damru', { mixModern: false });
  assert.equal(shivji.kit, 'damru');
  assert.equal(shivji.drums, true);
  assert.equal(shivji.patches.arp, 'tanpura');
  assert.equal(shivji.patches.pad, 'shrutibox');
  assert.equal(shivji.explicitLayers?.bass, false);
  assert.equal(shivji.explicitLayers?.chords, false);
  assert.equal(shivji.explicitLayers?.lead, false);

  const ensemble = parsePrompt('tanpura, sitar, mridangam, damru, tabla', { mixModern: false });
  assert.equal(ensemble.genre, 'hindustani');
  assert.equal(ensemble.patches.lead, 'sitar');
  assert.equal(ensemble.patches.arp, 'tanpura');
  assert.equal(ensemble.drums, true);
  assert.equal(ensemble.explicitLayers?.bass, false);
  assert.equal(ensemble.explicitLayers?.chords, false);
});

test('parsePrompt recognizes global Hornbostel-Sachs instruments and percussion kits', () => {
  const folk = parsePrompt('Acoustic guitar and violin duet with marimba, djembe groove, and oud');
  assert.equal(folk.patches.chords, 'acousticguitar');
  assert.equal(folk.patches.lead, 'violin');
  assert.equal(folk.patches.arp, 'marimba');
  assert.equal(folk.kit, 'djembe');

  const dar = parsePrompt('Middle Eastern oud melody with darbuka percussion');
  assert.equal(dar.patches.lead, 'oud');
  assert.equal(dar.kit, 'darbuka');

  const handpan = parsePrompt('Meditative handpan and bansuri flute at 76 BPM');
  assert.equal(handpan.patches.arp, 'handpan');
  assert.equal(handpan.patches.lead, 'bansuri');

  const rock = parsePrompt('Driving electric guitar riff with church pipe organ');
  assert.equal(rock.patches.lead, 'electricguitar');
  assert.equal(rock.patches.pad, 'pipeorgan');
});

test('parsePrompt recognizes newly expanded Indian and global instruments', () => {
  const thereminSpec = parsePrompt('Eerie sci-fi melody with theremin and clavinet groove');
  assert.equal(thereminSpec.patches.lead, 'theremin');
  assert.equal(thereminSpec.patches.chords, 'clavinet');

  const dudukSpec = parsePrompt('Soulful Armenian duduk and bassoon over cello drone');
  assert.equal(dudukSpec.patches.lead, 'duduk');
  assert.equal(dudukSpec.patches.pad, 'cello');

  const surbaharSpec = parsePrompt('Deep midnight Surbahar and Ravanahatha meditation', { mixModern: false });
  assert.equal(surbaharSpec.genre, 'hindustani');
  assert.equal(surbaharSpec.patches.lead, 'surbahar');
  assert.equal(surbaharSpec.patches.pad, 'ravanahatha');

  const bulbulSpec = parsePrompt('Folk Bulbul Tarang with tuba bassline');
  assert.equal(bulbulSpec.patches.lead, 'bulbul');
  assert.equal(bulbulSpec.patches.bass, 'tuba');
});

test('parsePrompt enforces cultural purity, explicit meters, bar lengths, inline notes, and does not misread piano as drumless', () => {
  const pianoBeats = parsePrompt('Upbeat solo piano and drums groove in C major at 110 BPM');
  assert.equal(pianoBeats.drums, true, 'piano ending in "no " must not trigger drumless mode');

  const arabOud = parsePrompt('Traditional Middle Eastern oud and darbuka performance in D phrygian', {
    mixModern: false,
  });
  assert.equal(arabOud.patches.lead, 'oud');
  assert.equal(arabOud.kit, 'darbuka');
  assert.notEqual(arabOud.patches.bass, 'sub808');
  assert.notEqual(arabOud.patches.pad, 'warmpad');

  const silkRoad = parsePrompt('Classical Chinese guzheng and erhu meditation at 72 BPM', {
    mixModern: false,
  });
  assert.equal(silkRoad.patches.arp, 'guzheng');
  assert.equal(silkRoad.patches.lead, 'erhu');
  assert.notEqual(silkRoad.patches.bass, 'sinebass');
  assert.notEqual(silkRoad.patches.pad, 'warmpad');

  const waltzSpec = parsePrompt('Romantic piano and strings waltz in 3/4 time, 24 bars at 96 BPM');
  assert.equal(waltzSpec.timeSignature, '3/4');
  assert.equal(waltzSpec.bars, 24);
  assert.equal(waltzSpec.hasExplicitLength, true);

  const sixEightSpec = parsePrompt('Irish jig in 6/8 time, 12 bars with tin whistle flute');
  assert.equal(sixEightSpec.timeSignature, '6/8');
  assert.equal(sixEightSpec.bars, 12);

  const inlineNotes = parsePrompt('Hindustani bansuri melody notes: C4 D4 E4 G4 A4');
  assert.ok(inlineNotes.exactMelody && inlineNotes.exactMelody.length >= 5);
  assert.deepEqual(
    inlineNotes.exactMelody.slice(0, 5).map((n) => n.midi),
    [60, 62, 64, 67, 69]
  );

  const cleanSufi = parsePrompt('Soulful Indian Sufi acoustic ballad with bansuri and tabla at 84 BPM');
  assert.equal(cleanSufi.genre, 'hindustani');
  assert.equal(cleanSufi.texture, 'none');

  const lockedMerge = mergeAISpec(cleanSufi, {
    genre: 'lofi',
    texture: 'vinyl',
    lead: 'bansuri',
  });
  assert.equal(lockedMerge.genre, 'hindustani');
  assert.equal(lockedMerge.texture, 'none');
});

test('parsePrompt and mergeAISpec keep solo dhol authentic without Velvet Dusk, bansuri, or 72 BPM slump', () => {
  const dholSpec = parsePrompt('dhol', { mixModern: false });
  assert.equal(dholSpec.kit, 'dhol');
  assert.equal(dholSpec.drums, true);
  assert.ok(dholSpec.bpm >= 110, `Expected authentic dhol BPM >= 110, got ${dholSpec.bpm}`);
  assert.equal(dholSpec.explicitLayers?.drums, true);
  assert.equal(dholSpec.explicitLayers?.lead, false);
  assert.equal(dholSpec.explicitLayers?.chords, false);
  assert.equal(dholSpec.explicitLayers?.bass, false);
  assert.equal(dholSpec.explicitLayers?.pad, false);
  assert.ok(dholSpec.customDrumPattern?.kick && dholSpec.customDrumPattern?.perc);
  assert.ok(!dholSpec.title.toLowerCase().includes('velvet'), `Title must not use modern Velvet word: ${dholSpec.title}`);
  assert.ok(!dholSpec.notes.toLowerCase().includes('bansuri'), `Description must not claim unrequested bansuri: ${dholSpec.notes}`);

  const aiMergedDhol = mergeAISpec(dholSpec, {
    title: 'Velvet Dusk',
    bpm: 72,
    lead: 'bansuri',
    chords: 'harmonium',
    arp: 'tanpura',
    notes: 'Bansuri leads over a tanpura drone',
  });
  assert.equal(aiMergedDhol.kit, 'dhol');
  assert.ok(aiMergedDhol.bpm >= 110);
  assert.ok(!aiMergedDhol.title.toLowerCase().includes('velvet'));
  assert.ok(!aiMergedDhol.notes.toLowerCase().includes('bansuri'));
  assert.equal(aiMergedDhol.explicitLayers?.lead, false);

  const fastDhol = parsePrompt('Punjabi dhol bhangra fast', { mixModern: false });
  assert.equal(fastDhol.kit, 'dhol');
  assert.ok(fastDhol.bpm >= 120);

  const modernDhol = applyMixModeToSpec(dholSpec, true);
  assert.equal(modernDhol.mixModern, true);
  assert.equal(modernDhol.explicitLayers?.bass, true);
  assert.equal(modernDhol.explicitLayers?.chords, true);
});

test('mergeAISpec preserves real-world modern songs in regional languages, flat keys, and Gujarati dakla folk', () => {
  // Even when prompt includes "punjabi", a grounded modern pop/urban song keeps pop/sub808/pluck rather than sitar/tanpura
  const blueEyesBase = parsePrompt('honey sighn blue eyes punjabi song', { mixModern: false });
  const blueEyesMerged = mergeAISpec(blueEyesBase, {
    title: 'Blue Eyes',
    isRealWorldSong: true,
    matchedSongTitle: 'Blue Eyes',
    matchedArtist: 'Yo Yo Honey Singh',
    songLanguage: 'Punjabi / Hindi',
    arrangementAuthenticity: 'modern_song',
    genre: 'pop',
    bpm: 98,
    key: 'Bb',
    scale: 'minor',
    bass: 'sub808',
    chords: 'pluck',
    lead: 'vocalhum',
    drums: true,
    kit: 'electro',
    exactMelody: [
      { step: 0, note: 'Bb4', durSteps: 4, vel: 0.9 },
      { step: 4, note: 'C5', durSteps: 2, vel: 0.85 },
      { step: 6, note: 'Db5', durSteps: 2, vel: 0.85 },
      { step: 8, note: 'C5', durSteps: 4, vel: 0.88 },
    ],
    exactChords: [
      { bar: 0, chord: 'Bbm' },
      { bar: 2, chord: 'Gb' },
    ],
  });

  assert.equal(blueEyesMerged.genre, 'pop');
  assert.equal(blueEyesMerged.bpm, 98);
  assert.equal(blueEyesMerged.keyPc, 10); // Bb correctly parsed
  assert.equal(blueEyesMerged.scale, 'minor');
  assert.equal(blueEyesMerged.patches.bass, 'sub808');
  assert.equal(blueEyesMerged.patches.chords, 'pluck');
  assert.equal(blueEyesMerged.matchedSong?.title, 'Blue Eyes');
  assert.equal(blueEyesMerged.matchedSong?.artist, 'Yo Yo Honey Singh');
  assert.equal(blueEyesMerged.explicitLayers?.lead, true);
  assert.equal(blueEyesMerged.explicitLayers?.chords, true);

  const babyMerged = mergeAISpec(parsePrompt('justin bieber baby'), {
    isRealWorldSong: true,
    matchedSongTitle: 'Baby',
    matchedArtist: 'Justin Bieber',
    arrangementAuthenticity: 'modern_song',
    genre: 'pop',
    bpm: 130,
    key: 'Eb',
    scale: 'major',
  });
  assert.equal(babyMerged.keyPc, 3); // Eb correctly parsed

  const daklaSpec = parsePrompt('gujarati dakla', { mixModern: false });
  assert.equal(daklaSpec.genre, 'hindustani');
  assert.equal(daklaSpec.kit, 'damru');
  assert.equal(daklaSpec.drums, true);
});

test('parsePrompt routes modern regional song prompts to modern pop/trap instead of classical sitar hindustani', () => {
  const blueEyesPrompt = parsePrompt('honey sighn blue eyes punjabi song', { mixModern: false });
  assert.equal(blueEyesPrompt.genre, 'pop');
  assert.notEqual(blueEyesPrompt.patches.lead, 'sitar');

  const brownRangPrompt = parsePrompt('brown rang', { mixModern: false });
  assert.equal(brownRangPrompt.genre, 'trap');
});

test('parsePrompt and mergeAISpec auto-adopt new instruments, 432 Hz concert tuning, and exactBass/sourceUrl', () => {
  const bhangra = parsePrompt('Punjabi folk bhangra with tumbi, algoza, dhol, and brass hit at 432 Hz', {
    mixModern: false,
  });
  assert.equal(bhangra.patches.lead, 'tumbi');
  assert.equal(bhangra.patches.chords, 'brasshit');
  assert.equal(bhangra.kit, 'dhol');
  assert.equal(bhangra.tuningCents, -32);

  const synthSpec = parsePrompt('Amapiano log drum bass with vocal chop lead, dx7 fm keys, and tropical pluck at +12 cents');
  assert.equal(synthSpec.patches.bass, 'logdrum');
  assert.equal(synthSpec.patches.lead, 'voxchop');
  assert.equal(synthSpec.patches.chords, 'fmkeys');
  assert.equal(synthSpec.patches.arp, 'plucksaw');
  assert.equal(synthSpec.tuningCents, 12);

  const rockSpec = parsePrompt('Hard rock distorted guitar riff with slap bass and shakuhachi');
  assert.equal(rockSpec.patches.lead, 'distguitar');
  assert.equal(rockSpec.patches.bass, 'slapbass');

  const kotoSpec = parsePrompt('Japanese koto and shakuhachi with steelpan');
  assert.equal(kotoSpec.patches.arp, 'koto');
  assert.equal(kotoSpec.patches.lead, 'shakuhachi');

  const mergedYouTube = mergeAISpec(parsePrompt('youtube song'), {
    title: 'Sample Hit',
    isRealWorldSong: true,
    matchedSongTitle: 'Sample Hit',
    matchedArtist: 'Test Artist',
    sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    tuningCents: -18,
    bass: 'moogbass',
    chords: 'mutedguitar',
    lead: 'whistlelead',
    pad: 'celestapad',
    arp: 'bouzouki',
    exactBass: [
      { step: 0, note: 'E2', durSteps: 4, vel: 0.9 },
      { step: 8, note: 'B2', durSteps: 4, vel: 0.85 },
    ],
  });
  assert.equal(mergedYouTube.tuningCents, -18);
  assert.equal(mergedYouTube.patches.bass, 'moogbass');
  assert.equal(mergedYouTube.patches.chords, 'mutedguitar');
  assert.equal(mergedYouTube.patches.lead, 'whistlelead');
  assert.equal(mergedYouTube.patches.pad, 'celestapad');
  assert.equal(mergedYouTube.patches.arp, 'bouzouki');
  assert.equal(mergedYouTube.exactBass?.length, 2);
  assert.equal(mergedYouTube.exactBass?.[0].midi, 40);
  assert.equal(mergedYouTube.matchedSong?.sourceUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
});

test('parsePrompt and mergeAISpec preserve full Indian acoustic ensemble (dhol, harmonium, damru, shehnai, tabla, tanpura, sitar) without Velvet Dusk or bansuri', () => {
  const prompt = 'dhol , harmonium ,damru , shenai ,tabla tanpura , sitar';
  const spec = parsePrompt(prompt, { mixModern: false });

  assert.equal(spec.genre, 'hindustani');
  assert.ok(spec.bpm >= 100, `Expected festive acoustic ensemble BPM >= 100, got ${spec.bpm}`);
  assert.equal(spec.patches.lead, 'shehnai');
  assert.equal(spec.patches.chords, 'sitar');
  assert.equal(spec.patches.pad, 'harmonium');
  assert.equal(spec.patches.arp, 'tanpura');
  assert.equal(spec.kit, 'dhol');
  assert.deepEqual(spec.secondaryKits, ['damru', 'tabla']);
  assert.equal(spec.explicitLayers?.lead, true);
  assert.equal(spec.explicitLayers?.chords, true);
  assert.equal(spec.explicitLayers?.pad, true);
  assert.equal(spec.explicitLayers?.arp, true);
  assert.equal(spec.explicitLayers?.drums, true);
  assert.ok(!/velvet|dusk/i.test(spec.title), `Unexpected modern title: ${spec.title}`);
  assert.ok(!/bansuri/i.test(spec.notes), `Unexpected unrequested bansuri in notes: ${spec.notes}`);
  assert.ok(spec.echo <= 0.05 && spec.warmth <= 0.14, 'Expected pure acoustic mix settings');

  // Even if an AI response tries to overwrite title/notes/lead with "Velvet Dusk" & "bansuri", mergeAISpec blocks it
  const merged = mergeAISpec(spec, {
    title: 'Velvet Dusk',
    bpm: 72,
    lead: 'bansuri',
    notes: 'A warm Hindustani piece in G minor. Bansuri leads over a tanpura drone.',
  });
  assert.ok(!/velvet|dusk/i.test(merged.title), `mergeAISpec leaked forbidden title: ${merged.title}`);
  assert.equal(merged.patches.lead, 'shehnai');
  assert.ok(!/bansuri/i.test(merged.notes), `mergeAISpec leaked bansuri note: ${merged.notes}`);
  assert.deepEqual(merged.secondaryKits, ['damru', 'tabla']);
});

test('parsePrompt adopts every single STUDIO_INSTRUMENTS entry without compound regex collisions', () => {
  for (const inst of STUDIO_INSTRUMENTS) {
    const spec = parsePrompt(`Play ${inst.name}`, { mixModern: false });
    const inPatches = Object.values(spec.patches).includes(inst.patchId);
    const inKit = Boolean(spec.kit && (spec.kit === inst.patchId || (inst.patchId === 'conga' && spec.kit === 'latin')));
    assert.ok(inPatches || inKit, `Failed to adopt catalog instrument "${inst.name}" (${inst.patchId}), got kit="${spec.kit}" patches=${JSON.stringify(spec.patches)}`);
  }

  const eg = parsePrompt('electric guitar solo', { mixModern: false });
  assert.equal(eg.patches.lead, 'electricguitar');
  assert.notEqual(eg.patches.chords, 'acousticguitar');
  assert.equal(eg.drums, false);

  const bg = parsePrompt('bass guitar', { mixModern: false });
  assert.equal(bg.patches.bass, 'bassguitar');
  assert.equal(bg.explicitLayers?.bass, true);
  assert.equal(bg.explicitLayers?.lead, false);

  const tinWhistle = parsePrompt('Irish tin whistle solo', { mixModern: false });
  assert.equal(tinWhistle.patches.lead, 'recorder');

  const steelDrum = parsePrompt('relaxing steel drum', { mixModern: false });
  assert.equal(steelDrum.patches.lead, 'steelpan');
  assert.equal(steelDrum.drums, false);
});

test('parsePrompt spotlights chords/pad/arp instruments as lead, preserves crystal glass pad, and generates distinct backgrounds across prompts', () => {
  const piano = parsePrompt('piano', { mixModern: false });
  assert.equal(piano.patches.lead, 'piano');
  assert.equal(piano.patches.chords, 'piano');
  assert.equal(piano.explicitLayers?.lead, true);
  assert.equal(piano.explicitLayers?.pad, false);
  assert.equal(piano.drums, false);

  const organ = parsePrompt('church organ', { mixModern: false });
  assert.equal(organ.patches.lead, 'pipeorgan');
  assert.equal(organ.drums, false);

  const ambientGlass = parsePrompt(
    'Peaceful ambient meditation in F lydian, crystal glass pad, harp, drumless',
    { mixModern: false }
  );
  assert.equal(ambientGlass.patches.pad, 'glasspad');
  assert.equal(ambientGlass.patches.arp, 'harp');
  assert.equal(ambientGlass.drums, false);

  const happyPop = parsePrompt('happy upbeat pop with trumpet');
  const darkTechno = parsePrompt('dark intense cyberpunk techno');
  const sadPiano = parsePrompt('sad slow acoustic piano');
  assert.notDeepEqual(happyPop.progression, darkTechno.progression);
  assert.notDeepEqual(happyPop.bassPattern16, sadPiano.bassPattern16);
  assert.notDeepEqual(darkTechno.chordPattern16, happyPop.chordPattern16);

  const cover = parsePrompt('piano cover of Blue Eyes', { mixModern: false });
  const merged = mergeAISpec(cover, {
    title: 'Blue Eyes',
    isRealWorldSong: true,
    matchedSongTitle: 'Blue Eyes',
    matchedArtist: 'Yo Yo Honey Singh',
    genre: 'pop',
    lead: 'Vocal Hum',
    chords: 'Rhodes Electric Piano',
    kit: 'Electro Kit',
  });
  assert.equal(merged.patches.lead, 'piano');
  assert.equal(merged.patches.chords, 'piano');
  assert.equal(merged.kit, 'electro');
});

test('parsePrompt and mergeAISpec isolate bare single-instrument prompts in Pure Only mode and support Mix Instruments toggle', () => {
  for (const [promptText, expectedSlot, expectedPatch] of [
    ['sitar', 'lead', 'sitar'],
    ['bansuri', 'lead', 'bansuri'],
    ['violin', 'lead', 'violin'],
    ['trumpet', 'lead', 'trumpet'],
    ['electric guitar', 'lead', 'electricguitar'],
  ] as const) {
    const pureSpec = parsePrompt(promptText, { mixModern: false });
    assert.equal(pureSpec.patches[expectedSlot], expectedPatch, `${promptText} must adopt ${expectedPatch}`);
    assert.equal(pureSpec.drums, false, `${promptText} must not mix unrequested drums in Pure Only mode`);
    assert.equal(pureSpec.explicitLayers?.drums, false, `${promptText} explicitLayers.drums must be false`);
    assert.equal(pureSpec.explicitLayers?.bass, false, `${promptText} must not mix bass`);
    assert.equal(pureSpec.explicitLayers?.chords, false, `${promptText} must not mix unrequested chords`);
    assert.equal(pureSpec.explicitLayers?.pad, false, `${promptText} must not mix unrequested pad`);
    assert.equal(pureSpec.explicitLayers?.arp, false, `${promptText} must not auto-add tanpura/arp for bare instrument`);
    assert.equal(pureSpec.explicitLayers?.[expectedSlot], true, `${promptText} must enable ${expectedSlot}`);

    // AI hallucinating backing tracks & sectionOverrides must be stripped in Pure Only mode
    const aiMerged = mergeAISpec(pureSpec, {
      drums: true,
      bass: 'sub808',
      chords: 'brass',
      pad: 'warmpad',
      arp: 'tanpura',
      lead: expectedPatch,
      sectionOverrides: [
        { sectionType: 'intro', drums: true, bass: true, chords: true, pad: true, arp: true, lead: true },
        { sectionType: 'chorus', drums: true, bass: true, chords: true, pad: true, arp: true, lead: true },
      ],
    });
    assert.equal(aiMerged.drums, false);
    assert.equal(aiMerged.explicitLayers?.bass, false);
    assert.equal(aiMerged.explicitLayers?.chords, false);
    assert.equal(aiMerged.explicitLayers?.pad, false);
    assert.equal(aiMerged.explicitLayers?.arp, false);
    assert.equal(aiMerged.sectionOverrides?.chorus?.drums, false);
    assert.equal(aiMerged.sectionOverrides?.chorus?.bass, false);
    assert.equal(aiMerged.sectionOverrides?.chorus?.pad, false);
    assert.equal(aiMerged.sectionOverrides?.chorus?.arp, false);

    // Toggling to Mix Instruments enables complementary backing; toggling back restores Pure Only
    const mixed = applyMixModeToSpec(aiMerged, true);
    assert.equal(mixed.mixModern, true);
    assert.equal(mixed.drums, true);
    assert.equal(mixed.explicitLayers?.bass, true);
    assert.equal(mixed.explicitLayers?.chords, true);
    assert.equal(mixed.explicitLayers?.pad, true);

    const backToPure = applyMixModeToSpec(mixed, false);
    assert.equal(backToPure.mixModern, false);
    assert.equal(backToPure.drums, false);
    assert.equal(backToPure.explicitLayers?.bass, false);
    assert.equal(backToPure.explicitLayers?.chords, false);
    assert.equal(backToPure.explicitLayers?.pad, false);
    assert.equal(backToPure.explicitLayers?.arp, false);
  }

  // Chordal+melodic solo instruments (harmonium, piano) only enable slots playing their own patch
  for (const [promptText, patchId] of [
    ['harmonium', 'harmonium'],
    ['piano', 'piano'],
  ] as const) {
    const pureSpec = parsePrompt(promptText, { mixModern: false });
    assert.equal(pureSpec.drums, false);
    assert.equal(pureSpec.explicitLayers?.bass, false);
    assert.equal(pureSpec.explicitLayers?.arp, false);
    for (const slot of ['bass', 'chords', 'pad', 'arp', 'lead'] as const) {
      if (pureSpec.explicitLayers?.[slot]) {
        assert.equal(pureSpec.patches[slot], patchId, `${promptText} slot ${slot} must only play ${patchId}`);
      }
    }
  }
});
