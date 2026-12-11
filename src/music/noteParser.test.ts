import test from 'node:test';
import assert from 'node:assert/strict';
import { formatNotesToString, parsePastedNotes, SAMPLE_PASTE_MELODIES } from './noteParser';

test('parsePastedNotes parses scientific pitch, chords, rests, and durations accurately', () => {
  const events = parsePastedNotes('C4:1/8 D4:1/8 (C4+E4+G4):1/4 - E4:1/8');
  assert.equal(events.length, 4);
  assert.deepEqual(events[0].midis, [60]);
  assert.equal(events[0].step, 0);
  assert.equal(events[0].durSteps, 2);

  assert.deepEqual(events[1].midis, [62]);
  assert.equal(events[1].step, 2);

  assert.deepEqual(events[2].midis, [60, 64, 67]);
  assert.equal(events[2].step, 4);
  assert.equal(events[2].durSteps, 4);

  // Rest "-" of default 2 steps pushes E4 to step 10
  assert.deepEqual(events[3].midis, [64]);
  assert.equal(events[3].step, 10);
});

test('parsePastedNotes supports Indian Sargam and MIDI numbers', () => {
  const sargam = parsePastedNotes("Sa Re Ga Ma Pa Dha Ni Sa'", { defaultOctave: 4, keyPc: 0 });
  assert.deepEqual(
    sargam.map((e) => e.midis[0]),
    [60, 62, 64, 65, 67, 69, 71, 72]
  );

  const midiNums = parsePastedNotes('60 64 67 72');
  assert.deepEqual(
    midiNums.map((e) => e.midis[0]),
    [60, 64, 67, 72]
  );
});

test('formatNotesToString roundtrips pasted notes and chords cleanly', () => {
  const text = formatNotesToString([
    { step: 0, midi: 60, durSteps: 2 },
    { step: 2, midi: 64, durSteps: 2 },
    { step: 16, midi: 67, durSteps: 4 },
    { step: 16, midi: 71, durSteps: 4 },
  ]);
  assert.equal(text, 'C4 E4 | (G4+B4):1/4');

  const sample = parsePastedNotes(SAMPLE_PASTE_MELODIES[0].notes);
  assert.ok(sample.length >= 15);
});

test('parsePastedNotes preserves exact intended register across bare letters and explicit octaves (Jana Gana Mana)', () => {
  const fullAnthemText = [
    'C D E E E E E E E E D E F',
    'E E E D D D B3 D C',
    'C G G G G G G G G F# G',
    'F F F E E E D F E',
    'E E E E E D G G G F F',
    'E E E D D D B3 D C',
    'C D E E E E D E F',
    'E F G G G F E D F E',
    'E E D D D B3 D C',
    'G G G G G G F# G',
    'F F F E E E D F E',
    'C5 B C5 B A B A G A',
    'C C D D E E D E F',
  ].join('\n');

  const events = parsePastedNotes(fullAnthemText, { defaultOctave: 4, stepSize: 2 });
  const midis = events.map((e) => e.midis[0]);

  // Line 1: C4 D4 E4...
  assert.deepEqual(midis.slice(0, 4), [60, 62, 64, 64]);
  // Line 2 ending: B3 D4 C4
  assert.deepEqual(midis.slice(19, 22), [59, 62, 60]);
  // Line 3: C4 -> ascending G4 (NOT G3!) and F#4 -> G4
  assert.deepEqual(midis.slice(22, 26), [60, 67, 67, 67]);
  assert.deepEqual(midis.slice(30, 33), [67, 66, 67]);
  // Line 12 -> 13: C5 B4 C5 B4 A4 B4 A4 G4 A4 -> back to C4 C4 D4 D4 E4
  const c5Idx = midis.indexOf(72);
  assert.ok(c5Idx > 50);
  assert.deepEqual(midis.slice(c5Idx, c5Idx + 14), [72, 71, 72, 71, 69, 71, 69, 67, 69, 60, 60, 62, 62, 64]);
});
