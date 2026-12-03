export type PitchStep = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';

export interface PitchSpelling {
  step: PitchStep;
  alter: number; // -1, 0, +1
  octave: number;
  accidentalXml?: 'sharp' | 'flat' | 'natural';
}

const STEPS_ORDER: PitchStep[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const NATURAL_PC: Record<PitchStep, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

const SHARP_SPELLING: { step: PitchStep; alter: number }[] = [
  { step: 'C', alter: 0 },
  { step: 'C', alter: 1 },
  { step: 'D', alter: 0 },
  { step: 'D', alter: 1 },
  { step: 'E', alter: 0 },
  { step: 'F', alter: 0 },
  { step: 'F', alter: 1 },
  { step: 'G', alter: 0 },
  { step: 'G', alter: 1 },
  { step: 'A', alter: 0 },
  { step: 'A', alter: 1 },
  { step: 'B', alter: 0 },
];

const FLAT_SPELLING: { step: PitchStep; alter: number }[] = [
  { step: 'C', alter: 0 },
  { step: 'D', alter: -1 },
  { step: 'D', alter: 0 },
  { step: 'E', alter: -1 },
  { step: 'E', alter: 0 },
  { step: 'F', alter: 0 },
  { step: 'G', alter: -1 },
  { step: 'G', alter: 0 },
  { step: 'A', alter: -1 },
  { step: 'A', alter: 0 },
  { step: 'B', alter: -1 },
  { step: 'B', alter: 0 },
];

const SHARP_ORDER: PitchStep[] = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER: PitchStep[] = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

const MAJOR_STEP_IDX_BY_FIFTHS: Record<number, number> = {
  [-7]: 0, // Cb
  [-6]: 4, // Gb
  [-5]: 1, // Db
  [-4]: 5, // Ab
  [-3]: 2, // Eb
  [-2]: 6, // Bb
  [-1]: 3, // F
  [0]: 0,  // C
  [1]: 4,  // G
  [2]: 1,  // D
  [3]: 5,  // A
  [4]: 2,  // E
  [5]: 6,  // B
  [6]: 3,  // F#
  [7]: 0,  // C#
};

export class MeasureAccidentalTracker {
  private readonly keyAlterByStep = new Map<PitchStep, number>();
  private readonly currentMeasureAlter = new Map<string, number>();
  private readonly pcSpellingTable: { step: PitchStep; alter: number }[];
  private readonly fifths: number;

  constructor(fifths: number, mode: 'major' | 'minor' = 'major') {
    this.fifths = Math.max(-7, Math.min(7, fifths));
    for (const s of STEPS_ORDER) this.keyAlterByStep.set(s, 0);
    if (this.fifths > 0) {
      for (let i = 0; i < this.fifths; i++) {
        this.keyAlterByStep.set(SHARP_ORDER[i], 1);
      }
    } else if (this.fifths < 0) {
      for (let i = 0; i < -this.fifths; i++) {
        this.keyAlterByStep.set(FLAT_ORDER[i], -1);
      }
    }

    // Build key-aware spelling table for all 12 pitch classes (strictly alter in -1..+1)
    const fallback = this.fifths < 0 ? FLAT_SPELLING : SHARP_SPELLING;
    this.pcSpellingTable = fallback.map((entry) => ({ ...entry }));

    // 1. All 7 diatonic pitch classes map directly to their key-signature step & alter
    for (const step of STEPS_ORDER) {
      const alter = this.keyAlterByStep.get(step) ?? 0;
      const pc = (((NATURAL_PC[step] + alter) % 12) + 12) % 12;
      this.pcSpellingTable[pc] = { step, alter };
    }

    // 2. Harmonically intelligent spelling for key chromatic tones (leading tone in minor, #4, b7)
    const majStepIdx = MAJOR_STEP_IDX_BY_FIFTHS[this.fifths] ?? 0;
    if (mode === 'minor') {
      // Minor tonic is degree 6 (majStepIdx + 5), raised 7th is degree 5 (majStepIdx + 4)
      const step7 = STEPS_ORDER[(majStepIdx + 4) % 7];
      const baseAlter7 = this.keyAlterByStep.get(step7) ?? 0;
      if (baseAlter7 + 1 <= 1) {
        const raisedPc = (((NATURAL_PC[step7] + baseAlter7 + 1) % 12) + 12) % 12;
        this.pcSpellingTable[raisedPc] = { step: step7, alter: baseAlter7 + 1 };
      }
      // Raised 6th (melodic minor)
      const step6 = STEPS_ORDER[(majStepIdx + 3) % 7];
      const baseAlter6 = this.keyAlterByStep.get(step6) ?? 0;
      if (baseAlter6 + 1 <= 1) {
        const raised6Pc = (((NATURAL_PC[step6] + baseAlter6 + 1) % 12) + 12) % 12;
        this.pcSpellingTable[raised6Pc] = { step: step6, alter: baseAlter6 + 1 };
      }
    } else {
      // #4 secondary dominant (e.g. F# in C Major, B natural in F Major)
      const step4 = STEPS_ORDER[(majStepIdx + 3) % 7];
      const baseAlter4 = this.keyAlterByStep.get(step4) ?? 0;
      if (baseAlter4 + 1 <= 1) {
        const sharp4Pc = (((NATURAL_PC[step4] + baseAlter4 + 1) % 12) + 12) % 12;
        this.pcSpellingTable[sharp4Pc] = { step: step4, alter: baseAlter4 + 1 };
      }
      // b7 Mixolydian (e.g. Bb in C Major, F natural in G Major, C natural in D Major)
      const step7 = STEPS_ORDER[(majStepIdx + 6) % 7];
      const baseAlter7 = this.keyAlterByStep.get(step7) ?? 0;
      if (baseAlter7 - 1 >= -1) {
        const flat7Pc = (((NATURAL_PC[step7] + baseAlter7 - 1) % 12) + 12) % 12;
        this.pcSpellingTable[flat7Pc] = { step: step7, alter: baseAlter7 - 1 };
      }
    }
  }

  spell(midiPitch: number, isTiedContinuation: boolean): PitchSpelling {
    const pc = ((midiPitch % 12) + 12) % 12;
    const base = this.pcSpellingTable[pc];

    // Adjust octave cleanly if spelling is Cb (step C, alter -1 => pc 11) or B# (step B, alter +1 => pc 0)
    let octave = Math.floor(midiPitch / 12) - 1;
    if (base.step === 'C' && base.alter === -1 && pc === 11) {
      octave += 1;
    } else if (base.step === 'B' && base.alter === 1 && pc === 0) {
      octave -= 1;
    }

    const key = `${base.step}${octave}`;
    const expectedAlter = this.currentMeasureAlter.get(key) ?? this.keyAlterByStep.get(base.step) ?? 0;

    let accidentalXml: PitchSpelling['accidentalXml'];
    if (!isTiedContinuation && base.alter !== expectedAlter) {
      if (base.alter === 1) accidentalXml = 'sharp';
      else if (base.alter === -1) accidentalXml = 'flat';
      else accidentalXml = 'natural';
    }
    this.currentMeasureAlter.set(key, base.alter);

    return {
      step: base.step,
      alter: base.alter,
      octave,
      accidentalXml,
    };
  }
}
