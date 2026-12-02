# Playability Tables (C4 = MIDI 60)

## Instrument Profiles
| Instrument | Open Strings (MIDI) | Practical Range | Solo Ceiling | Default Clef | Clef Switch | Standard Sound | GM (1-based) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | ---: |
| Violin | G3(55), D4(62), A4(69), E5(76) | 55..93 (G3..A6) | 96 (C7) | G2 | Fixed | `strings.violin` | 41 |
| Viola | C3(48), G3(55), D4(62), A4(69) | 48..76 (C3..E5) | 81 (A5) | C3 | G2 if `>=69` >= 2 bars | `strings.viola` | 42 |
| Violoncello | C2(36), G2(43), D3(50), A3(57) | 36..69 (C2..A4) | 76 (E5) | F4 | C4 if `>62`; G2 if `>67` | `strings.cello` | 43 |
| Contrabass | E1(28), A1(33), D2(38), G2(43) | 28..55 (E1..G3) | 62 (D4) | F4 | C4 if sustained high; MusicXML written `+12` with `<octave-change>-1</octave-change>` | `strings.contrabass` | 44 |

## Low Interval Limits (`LIL_MIN_LOWER_MIDI[interval % 12]`)
Index 0 (unison/octave) = 0 (unrestricted)
- `1` (m2): 64 (E4)
- `2` (M2): 62 (D4)
- `3` (m3): 52 (E3)
- `4` (M3): 48 (C3)
- `5` (P4): 47 (B2)
- `6` (TT): 52 (E3)
- `7` (P5): 34 (Bb1)
- `8` (m6): 43 (G2)
- `9` (M6): 41 (F2)
- `10` (m7): 48 (C3)
- `11` (M7): 53 (F3)

## Bowing Limits
- Normal bow stroke max duration: `2.5–3.5s` (`1.5–2.0s` when `f` or louder).
