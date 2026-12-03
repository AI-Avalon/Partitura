import type { NormalizationWarning } from '../../types/errors';
import type { ArrangedNote, DynamicLevel, MeasureInfo } from '../../types/arrangement';

export function velocityToDynamic(vel: number): DynamicLevel {
  if (vel < 36) return 'pp';
  if (vel < 54) return 'p';
  if (vel < 72) return 'mp';
  if (vel < 90) return 'mf';
  if (vel < 108) return 'f';
  return 'ff';
}

function getBeatTicks(m: MeasureInfo): number {
  return Math.round((480 * 4) / m.beatType);
}

/**
 * Enforces physical technique switch rests:
 * - pizz <-> arco: >= 0.52s AND >= 1 beat (>= 2 beats when bpm >= 132)
 * - con sord <-> senza sord: >= 2.05s
 * Cancels technique switch if required silence cannot be carved cleanly.
 */
export function enforcePhysicalTechniqueRests(
  notes: ArrangedNote[],
  measures: MeasureInfo[],
  warnings: NormalizationWarning[],
): void {
  if (notes.length < 2) return;
  notes.sort((a, b) => a.startTick - b.startTick);

  let adjustedCount = 0;

  for (let i = 1; i < notes.length; i++) {
    const prev = notes[i - 1];
    const cur = notes[i];

    // 1. Muted (con sord.) switching check
    if (prev.muted !== cur.muted) {
      const m = measures[cur.measureIndex] ?? measures[0];
      const secPerTick = 60 / (m.bpm * 480);
      const minMuteTicks = Math.ceil(2.05 / secPerTick);
      const gap = cur.startTick - (prev.startTick + prev.durationTicks);
      if (gap < minMuteTicks) {
        const neededTrim = minMuteTicks - gap;
        const mPrev = measures[prev.measureIndex] ?? m;
        if (prev.durationTicks - neededTrim >= 240 && prev.startTick + prev.durationTicks - neededTrim >= mPrev.startTick) {
          prev.durationTicks -= neededTrim;
          adjustedCount++;
        } else {
          cur.muted = prev.muted;
        }
      }
    }

    // 2. Pizz <-> Arco switching check
    const prevIsPizz = prev.technique === 'pizz';
    const curIsPizz = cur.technique === 'pizz';
    if (prevIsPizz !== curIsPizz) {
      const m = measures[cur.measureIndex] ?? measures[0];
      const secPerTick = 60 / (m.bpm * 480);
      const minSecTicks = Math.ceil(0.52 / secPerTick);
      const beatTicks = getBeatTicks(m);
      const minBeatTicks = m.bpm >= 132 ? beatTicks * 2 : beatTicks;
      const requiredGap = Math.max(minSecTicks, minBeatTicks);

      const gap = cur.startTick - (prev.startTick + prev.durationTicks);
      if (gap < requiredGap) {
        const shortenBy = requiredGap - gap;
        if (prev.durationTicks - shortenBy >= 120) {
          prev.durationTicks -= shortenBy;
          adjustedCount++;
        } else {
          cur.technique = prev.technique;
        }
      }
    }
  }

  if (adjustedCount > 0) {
    warnings.push({
      code: 'WARN_TECHNIQUE_REST_ADJUSTED',
      title: '奏法持ち替え用の物理的休符を確保しました',
      message: `pizz. / arco や弱音器（con sord.）切替直前の音価を ${adjustedCount} 箇所短縮し、奏者が持ち替え可能な休符を確保しました。`,
      affectedCount: adjustedCount,
    });
  }
}

/**
 * Applies idiomatic slurs, down/up bow directions (respecting 1-bow stroke duration limits),
 * dynamics, phrase hairpins (crescendo / diminuendo), tenutos, and final fermata.
 */
export function applyExpressiveMarkings(notes: ArrangedNote[], measures: MeasureInfo[]): void {
  if (notes.length === 0) return;

  let slurRunStartIdx = -1;
  let slurAccumSeconds = 0;
  let nextBow: 'down' | 'up' = 'down';

  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    const m = measures[n.measureIndex] ?? measures[0];
    const sec = (n.durationTicks / 480) * (60 / m.bpm);
    const maxBowSec = n.velocity >= 90 ? 1.8 : 3.0;
    n.dynamic = velocityToDynamic(n.velocity);
    n.wedgeStart = undefined;
    n.wedgeStop = undefined;
    n.articulation = undefined;
    n.fermata = undefined;

    if (n.technique === 'pizz' || n.technique === 'spiccato') {
      if (slurRunStartIdx >= 0 && i - 1 > slurRunStartIdx) {
        notes[i - 1].slurStop = true;
      } else if (slurRunStartIdx >= 0) {
        notes[slurRunStartIdx].slurStart = false;
      }
      slurRunStartIdx = -1;
      slurAccumSeconds = 0;
      n.bow = undefined;
      if (n.technique === 'spiccato') {
        n.articulation = 'staccato';
      }
      continue;
    }

    const prev = i > 0 ? notes[i - 1] : null;
    const isContiguous =
      prev !== null &&
      prev.technique !== 'pizz' &&
      prev.technique !== 'spiccato' &&
      n.startTick - (prev.startTick + prev.durationTicks) <= 20 &&
      n.role === prev.role;

    if (!isContiguous || slurAccumSeconds + sec > maxBowSec || (slurRunStartIdx >= 0 && i - slurRunStartIdx >= 4)) {
      if (slurRunStartIdx >= 0 && i - 1 > slurRunStartIdx) {
        notes[i - 1].slurStop = true;
      } else if (slurRunStartIdx >= 0) {
        notes[slurRunStartIdx].slurStart = false;
      }
      slurRunStartIdx = i;
      slurAccumSeconds = sec;
      n.slurStart = true;
      n.bow = nextBow;
      nextBow = nextBow === 'down' ? 'up' : 'down';
    } else {
      slurAccumSeconds += sec;
    }

    // Tenuto on expressive long melody notes right before a breath rest
    const next = i + 1 < notes.length ? notes[i + 1] : null;
    const gapAfter = next ? next.startTick - (n.startTick + n.durationTicks) : 480;
    if (n.role === 'melody' && n.durationTicks >= getBeatTicks(m) * 2 && gapAfter >= 240 && n.technique === 'arco') {
      n.articulation = 'tenuto';
    }
  }

  if (slurRunStartIdx >= 0) {
    if (notes.length - 1 > slurRunStartIdx) {
      notes[notes.length - 1].slurStop = true;
    } else {
      notes[slurRunStartIdx].slurStart = false;
    }
  }

  // Stabilize engraved dynamic markings inside the same measure/role/technique unless velocity jumps >= 18
  for (let k = 1; k < notes.length; k++) {
    const prev = notes[k - 1];
    const cur = notes[k];
    if (
      cur.measureIndex === prev.measureIndex &&
      cur.role === prev.role &&
      cur.technique === prev.technique &&
      Math.abs(cur.velocity - prev.velocity) < 18
    ) {
      cur.dynamic = prev.dynamic;
    }
  }

  // Phrase-level cresc./dim. hairpins across contiguous melody spans >= 3 notes
  let i = 0;
  while (i < notes.length) {
    if (notes[i].role !== 'melody' || notes[i].technique === 'pizz') {
      i++;
      continue;
    }
    let j = i;
    while (
      j + 1 < notes.length &&
      notes[j + 1].role === 'melody' &&
      notes[j + 1].technique !== 'pizz' &&
      notes[j + 1].startTick - (notes[j].startTick + notes[j].durationTicks) <= 240 &&
      j - i < 7
    ) {
      j++;
    }
    if (j - i >= 2) {
      const startVel = notes[i].velocity;
      const endVel = notes[j].velocity;
      const midPitch = notes[Math.floor((i + j) / 2)].pitch;
      const startPitch = notes[i].pitch;
      if (endVel >= startVel + 10 || midPitch >= startPitch + 5) {
        notes[i].wedgeStart = 'crescendo';
        notes[j].wedgeStop = true;
      } else if (startVel >= endVel + 10) {
        notes[i].wedgeStart = 'diminuendo';
        notes[j].wedgeStop = true;
      }
    }
    i = j + 1;
  }

  // Subtle fermata on final concluding note of the piece when long (>= 2 beats)
  const lastNote = notes[notes.length - 1];
  const lastMeasure = measures[measures.length - 1];
  if (lastNote && lastMeasure && lastNote.measureIndex === lastMeasure.index && lastNote.durationTicks >= getBeatTicks(lastMeasure) * 2) {
    lastNote.fermata = true;
  }
}
