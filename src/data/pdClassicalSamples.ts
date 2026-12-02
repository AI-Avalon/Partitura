/**
 * Deterministic SMF builder & Public Domain classical samples for browser quick-load.
 */
function writeVarLen(value: number): number[] {
  let v = value >>> 0;
  const bytes = [v & 0x7f];
  while ((v >>= 7) > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
  }
  return bytes;
}

interface SimpleNote {
  tick: number;
  dur: number;
  pitch: number;
  vel?: number;
}

function buildSimpleSmf(
  title: string,
  bpm: number,
  num: number,
  den: number,
  fifths: number,
  rh: SimpleNote[],
  lh: SimpleNote[],
): Uint8Array {
  const ppq = 480;
  const encodeTrack = (
    name: string,
    notes: SimpleNote[],
    includeMeta: boolean,
  ): number[] => {
    const events: { tick: number; order: number; data: number[] }[] = [];
    if (includeMeta) {
      const denPow = Math.round(Math.log2(den));
      events.push({ tick: 0, order: 0, data: [0xff, 0x58, 0x04, num, denPow, 24, 8] });
      events.push({ tick: 0, order: 1, data: [0xff, 0x59, 0x02, fifths & 0xff, 0x00] });
      const us = Math.round(60_000_000 / bpm);
      events.push({
        tick: 0,
        order: 2,
        data: [0xff, 0x51, 0x03, (us >>> 16) & 0xff, (us >>> 8) & 0xff, us & 0xff],
      });
    }
    const nameBytes = Array.from(new TextEncoder().encode(name));
    events.push({ tick: 0, order: 3, data: [0xff, 0x03, ...writeVarLen(nameBytes.length), ...nameBytes] });
    events.push({ tick: 0, order: 4, data: [0xc0, 0x00] });
    for (const n of notes) {
      events.push({ tick: n.tick, order: 10, data: [0x90, n.pitch, n.vel ?? 82] });
      events.push({ tick: n.tick + n.dur, order: 8, data: [0x80, n.pitch, 0] });
    }
    events.sort((a, b) => a.tick - b.tick || a.order - b.order);
    const body: number[] = [];
    let last = 0;
    for (const ev of events) {
      body.push(...writeVarLen(Math.max(0, ev.tick - last)), ...ev.data);
      last = ev.tick;
    }
    body.push(0x00, 0xff, 0x2f, 0x00);
    const len = body.length;
    return [
      0x4d, 0x54, 0x72, 0x6b,
      (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff,
      ...body,
    ];
  };

  const t1 = encodeTrack(`${title} RH`, rh, true);
  const t2 = encodeTrack(`${title} LH`, lh, false);
  const hdr = [
    0x4d, 0x54, 0x68, 0x64,
    0x00, 0x00, 0x00, 0x06,
    0x00, 0x01, 0x00, 0x02,
    (ppq >>> 8) & 0xff, ppq & 0xff,
  ];
  return new Uint8Array([...hdr, ...t1, ...t2]);
}

export interface PdSampleMeta {
  id: string;
  title: string;
  composer: string;
  description: string;
  build: () => Uint8Array;
}

export const PD_CLASSICAL_SAMPLES: PdSampleMeta[] = [
  {
    id: 'bach-minuet-g',
    title: 'メヌエット ト長調 BWV Anh.114',
    composer: 'J.S. Bach / C. Petzold',
    description: '3/4拍子・二声ポリフォニーの古典小品',
    build: () => {
      const q = 480;
      const e = 240;
      const rh: SimpleNote[] = [
        // m1
        { tick: 0, dur: q, pitch: 74, vel: 88 },
        { tick: q, dur: e, pitch: 67, vel: 78 },
        { tick: q + e, dur: e, pitch: 69, vel: 78 },
        { tick: 2 * q, dur: e, pitch: 71, vel: 80 },
        { tick: 2 * q + e, dur: e, pitch: 72, vel: 82 },
        // m2
        { tick: 3 * q, dur: q, pitch: 74, vel: 88 },
        { tick: 4 * q, dur: q, pitch: 67, vel: 76 },
        { tick: 5 * q, dur: q, pitch: 67, vel: 76 },
        // m3
        { tick: 6 * q, dur: q, pitch: 76, vel: 90 },
        { tick: 7 * q, dur: e, pitch: 72, vel: 82 },
        { tick: 7 * q + e, dur: e, pitch: 74, vel: 84 },
        { tick: 8 * q, dur: e, pitch: 76, vel: 86 },
        { tick: 8 * q + e, dur: e, pitch: 78, vel: 88 },
        // m4
        { tick: 9 * q, dur: q, pitch: 79, vel: 92 },
        { tick: 10 * q, dur: q, pitch: 67, vel: 76 },
        { tick: 11 * q, dur: q, pitch: 67, vel: 76 },
        // m5
        { tick: 12 * q, dur: q, pitch: 72, vel: 86 },
        { tick: 13 * q, dur: e, pitch: 74, vel: 84 },
        { tick: 13 * q + e, dur: e, pitch: 72, vel: 82 },
        { tick: 14 * q, dur: e, pitch: 71, vel: 80 },
        { tick: 14 * q + e, dur: e, pitch: 69, vel: 78 },
        // m6
        { tick: 15 * q, dur: q, pitch: 71, vel: 86 },
        { tick: 16 * q, dur: e, pitch: 72, vel: 84 },
        { tick: 16 * q + e, dur: e, pitch: 71, vel: 82 },
        { tick: 17 * q, dur: e, pitch: 69, vel: 80 },
        { tick: 17 * q + e, dur: e, pitch: 67, vel: 78 },
        // m7
        { tick: 18 * q, dur: q, pitch: 66, vel: 84 },
        { tick: 19 * q, dur: e, pitch: 67, vel: 82 },
        { tick: 19 * q + e, dur: e, pitch: 69, vel: 82 },
        { tick: 20 * q, dur: e, pitch: 71, vel: 84 },
        { tick: 20 * q + e, dur: e, pitch: 67, vel: 80 },
        // m8
        { tick: 21 * q, dur: 3 * q, pitch: 69, vel: 88 },
      ];
      const lh: SimpleNote[] = [
        { tick: 0, dur: 2 * q, pitch: 55, vel: 72 },
        { tick: 0, dur: 2 * q, pitch: 59, vel: 68 },
        { tick: 2 * q, dur: q, pitch: 57, vel: 70 },
        { tick: 3 * q, dur: 3 * q, pitch: 59, vel: 72 },
        { tick: 6 * q, dur: 3 * q, pitch: 60, vel: 74 },
        { tick: 9 * q, dur: 3 * q, pitch: 59, vel: 72 },
        { tick: 12 * q, dur: 3 * q, pitch: 48, vel: 74 },
        { tick: 15 * q, dur: 3 * q, pitch: 55, vel: 74 },
        { tick: 18 * q, dur: 2 * q, pitch: 50, vel: 76 },
        { tick: 20 * q, dur: q, pitch: 55, vel: 72 },
        { tick: 21 * q, dur: 2 * q, pitch: 50, vel: 78 },
        { tick: 23 * q, dur: q, pitch: 38, vel: 74 },
      ];
      return buildSimpleSmf('Minuet in G', 112, 3, 4, 1, rh, lh);
    },
  },
  {
    id: 'pachelbel-canon-d',
    title: 'カノン ニ長調（抜粋）',
    composer: 'Johann Pachelbel',
    description: '4/4拍子・通奏低音と3度カノンの循環和声',
    build: () => {
      const q = 480;
      const bassPattern = [50, 45, 47, 42, 43, 38, 43, 45]; // D A B F# G D G A
      const melPattern = [78, 76, 74, 73, 71, 69, 71, 73];
      const altPattern = [69, 69, 66, 66, 67, 66, 67, 69];
      const rh: SimpleNote[] = [];
      const lh: SimpleNote[] = [];
      for (let rep = 0; rep < 2; rep++) {
        for (let i = 0; i < bassPattern.length; i++) {
          const t = (rep * 8 + i) * 2 * q;
          lh.push({ tick: t, dur: 2 * q, pitch: bassPattern[i], vel: 74 });
          lh.push({ tick: t, dur: 2 * q, pitch: altPattern[i], vel: 66 });
          if (rep === 0) {
            rh.push({ tick: t, dur: 2 * q, pitch: melPattern[i], vel: 84 });
          } else {
            rh.push({ tick: t, dur: q, pitch: melPattern[i] + 12 * 0, vel: 86 });
            rh.push({ tick: t + q, dur: q, pitch: melPattern[(i + 1) % 8], vel: 80 });
          }
        }
      }
      return buildSimpleSmf('Canon in D', 72, 4, 4, 2, rh, lh);
    },
  },
  {
    id: 'mozart-ave-verum',
    title: 'アヴェ・ヴェルム・コルプス K.618（抜粋）',
    composer: 'W.A. Mozart',
    description: '4/4拍子・弦楽四声合唱的な静謐な和声進行',
    build: () => {
      const q = 480;
      const chords: [number, number, number, number][] = [
        [50, 57, 62, 69], // D
        [50, 57, 62, 69],
        [49, 55, 64, 67], // A7/C#
        [50, 57, 62, 66], // D
        [45, 57, 64, 69], // A
        [47, 59, 62, 67], // G/B
        [45, 57, 61, 64], // A
        [50, 57, 62, 66], // D
      ];
      const rh: SimpleNote[] = [];
      const lh: SimpleNote[] = [];
      chords.forEach((c, idx) => {
        const t = idx * 4 * q;
        lh.push({ tick: t, dur: 4 * q, pitch: c[0], vel: 68 });
        lh.push({ tick: t, dur: 4 * q, pitch: c[1], vel: 64 });
        rh.push({ tick: t, dur: 4 * q, pitch: c[2], vel: 72 });
        rh.push({ tick: t, dur: 4 * q, pitch: c[3], vel: 84 });
      });
      return buildSimpleSmf('Ave Verum Corpus', 66, 4, 4, 2, rh, lh);
    },
  },
];
