import { describe, expect, it } from 'vitest';
import { BasicMIDI } from 'spessasynth_core';
import { loadMidiDataFixtures } from '../helpers/midiFixtures';
import { ingestAndNormalizeMidi } from '../../src/engine/analyzer/ingest';
import { arrangeScore } from '../../src/engine/arranger/arrange';
import { buildPlaybackMidi } from '../../src/audio/buildPlaybackMidi';

describe('Layer 1/3: Dual-stream playback MIDI & CC11/CC1 shaping', () => {
  it('generates dual-stream playback MIDI with non-Ch.10 channels, CC11/CC1 curves, and piano A/B track', () => {
    const fx = loadMidiDataFixtures()[0];
    const norm = ingestAndNormalizeMidi(fx.bytes, { fileName: fx.fileName });
    const arranged = arrangeScore(norm, {
      ensembleId: 'cello_octet',
      melodyRotation: 0.7,
      countermelodyDensity: 0.6,
      pizzUsage: 0.4,
      difficulty: 0.6,
      tempoMultiplier: 1.0,
      metadata: { title: fx.name, subtitle: '', composer: 'Test', arranger: 'Partitura' },
    });

    const bundle = buildPlaybackMidi(arranged);
    expect(bundle.stringChannels.length).toBe(8);
    expect(bundle.stringChannels).not.toContain(9);
    expect(bundle.pianoChannel).not.toBe(9);
    expect(bundle.stringChannels).not.toContain(bundle.pianoChannel);

    const parsed = BasicMIDI.fromArrayBuffer(
      bundle.midiBytes.buffer.slice(bundle.midiBytes.byteOffset, bundle.midiBytes.byteOffset + bundle.midiBytes.byteLength) as ArrayBuffer,
      'playback.mid',
    );
    expect(parsed.tracks.length).toBe(9); // 8 string parts + 1 original piano track

    // Verify CC11 (Expression) and CC1 (Modulation/Vibrato) events are emitted on string tracks
    let cc11Count = 0;
    let cc1Count = 0;
    for (let t = 0; t < 8; t++) {
      for (const ev of parsed.tracks[t].events) {
        if ((ev.statusByte & 0xf0) === 0xb0) {
          if (ev.data[0] === 11) cc11Count++;
          if (ev.data[0] === 1) cc1Count++;
        }
      }
    }
    expect(cc11Count).toBeGreaterThan(20);
    expect(cc1Count).toBeGreaterThan(20);
  });
});
