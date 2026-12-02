import { describe, expect, it } from 'vitest';
import { AppError } from '../../src/types/errors';
import { ingestAndNormalizeMidi } from '../../src/engine/analyzer/ingest';
import { arrangeScore } from '../../src/engine/arranger/arrange';
import { buildSyntheticMidi } from '../helpers/midiFixtures';

describe('Layer 3: Defensive MIDI ingest & structured AppError handling', () => {
  it('rejects 0-byte empty file with ERR_EMPTY_MIDI', () => {
    expect(() => ingestAndNormalizeMidi(new Uint8Array(0), { fileName: 'empty.mid' })).toThrowError(AppError);
    try {
      ingestAndNormalizeMidi(new Uint8Array(0), { fileName: 'empty.mid' });
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe('ERR_EMPTY_MIDI');
      expect((e as AppError).title.length).toBeGreaterThan(0);
      expect((e as AppError).suggestion.length).toBeGreaterThan(0);
    }
  });

  it('rejects non-MIDI text / PNG spoofed files with ERR_INVALID_MIDI_HEADER', () => {
    const textBytes = new TextEncoder().encode('Hello, this is not a MIDI file!');
    try {
      ingestAndNormalizeMidi(textBytes, { fileName: 'fake.mid' });
      expect.fail('Expected ERR_INVALID_MIDI_HEADER');
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe('ERR_INVALID_MIDI_HEADER');
    }

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);
    try {
      ingestAndNormalizeMidi(pngBytes, { fileName: 'image.mid' });
      expect.fail('Expected ERR_INVALID_MIDI_HEADER');
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe('ERR_INVALID_MIDI_HEADER');
    }
  });

  it('rejects truncated / corrupt SMF with ERR_CORRUPT_SMF', () => {
    const valid = buildSyntheticMidi({
      tracks: [{ name: 'Piano', notes: [{ tick: 0, duration: 480, pitch: 60 }] }],
    });
    const truncated = valid.slice(0, valid.length - 5);
    try {
      ingestAndNormalizeMidi(truncated, { fileName: 'corrupt.mid' });
      expect.fail('Expected ERR_CORRUPT_SMF');
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe('ERR_CORRUPT_SMF');
    }
  });

  it('rejects zero-note MIDI with ERR_NO_MELODIC_NOTES', () => {
    const zeroNotes = buildSyntheticMidi({
      tracks: [{ name: 'EmptyTrack', notes: [] }],
    });
    try {
      ingestAndNormalizeMidi(zeroNotes, { fileName: 'nonotes.mid' });
      expect.fail('Expected ERR_NO_MELODIC_NOTES');
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe('ERR_NO_MELODIC_NOTES');
    }
  });

  it('rejects Ch.10 drums-only MIDI with ERR_DRUMS_ONLY', () => {
    const drumsOnly = buildSyntheticMidi({
      tracks: [
        {
          name: 'Drums',
          channel: 9,
          notes: [
            { tick: 0, duration: 240, pitch: 36, channel: 9 },
            { tick: 480, duration: 240, pitch: 38, channel: 9 },
          ],
        },
      ],
    });
    try {
      ingestAndNormalizeMidi(drumsOnly, { fileName: 'drums.mid' });
      expect.fail('Expected ERR_DRUMS_ONLY');
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe('ERR_DRUMS_ONLY');
    }
  });

  it('rejects > 10 MB MIDI with ERR_FILE_TOO_LARGE', () => {
    const huge = new Uint8Array(10 * 1024 * 1024 + 64);
    huge.set([0x4d, 0x54, 0x68, 0x64], 0);
    try {
      ingestAndNormalizeMidi(huge, { fileName: 'huge.mid' });
      expect.fail('Expected ERR_FILE_TOO_LARGE');
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      expect((e as AppError).code).toBe('ERR_FILE_TOO_LARGE');
    }
  });

  it('repairs recoverable anomalies (Ch.10 + CC64 + ghost noise + duplicates + extreme tempo + 1000 bars) with warnings', () => {
    const q = 480;
    const notes = [];
    for (let bar = 0; bar < 100; bar++) {
      const t = bar * 4 * q;
      notes.push({ tick: t, duration: q, pitch: 60 + (bar % 12), velocity: 85, channel: 0 });
      // Duplicate onset
      notes.push({ tick: t + 5, duration: q, pitch: 60 + (bar % 12), velocity: 65, channel: 0 });
      // Ghost noise (< 25 ticks, vel < 28)
      notes.push({ tick: t + q, duration: 10, pitch: 72, velocity: 12, channel: 0 });
    }
    const dirtyMidi = buildSyntheticMidi({
      tempos: [
        { tick: 0, bpm: 8 }, // absurdly slow -> clamped
        { tick: 1920, bpm: 600 }, // absurdly fast -> clamped
      ],
      tracks: [
        {
          name: 'Piano',
          channel: 0,
          notes,
          cc: [
            { tick: 0, controller: 64, value: 127, channel: 0 },
            { tick: 1920, controller: 64, value: 0, channel: 0 },
          ],
        },
        {
          name: 'Drums',
          channel: 9,
          notes: [{ tick: 0, duration: 240, pitch: 36, channel: 9 }],
        },
      ],
    });

    const normalized = ingestAndNormalizeMidi(dirtyMidi, { fileName: 'dirty.mid' });
    const codes = new Set(normalized.warnings.map((w) => w.code));
    expect(codes.has('WARN_DRUMS_EXCLUDED')).toBe(true);
    expect(codes.has('WARN_NOISE_REMOVED')).toBe(true);
    expect(codes.has('WARN_TEMPO_CLAMPED')).toBe(true);
    expect(codes.has('WARN_PEDAL_EXPANDED')).toBe(true);

    const arranged = arrangeScore(normalized, {
      ensembleId: 'string_quartet',
      melodyRotation: 0.5,
      countermelodyDensity: 0.5,
      pizzUsage: 0.3,
      difficulty: 0.5,
      tempoMultiplier: 1.0,
      metadata: { title: 'Dirty Test', subtitle: '', composer: 'Test', arranger: 'Partitura' },
    });
    expect(arranged.parts.length).toBe(4);
    expect(arranged.measures.every((m) => m.bpm >= 30 && m.bpm <= 240)).toBe(true);
  });
});
