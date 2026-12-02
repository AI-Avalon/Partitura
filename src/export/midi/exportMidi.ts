import type { ArrangementResult, ArrangedPart, TechniqueType } from '../../types/arrangement';

function writeVarLen(value: number): number[] {
  let v = Math.max(0, Math.floor(value)) >>> 0;
  const bytes = [v & 0x7f];
  while ((v >>= 7) > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
  }
  return bytes;
}

function techniqueToGmProgram(part: ArrangedPart, tech: TechniqueType): number {
  if (tech === 'pizz') return 45; // Pizzicato Strings (0-based)
  if (tech === 'tremolo') return 44; // Tremolo Strings (0-based)
  return part.midiProgram - 1; // 40=Vn, 41=Va, 42=Vc, 43=Cb
}

/**
 * Exports an arranged string score (or A/B dual-mode playback sequence) to a standard SMF Format 1 file.
 */
export function exportArrangementToMidi(arrangement: ArrangementResult): Uint8Array {
  const ppq = 480;
  const trackChunks: number[][] = [];

  const encodeTrack = (events: { tick: number; order: number; data: number[] }[]): number[] => {
    events.sort((a, b) => a.tick - b.tick || a.order - b.order);
    const body: number[] = [];
    let lastTick = 0;
    for (const ev of events) {
      const t = Math.max(lastTick, Math.round(ev.tick));
      const delta = t - lastTick;
      lastTick = t;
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

  // Tempo / TimeSig / KeySig track + Part 1..N
  for (let pIdx = 0; pIdx < arrangement.parts.length; pIdx++) {
    const part = arrangement.parts[pIdx];
    const events: { tick: number; order: number; data: number[] }[] = [];

    if (pIdx === 0) {
      let prevBpm = -1;
      let prevTime = '';
      let prevKey = '';
      for (const m of arrangement.measures) {
        const tsKey = `${m.beats}/${m.beatType}`;
        if (tsKey !== prevTime) {
          const denPow = Math.round(Math.log2(m.beatType));
          events.push({
            tick: m.startTick,
            order: 0,
            data: [0xff, 0x58, 0x04, m.beats, denPow, 24, 8],
          });
          prevTime = tsKey;
        }
        const kKey = `${m.fifths}:${m.mode}`;
        if (kKey !== prevKey) {
          events.push({
            tick: m.startTick,
            order: 1,
            data: [0xff, 0x59, 0x02, m.fifths & 0xff, m.mode === 'minor' ? 1 : 0],
          });
          prevKey = kKey;
        }
        if (Math.abs(m.bpm - prevBpm) >= 0.5) {
          const us = Math.round(60_000_000 / Math.max(20, m.bpm));
          events.push({
            tick: m.startTick,
            order: 2,
            data: [0xff, 0x51, 0x03, (us >>> 16) & 0xff, (us >>> 8) & 0xff, us & 0xff],
          });
          prevBpm = m.bpm;
        }
      }
    }

    const nameBytes = Array.from(new TextEncoder().encode(part.name));
    events.push({ tick: 0, order: 3, data: [0xff, 0x03, ...writeVarLen(nameBytes.length), ...nameBytes] });

    const ch = (part.midiChannel - 1) & 0x0f;
    const panVal = Math.max(0, Math.min(127, Math.round(((part.pan + 90) / 180) * 127)));
    events.push({ tick: 0, order: 4, data: [0xb0 | ch, 10, panVal] });
    events.push({ tick: 0, order: 4, data: [0xb0 | ch, 7, 108] });

    let activeProg = -1;
    for (const n of part.notes) {
      const prog = techniqueToGmProgram(part, n.technique);
      if (prog !== activeProg) {
        events.push({ tick: n.startTick, order: 5, data: [0xc0 | ch, prog & 0x7f] });
        activeProg = prog;
      }
      const vel = Math.max(1, Math.min(127, n.velocity));
      events.push({ tick: n.startTick, order: 10, data: [0x90 | ch, n.pitch & 0x7f, vel] });
      events.push({ tick: n.startTick + n.durationTicks, order: 8, data: [0x80 | ch, n.pitch & 0x7f, 0] });
      if (n.doubleStopPitch !== undefined) {
        events.push({ tick: n.startTick, order: 10, data: [0x90 | ch, n.doubleStopPitch & 0x7f, vel] });
        events.push({
          tick: n.startTick + n.durationTicks,
          order: 8,
          data: [0x80 | ch, n.doubleStopPitch & 0x7f, 0],
        });
      }
    }

    trackChunks.push(encodeTrack(events));
  }

  const nTracks = trackChunks.length;
  const header = [
    0x4d, 0x54, 0x68, 0x64,
    0x00, 0x00, 0x00, 0x06,
    0x00, 0x01,
    (nTracks >>> 8) & 0xff, nTracks & 0xff,
    (ppq >>> 8) & 0xff, ppq & 0xff,
  ];
  return new Uint8Array([...header, ...trackChunks.flat()]);
}
