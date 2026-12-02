import { describe, expect, it } from 'vitest';
import { buildSyntheticMidi } from '../helpers/midiFixtures';

describe('Phase 0 error test harness smoke', () => {
  it('builds synthetic SMF bytes', () => {
    const midi = buildSyntheticMidi({
      tracks: [{ name: 'Test', notes: [{ tick: 0, duration: 480, pitch: 60 }] }],
    });
    expect(midi.byteLength).toBeGreaterThan(24);
    expect(new TextDecoder('ascii').decode(midi.slice(0, 4))).toBe('MThd');
  });
});
