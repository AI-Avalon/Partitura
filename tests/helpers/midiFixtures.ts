import fs from 'node:fs';
import path from 'node:path';

export interface MidiFixture {
  name: string;
  fileName: string;
  bytes: Uint8Array;
  source: 'midi_data' | 'synthetic';
}

export function loadMidiDataFixtures(): MidiFixture[] {
  const dir = path.resolve(process.cwd(), 'midi_data');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /\.(mid|midi)$/i.test(f))
    .sort()
    .map((f) => ({
      name: f.replace(/\.(mid|midi)$/i, ''),
      fileName: f,
      bytes: new Uint8Array(fs.readFileSync(path.join(dir, f))),
      source: 'midi_data' as const,
    }));
}

function writeVarLen(value: number): number[] {
  let v = value >>> 0;
  const bytes = [v & 0x7f];
  while ((v >>= 7) > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
  }
  return bytes;
}

export interface RawMidiNoteSpec {
  tick: number;
  duration: number;
  pitch: number;
  velocity?: number;
  channel?: number;
}

export interface BuildMidiOptions {
  ppq?: number;
  format?: 0 | 1;
  tracks?: {
    name?: string;
    program?: number;
    channel?: number;
    notes: RawMidiNoteSpec[];
    cc?: { tick: number; controller: number; value: number; channel?: number }[];
  }[];
  tempos?: { tick: number; bpm: number }[];
  timeSigs?: { tick: number; num: number; den: number }[];
  keySigs?: { tick: number; sf: number; mi: number }[];
}

/**
 * Deterministic SMF builder for synthetic tests and public-domain fixtures.
 */
export function buildSyntheticMidi(opts: BuildMidiOptions): Uint8Array {
  const ppq = opts.ppq ?? 480;
  const format = opts.format ?? 1;
  const tracks = opts.tracks ?? [{ name: 'Piano', notes: [] }];
  const tempos = opts.tempos ?? [{ tick: 0, bpm: 120 }];
  const timeSigs = opts.timeSigs ?? [{ tick: 0, num: 4, den: 4 }];
  const keySigs = opts.keySigs ?? [{ tick: 0, sf: 0, mi: 0 }];

  const encodeTrack = (events: { tick: number; order: number; data: number[] }[]): number[] => {
    events.sort((a, b) => a.tick - b.tick || a.order - b.order);
    const body: number[] = [];
    let lastTick = 0;
    for (const ev of events) {
      const delta = Math.max(0, ev.tick - lastTick);
      lastTick = ev.tick;
      body.push(...writeVarLen(delta), ...ev.data);
    }
    body.push(0x00, 0xff, 0x2f, 0x00);
    const len = body.length;
    return [
      0x4d, 0x54, 0x72, 0x6b,
      (len >>> 24) & 0xff,
      (len >>> 16) & 0xff,
      (len >>> 8) & 0xff,
      len & 0xff,
      ...body,
    ];
  };

  const trackChunks: number[][] = [];
  const trackCount = format === 0 ? 1 : tracks.length;

  for (let ti = 0; ti < trackCount; ti++) {
    const events: { tick: number; order: number; data: number[] }[] = [];
    if (ti === 0) {
      for (const ts of timeSigs) {
        const denPow = Math.round(Math.log2(ts.den));
        events.push({ tick: ts.tick, order: 0, data: [0xff, 0x58, 0x04, ts.num, denPow, 24, 8] });
      }
      for (const ks of keySigs) {
        events.push({ tick: ks.tick, order: 1, data: [0xff, 0x59, 0x02, ks.sf & 0xff, ks.mi & 0xff] });
      }
      for (const tp of tempos) {
        const us = Math.round(60_000_000 / tp.bpm);
        events.push({
          tick: tp.tick,
          order: 2,
          data: [0xff, 0x51, 0x03, (us >>> 16) & 0xff, (us >>> 8) & 0xff, us & 0xff],
        });
      }
    }

    const tr = tracks[ti];
    if (tr.name) {
      const nameBytes = Array.from(new TextEncoder().encode(tr.name));
      events.push({ tick: 0, order: 3, data: [0xff, 0x03, ...writeVarLen(nameBytes.length), ...nameBytes] });
    }
    const baseCh = tr.channel ?? 0;
    if (tr.program !== undefined) {
      events.push({ tick: 0, order: 4, data: [0xc0 | (baseCh & 0x0f), tr.program & 0x7f] });
    }
    for (const cc of tr.cc ?? []) {
      const ch = cc.channel ?? baseCh;
      events.push({ tick: cc.tick, order: 5, data: [0xb0 | (ch & 0x0f), cc.controller & 0x7f, cc.value & 0x7f] });
    }
    for (const n of tr.notes) {
      const ch = n.channel ?? baseCh;
      const vel = Math.max(1, Math.min(127, n.velocity ?? 80));
      const pitch = Math.max(0, Math.min(127, n.pitch));
      events.push({ tick: n.tick, order: 10, data: [0x90 | (ch & 0x0f), pitch, vel] });
      events.push({ tick: n.tick + Math.max(1, n.duration), order: 8, data: [0x80 | (ch & 0x0f), pitch, 0] });
    }
    trackChunks.push(encodeTrack(events));
  }

  const header = [
    0x4d, 0x54, 0x68, 0x64,
    0x00, 0x00, 0x00, 0x06,
    0x00, format,
    (trackCount >>> 8) & 0xff, trackCount & 0xff,
    (ppq >>> 8) & 0xff, ppq & 0xff,
  ];

  const allBytes = [...header, ...trackChunks.flat()];
  return new Uint8Array(allBytes);
}
