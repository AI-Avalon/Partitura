# Dorico 6 & MuseScore 4 MusicXML Quirks

- **No `<direction enclosure="...">`:** `enclosure` is ONLY valid on `<words>` or `<rehearsal>` inside `<direction-type>`, never on `<direction>` itself.
- **No Tuplet Tremolos or Double-Note Tremolos:** Never emit `<tremolo>` inside a tuplet or two-note tremolos (avoids Dorico 6.2.30 beat-offset corruption). Single-note binary tremolos only.
- **No `<harmony>` Elements:** Classical string scores must not emit `<harmony>` chord symbols (prevents duplicate chord symbols above every staff).
- **Explicit Whole-Measure Rests:** Completely silent measures must use `<note><rest measure="yes"/><duration>...</duration><voice>1</voice></note>` rather than empty measures.
- **Paired Ties:** Every split note across beat boundaries must emit both `<tie type="start|stop"/>` and `<notations><tied type="start|stop"/></notations>`.
- **Pizzicato Playback Sync:** Pair `<words>pizz.</words>` with `<sound pizzicato="yes"/>` and `<words>arco</words>` with `<sound pizzicato="no"/>`.
- **Contrabass Transposition:** Notate Contrabass one octave higher (`midi + 12`) and emit `<transpose><diatonic>0</diatonic><chromatic>0</chromatic><octave-change>-1</octave-change></transpose>` in measure 1 `<attributes>`.
