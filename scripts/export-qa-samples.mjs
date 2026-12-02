import fs from 'node:fs';
import path from 'node:path';

const outDir = path.resolve(process.cwd(), 'artifacts', 'qa-xml');
fs.mkdirSync(outDir, { recursive: true });

// Phase 0 baseline valid MusicXML 4.0 sample (replaced in Phase 2 with real engine output across ensembles & midi_data)
const phase0Sample = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <work>
    <work-title>Partitura QA Baseline</work-title>
  </work>
  <movement-title>String Quartet Sample</movement-title>
  <identification>
    <creator type="composer">Public Domain</creator>
    <creator type="arranger">Partitura 1.0.0</creator>
    <encoding>
      <software>Partitura 1.0.0</software>
      <encoding-date>2026-12-03</encoding-date>
    </encoding>
  </identification>
  <credit page="1">
    <credit-words default-x="600" default-y="1550" font-size="22" justify="center" valign="top">Partitura QA Baseline</credit-words>
  </credit>
  <part-list>
    <score-part id="P1">
      <part-name>Violin I</part-name>
      <part-abbreviation>Vn. I</part-abbreviation>
      <score-instrument id="P1-I1">
        <instrument-name>Violin I</instrument-name>
        <instrument-sound>strings.violin</instrument-sound>
      </score-instrument>
      <midi-instrument id="P1-I1">
        <midi-channel>1</midi-channel>
        <midi-program>41</midi-program>
      </midi-instrument>
    </score-part>
  </part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>24</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note>
        <pitch><step>C</step><octave>5</octave></pitch>
        <duration>96</duration>
        <voice>1</voice>
        <type>whole</type>
      </note>
    </measure>
  </part>
</score-partwise>
`;

fs.writeFileSync(path.join(outDir, 'baseline-quartet.musicxml'), phase0Sample, 'utf8');
console.log('Exported QA MusicXML sample to artifacts/qa-xml/baseline-quartet.musicxml');
