import type { EnsembleId, InstrumentKind } from '../../types/arrangement';
import { INSTRUMENT_PROFILES } from './instruments';

export interface EnsemblePartSpec {
  partId: string;
  name: string;
  abbreviation: string;
  instrument: InstrumentKind;
  pan: number; // -90..90
  isDivisiCapable: boolean;
  defaultRoleBias: 'high' | 'upper_inner' | 'lower_inner' | 'bass';
}

export interface EnsembleProfile {
  id: EnsembleId;
  nameJa: string;
  shortDescJa: string;
  parts: EnsemblePartSpec[];
}

export const ENSEMBLE_PROFILES: EnsembleProfile[] = [
  {
    id: 'string_quartet',
    nameJa: '弦楽四重奏',
    shortDescJa: 'Vn.I / Vn.II / Va. / Vc. の最も均衡の取れた室内楽の王道編成',
    parts: [
      { partId: 'P1', name: 'Violin I', abbreviation: 'Vn. I', instrument: 'violin', pan: -45, isDivisiCapable: false, defaultRoleBias: 'high' },
      { partId: 'P2', name: 'Violin II', abbreviation: 'Vn. II', instrument: 'violin', pan: -18, isDivisiCapable: false, defaultRoleBias: 'upper_inner' },
      { partId: 'P3', name: 'Viola', abbreviation: 'Va.', instrument: 'viola', pan: 18, isDivisiCapable: false, defaultRoleBias: 'lower_inner' },
      { partId: 'P4', name: 'Violoncello', abbreviation: 'Vc.', instrument: 'cello', pan: 45, isDivisiCapable: false, defaultRoleBias: 'bass' },
    ],
  },
  {
    id: 'vn_vc_duo',
    nameJa: 'ヴァイオリン＆チェロ二重奏',
    shortDescJa: 'Vn. / Vc. の2声で主旋律と通奏低音・対旋律を濃密に交わす二重奏',
    parts: [
      { partId: 'P1', name: 'Violin', abbreviation: 'Vn.', instrument: 'violin', pan: -30, isDivisiCapable: false, defaultRoleBias: 'high' },
      { partId: 'P2', name: 'Violoncello', abbreviation: 'Vc.', instrument: 'cello', pan: 30, isDivisiCapable: false, defaultRoleBias: 'bass' },
    ],
  },
  {
    id: 'string_quintet_cb',
    nameJa: '弦楽五重奏（Cb型）',
    shortDescJa: 'Vn.I / Vn.II / Va. / Vc. / Cb. による重厚な低音支えを持つ五重奏',
    parts: [
      { partId: 'P1', name: 'Violin I', abbreviation: 'Vn. I', instrument: 'violin', pan: -50, isDivisiCapable: false, defaultRoleBias: 'high' },
      { partId: 'P2', name: 'Violin II', abbreviation: 'Vn. II', instrument: 'violin', pan: -22, isDivisiCapable: false, defaultRoleBias: 'upper_inner' },
      { partId: 'P3', name: 'Viola', abbreviation: 'Va.', instrument: 'viola', pan: 8, isDivisiCapable: false, defaultRoleBias: 'lower_inner' },
      { partId: 'P4', name: 'Violoncello', abbreviation: 'Vc.', instrument: 'cello', pan: 35, isDivisiCapable: false, defaultRoleBias: 'lower_inner' },
      { partId: 'P5', name: 'Contrabass', abbreviation: 'Cb.', instrument: 'contrabass', pan: 55, isDivisiCapable: false, defaultRoleBias: 'bass' },
    ],
  },
  {
    id: 'string_quintet_2va',
    nameJa: '弦楽五重奏（Va×2型）',
    shortDescJa: 'モーツァルト型：内声の充実した2本のヴィオラが温かい響きを生む編成',
    parts: [
      { partId: 'P1', name: 'Violin I', abbreviation: 'Vn. I', instrument: 'violin', pan: -50, isDivisiCapable: false, defaultRoleBias: 'high' },
      { partId: 'P2', name: 'Violin II', abbreviation: 'Vn. II', instrument: 'violin', pan: -20, isDivisiCapable: false, defaultRoleBias: 'upper_inner' },
      { partId: 'P3', name: 'Viola I', abbreviation: 'Va. I', instrument: 'viola', pan: 5, isDivisiCapable: false, defaultRoleBias: 'lower_inner' },
      { partId: 'P4', name: 'Viola II', abbreviation: 'Va. II', instrument: 'viola', pan: 25, isDivisiCapable: false, defaultRoleBias: 'lower_inner' },
      { partId: 'P5', name: 'Violoncello', abbreviation: 'Vc.', instrument: 'cello', pan: 50, isDivisiCapable: false, defaultRoleBias: 'bass' },
    ],
  },
  {
    id: 'string_quintet_2vc',
    nameJa: '弦楽五重奏（Vc×2型）',
    shortDescJa: 'シューベルト型：第1チェロの歌謡的ソロと第2チェロの低音支えが映える編成',
    parts: [
      { partId: 'P1', name: 'Violin I', abbreviation: 'Vn. I', instrument: 'violin', pan: -50, isDivisiCapable: false, defaultRoleBias: 'high' },
      { partId: 'P2', name: 'Violin II', abbreviation: 'Vn. II', instrument: 'violin', pan: -20, isDivisiCapable: false, defaultRoleBias: 'upper_inner' },
      { partId: 'P3', name: 'Viola', abbreviation: 'Va.', instrument: 'viola', pan: 10, isDivisiCapable: false, defaultRoleBias: 'lower_inner' },
      { partId: 'P4', name: 'Violoncello I', abbreviation: 'Vc. I', instrument: 'cello', pan: 35, isDivisiCapable: false, defaultRoleBias: 'lower_inner' },
      { partId: 'P5', name: 'Violoncello II', abbreviation: 'Vc. II', instrument: 'cello', pan: 55, isDivisiCapable: false, defaultRoleBias: 'bass' },
    ],
  },
  {
    id: 'string_trio',
    nameJa: '弦楽三重奏',
    shortDescJa: 'Vn. / Va. / Vc. の透明感あふれる三声対位法的な室内楽編成',
    parts: [
      { partId: 'P1', name: 'Violin', abbreviation: 'Vn.', instrument: 'violin', pan: -40, isDivisiCapable: false, defaultRoleBias: 'high' },
      { partId: 'P2', name: 'Viola', abbreviation: 'Va.', instrument: 'viola', pan: 0, isDivisiCapable: false, defaultRoleBias: 'lower_inner' },
      { partId: 'P3', name: 'Violoncello', abbreviation: 'Vc.', instrument: 'cello', pan: 40, isDivisiCapable: false, defaultRoleBias: 'bass' },
    ],
  },
  {
    id: 'cello_quartet',
    nameJa: 'チェロ四重奏',
    shortDescJa: '4本のチェロでテノール〜バス音域まで豊かな倍音を重ねるアンサンブル',
    parts: [
      { partId: 'P1', name: 'Violoncello I', abbreviation: 'Vc. I', instrument: 'cello', pan: -45, isDivisiCapable: false, defaultRoleBias: 'high' },
      { partId: 'P2', name: 'Violoncello II', abbreviation: 'Vc. II', instrument: 'cello', pan: -15, isDivisiCapable: false, defaultRoleBias: 'upper_inner' },
      { partId: 'P3', name: 'Violoncello III', abbreviation: 'Vc. III', instrument: 'cello', pan: 15, isDivisiCapable: false, defaultRoleBias: 'lower_inner' },
      { partId: 'P4', name: 'Violoncello IV', abbreviation: 'Vc. IV', instrument: 'cello', pan: 45, isDivisiCapable: false, defaultRoleBias: 'bass' },
    ],
  },
  {
    id: 'cello_octet',
    nameJa: 'チェロ八重奏',
    shortDescJa: 'ヴィラ＝ロボス型：4+4の対話とLIL準拠の広帯域チェロ・オーケストラ',
    parts: [
      { partId: 'P1', name: 'Violoncello I', abbreviation: 'Vc. I', instrument: 'cello', pan: -60, isDivisiCapable: false, defaultRoleBias: 'high' },
      { partId: 'P2', name: 'Violoncello II', abbreviation: 'Vc. II', instrument: 'cello', pan: -42, isDivisiCapable: false, defaultRoleBias: 'upper_inner' },
      { partId: 'P3', name: 'Violoncello III', abbreviation: 'Vc. III', instrument: 'cello', pan: -24, isDivisiCapable: false, defaultRoleBias: 'lower_inner' },
      { partId: 'P4', name: 'Violoncello IV', abbreviation: 'Vc. IV', instrument: 'cello', pan: -8, isDivisiCapable: false, defaultRoleBias: 'bass' },
      { partId: 'P5', name: 'Violoncello V', abbreviation: 'Vc. V', instrument: 'cello', pan: 8, isDivisiCapable: false, defaultRoleBias: 'high' },
      { partId: 'P6', name: 'Violoncello VI', abbreviation: 'Vc. VI', instrument: 'cello', pan: 24, isDivisiCapable: false, defaultRoleBias: 'upper_inner' },
      { partId: 'P7', name: 'Violoncello VII', abbreviation: 'Vc. VII', instrument: 'cello', pan: 42, isDivisiCapable: false, defaultRoleBias: 'lower_inner' },
      { partId: 'P8', name: 'Violoncello VIII', abbreviation: 'Vc. VIII', instrument: 'cello', pan: 60, isDivisiCapable: false, defaultRoleBias: 'bass' },
    ],
  },
  {
    id: 'violin_duo',
    nameJa: 'ヴァイオリン二重奏',
    shortDescJa: '2本のヴァイオリンのためG3以上へ最小オクターブ畳み込みを行う編成',
    parts: [
      { partId: 'P1', name: 'Violin I', abbreviation: 'Vn. I', instrument: 'violin', pan: -30, isDivisiCapable: false, defaultRoleBias: 'high' },
      { partId: 'P2', name: 'Violin II', abbreviation: 'Vn. II', instrument: 'violin', pan: 30, isDivisiCapable: false, defaultRoleBias: 'lower_inner' },
    ],
  },
  {
    id: 'string_orchestra',
    nameJa: '弦楽合奏（divisi対応）',
    shortDescJa: '5部弦楽セクション＋divisi和音展開による交響的な弦楽合奏',
    parts: [
      { partId: 'P1', name: 'Violin I', abbreviation: 'Vn. I', instrument: 'violin', pan: -55, isDivisiCapable: true, defaultRoleBias: 'high' },
      { partId: 'P2', name: 'Violin II', abbreviation: 'Vn. II', instrument: 'violin', pan: -25, isDivisiCapable: true, defaultRoleBias: 'upper_inner' },
      { partId: 'P3', name: 'Viola', abbreviation: 'Va.', instrument: 'viola', pan: 10, isDivisiCapable: true, defaultRoleBias: 'lower_inner' },
      { partId: 'P4', name: 'Violoncello', abbreviation: 'Vc.', instrument: 'cello', pan: 40, isDivisiCapable: true, defaultRoleBias: 'lower_inner' },
      { partId: 'P5', name: 'Contrabass', abbreviation: 'Cb.', instrument: 'contrabass', pan: 60, isDivisiCapable: false, defaultRoleBias: 'bass' },
    ],
  },
  {
    id: 'string_sextet',
    nameJa: '弦楽六重奏',
    shortDescJa: 'ブラームス型：Vn×2 / Va×2 / Vc×2 による重層的ロマン派室内楽',
    parts: [
      { partId: 'P1', name: 'Violin I', abbreviation: 'Vn. I', instrument: 'violin', pan: -55, isDivisiCapable: false, defaultRoleBias: 'high' },
      { partId: 'P2', name: 'Violin II', abbreviation: 'Vn. II', instrument: 'violin', pan: -32, isDivisiCapable: false, defaultRoleBias: 'upper_inner' },
      { partId: 'P3', name: 'Viola I', abbreviation: 'Va. I', instrument: 'viola', pan: -10, isDivisiCapable: false, defaultRoleBias: 'upper_inner' },
      { partId: 'P4', name: 'Viola II', abbreviation: 'Va. II', instrument: 'viola', pan: 12, isDivisiCapable: false, defaultRoleBias: 'lower_inner' },
      { partId: 'P5', name: 'Violoncello I', abbreviation: 'Vc. I', instrument: 'cello', pan: 35, isDivisiCapable: false, defaultRoleBias: 'lower_inner' },
      { partId: 'P6', name: 'Violoncello II', abbreviation: 'Vc. II', instrument: 'cello', pan: 58, isDivisiCapable: false, defaultRoleBias: 'bass' },
    ],
  },
];

export function getEnsembleProfile(id: EnsembleId): EnsembleProfile {
  const found = ENSEMBLE_PROFILES.find((e) => e.id === id);
  return found ?? ENSEMBLE_PROFILES[0];
}

export function assignSafeMidiChannels(count: number): number[] {
  // 1-based MIDI channels skipping channel 10 (percussion)
  const channels: number[] = [];
  let ch = 1;
  for (let i = 0; i < count; i++) {
    if (ch === 10) ch++;
    if (ch > 16) ch = 1;
    channels.push(ch);
    ch++;
  }
  return channels;
}

export function getPartInstrumentInfo(kind: InstrumentKind) {
  return INSTRUMENT_PROFILES[kind];
}
