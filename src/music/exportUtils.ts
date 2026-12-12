import type { GeneratedSong, SerializedState, TrackId } from '../types/music';
import { TRACKS } from './styles';
import { clamp } from './theory';

export function encodeWav(buffer: AudioBuffer, normalize = true): { bytes: Uint8Array; peak: number } {
  const ch = buffer.numberOfChannels;
  const len = buffer.length;
  const sr = buffer.sampleRate;
  const left = buffer.getChannelData(0);
  const right = ch > 1 ? buffer.getChannelData(1) : left;

  let peak = 0;
  for (let i = 0; i < len; i++) {
    const a = Math.abs(left[i]);
    const b = Math.abs(right[i]);
    if (a > peak) peak = a;
    if (b > peak) peak = b;
  }

  const gain = normalize && peak > 0.001 ? Math.min(4.0, 0.94 / peak) : 1;
  const dataSize = len * 2 * 2; // 16-bit stereo
  const bytes = new Uint8Array(44 + dataSize);
  const view = new DataView(bytes.buffer);

  const str = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };

  str(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 2, true); // stereo
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  str(36, 'data');
  view.setUint32(40, dataSize, true);

  let p = 44;
  for (let i = 0; i < len; i++) {
    const l = clamp(left[i] * gain, -1, 1);
    const r = clamp(right[i] * gain, -1, 1);
    view.setInt16(p, Math.round(l * 32767), true);
    view.setInt16(p + 2, Math.round(r * 32767), true);
    p += 4;
  }

  return { bytes, peak };
}

function vlq(n: number): number[] {
  const out: number[] = [];
  let v = Math.max(0, Math.round(n));
  out.unshift(v & 0x7f);
  while ((v >>= 7) > 0) out.unshift((v & 0x7f) | 0x80);
  return out;
}

const DRUM_GM: Record<string, number> = {
  kick: 36,
  snare: 38,
  clap: 39,
  hat: 42,
  ohat: 46,
  perc: 47,
};

export function buildMidi(song: GeneratedSong): Uint8Array {
  const ppq = 480;
  const stepTicks = ppq / 4;
  const usPerBeat = Math.round(60000000 / Math.max(40, song.spec.bpm));

  const tracksData: Uint8Array[] = [];

  const tsNum = song.spec.timeSignature === '3/4' ? 3 : song.spec.timeSignature === '6/8' ? 6 : 4;
  const tsDenPow = song.spec.timeSignature === '6/8' ? 3 : 2;

  // Tempo & time signature track
  const tempoBytes: number[] = [
    0x00, 0xff, 0x58, 0x04, tsNum, tsDenPow, 24, 8,
    0x00, 0xff, 0x51, 0x03,
    (usPerBeat >> 16) & 0xff,
    (usPerBeat >> 8) & 0xff,
    usPerBeat & 0xff,
    0x00, 0xff, 0x2f, 0x00,
  ];
  tracksData.push(new Uint8Array(tempoBytes));

  const melTracks: TrackId[] = TRACKS.filter((t) => t !== 'fx');
  melTracks.forEach((t, idx) => {
    const ch = t === 'drums' ? 9 : idx;
    const rawEvents: { tick: number; status: number; d1: number; d2: number }[] = [];
    for (const ev of song.tracks[t]) {
      const note = t === 'drums' ? DRUM_GM[ev.lane || 'kick'] || 36 : clamp(Math.round(ev.n), 0, 127);
      const vel = clamp(Math.round(ev.v * 120), 1, 127);
      const t0 = Math.round(ev.t * stepTicks);
      const t1 = Math.max(t0 + 20, Math.round((ev.t + ev.d) * stepTicks));
      rawEvents.push({ tick: t0, status: 0x90 | ch, d1: note, d2: vel });
      rawEvents.push({ tick: t1, status: 0x80 | ch, d1: note, d2: 0 });
    }
    rawEvents.sort((a, b) => a.tick - b.tick || a.status - b.status);
    const bytes: number[] = [];
    let lastTick = 0;
    for (const e of rawEvents) {
      bytes.push(...vlq(e.tick - lastTick), e.status, e.d1, e.d2);
      lastTick = e.tick;
    }
    bytes.push(0x00, 0xff, 0x2f, 0x00);
    tracksData.push(new Uint8Array(bytes));
  });

  const chunks: number[] = [
    0x4d, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06,
    0x00, 0x01,
    (tracksData.length >> 8) & 0xff, tracksData.length & 0xff,
    (ppq >> 8) & 0xff, ppq & 0xff,
  ];

  for (const td of tracksData) {
    chunks.push(
      0x4d, 0x54, 0x72, 0x6b,
      (td.length >> 24) & 0xff,
      (td.length >> 16) & 0xff,
      (td.length >> 8) & 0xff,
      td.length & 0xff,
      ...td
    );
  }
  return new Uint8Array(chunks);
}

export function buildSoloMidi(
  notes: { step: number; midi: number; durSteps: number; vel: number }[],
  bpm: number
): Uint8Array {
  const ppq = 480;
  const stepTicks = ppq / 4;
  const usPerBeat = Math.round(60000000 / Math.max(40, bpm));
  const tempoBytes = new Uint8Array([
    0x00, 0xff, 0x51, 0x03,
    (usPerBeat >> 16) & 0xff,
    (usPerBeat >> 8) & 0xff,
    usPerBeat & 0xff,
    0x00, 0xff, 0x2f, 0x00,
  ]);
  const minStep = notes.reduce((m, n) => Math.min(m, n.step), Infinity);
  const offset = Number.isFinite(minStep) ? minStep : 0;
  const rawEvents: { tick: number; status: number; d1: number; d2: number }[] = [];
  for (const n of notes) {
    const pitch = clamp(Math.round(n.midi), 0, 127);
    const vel = clamp(Math.round(n.vel * 120), 1, 127);
    const t0 = Math.round(Math.max(0, n.step - offset) * stepTicks);
    const t1 = Math.max(t0 + 24, Math.round((Math.max(0, n.step - offset) + n.durSteps) * stepTicks));
    rawEvents.push({ tick: t0, status: 0x90, d1: pitch, d2: vel });
    rawEvents.push({ tick: t1, status: 0x80, d1: pitch, d2: 0 });
  }
  rawEvents.sort((a, b) => a.tick - b.tick || a.status - b.status);
  const noteBytes: number[] = [];
  let lastTick = 0;
  for (const e of rawEvents) {
    noteBytes.push(...vlq(e.tick - lastTick), e.status, e.d1, e.d2);
    lastTick = e.tick;
  }
  noteBytes.push(0x00, 0xff, 0x2f, 0x00);
  const tracksData = [tempoBytes, new Uint8Array(noteBytes)];
  const chunks: number[] = [
    0x4d, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06,
    0x00, 0x01,
    0x00, 0x02,
    (ppq >> 8) & 0xff, ppq & 0xff,
  ];
  for (const td of tracksData) {
    chunks.push(
      0x4d, 0x54, 0x72, 0x6b,
      (td.length >> 24) & 0xff,
      (td.length >> 16) & 0xff,
      (td.length >> 8) & 0xff,
      td.length & 0xff,
      ...td
    );
  }
  return new Uint8Array(chunks);
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function makeZip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const crc = crc32(f.data);
    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true); // store
    lv.setUint32(14, crc, true);
    lv.setUint32(18, f.data.length, true);
    lv.setUint32(22, f.data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lh.set(nameBytes, 30);

    localParts.push(lh, f.data);

    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, f.data.length, true);
    cv.setUint32(24, f.data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);
    centralParts.push(ch);

    offset += lh.length + f.data.length;
  }

  const cdSize = centralParts.reduce((a, b) => a + b.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + cdSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const p of centralParts) {
    out.set(p, pos);
    pos += p.length;
  }
  out.set(eocd, pos);
  return out;
}

export function encodeShareCode(state: SerializedState): string {
  const json = JSON.stringify(state);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return 'TW2:' + btoa(bin);
}

export function decodeShareCode(code: string): SerializedState {
  const trimmed = code.trim();
  if (!trimmed.startsWith('TW2:') && !trimmed.startsWith('TW1:')) {
    throw new Error('That code is not a valid Tonewright share code.');
  }
  const raw = trimmed.slice(4);
  const bin = atob(raw);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const json = new TextDecoder().decode(bytes);
  const parsed = JSON.parse(json) as SerializedState;
  if (!parsed || !parsed.spec) throw new Error('That code has no song data inside it.');
  return parsed;
}
