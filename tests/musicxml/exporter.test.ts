import { describe, expect, it } from 'vitest';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { strFromU8, unzipSync } from 'fflate';
import { JSDOM } from 'jsdom';
import * as osmdPkg from 'opensheetmusicdisplay';
import { buildSyntheticMidi, loadMidiDataFixtures, type MidiFixture } from '../helpers/midiFixtures';
import { ingestAndNormalizeMidi } from '../../src/engine/analyzer/ingest';
import { arrangeScore } from '../../src/engine/arranger/arrange';
import { ENSEMBLE_PROFILES } from '../../src/engine/playability/ensembles';
import { MeasureAccidentalTracker } from '../../src/export/musicxml/accidentalTracker';
import { buildMusicXml } from '../../src/export/musicxml/builder';
import { buildMxl } from '../../src/export/musicxml/mxl';

const OSMDConstructor =
  osmdPkg.OpenSheetMusicDisplay ??
  (osmdPkg as unknown as { default?: { OpenSheetMusicDisplay?: typeof osmdPkg.OpenSheetMusicDisplay } }).default
    ?.OpenSheetMusicDisplay;

function buildQuickSyntheticFixtures(): MidiFixture[] {
  const q = 480;
  return [
    {
      name: 'xml-syn-1-arpeggio',
      fileName: 'xml1.mid',
      source: 'synthetic',
      bytes: buildSyntheticMidi({
        tracks: [
          {
            name: 'RH',
            notes: Array.from({ length: 16 }, (_, i) => ({
              tick: i * q,
              duration: q,
              pitch: 72 + (i % 7),
              velocity: 88,
            })),
          },
          {
            name: 'LH',
            notes: Array.from({ length: 16 }, (_, i) => ({
              tick: i * q,
              duration: q,
              pitch: 48 + (i % 4) * 3,
              velocity: 74,
            })),
          },
        ],
      }),
    },
    {
      name: 'xml-syn-2-poly',
      fileName: 'xml2.mid',
      source: 'synthetic',
      bytes: buildSyntheticMidi({
        tracks: [
          {
            name: 'V1',
            notes: Array.from({ length: 8 }, (_, i) => ({ tick: i * 2 * q, duration: 2 * q, pitch: 76 - (i % 4) })),
          },
          {
            name: 'V2',
            notes: Array.from({ length: 8 }, (_, i) => ({ tick: i * 2 * q, duration: 2 * q, pitch: 64 + (i % 3) })),
          },
          {
            name: 'Bass',
            notes: Array.from({ length: 8 }, (_, i) => ({ tick: i * 2 * q, duration: 2 * q, pitch: 43 + (i % 5) })),
          },
        ],
      }),
    },
    {
      name: 'xml-syn-3-chords',
      fileName: 'xml3.mid',
      source: 'synthetic',
      bytes: buildSyntheticMidi({
        tracks: [
          {
            name: 'Chords',
            notes: [0, 2 * q, 4 * q, 6 * q].flatMap((t) =>
              [48, 55, 60, 64, 67, 72].map((p) => ({ tick: t, duration: 2 * q, pitch: p, velocity: 102 })),
            ),
          },
        ],
      }),
    },
    {
      name: 'xml-syn-4-meters',
      fileName: 'xml4.mid',
      source: 'synthetic',
      bytes: buildSyntheticMidi({
        timeSigs: [
          { tick: 0, num: 1, den: 4 },
          { tick: q, num: 4, den: 4 },
          { tick: 5 * q, num: 3, den: 4 },
        ],
        keySigs: [
          { tick: 0, sf: 2, mi: 0 },
          { tick: 5 * q, sf: -3, mi: 0 },
        ],
        tracks: [
          {
            name: 'Mixed',
            notes: [
              { tick: 0, duration: q, pitch: 69 },
              { tick: q, duration: 4 * q, pitch: 74 },
              { tick: 5 * q, duration: 3 * q, pitch: 75 },
            ],
          },
        ],
      }),
    },
    {
      name: 'xml-syn-5-low-mud',
      fileName: 'xml5.mid',
      source: 'synthetic',
      bytes: buildSyntheticMidi({
        tracks: [
          {
            name: 'Low',
            notes: [
              { tick: 0, duration: 4 * q, pitch: 36 },
              { tick: 0, duration: 4 * q, pitch: 40 },
              { tick: 0, duration: 4 * q, pitch: 43 },
              { tick: 0, duration: 4 * q, pitch: 72 },
            ],
          },
        ],
      }),
    },
    {
      name: 'xml-syn-6-mono',
      fileName: 'xml6.mid',
      source: 'synthetic',
      bytes: buildSyntheticMidi({
        tracks: [
          {
            name: 'Mono',
            notes: [60, 64, 67, 72, 74, 72, 69, 67].map((p, i) => ({
              tick: i * q,
              duration: q,
              pitch: p,
            })),
          },
        ],
      }),
    },
  ];
}

function asArray<T>(val: T | T[] | undefined): T[] {
  if (val === undefined) return [];
  return Array.isArray(val) ? val : [val];
}

function installJsdomForOsmd() {
  const dom = new JSDOM('<!doctype html><html><body><div id="osmd-box" style="width:1024px;height:768px;"></div></body></html>');
  const g = globalThis as Record<string, unknown>;
  g.window = dom.window;
  g.document = dom.window.document;
  g.DOMParser = dom.window.DOMParser;
  g.Node = dom.window.Node;
  g.Element = dom.window.Element;
  g.HTMLElement = dom.window.HTMLElement;
  g.SVGElement = dom.window.SVGElement;
  g.XMLSerializer = dom.window.XMLSerializer;

  // Lightweight SVG geometry polyfills required for VexFlow/OSMD render() in jsdom
  const svgProto = dom.window.SVGElement.prototype as unknown as Record<string, unknown>;
  if (!svgProto.getBBox) {
    svgProto.getBBox = () => ({ x: 0, y: 0, width: 10, height: 10 });
  }
  if (!svgProto.getComputedTextLength) {
    svgProto.getComputedTextLength = () => 24;
  }
  if (!svgProto.getSubStringLength) {
    svgProto.getSubStringLength = () => 12;
  }
  if (!svgProto.createSVGPoint) {
    svgProto.createSVGPoint = () => ({ x: 0, y: 0, matrixTransform: () => ({ x: 0, y: 0 }) });
  }
  const canvasProto = dom.window.HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  canvasProto.getContext = () => ({
    font: '',
    measureText: (text: string) => ({
      width: (text?.length ?? 1) * 7.5,
      actualBoundingBoxAscent: 10,
      actualBoundingBoxDescent: 3,
    }),
    save: () => {},
    restore: () => {},
    fillText: () => {},
    strokeText: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    stroke: () => {},
    fill: () => {},
    clearRect: () => {},
    fillRect: () => {},
    scale: () => {},
    translate: () => {},
  });
  const container = dom.window.document.getElementById('osmd-box')!;
  Object.defineProperty(container, 'offsetWidth', { value: 1024, configurable: true });
  Object.defineProperty(container, 'clientWidth', { value: 1024, configurable: true });
  Object.defineProperty(container, 'offsetHeight', { value: 768, configurable: true });
  container.getBoundingClientRect = () =>
    ({ x: 0, y: 0, width: 1024, height: 768, top: 0, left: 0, right: 1024, bottom: 768, toJSON: () => ({}) }) as DOMRect;
  return dom;
}

describe('Layer 2: MusicXML 4.0 & MXL Exporter Verification', () => {
  const realFixtures = loadMidiDataFixtures();
  const synFixtures = buildQuickSyntheticFixtures();
  const allFixtures = [...realFixtures, ...synFixtures];
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    parseTagValue: false,
  });

  for (const fx of allFixtures) {
    const normalized = ingestAndNormalizeMidi(fx.bytes, { fileName: fx.fileName });

    for (const ens of ENSEMBLE_PROFILES) {
      it(`${fx.name} -> ${ens.id} produces valid MusicXML 4.0, 0-tick measure sums, no Dorico pitfalls, and exact .mxl`, () => {
        const arranged = arrangeScore(normalized, {
          ensembleId: ens.id,
          melodyRotation: 0.8,
          countermelodyDensity: 0.75,
          pizzUsage: 0.45,
          difficulty: 0.65,
          tempoMultiplier: 1.0,
          metadata: {
            title: `Partitura検証: ${fx.name}`,
            subtitle: ens.nameJa,
            composer: '検証作曲者',
            arranger: 'Partitura 1.0.0',
          },
        });

        const xml = buildMusicXml(arranged, { encodingDate: '2026-12-03' });

        // 1. Well-formed XML
        const validRes = XMLValidator.validate(xml);
        expect(validRes).toBe(true);

        // 2. Forbidden Dorico 6 pitfalls check
        expect(xml).not.toMatch(/<direction[^>]*\senclosure=/);
        expect(xml).not.toContain('<harmony');
        expect(xml).not.toContain('<tuplet'); // No tuplet tremolos

        // 3. Required metadata & part properties
        const parsed = parser.parse(xml);
        const sp = parsed['score-partwise'];
        expect(sp['@_version']).toBe('4.0');
        expect(sp.work['work-title']).toBe(`Partitura検証: ${fx.name}`);
        expect(sp['movement-title']).toBeTruthy();

        const creators = asArray(sp.identification.creator);
        expect(creators.some((c: Record<string, unknown>) => c['@_type'] === 'composer')).toBe(true);
        expect(creators.some((c: Record<string, unknown>) => c['@_type'] === 'arranger')).toBe(true);
        expect(asArray(sp.credit).length).toBeGreaterThanOrEqual(1);

        const scoreParts = asArray(sp['part-list']['score-part']);
        expect(scoreParts.length).toBe(ens.parts.length);
        for (const spItem of scoreParts) {
          expect(spItem['score-instrument']['instrument-sound']).toMatch(/^strings\./);
          expect(Number(spItem['midi-instrument']['midi-program'])).toBeGreaterThanOrEqual(41);
          expect(Number(spItem['midi-instrument']['midi-program'])).toBeLessThanOrEqual(44);
          expect(Number(spItem['midi-instrument']['midi-channel'])).not.toBe(10);
        }

        // 4. Zero-tick duration integrity across every part and every measure
        const xmlParts = asArray(sp.part);
        expect(xmlParts.length).toBe(ens.parts.length);

        let divisions = 24;
        for (const xp of xmlParts) {
          const measures = asArray(xp.measure);
          expect(measures.length).toBe(arranged.measures.length);

          let curBeats = 4;
          let curBeatType = 4;
          for (let mi = 0; mi < measures.length; mi++) {
            const xm = measures[mi];
            if (xm.attributes) {
              const attrs = asArray(xm.attributes)[0];
              if (attrs.divisions !== undefined) divisions = Number(attrs.divisions);
              if (attrs.time) {
                curBeats = Number(attrs.time.beats);
                curBeatType = Number(attrs.time['beat-type']);
              }
            }
            const expectedDivs = Math.round(divisions * curBeats * (4 / curBeatType));
            const notes = asArray(xm.note);
            let sum = 0;
            for (const n of notes) {
              if (n.chord !== undefined) continue; // chord tones share onset & duration
              sum += Number(n.duration);
            }
            expect(sum).toBe(expectedDivs);
          }
        }

        // 5. .mxl roundtrip byte-for-byte parity
        const mxlBytes = buildMxl(xml);
        const unzipped = unzipSync(mxlBytes);
        expect(unzipped['META-INF/container.xml']).toBeDefined();
        expect(unzipped['score.musicxml']).toBeDefined();
        expect(strFromU8(unzipped['score.musicxml'])).toBe(xml);
      });
    }
  }

  it('loads and renders real midi_data MusicXML cleanly in OpenSheetMusicDisplay with zero warnings/errors', async () => {
    expect(OSMDConstructor).toBeDefined();
    const dom = installJsdomForOsmd();
    const fx = realFixtures[0];
    const normalized = ingestAndNormalizeMidi(fx.bytes, { fileName: fx.fileName });

    const warnings: string[] = [];
    const errors: string[] = [];
    const origWarn = console.warn;
    const origErr = console.error;
    console.warn = (...args) => warnings.push(args.join(' '));
    console.error = (...args) => errors.push(args.join(' '));

    try {
      for (const ensId of ['string_quartet', 'string_quintet_cb', 'cello_quartet'] as const) {
        const arranged = arrangeScore(normalized, {
          ensembleId: ensId,
          melodyRotation: 0.75,
          countermelodyDensity: 0.7,
          pizzUsage: 0.4,
          difficulty: 0.6,
          tempoMultiplier: 1.0,
          metadata: { title: fx.name, subtitle: ensId, composer: 'YOASOBI', arranger: 'Partitura' },
        });
        const xml = buildMusicXml(arranged, { encodingDate: '2026-12-03' });
        const container = dom.window.document.getElementById('osmd-box')!;
        container.innerHTML = '';
        const osmd = new OSMDConstructor!(container, { autoResize: false, backend: 'svg' });
        await osmd.load(xml);
        osmd.render();
        expect(osmd.Sheet.SourceMeasures.length).toBe(arranged.measures.length);
        expect(container.querySelectorAll('svg').length).toBeGreaterThan(0);
      }
    } finally {
      console.warn = origWarn;
      console.error = origErr;
    }

    expect(warnings).toEqual([]);
    expect(errors).toEqual([]);
  });

  it('spells key-aware enharmonics, balanced wedges, and toggles Cello Tenor Clef cleanly', () => {
    // 1. Enharmonic accuracy: F# in D Major (fifths=2), C# leading tone in D Minor (fifths=-1)
    const dMajTracker = new MeasureAccidentalTracker(2, 'major');
    const fSharp = dMajTracker.spell(66, false);
    expect(fSharp.step).toBe('F');
    expect(fSharp.alter).toBe(1);
    expect(fSharp.accidentalXml).toBeUndefined();

    const dMinTracker = new MeasureAccidentalTracker(-1, 'minor');
    const cSharp = dMinTracker.spell(61, false);
    expect(cSharp.step).toBe('C');
    expect(cSharp.alter).toBe(1);
    expect(cSharp.accidentalXml).toBe('sharp');

    // 2. Cello Tenor Clef (C4) toggle & balanced <wedge> start/stop tags
    const q = 480;
    const highCelloMidi = buildSyntheticMidi({
      tracks: [
        {
          name: 'HighMelody',
          notes: [62, 64, 65, 67, 69, 67, 65, 64].map((p, i) => ({
            tick: i * q,
            duration: q,
            pitch: p,
            velocity: 60 + i * 6,
          })),
        },
        {
          name: 'LowBass',
          notes: [
            { tick: 0, duration: 4 * q, pitch: 48, velocity: 70 },
            { tick: 4 * q, duration: 4 * q, pitch: 43, velocity: 70 },
          ],
        },
      ],
    });
    const norm = ingestAndNormalizeMidi(highCelloMidi, { fileName: 'high-cello.mid' });
    const withTenor = arrangeScore(norm, {
      ensembleId: 'string_quartet',
      melodyRotation: 0.9,
      melodyRotationEnabled: true,
      countermelodyDensity: 0.4,
      pizzUsage: 0.1,
      difficulty: 0.7,
      enableCelloTenorClef: true,
      tempoMultiplier: 1.0,
      sectionOverrides: { 0: { melodyPartId: 'P4' } },
      metadata: { title: 'TenorClefOn', subtitle: '', composer: 'Test', arranger: 'Partitura' },
    });
    const xmlTenor = buildMusicXml(withTenor, { encodingDate: '2026-12-03' });
    expect(XMLValidator.validate(xmlTenor)).toBe(true);
    expect(xmlTenor).toContain('<sign>C</sign>');
    expect(xmlTenor).toContain('<line>4</line>');

    // Verify every wedge start has a matching wedge stop
    const wedgeStarts = (xmlTenor.match(/<wedge type="(crescendo|diminuendo)"\/>/g) ?? []).length;
    const wedgeStops = (xmlTenor.match(/<wedge type="stop"\/>/g) ?? []).length;
    expect(wedgeStarts).toBe(wedgeStops);

    const withoutTenor = arrangeScore(norm, {
      ...withTenor.params,
      enableCelloTenorClef: false,
    });
    expect(withoutTenor.parts[3].measureClefs.every((c) => c === 'F4')).toBe(true);
  });
});
