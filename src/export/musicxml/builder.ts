import { AppError } from '../../types/errors';
import type {
  ArrangedNote,
  ArrangedPart,
  ArrangementResult,
  ClefType,
  MeasureInfo,
  TechniqueType,
} from '../../types/arrangement';
import { MeasureAccidentalTracker } from './accidentalTracker';
import { decomposeSpanToAtoms, type RhythmAtom } from './rhythmDecomposer';

export interface MusicXmlBuildOptions {
  partIds?: string[];
  encodingDate?: string;
  measureRange?: {
    startMeasureIndex: number;
    endMeasureIndex: number; // inclusive
  };
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function clefToXml(clef: ClefType): { sign: string; line: number } {
  switch (clef) {
    case 'G2':
      return { sign: 'G', line: 2 };
    case 'C3':
      return { sign: 'C', line: 3 };
    case 'C4':
      return { sign: 'C', line: 4 };
    case 'F4':
      return { sign: 'F', line: 4 };
  }
}

interface EmittedEvent {
  atom: RhythmAtom;
  note?: ArrangedNote;
}

function buildMeasureEventsForPart(
  part: ArrangedPart,
  measure: MeasureInfo,
  divisions: number,
): EmittedEvent[] {
  const ticksPerDiv = 480 / divisions;
  const measureDivs = Math.round(measure.durationTicks / ticksPerDiv);
  const notes = part.notes
    .filter((n) => n.measureIndex === measure.index)
    .sort((a, b) => a.startTick - b.startTick);

  if (notes.length === 0) {
    return [];
  }

  const out: EmittedEvent[] = [];
  let cursorDiv = 0;

  for (const n of notes) {
    const startDiv = Math.max(cursorDiv, Math.round((n.startTick - measure.startTick) / ticksPerDiv));
    const endDiv = Math.min(measureDivs, Math.round((n.startTick + n.durationTicks - measure.startTick) / ticksPerDiv));
    if (endDiv <= startDiv) continue;

    if (startDiv > cursorDiv) {
      const restAtoms = decomposeSpanToAtoms(
        cursorDiv,
        startDiv,
        true,
        measureDivs,
        divisions,
        measure.beats,
        measure.beatType,
      );
      for (const atom of restAtoms) {
        out.push({ atom });
      }
    }

    const noteAtoms = decomposeSpanToAtoms(
      startDiv,
      endDiv,
      false,
      measureDivs,
      divisions,
      measure.beats,
      measure.beatType,
    );
    for (const atom of noteAtoms) {
      out.push({ atom, note: n });
    }
    cursorDiv = endDiv;
  }

  if (cursorDiv < measureDivs) {
    const trailingRests = decomposeSpanToAtoms(
      cursorDiv,
      measureDivs,
      true,
      measureDivs,
      divisions,
      measure.beats,
      measure.beatType,
    );
    for (const atom of trailingRests) {
      out.push({ atom });
    }
  }

  const totalSum = out.reduce((s, e) => s + e.atom.durationDivs, 0);
  if (totalSum !== measureDivs) {
    throw new AppError({
      code: 'ERR_MUSICXML_BUILD',
      severity: 'error',
      title: 'MusicXML小節拍長整合チェックに失敗しました',
      message: `パート「${part.name}」第${measure.number}小節のduration総和(${totalSum})が拍子定義(${measureDivs})と一致しません。`,
      suggestion: '別のアレンジ設定または曲でお試しください。',
      details: `part=${part.partId}, measure=${measure.number}, sum=${totalSum}, expected=${measureDivs}`,
    });
  }

  return out;
}

function computeBeamTags(events: EmittedEvent[]): (string | null)[] {
  const result: (string | null)[] = new Array(events.length).fill(null);
  let i = 0;
  while (i < events.length) {
    const key = events[i].atom.beamGroupKey;
    if (!key) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < events.length && events[j + 1].atom.beamGroupKey === key) {
      j++;
    }
    if (j > i) {
      for (let k = i; k <= j; k++) {
        result[k] = k === i ? 'begin' : k === j ? 'end' : 'continue';
      }
    }
    i = j + 1;
  }
  return result;
}

function renderTechniqueWords(tech: TechniqueType): string | null {
  switch (tech) {
    case 'pizz':
      return 'pizz.';
    case 'arco':
      return 'arco';
    case 'sul_tasto':
      return 'sul tasto';
    case 'spiccato':
      return 'spiccato';
    case 'tremolo':
      return null;
  }
}

export function buildMusicXml(
  arrangement: ArrangementResult,
  options: MusicXmlBuildOptions = {},
): string {
  const parts =
    options.partIds && options.partIds.length > 0
      ? arrangement.parts.filter((p) => options.partIds!.includes(p.partId))
      : arrangement.parts;

  if (parts.length === 0 || arrangement.measures.length === 0) {
    throw new AppError({
      code: 'ERR_MUSICXML_BUILD',
      severity: 'error',
      title: 'MusicXMLを生成できませんでした',
      message: '出力対象のパートまたは小節データが存在しません。',
      suggestion: 'MIDIファイルを読み直してから再度ダウンロードをお試しください。',
    });
  }

  const startMi = Math.max(0, options.measureRange?.startMeasureIndex ?? 0);
  const endMi = Math.min(
    arrangement.measures.length - 1,
    options.measureRange?.endMeasureIndex ?? arrangement.measures.length - 1,
  );

  const divisions = arrangement.divisions;
  const ticksPerDiv = 480 / divisions;
  const encodingDate = options.encodingDate ?? new Date().toISOString().slice(0, 10);
  const title = arrangement.metadata.title.trim() || 'Untitled Arrangement';
  const subtitle = arrangement.metadata.subtitle.trim();
  const composer = arrangement.metadata.composer.trim() || 'Original MIDI';
  const arranger = arrangement.metadata.arranger.trim() || 'Partitura';

  const lines: string[] = [];
  lines.push('<?xml version="1.0" encoding="UTF-8" standalone="no"?>');
  lines.push(
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtd/partwise.dtd">',
  );
  lines.push('<score-partwise version="4.0">');
  lines.push('  <work>');
  lines.push(`    <work-title>${escapeXml(title)}</work-title>`);
  lines.push('  </work>');
  lines.push(
    `  <movement-title>${escapeXml(subtitle || `${title} (${parts.map((p) => p.abbreviation).join(' / ')})`)}</movement-title>`,
  );
  lines.push('  <identification>');
  lines.push(`    <creator type="composer">${escapeXml(composer)}</creator>`);
  lines.push(`    <creator type="arranger">${escapeXml(arranger)}</creator>`);
  lines.push('    <rights>Arranged with Partitura (Client-side String Arranger)</rights>');
  lines.push('    <encoding>');
  lines.push('      <software>Partitura 1.1.0</software>');
  lines.push(`      <encoding-date>${escapeXml(encodingDate)}</encoding-date>`);
  lines.push('      <supports element="accidental" type="yes"/>');
  lines.push('      <supports element="beam" type="yes"/>');
  lines.push('      <supports element="print" attribute="new-page" type="yes" value="yes"/>');
  lines.push('      <supports element="print" attribute="new-system" type="yes" value="yes"/>');
  lines.push('      <supports element="stem" type="yes"/>');
  lines.push('    </encoding>');
  lines.push('  </identification>');
  lines.push('  <defaults>');
  lines.push('    <scaling><millimeters>7.05556</millimeters><tenths>40</tenths></scaling>');
  lines.push('  </defaults>');

  // Credits (only on page 1 when starting at measure 0 or rendering sliced preview)
  lines.push('  <credit page="1">');
  lines.push(
    `    <credit-words default-x="612" default-y="1510" font-size="22" font-weight="bold" justify="center" valign="top">${escapeXml(title)}</credit-words>`,
  );
  lines.push('  </credit>');
  if (subtitle) {
    lines.push('  <credit page="1">');
    lines.push(
      `    <credit-words default-x="612" default-y="1470" font-size="13" justify="center" valign="top">${escapeXml(subtitle)}</credit-words>`,
    );
    lines.push('  </credit>');
  }
  lines.push('  <credit page="1">');
  lines.push(
    `    <credit-words default-x="1140" default-y="1430" font-size="11" justify="right" valign="top">${escapeXml(composer)} / arr. ${escapeXml(arranger)}</credit-words>`,
  );
  lines.push('  </credit>');

  // Part list with bracket group
  lines.push('  <part-list>');
  if (parts.length > 1) {
    lines.push('    <part-group type="start" number="1">');
    lines.push('      <group-symbol>bracket</group-symbol>');
    lines.push('      <group-barline>yes</group-barline>');
    lines.push('    </part-group>');
  }
  for (const part of parts) {
    lines.push(`    <score-part id="${escapeXml(part.partId)}">`);
    lines.push(`      <part-name>${escapeXml(part.name)}</part-name>`);
    lines.push(`      <part-abbreviation>${escapeXml(part.abbreviation)}</part-abbreviation>`);
    lines.push(`      <score-instrument id="${escapeXml(part.partId)}-I1">`);
    lines.push(`        <instrument-name>${escapeXml(part.name)}</instrument-name>`);
    lines.push(`        <instrument-sound>${escapeXml(part.instrumentSound)}</instrument-sound>`);
    lines.push('      </score-instrument>');
    lines.push(`      <midi-instrument id="${escapeXml(part.partId)}-I1">`);
    lines.push(`        <midi-channel>${part.midiChannel}</midi-channel>`);
    lines.push(`        <midi-program>${part.midiProgram}</midi-program>`);
    lines.push('        <volume>82</volume>');
    lines.push(`        <pan>${part.pan}</pan>`);
    lines.push('      </midi-instrument>');
    lines.push('    </score-part>');
  }
  if (parts.length > 1) {
    lines.push('    <part-group type="stop" number="1"/>');
  }
  lines.push('  </part-list>');

  // Part measures
  for (let pIdx = 0; pIdx < parts.length; pIdx++) {
    const part = parts[pIdx];
    const isCb = part.instrument === 'contrabass';
    lines.push(`  <part id="${escapeXml(part.partId)}">`);

    let prevKey = '';
    let prevTime = '';
    let prevClef: ClefType | null = null;
    let prevBpm = -1;
    let prevSection = '';
    let prevIsPizz = false;
    let prevTech: TechniqueType = 'arco';
    let prevMuted = false;
    let prevDynamic = '';
    let slurActive = false;
    let wedgeActive = false;

    for (let mi = startMi; mi <= endMi; mi++) {
      const m = arrangement.measures[mi];
      const measureDivs = Math.round(m.durationTicks / ticksPerDiv);
      const isFirstEmitted = mi === startMi;
      lines.push(`    <measure number="${m.number}">`);

      const keyStr = `${m.fifths}:${m.mode}`;
      const timeStr = `${m.beats}/${m.beatType}`;
      const curClef = part.measureClefs[mi] ?? part.defaultClef;

      const needAttrs = isFirstEmitted || keyStr !== prevKey || timeStr !== prevTime || curClef !== prevClef;
      if (needAttrs) {
        lines.push('      <attributes>');
        if (isFirstEmitted) {
          lines.push(`        <divisions>${divisions}</divisions>`);
        }
        if (isFirstEmitted || keyStr !== prevKey) {
          lines.push('        <key>');
          lines.push(`          <fifths>${m.fifths}</fifths>`);
          lines.push(`          <mode>${m.mode}</mode>`);
          lines.push('        </key>');
          prevKey = keyStr;
        }
        if (isFirstEmitted || timeStr !== prevTime) {
          lines.push('        <time>');
          lines.push(`          <beats>${m.beats}</beats>`);
          lines.push(`          <beat-type>${m.beatType}</beat-type>`);
          lines.push('        </time>');
          prevTime = timeStr;
        }
        if (isFirstEmitted || curClef !== prevClef) {
          const c = clefToXml(curClef);
          lines.push('        <clef>');
          lines.push(`          <sign>${c.sign}</sign>`);
          lines.push(`          <line>${c.line}</line>`);
          lines.push('        </clef>');
          prevClef = curClef;
        }
        if (isFirstEmitted && isCb) {
          lines.push('        <transpose>');
          lines.push('          <diatonic>0</diatonic>');
          lines.push('          <chromatic>0</chromatic>');
          lines.push('          <octave-change>-1</octave-change>');
          lines.push('        </transpose>');
        }
        lines.push('      </attributes>');
      }

      // Section rehearsal mark on top part only (enclosure strictly on <rehearsal>, NEVER <direction>)
      if (pIdx === 0 && m.sectionLabel && m.sectionLabel !== prevSection) {
        lines.push('      <direction placement="above">');
        lines.push('        <direction-type>');
        lines.push(`          <rehearsal enclosure="square">${escapeXml(m.sectionLabel)}</rehearsal>`);
        lines.push('        </direction-type>');
        lines.push('      </direction>');
        prevSection = m.sectionLabel;
      }

      // Tempo marking on top part when changed
      if (pIdx === 0 && Math.abs(m.bpm - prevBpm) >= 0.5) {
        const roundedBpm = Math.round(m.bpm);
        lines.push('      <direction placement="above">');
        lines.push('        <direction-type>');
        lines.push('          <metronome>');
        lines.push('            <beat-unit>quarter</beat-unit>');
        lines.push(`            <per-minute>${roundedBpm}</per-minute>`);
        lines.push('          </metronome>');
        lines.push('        </direction-type>');
        lines.push(`        <sound tempo="${roundedBpm}"/>`);
        lines.push('      </direction>');
        prevBpm = m.bpm;
      }

      const events = buildMeasureEventsForPart(part, m, divisions);
      if (events.length === 0) {
        if (wedgeActive) {
          lines.push('      <direction placement="below">');
          lines.push('        <direction-type><wedge type="stop"/></direction-type>');
          lines.push('      </direction>');
          wedgeActive = false;
        }
        lines.push('      <note>');
        lines.push('        <rest measure="yes"/>');
        lines.push(`        <duration>${measureDivs}</duration>`);
        lines.push('        <voice>1</voice>');
        lines.push('      </note>');
      } else {
        const accTracker = new MeasureAccidentalTracker(m.fifths, m.mode);
        const beams = computeBeamTags(events);

        for (let ei = 0; ei < events.length; ei++) {
          const ev = events[ei];
          const n = ev.note;

          if (n && !ev.atom.isRest && !ev.atom.tieStop) {
            if (n.muted !== prevMuted) {
              lines.push('      <direction placement="above">');
              lines.push('        <direction-type>');
              lines.push(`          <words>${n.muted ? 'con sord.' : 'senza sord.'}</words>`);
              lines.push('        </direction-type>');
              lines.push('      </direction>');
              prevMuted = n.muted;
            }

            const isPizz = n.technique === 'pizz';
            if (isPizz !== prevIsPizz || (n.technique !== prevTech && renderTechniqueWords(n.technique))) {
              const word = renderTechniqueWords(n.technique);
              if (word) {
                lines.push('      <direction placement="above">');
                lines.push('        <direction-type>');
                lines.push(`          <words>${escapeXml(word)}</words>`);
                lines.push('        </direction-type>');
                if (isPizz !== prevIsPizz) {
                  lines.push(`        <sound pizzicato="${isPizz ? 'yes' : 'no'}"/>`);
                  prevIsPizz = isPizz;
                }
                lines.push('      </direction>');
              }
              prevTech = n.technique;
            }

            if (n.dynamic && n.dynamic !== prevDynamic) {
              lines.push('      <direction placement="below">');
              lines.push('        <direction-type>');
              lines.push(`          <dynamics><${n.dynamic}/></dynamics>`);
              lines.push('        </direction-type>');
              lines.push('      </direction>');
              prevDynamic = n.dynamic;
            }

            if (n.wedgeStart) {
              if (wedgeActive) {
                lines.push('      <direction placement="below">');
                lines.push('        <direction-type><wedge type="stop"/></direction-type>');
                lines.push('      </direction>');
              }
              lines.push('      <direction placement="below">');
              lines.push('        <direction-type>');
              lines.push(`          <wedge type="${n.wedgeStart}"/>`);
              lines.push('        </direction-type>');
              lines.push('      </direction>');
              wedgeActive = true;
            }
          }

          if (ev.atom.isRest) {
            if (wedgeActive) {
              lines.push('      <direction placement="below">');
              lines.push('        <direction-type><wedge type="stop"/></direction-type>');
              lines.push('      </direction>');
              wedgeActive = false;
            }
            lines.push('      <note>');
            lines.push('        <rest/>');
            lines.push(`        <duration>${ev.atom.durationDivs}</duration>`);
            lines.push('        <voice>1</voice>');
            lines.push(`        <type>${ev.atom.type}</type>`);
            for (let d = 0; d < ev.atom.dots; d++) lines.push('        <dot/>');
            lines.push('      </note>');
            continue;
          }

          const soundingPitch = n!.pitch;
          const writtenPitch = isCb ? soundingPitch + 12 : soundingPitch;
          const sp = accTracker.spell(writtenPitch, ev.atom.tieStop);

          const emitSingleNote = (
            spelling: ReturnType<MeasureAccidentalTracker['spell']>,
            isChordTone: boolean,
          ) => {
            lines.push('      <note>');
            if (isChordTone) lines.push('        <chord/>');
            lines.push('        <pitch>');
            lines.push(`          <step>${spelling.step}</step>`);
            if (spelling.alter !== 0) {
              lines.push(`          <alter>${spelling.alter}</alter>`);
            }
            lines.push(`          <octave>${spelling.octave}</octave>`);
            lines.push('        </pitch>');
            lines.push(`        <duration>${ev.atom.durationDivs}</duration>`);
            if (ev.atom.tieStop) lines.push('        <tie type="stop"/>');
            if (ev.atom.tieStart) lines.push('        <tie type="start"/>');
            lines.push('        <voice>1</voice>');
            lines.push(`        <type>${ev.atom.type}</type>`);
            for (let d = 0; d < ev.atom.dots; d++) lines.push('        <dot/>');
            if (spelling.accidentalXml) {
              lines.push(`        <accidental>${spelling.accidentalXml}</accidental>`);
            }
            if (!isChordTone && beams[ei]) {
              lines.push(`        <beam number="1">${beams[ei]}</beam>`);
            }

            // Notations
            const notationItems: string[] = [];
            if (ev.atom.tieStop) notationItems.push('<tied type="stop"/>');
            if (ev.atom.tieStart) notationItems.push('<tied type="start"/>');

            if (!isChordTone) {
              if (n!.slurStart && !ev.atom.tieStop && !slurActive) {
                notationItems.push('<slur type="start" number="1"/>');
                slurActive = true;
              }
              const isLastMeasureNote = mi === endMi && ei === events.length - 1;
              if ((n!.slurStop || isLastMeasureNote) && !ev.atom.tieStart && slurActive) {
                notationItems.push('<slur type="stop" number="1"/>');
                slurActive = false;
              }

              const articulations: string[] = [];
              if ((n!.technique === 'spiccato' || n!.articulation === 'staccato') && !ev.atom.tieStop) {
                articulations.push('<staccato/>');
              }
              if (n!.articulation === 'tenuto' && !ev.atom.tieStop) {
                articulations.push('<tenuto/>');
              }
              if (n!.articulation === 'accent' && !ev.atom.tieStop) {
                articulations.push('<accent/>');
              }
              if (articulations.length > 0) {
                notationItems.push(`<articulations>${articulations.join('')}</articulations>`);
              }

              // Single-note non-tuplet tremolo only (avoids Dorico 6.2.30 tuplet tremolo bug)
              if (n!.technique === 'tremolo' && n!.doubleStopPitch === undefined) {
                notationItems.push('<ornaments><tremolo type="single">3</tremolo></ornaments>');
              }
              if (n!.bow && !ev.atom.tieStop) {
                notationItems.push(
                  `<technical>${n!.bow === 'down' ? '<down-bow/>' : '<up-bow/>'}</technical>`,
                );
              }
              if (n!.fermata && !ev.atom.tieStart) {
                notationItems.push('<fermata type="upright"/>');
              }
            }

            if (notationItems.length > 0) {
              lines.push('        <notations>');
              for (const item of notationItems) {
                lines.push(`          ${item}`);
              }
              lines.push('        </notations>');
            }
            lines.push('      </note>');
          };

          emitSingleNote(sp, false);

          if (n!.doubleStopPitch !== undefined) {
            const dsWritten = isCb ? n!.doubleStopPitch + 12 : n!.doubleStopPitch;
            const dsSp = accTracker.spell(dsWritten, ev.atom.tieStop);
            emitSingleNote(dsSp, true);
          }

          if (n && !ev.atom.tieStart && (n.wedgeStop || (mi === endMi && ei === events.length - 1)) && wedgeActive) {
            lines.push('      <direction placement="below">');
            lines.push('        <direction-type><wedge type="stop"/></direction-type>');
            lines.push('      </direction>');
            wedgeActive = false;
          }
        }
      }

      if (mi === arrangement.measures.length - 1) {
        lines.push('      <barline location="right">');
        lines.push('        <bar-style>light-heavy</bar-style>');
        lines.push('      </barline>');
      }
      lines.push('    </measure>');
    }
    lines.push('  </part>');
  }

  lines.push('</score-partwise>');
  return lines.join('\n') + '\n';
}
