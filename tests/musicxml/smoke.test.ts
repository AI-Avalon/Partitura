import { describe, expect, it } from 'vitest';
import { XMLParser } from 'fast-xml-parser';

describe('Phase 0 musicxml parser smoke', () => {
  it('parses baseline score-partwise document', () => {
    const parser = new XMLParser({ ignoreAttributes: false });
    const parsed = parser.parse('<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Violin I</part-name></score-part></part-list></score-partwise>');
    expect(parsed['score-partwise']['part-list']['score-part']['part-name']).toBe('Violin I');
  });
});
