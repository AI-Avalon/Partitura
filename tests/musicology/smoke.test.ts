import { describe, expect, it } from 'vitest';
import { loadMidiDataFixtures } from '../helpers/midiFixtures';

describe('Phase 0 musicology fixture discovery', () => {
  it('discovers midi_data fixtures with valid MThd headers', () => {
    const fixtures = loadMidiDataFixtures();
    expect(fixtures.length).toBeGreaterThanOrEqual(2);
    for (const fx of fixtures) {
      const hdr = new TextDecoder('ascii').decode(fx.bytes.slice(0, 4));
      expect(hdr).toBe('MThd');
    }
  });
});
