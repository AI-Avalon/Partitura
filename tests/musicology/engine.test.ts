import { describe, expect, it } from 'vitest';
import { BasicMIDI } from 'spessasynth_core';
import { buildSyntheticMidi, loadMidiDataFixtures, type MidiFixture } from '../helpers/midiFixtures';
import { ingestAndNormalizeMidi } from '../../src/engine/analyzer/ingest';
import { arrangeScore } from '../../src/engine/arranger/arrange';
import { ENSEMBLE_PROFILES } from '../../src/engine/playability/ensembles';
import { getMaxPitchForRole, INSTRUMENT_PROFILES } from '../../src/engine/playability/instruments';
import { canPlayDoubleStop } from '../../src/engine/playability/doubleStop';
import { findLilViolationPair } from '../../src/engine/playability/lil';
import { exportArrangementToMidi } from '../../src/export/midi/exportMidi';
import type { ArrangeParams } from '../../src/types/arrangement';

function buildSixSyntheticPatterns(): MidiFixture[] {
  const q = 480;
  // 1. Melody + Alberti arpeggio accompaniment (16 bars, two distinct sections)
  const pat1Rh = [];
  const pat1Lh = [];
  const alb = [48, 55, 52, 55];
  for (let bar = 0; bar < 16; bar++) {
    const t0 = bar * 4 * q;
    const melPitch = bar < 8 ? 72 + ((bar * 2) % 7) : 76 - (bar % 5);
    pat1Rh.push({ tick: t0, duration: 2 * q, pitch: melPitch, velocity: 88 });
    pat1Rh.push({ tick: t0 + 2 * q, duration: 2 * q, pitch: melPitch + 2, velocity: 82 });
    for (let s = 0; s < 8; s++) {
      pat1Lh.push({ tick: t0 + s * (q / 2), duration: q / 2, pitch: alb[s % 4], velocity: 70 });
    }
  }

  // 2. 3-voice Polyphony
  const pat2T1 = [];
  const pat2T2 = [];
  const pat2T3 = [];
  for (let bar = 0; bar < 8; bar++) {
    const t0 = bar * 4 * q;
    for (let b = 0; b < 4; b++) {
      pat2T1.push({ tick: t0 + b * q, duration: q, pitch: 72 + ((bar + b) % 8), velocity: 84 });
      pat2T2.push({ tick: t0 + b * q, duration: q, pitch: 64 + ((bar + b * 2) % 5), velocity: 74 });
    }
    pat2T3.push({ tick: t0, duration: 4 * q, pitch: 48 + (bar % 4) * 2, velocity: 78 });
  }

  // 3. Forte Block Chords
  const pat3 = [];
  for (let bar = 0; bar < 8; bar++) {
    const t0 = bar * 4 * q;
    for (let b = 0; b < 2; b++) {
      const t = t0 + b * 2 * q;
      for (const p of [48, 55, 60, 64, 67, 72]) {
        pat3.push({ tick: t, duration: 2 * q, pitch: p, velocity: 105 });
      }
    }
  }

  // 4. Meter (4/4 -> 3/4 -> 6/8) & Tempo changes (80 -> 144 -> 96)
  const pat4 = [];
  // m1-2: 4/4 (0..3840)
  for (let i = 0; i < 8; i++) pat4.push({ tick: i * q, duration: q, pitch: 69 + (i % 5), velocity: 86 });
  // m3-4: 3/4 (3840..6720)
  for (let i = 0; i < 6; i++) pat4.push({ tick: 3840 + i * q, duration: q, pitch: 71 + (i % 4), velocity: 90 });
  // m5-6: 6/8 (6720..9600, each bar = 1440 ticks)
  for (let i = 0; i < 12; i++) pat4.push({ tick: 6720 + i * (q / 2), duration: q / 2, pitch: 74 - (i % 4), velocity: 80 });

  // 5. Dense Low-Bass Mud (C2, E2, G2, B2 clumped low)
  const pat5 = [];
  for (let bar = 0; bar < 8; bar++) {
    const t0 = bar * 4 * q;
    pat5.push({ tick: t0, duration: 4 * q, pitch: 36, velocity: 84 }); // C2
    pat5.push({ tick: t0, duration: 4 * q, pitch: 40, velocity: 76 }); // E2 (LIL m3/M3 mud)
    pat5.push({ tick: t0, duration: 4 * q, pitch: 43, velocity: 74 }); // G2
    pat5.push({ tick: t0, duration: 4 * q, pitch: 47, velocity: 72 }); // B2
    pat5.push({ tick: t0, duration: 2 * q, pitch: 72 + (bar % 5), velocity: 90 });
  }

  // 6. Pure Monophonic Melody with extreme leaps (pitch 30..104)
  const pat6 = [];
  const leapPitches = [32, 84, 38, 98, 67, 102, 50, 74, 43, 88, 60, 72, 64, 67, 72, 76];
  for (let i = 0; i < leapPitches.length; i++) {
    pat6.push({ tick: i * 2 * q, duration: 2 * q, pitch: leapPitches[i], velocity: 85 });
  }

  return [
    {
      name: 'syn-1-melody-alberti',
      fileName: 'syn1.mid',
      source: 'synthetic',
      bytes: buildSyntheticMidi({
        tracks: [
          { name: 'RH', notes: pat1Rh },
          { name: 'LH', notes: pat1Lh },
        ],
      }),
    },
    {
      name: 'syn-2-polyphony',
      fileName: 'syn2.mid',
      source: 'synthetic',
      bytes: buildSyntheticMidi({
        tracks: [
          { name: 'Soprano', notes: pat2T1 },
          { name: 'Alto', notes: pat2T2 },
          { name: 'Bass', notes: pat2T3 },
        ],
      }),
    },
    {
      name: 'syn-3-forte-chords',
      fileName: 'syn3.mid',
      source: 'synthetic',
      bytes: buildSyntheticMidi({ tracks: [{ name: 'Chords', notes: pat3 }] }),
    },
    {
      name: 'syn-4-meter-tempo',
      fileName: 'syn4.mid',
      source: 'synthetic',
      bytes: buildSyntheticMidi({
        tracks: [{ name: 'Mixed', notes: pat4 }],
        timeSigs: [
          { tick: 0, num: 4, den: 4 },
          { tick: 3840, num: 3, den: 4 },
          { tick: 6720, num: 6, den: 8 },
        ],
        tempos: [
          { tick: 0, bpm: 80 },
          { tick: 3840, bpm: 144 },
          { tick: 6720, bpm: 96 },
        ],
      }),
    },
    {
      name: 'syn-5-low-mud',
      fileName: 'syn5.mid',
      source: 'synthetic',
      bytes: buildSyntheticMidi({ tracks: [{ name: 'LowMud', notes: pat5 }] }),
    },
    {
      name: 'syn-6-monophonic-extreme',
      fileName: 'syn6.mid',
      source: 'synthetic',
      bytes: buildSyntheticMidi({ tracks: [{ name: 'Mono', notes: pat6 }] }),
    },
  ];
}

describe('Layer 1: Musicology & Playability across all midi_data + 6 synthetic x 11 ensembles', () => {
  const realFixtures = loadMidiDataFixtures();
  const synFixtures = buildSixSyntheticPatterns();
  const allFixtures = [...realFixtures, ...synFixtures];

  it('has midi_data real fixtures + 6 synthetic patterns ready', () => {
    expect(realFixtures.length).toBeGreaterThanOrEqual(2);
    expect(synFixtures.length).toBe(6);
  });

  for (const fx of allFixtures) {
    const normalized = ingestAndNormalizeMidi(fx.bytes, { fileName: fx.fileName });

    for (const ens of ENSEMBLE_PROFILES) {
      it(`${fx.name} -> ${ens.id} obeys all playability, LIL, technique rest, and active-part invariants`, () => {
        const params: ArrangeParams = {
          ensembleId: ens.id,
          melodyRotation: 0.85,
          countermelodyDensity: 0.85,
          pizzUsage: 0.5,
          difficulty: 0.7,
          tempoMultiplier: 1.0,
          metadata: {
            title: fx.name,
            subtitle: '',
            composer: 'Test Composer',
            arranger: 'Partitura',
          },
        };

        const result = arrangeScore(normalized, params);
        expect(result.parts.length).toBe(ens.parts.length);
        expect(result.measures.length).toBeGreaterThan(0);

        // 1. Per-part checks
        const activeMeasuresTotal = result.measures.filter((m) =>
          normalized.notes.some((n) => n.startTick >= m.startTick && n.startTick < m.startTick + m.durationTicks),
        ).length;

        for (const part of result.parts) {
          const prof = INSTRUMENT_PROFILES[part.instrument];

          // No silent part > 80% of active measures
          if (activeMeasuresTotal >= 2) {
            const silentRatio = 1 - part.activeMeasureCount / activeMeasuresTotal;
            expect(silentRatio).toBeLessThanOrEqual(0.8);
          }

          for (let ni = 0; ni < part.notes.length; ni++) {
            const n = part.notes[ni];
            const m = result.measures[n.measureIndex];
            expect(m).toBeDefined();

            // Measure boundary integrity
            expect(n.startTick).toBeGreaterThanOrEqual(m.startTick);
            expect(n.startTick + n.durationTicks).toBeLessThanOrEqual(m.startTick + m.durationTicks);

            // Range check
            const maxAllowed = getMaxPitchForRole(part.instrument, n.role === 'melody', params.difficulty);
            expect(n.pitch).toBeGreaterThanOrEqual(prof.minPitch);
            expect(n.pitch).toBeLessThanOrEqual(maxAllowed);

            // violin_duo G3 check
            if (ens.id === 'violin_duo') {
              expect(n.pitch).toBeGreaterThanOrEqual(55);
            }

            // Double stop playability
            if (n.doubleStopPitch !== undefined) {
              expect(canPlayDoubleStop(part.instrument, n.pitch, n.doubleStopPitch, params.difficulty)).toBe(true);
            }

            // Technique switch rest invariants
            if (ni > 0) {
              const prev = part.notes[ni - 1];
              const gapTicks = n.startTick - (prev.startTick + prev.durationTicks);
              const secPerTick = 60 / (m.bpm * 480);
              const gapSec = gapTicks * secPerTick;
              const beatTicks = Math.round((480 * 4) / m.beatType);

              if ((prev.technique === 'pizz') !== (n.technique === 'pizz')) {
                expect(gapSec).toBeGreaterThanOrEqual(0.5);
                const reqBeats = m.bpm >= 132 ? 2 : 1;
                expect(gapTicks).toBeGreaterThanOrEqual(beatTicks * reqBeats);
              }
              if (prev.muted !== n.muted) {
                expect(gapSec).toBeGreaterThanOrEqual(2.0);
              }
            }
          }
        }

        // 2. Vertical slice LIL & Cello Octet density checks
        for (let mi = 0; mi < result.measures.length; mi++) {
          const m = result.measures[mi];
          const beatTicks = Math.round((480 * 4) / m.beatType);
          for (let t = m.startTick; t < m.startTick + m.durationTicks; t += beatTicks) {
            const soundingPitches: number[] = [];
            for (const part of result.parts) {
              const found = part.notes.find(
                (n) => n.measureIndex === mi && n.startTick <= t && n.startTick + n.durationTicks > t,
              );
              if (found) soundingPitches.push(found.pitch);
            }
            if (soundingPitches.length >= 2) {
              expect(findLilViolationPair(soundingPitches)).toBeNull();
            }
            if (ens.id === 'cello_octet') {
              const lowCount = soundingPitches.filter((p) => p >= 36 && p <= 48).length;
              expect(lowCount).toBeLessThanOrEqual(2);
            }
          }
        }
      });
    }
  }

  it('rotates melody across multiple parts when melodyRotation >= 0.8 on multi-section pieces', () => {
    const fx = allFixtures[0];
    const normalized = ingestAndNormalizeMidi(fx.bytes, { fileName: fx.fileName });
    const res = arrangeScore(normalized, {
      ensembleId: 'string_quartet',
      melodyRotation: 0.9,
      countermelodyDensity: 0.85,
      pizzUsage: 0.3,
      difficulty: 0.6,
      tempoMultiplier: 1.0,
      metadata: { title: fx.name, subtitle: '', composer: 'Test', arranger: 'Partitura' },
    });
    const partsWithMelody = res.parts.filter((p) => p.notes.some((n) => n.role === 'melody'));
    expect(partsWithMelody.length).toBeGreaterThanOrEqual(2);
    const counterNotes = res.parts.flatMap((p) => p.notes.filter((n) => n.role === 'countermelody'));
    expect(counterNotes.length).toBeGreaterThan(0);
  });

  it('exports valid SMF1 MIDI binary readable by BasicMIDI', () => {
    const fx = allFixtures[0];
    const normalized = ingestAndNormalizeMidi(fx.bytes, { fileName: fx.fileName });
    const res = arrangeScore(normalized, {
      ensembleId: 'string_quartet',
      melodyRotation: 0.5,
      countermelodyDensity: 0.5,
      pizzUsage: 0.3,
      difficulty: 0.5,
      tempoMultiplier: 1.0,
      metadata: { title: fx.name, subtitle: '', composer: 'Test', arranger: 'Partitura' },
    });
    const midBytes = exportArrangementToMidi(res);
    const parsed = BasicMIDI.fromArrayBuffer(
      midBytes.buffer.slice(midBytes.byteOffset, midBytes.byteOffset + midBytes.byteLength) as ArrayBuffer,
      'arranged.mid',
    );
    expect(parsed.tracks.length).toBe(4);
  });

  it('preserves octave leaps across entire phrases without single-note wraparounds', () => {
    const q = 480;
    // Phrase with octave leaps starting below Violin G3 (C3=48 -> C4=60 -> G3=55 -> G4=67 -> E4=64 -> E5=76)
    const melPitches = [48, 60, 55, 67, 64, 76, 62, 74];
    const midi = buildSyntheticMidi({
      tracks: [
        {
          name: 'Melody',
          notes: melPitches.map((p, i) => ({ tick: i * q, duration: q, pitch: p, velocity: 90 })),
        },
        {
          name: 'Bass',
          notes: [
            { tick: 0, duration: 4 * q, pitch: 36, velocity: 75 },
            { tick: 4 * q, duration: 4 * q, pitch: 43, velocity: 75 },
          ],
        },
      ],
    });
    const norm = ingestAndNormalizeMidi(midi, { fileName: 'octave-phrase.mid' });
    const res = arrangeScore(norm, {
      ensembleId: 'string_quartet',
      melodyRotation: 0,
      melodyRotationEnabled: false,
      countermelodyDensity: 0.2,
      pizzUsage: 0.1,
      difficulty: 0.6,
      tempoMultiplier: 1.0,
      metadata: { title: 'Octave Phrase', subtitle: '', composer: 'Test', arranger: 'Partitura' },
    });

    const vn1Mel = res.parts[0].notes.filter((n) => n.role === 'melody');
    expect(vn1Mel.length).toBe(melPitches.length);
    for (let i = 1; i < vn1Mel.length; i++) {
      expect(vn1Mel[i].pitch - vn1Mel[i - 1].pitch).toBe(melPitches[i] - melPitches[i - 1]);
    }
    for (const n of vn1Mel) {
      expect(n.pitch).toBeGreaterThanOrEqual(55);
      expect(n.pitch).toBeLessThanOrEqual(93);
    }
  });

  it('computes string-resonant optimal key recommendations and transposes coherently', () => {
    const q = 480;
    // Db Major (5 flats) melody + bass
    const midi = buildSyntheticMidi({
      keySigs: [{ tick: 0, sf: -5, mi: 0 }],
      tracks: [
        {
          name: 'RH',
          notes: [61, 65, 68, 73, 70, 68, 65, 61].map((p, i) => ({ tick: i * q, duration: q, pitch: p, velocity: 85 })),
        },
        {
          name: 'LH',
          notes: [49, 44, 49, 44].map((p, i) => ({ tick: i * 2 * q, duration: 2 * q, pitch: p, velocity: 75 })),
        },
      ],
    });
    const norm = ingestAndNormalizeMidi(midi, { fileName: 'db-major.mid' });
    const baseRes = arrangeScore(norm, {
      ensembleId: 'string_quartet',
      melodyRotation: 0.5,
      countermelodyDensity: 0.4,
      pizzUsage: 0.2,
      difficulty: 0.6,
      tempoMultiplier: 1.0,
      metadata: { title: 'Db Test', subtitle: '', composer: 'Test', arranger: 'Partitura' },
    });

    expect(baseRes.keyRecommendations.length).toBeGreaterThanOrEqual(3);
    // +1 semitone -> D Major (2 sharps) is a prime string recommendation from Db Major
    expect(baseRes.keyRecommendations.some((r) => r.fifths === 2 || r.fifths === 1)).toBe(true);

    const transposed = arrangeScore(norm, {
      ...baseRes.params,
      transposeSemitones: 1,
    });
    expect(transposed.effectiveKey.fifths).toBe(2); // D Major
    expect(transposed.measures[0].fifths).toBe(2);
  });

  it('honors melodyRotationEnabled=false, sectionOverrides, chordOverrides, and doubleStopDensity', () => {
    const fx = allFixtures[0];
    const norm = ingestAndNormalizeMidi(fx.bytes, { fileName: fx.fileName });

    // Rotation OFF locks melody to P1
    const noRot = arrangeScore(norm, {
      ensembleId: 'string_quartet',
      melodyRotation: 0.9,
      melodyRotationEnabled: false,
      countermelodyDensity: 0.6,
      pizzUsage: 0.3,
      difficulty: 0.7,
      doubleStopDensity: 'none',
      tempoMultiplier: 1.0,
      metadata: { title: 'NoRot', subtitle: '', composer: 'Test', arranger: 'Partitura' },
    });
    expect(noRot.parts[0].notes.some((n) => n.role === 'melody')).toBe(true);
    expect(noRot.parts.slice(1).every((p) => p.notes.every((n) => n.role !== 'melody'))).toBe(true);
    expect(noRot.parts.every((p) => p.notes.every((n) => n.doubleStopPitch === undefined))).toBe(true);

    // Section override assigns Viola (P3) solo in section 0 & chord override sets m.0 to G7
    const overridden = arrangeScore(norm, {
      ensembleId: 'string_quartet',
      melodyRotation: 0.5,
      melodyRotationEnabled: true,
      countermelodyDensity: 0.5,
      pizzUsage: 0.3,
      difficulty: 0.85,
      doubleStopDensity: 'rich',
      tempoMultiplier: 1.0,
      sectionOverrides: {
        0: { melodyPartId: 'P3', textureMode: 'arpeggio', doubleStopDensity: 'rich' },
      },
      chordOverrides: {
        0: { symbol: 'G7', rootPc: 7, bassPc: 7, pcs: [7, 11, 2, 5] },
      },
      metadata: { title: 'Override', subtitle: '', composer: 'Test', arranger: 'Partitura' },
    });
    expect(overridden.measures[0].chordSymbol).toBe('G7');
    expect(overridden.sections[0].melodyPartId).toBe('P3');
    expect(overridden.parts[2].notes.some((n) => n.role === 'melody' && n.measureIndex === 0)).toBe(true);
    for (const p of overridden.parts) {
      for (const n of p.notes) {
        if (n.doubleStopPitch !== undefined) {
          expect(canPlayDoubleStop(p.instrument, n.pitch, n.doubleStopPitch, 0.85)).toBe(true);
        }
      }
    }
  });
});
