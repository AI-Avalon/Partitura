import type { ArrangementResult, ArrangedPart, TechniqueType } from '../types/arrangement';

function writeVarLen(value: number): number[] {
  let v = Math.max(0, Math.floor(value)) >>> 0;
  const bytes = [v & 0x7f];
  while ((v >>= 7) > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
  }
  return bytes;
}

function techniqueToPlaybackProgram(part: ArrangedPart, tech: TechniqueType, isEnsembleSection: boolean): number {
  if (tech === 'pizz') return 45; // Pizzicato Strings
  if (tech === 'tremolo') return 44; // Tremolo Strings
  if (isEnsembleSection && part.instrument !== 'contrabass') {
    return 48; // String Ensemble 1 for lush orchestral blend
  }
  return part.midiProgram - 1; // 40=Vn, 41=Va, 42=Vc, 43=Cb
}

export interface PlaybackMidiBundle {
  midiBytes: Uint8Array;
  stringChannels: number[]; // 0-based MIDI channel per arranged part
  pianoChannel: number; // 0-based MIDI channel for original piano A/B comparison
}

/**
 * Builds a dual-stream SMF1 MIDI where arranged string parts and original piano notes
 * share the exact same tempo/tick timeline for zero-latency A/B channel-mute comparison,
 * complete with 50ms-interval CC11 (Expression) and CC1 (Vibrato) curves.
 */
export function buildPlaybackMidi(arrangement: ArrangementResult): PlaybackMidiBundle {
  const ppq = 480;
  const stringChannels: number[] = [];
  let chCursor = 0;
  for (let i = 0; i < arrangement.parts.length; i++) {
    if (chCursor === 9) chCursor++; // Skip GM percussion channel 10 (0-based 9)
    stringChannels.push(chCursor++);
  }
  if (chCursor === 9) chCursor++;
  const pianoChannel = Math.min(15, chCursor);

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

  const trackChunks: number[][] = [];
  const isEnsemble = arrangement.params.ensembleId === 'string_orchestra';

  const getBpmAtTick = (tick: number): number => {
    const m = arrangement.measures.find((ms) => tick >= ms.startTick && tick < ms.startTick + ms.durationTicks);
    return m ? m.bpm : arrangement.measures[0]?.bpm ?? 120;
  };

  for (let pIdx = 0; pIdx < arrangement.parts.length; pIdx++) {
    const part = arrangement.parts[pIdx];
    const ch = stringChannels[pIdx];
    const events: { tick: number; order: number; data: number[] }[] = [];

    if (pIdx === 0) {
      let prevBpm = -1;
      for (const m of arrangement.measures) {
        if (Math.abs(m.bpm - prevBpm) >= 0.5) {
          const us = Math.round(60_000_000 / Math.max(20, m.bpm));
          events.push({
            tick: m.startTick,
            order: 0,
            data: [0xff, 0x51, 0x03, (us >>> 16) & 0xff, (us >>> 8) & 0xff, us & 0xff],
          });
          prevBpm = m.bpm;
        }
      }
    }

    const panVal = Math.max(0, Math.min(127, Math.round(((part.pan + 90) / 180) * 127)));
    events.push({ tick: 0, order: 1, data: [0xb0 | ch, 10, panVal] });
    events.push({ tick: 0, order: 1, data: [0xb0 | ch, 7, 108] });
    events.push({ tick: 0, order: 1, data: [0xb0 | ch, 91, 32] }); // Subtle reverb send

    let activeProg = -1;
    let lastCurveTick = -999;

    for (const n of part.notes) {
      const prog = techniqueToPlaybackProgram(part, n.technique, isEnsemble);
      if (prog !== activeProg) {
        events.push({ tick: n.startTick, order: 2, data: [0xc0 | ch, prog & 0x7f] });
        activeProg = prog;
      }

      const vel = Math.max(20, Math.min(127, n.velocity));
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

      // 50ms-interval CC11 (Expression) + CC1 (Vibrato) shaping on bowed sustained notes
      if (n.technique !== 'pizz' && n.technique !== 'spiccato') {
        const bpm = getBpmAtTick(n.startTick);
        const ticksPer50ms = Math.max(20, Math.round((0.05 * bpm * ppq) / 60));
        const baseExpr = Math.min(122, Math.max(58, Math.round(vel * 0.95)));
        const steps = Math.max(1, Math.min(24, Math.floor(n.durationTicks / ticksPer50ms)));

        for (let s = 0; s <= steps; s++) {
          const ct = n.startTick + Math.min(n.durationTicks - 5, s * ticksPer50ms);
          if (ct <= lastCurveTick) continue;
          lastCurveTick = ct;
          const phase = s / Math.max(1, steps);
          // Arch swell: soft attack -> bloom at 45% -> natural taper
          const swell = Math.sin(phase * Math.PI);
          const cc11 = Math.max(45, Math.min(127, Math.round(baseExpr * (0.82 + 0.22 * swell))));
          const cc1 = n.role === 'melody' ? Math.round(18 + 34 * swell) : Math.round(8 + 16 * swell);
          events.push({ tick: ct, order: 6, data: [0xb0 | ch, 11, cc11] });
          events.push({ tick: ct, order: 6, data: [0xb0 | ch, 1, cc1] });
        }
      } else {
        events.push({ tick: n.startTick, order: 6, data: [0xb0 | ch, 11, 110] });
        events.push({ tick: n.startTick, order: 6, data: [0xb0 | ch, 1, 0] });
      }
    }

    trackChunks.push(encodeTrack(events));
  }

  // Original Piano reference track for zero-latency A/B comparison
  const pianoEvents: { tick: number; order: number; data: number[] }[] = [
    { tick: 0, order: 1, data: [0xc0 | pianoChannel, 0] },
    { tick: 0, order: 1, data: [0xb0 | pianoChannel, 7, 108] },
    { tick: 0, order: 1, data: [0xb0 | pianoChannel, 10, 64] },
  ];
  const mul = Math.max(0.5, Math.min(1.5, arrangement.params.tempoMultiplier || 1.0));
  void mul;
  for (const orig of arrangement.originalNotes) {
    const vel = Math.max(20, Math.min(127, orig.velocity));
    pianoEvents.push({ tick: orig.startTick, order: 10, data: [0x90 | pianoChannel, orig.pitch & 0x7f, vel] });
    pianoEvents.push({
      tick: orig.startTick + orig.durationTicks,
      order: 8,
      data: [0x80 | pianoChannel, orig.pitch & 0x7f, 0],
    });
  }
  trackChunks.push(encodeTrack(pianoEvents));

  const nTracks = trackChunks.length;
  const header = [
    0x4d, 0x54, 0x68, 0x64,
    0x00, 0x00, 0x00, 0x06,
    0x00, 0x01,
    (nTracks >>> 8) & 0xff, nTracks & 0xff,
    (ppq >>> 8) & 0xff, ppq & 0xff,
  ];

  return {
    midiBytes: new Uint8Array([...header, ...trackChunks.flat()]),
    stringChannels,
    pianoChannel,
  };
}
