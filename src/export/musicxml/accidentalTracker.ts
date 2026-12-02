export type PitchStep = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';

export interface PitchSpelling {
  step: PitchStep;
  alter: number; // -1, 0, +1
  octave: number;
  accidentalXml?: 'sharp' | 'flat' | 'natural';
}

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

export class MeasureAccidentalTracker {
  private readonly keyAlterByStep = new Map<PitchStep, number>();
  private readonly currentMeasureAlter = new Map<string, number>();
  private readonly fifths: number;

  constructor(fifths: number) {
    this.fifths = fifths;
    const steps: PitchStep[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
    for (const s of steps) this.keyAlterByStep.set(s, 0);
    if (fifths > 0) {
      for (let i = 0; i < Math.min(7, fifths); i++) {
        this.keyAlterByStep.set(SHARP_ORDER[i], 1);
      }
    } else if (fifths < 0) {
      for (let i = 0; i < Math.min(7, -fifths); i++) {
        this.keyAlterByStep.set(FLAT_ORDER[i], -1);
      }
    }
  }

  spell(midiPitch: number, isTiedContinuation: boolean): PitchSpelling {
    const pc = ((midiPitch % 12) + 12) % 12;
    const octave = Math.floor(midiPitch / 12) - 1;
    const table = this.fifths < 0 ? FLAT_SPELLING : SHARP_SPELLING;
    const base = table[pc];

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
