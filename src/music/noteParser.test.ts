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
