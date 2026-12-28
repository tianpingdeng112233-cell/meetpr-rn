import type { TextStyle } from 'react-native';

import { fontNames } from './fonts';

/** DesignSystem v3, iOS release/1.0 @ 202e95db. */
export const palette = {
  softGoldButton: { light: '#FFF1D2', dark: '#402E15' },
  pickerMuted: { light: '#8A909B', dark: '#A1A1AA' },
  pickerSelected: { light: '#FFFAF4', dark: '#2C2116' },
  pickerTray: { light: '#FBF1E3', dark: '#362919' },
  calendarLine: { light: '#E1E4E8', dark: '#343438' },
  calendarLabel: { light: '#FCE3BD', dark: '#553716' },
  calendarInk: { light: '#7C3A05', dark: '#FFE0AD' },
  calendarMove: { light: '#F1F2F5', dark: '#232328' },
  calendarOutline: { light: '#B9BEC7', dark: '#74747C' },
  rpeLit: { light: 'rgb(58,58,64)', dark: 'rgb(138,138,142)' },
  rpeUnlit: { light: 'rgb(209,211,214)', dark: 'rgb(44,44,46)' },
  rpeTickLabel: { light: 'rgb(82,82,82)', dark: 'rgb(82,82,82)' },
  numberPadScrim: { light: 'rgba(0,0,0,0.55)', dark: 'rgba(0,0,0,0.55)' },
  // ChatFullScreenImage uses Color.black in both themes.
  chatImageBackground: { light: '#000000', dark: '#000000' },
  coachRequestBorder: { light: 'rgba(217,119,6,0.35)', dark: 'rgba(245,166,35,0.35)' },
  coachNoPlanBorder: { light: 'rgba(217,119,6,0.4)', dark: 'rgba(245,166,35,0.4)' },
  coachAcceptedBorder: { light: 'rgba(21,128,61,0.3)', dark: 'rgba(94,158,120,0.3)' },
  coachMissedFill: { light: 'rgba(229,72,77,0.16)', dark: 'rgba(229,72,77,0.16)' },
  completedVideoIcon: { light: '#9CA3AF', dark: '#6B6B72' },
  videoReviewedFill: { light: 'rgba(17,24,39,.72)', dark: 'rgba(17,24,39,.72)' },
  videoReviewedBorder: { light: 'rgba(255,255,255,.18)', dark: 'rgba(255,255,255,.18)' },
  videoReviewedText: { light: '#FFFFFF', dark: '#FFFFFF' },
  videoStageFill: { light: '#1B2534', dark: '#1B2534' },
  videoReplayTrack: { light: 'rgba(255,255,255,.32)', dark: 'rgba(255,255,255,.32)' },
  videoStageBorder: { light: '#2A3646', dark: '#2A3646' },
  // Workbench chrome retains its original dark fill behind fixed white controls.
  videoWorkbenchFill: { light: '#111827', dark: '#111827' },
  trainingStatGain: { light: '#896400', dark: '#FFDA47' },
  goldCTA: { light: '#B45309', dark: '#FFB800' },
  gold500: { light: '#D97706', dark: '#F5A623' },
  failure: { light: '#C2410C', dark: '#F0954A' },
  failureSoft: { light: 'rgba(194,65,12,0.10)', dark: 'rgba(240,149,74,0.14)' },
  gold400: { light: '#F59E0B', dark: '#FBBF3E' },
  gold300: { light: '#FFD470', dark: '#FFD470' },
  gold200: { light: '#FEF3C7', dark: '#FFE28E' },
  goldText: { light: '#9A4A06', dark: '#F5A623' },
  gold700: { light: '#B8791A', dark: '#B8791A' },
  gold800: { light: '#9A6413', dark: '#9A6413' },
  gold900: { light: '#7A4E0E', dark: '#7A4E0E' },
  goldMuted: { light: '#B8935A', dark: '#B8935A' },
  goldGradientStart: { light: '#D97706', dark: '#E08F0F' },
  goldGradientEnd: { light: '#F5B93C', dark: '#FFC93C' },
  selfHistoryShadow: { light: 'rgba(17,24,39,0.17)', dark: 'rgba(0,0,0,0.5)' },
  selfLive: { light: '#FFF6E3', dark: '#32230E' },
  selfTrained: { light: '#FEF3C7', dark: '#563A0E' },
  selfAction: { light: '#FFF1D2', dark: '#422D0C' },
  finishBase: { light: '#FBF8F1', dark: '#17120A' },
  finishInk: { light: '#8A3F05', dark: '#FFD98A' },
  finishStart: { light: '#FFE6B0', dark: '#3F2D0F' },
  finishEnd: { light: '#FFD27C', dark: '#6A4A14' },
  exerciseTrack: { light: '#FDEFC4', dark: '#332813' },
  exerciseStart: { light: '#FFD066', dark: '#FFD98A' },
  exerciseEnd: { light: '#F7AE2B', dark: '#F5A623' },
  noteBadge: { light: '#5C3610', dark: '#7A4E1A' },
  noteBadgeText: { light: '#FFFFFF', dark: '#FFF4E0' },
  coachNoteBase: { light: '#E6E9EF', dark: '#212126' },
  tempoBadge: { light: '#E2E5EA', dark: '#2A2A2F' },
  setCameraBackground: { light: '#EEF0F3', dark: '#26262A' },
  setCameraIcon: { light: '#374151', dark: '#D6D6DA' },
  holdTrack: { light: '#17120A', dark: '#17120A' },
  goldBarDeep: { light: '#A9731C', dark: '#A9731C' },
  bgBase: { light: '#F5F6F8', dark: '#0A0A0C' },
  bgInset: { light: '#FAFAFB', dark: '#101014' },
  bgStack: { light: '#EEF0F3', dark: '#121217' },
  bgDeep: { light: '#EDEEF1', dark: '#050506' },
  surfaceCard: { light: '#FFFFFF', dark: '#141416' },
  surfaceElevated: { light: '#FFFFFF', dark: '#161618' },
  surfaceKey: { light: '#F3F4F6', dark: '#1C1C20' },
  surfaceRaised: { light: '#EEF0F3', dark: '#232327' },
  surfaceFocus: { light: '#0F0F12', dark: '#0F0F12' },
  reviewHeroTop: { light: '#F7F0E4', dark: '#17120A' },
  borderHairline: { light: '#E9EBEE', dark: '#17171A' },
  borderSubtle: { light: '#E5E7EB', dark: '#1E1E22' },
  borderDefault: { light: '#E5E7EB', dark: '#262629' },
  borderStrong: { light: '#D1D5DB', dark: '#2E2E32' },
  textPrimary: { light: '#111827', dark: '#EDEDED' },
  textSecondary: { light: '#4B5563', dark: '#C8C8CC' },
  textTertiary: { light: '#5C6371', dark: '#A1A1A6' },
  textMuted: { light: '#5C6371', dark: '#8A8A90' },
  textFaint: { light: '#5C6371', dark: '#8A8A90' },
  textDim: { light: '#5C6371', dark: '#8A8A90' },
  textDisabled: { light: '#9CA3AF', dark: '#55555C' },
  textGhost: { light: '#D1D5DB', dark: '#3E3E44' },
  coachNoteText: { light: '#4B5563', dark: '#C4C4C8' },
  success: { light: '#15803D', dark: '#5E9E78' },
  successSoft: { light: '#15803D', dark: '#9FC7AE' },
  videoFailureSoft: { light: '#FBE6DE', dark: '#382A24' },
  videoFailure: { light: '#C8501E', dark: '#FFAB62' },
  danger: { light: '#E5484D', dark: '#E5484D' },
  dangerMuted: { light: '#A33B40', dark: '#C88888' },
  dangerFill: { light: '#C0343A', dark: '#C0343A' },
  chartLine: { light: '#9AA4B0', dark: '#DCE3EA' },
  inkOnGold: { light: '#FFFFFF', dark: '#141414' },
  ctaBackground: { light: '#111827', dark: '#FFB800' },
  ctaText: { light: '#FFFFFF', dark: '#141414' },
  ctaFill: { light: '#111827', dark: '#111827' },
  inkOnCTAFill: { light: '#FFFFFF', dark: '#FFFFFF' },
  desk1: { light: '#E9E9EE', dark: '#1A1A1E' },
  desk2: { light: '#D2D2D9', dark: '#050506' },
  ctaTopHighlight: { light: '#FFFFFF', dark: '#FFFFFF' },
  ctaBottomShade: { light: '#000000', dark: '#783C00' },
  bezel: { light: '#1C1C1E', dark: '#1C1C1E' },
  bezelEdge: { light: '#2A2A2D', dark: '#2A2A2D' },
  goldSoft: { light: 'rgba(217,119,6,0.14)', dark: 'rgba(245,166,35,0.14)' },
  medalStatTile: { light: 'rgba(255,255,255,0.55)', dark: 'rgba(0,0,0,0.35)' },
  successTint: { light: 'rgba(21,128,61,0.14)', dark: 'rgba(94,158,120,0.14)' },
  dangerSoft: { light: 'rgba(229,72,77,0.14)', dark: 'rgba(229,72,77,0.14)' },
  cardShadow: { light: 'rgba(17,24,39,0.06)', dark: 'rgba(17,24,39,0)' },
  modalShadow: { light: 'rgba(0,0,0,0.5)', dark: 'rgba(0,0,0,0.5)' },
  chatPlanBadgeFill: { light: 'rgba(230,190,85,0.14)', dark: 'rgba(230,190,85,0.14)' },
  goldRGB: { light: '#D97706', dark: '#F5A623' },
  accent: { light: '#D97706', dark: '#F5A623' },
  textHeading: { light: '#111827', dark: '#EDEDED' },
  textBody: { light: '#4B5563', dark: '#C8C8CC' },
  successRGB: { light: '#15803D', dark: '#5E9E78' },
  dangerRGB: { light: '#E5484D', dark: '#E5484D' },
  unread: { light: '#C0343A', dark: '#C0343A' },
} as const;

/** @deprecated Archived pre-v3 values. New consumers must use palette semantics. */
export const legacyPalette = {
  light: {
    brandRed: '#E5221E',
    brandRedPress: '#B81A17',
    brandRedSoft: 'rgba(229,34,30,0.08)',
    green: '#1FB358',
    greenSoft: 'rgba(31,179,88,0.14)',
    amber: '#E0A810',
    amberSoft: 'rgba(224,168,16,0.14)',
    bg: '#FAFAFA',
    surface1: '#FFFFFF',
    surface2: '#F4F4F5',
    surface3: '#E9E9EB',
    border: '#E5E5E5',
    borderStrong: '#C9C9C9',
    fgPrimary: '#0A0A0A',
    fgSecondary: '#525252',
    fgTertiary: '#A3A3A3',
    fgDisabled: 'rgba(10,10,10,0.35)',
  },
  dark: {
    brandRed: '#E5221E',
    brandRedPress: '#B81A17',
    brandRedSoft: 'rgba(229,34,30,0.12)',
    green: '#1FB358',
    greenSoft: 'rgba(31,179,88,0.14)',
    amber: '#E0A810',
    amberSoft: 'rgba(224,168,16,0.14)',
    bg: '#000000',
    surface1: '#0E0E0E',
    surface2: '#161616',
    surface3: '#1F1F1F',
    border: '#262626',
    borderStrong: '#3A3A3A',
    fgPrimary: '#FFFFFF',
    fgSecondary: '#B5B5B5',
    fgTertiary: '#737373',
    fgDisabled: 'rgba(255,255,255,0.35)',
  },
} as const;


export type Scheme = 'light' | 'dark';
export type Colors = { [K in keyof typeof palette | keyof typeof legacyPalette.light]: string };

export function resolveColors(scheme: Scheme): Colors {
  // New semantics win the shared borderStrong name; archived values stay intact above.
  return {
    ...legacyPalette[scheme],
    ...Object.fromEntries(Object.entries(palette).map(([name, value]) => [name, value[scheme]])),
  } as Colors;
}

/** Light snapshot for transitional static StyleSheet styles only. Prefer useColors in components. */
export const colors = resolveColors('light');

export const font = {
  display(size: number, weight: keyof typeof fontNames.display = 'extraBold'): TextStyle {
    return { fontFamily: fontNames.display[weight], fontSize: size };
  },
  body(size: number, weight: keyof typeof fontNames.body = 'regular'): TextStyle {
    return { fontFamily: fontNames.body[weight], fontSize: size };
  },
  mono(size: number, weight: keyof typeof fontNames.mono = 'regular'): TextStyle {
    return { fontFamily: fontNames.mono[weight], fontSize: size, fontVariant: ['tabular-nums'] };
  },
};

export const typography = {
  displayHero: font.display(54),
  title1: font.display(34),
  title2: font.display(28),
  headline: font.display(20),
  body: font.body(17),
  bodyEmphasis: font.body(17, 'semibold'),
  footnote: font.body(13),
  caption: font.body(11, 'medium'),
  monoLabel: { ...font.mono(12, 'semibold'), letterSpacing: 0.6 },
  displayNumeral: { ...font.display(54), fontVariant: ['tabular-nums'] },
  displayUnit: { ...font.mono(24, 'bold'), letterSpacing: 0.8 },
} satisfies Record<string, TextStyle>;

export const fontMetrics = {
  size8: 8,
  size9: 9,
  size10: 10,
  size11: 11,
  size12: 12,
  size13: 13,
  size14: 14,
  size15: 15,
  size16: 16,
  size17: 17,
  size18: 18,
  size19: 19,
  size20: 20,
  size21: 21,
  size22: 22,
  size23: 23,
  size24: 24,
  size26: 26,
  size27: 27,
  size28: 28,
  size30: 30,
  size32: 32,
  size34: 34,
  size36: 36,
  size38: 38,
  size40: 40,
  size44: 44,
  size46: 46,
  size48: 48,
  size50: 50,
  size54: 54,
  size64: 64,
} as const;

export const spacing = {
  zero: 0, point1: 1, point2: 2, point3: 3, point5: 5, point6: 6, point7: 7, point9: 9, point10: 10, point11: 11, point13: 13, point14: 14, point15: 15, point18: 18, point22: 22, point26: 26, point28: 28, point30: 30, point32: 32, point40: 40, size46: 46, point52: 52, point56: 56,
  space1: 4, space2: 8, space3: 12, space4: 16, space5: 20, space6: 24,
  xs: 4, sm: 8, md: 12, base: 16, lg: 24, xl: 32, xxl: 48, xxxl: 64,
  pageHorizontal: 20, compactPageHorizontal: 16, cardHorizontal: 16,
  minimumHitTarget: 44, completionControlHeight: 52,
} as const;

export const radius = {
  micro: 4, inset: 10, control: 12, card: 16, modal: 20, chip: 12, pill: 999,
  sm: 12, md: 10, lg: 12, xl: 16,
} as const;

export const motion = {
  curve: [0.32, 0.72, 0, 1] as const, fast: 200, base: 240, slow: 280,
} as const;

export const theme = { colors, typography, spacing, radius, motion } as const;

/** PlateVisual metal and plate gradients; named stops resolve against the active theme. */
export const plateGradients = {
  'plate25': {
    colors: ['rgb(58,21,18)', 'rgb(110,42,38)', 'rgb(193,90,82)', 'rgb(210,104,95)', 'rgb(166,66,60)', 'rgb(138,52,46)', 'rgb(94,36,31)', 'rgb(56,19,15)'],
    locations: [0, 0.04, 0.15, 0.22, 0.46, 0.68, 0.9, 1],
  },
  'plate20': {
    colors: ['rgb(14,29,56)', 'rgb(24,46,82)', 'rgb(62,107,181)', 'rgb(78,123,197)', 'rgb(51,89,155)', 'rgb(39,71,119)', 'rgb(20,38,68)', 'rgb(12,24,48)'],
    locations: [0, 0.04, 0.15, 0.22, 0.46, 0.68, 0.9, 1],
  },
  'plate15': {
    colors: ['rgb(62,50,10)', 'rgb(119,98,26)', 'rgb(211,180,70)', 'rgb(227,197,87)', 'rgb(185,154,49)', 'rgb(142,117,34)', 'rgb(99,80,15)', 'rgb(58,47,10)'],
    locations: [0, 0.04, 0.15, 0.22, 0.46, 0.68, 0.9, 1],
  },
  'plate10': {
    colors: ['rgb(12,36,21)', 'rgb(23,63,36)', 'rgb(63,160,92)', 'rgb(79,176,108)', 'rgb(47,132,73)', 'rgb(35,104,57)', 'rgb(18,52,32)', 'rgb(10,32,18)'],
    locations: [0, 0.04, 0.15, 0.22, 0.46, 0.68, 0.9, 1],
  },
  'plate5': {
    colors: ['rgb(90,90,90)', 'rgb(138,138,138)', 'rgb(250,250,250)', 'textPrimary', 'rgb(226,226,226)', 'rgb(184,184,184)', 'rgb(122,122,122)', 'rgb(78,78,78)'],
    locations: [0, 0.04, 0.15, 0.22, 0.46, 0.68, 0.9, 1],
  },
  'plate2.5': {
    colors: ['bgBase', 'rgb(35,35,38)', 'rgb(114,114,119)', 'rgb(130,130,136)', 'rgb(70,70,74)', 'rgb(46,46,49)', 'surfaceCard', 'bgBase'],
    locations: [0, 0.04, 0.15, 0.22, 0.46, 0.68, 0.9, 1],
  },
  'plate1.25': {
    colors: ['rgb(72,76,82)', 'rgb(127,131,138)', 'rgb(240,242,245)', 'rgb(251,252,254)', 'rgb(196,200,206)', 'rgb(154,158,164)', 'rgb(110,114,121)', 'rgb(72,76,82)'],
    locations: [0, 0.04, 0.15, 0.22, 0.46, 0.68, 0.9, 1],
  },
  'barShaft': {
    colors: ['rgb(110,114,120)', 'rgb(157,161,167)', 'rgb(232,234,237)', 'rgb(251,252,253)', 'rgb(207,211,216)', 'rgb(154,158,164)', 'rgb(106,110,116)'],
    locations: [0, 0.14, 0.34, 0.44, 0.6, 0.78, 1],
  },
  'barShoulder': {
    colors: ['rgb(110,114,120)', 'rgb(166,170,176)', 'rgb(242,244,246)', 'rgb(210,214,219)', 'rgb(154,158,164)', 'rgb(106,110,116)'],
    locations: [0, 0.16, 0.4, 0.62, 0.8, 1],
  },
  'barSleeve': {
    colors: ['rgb(106,110,116)', 'rgb(157,161,167)', 'rgb(237,239,242)', 'rgb(251,252,253)', 'rgb(203,207,213)', 'rgb(149,153,159)', 'rgb(101,105,111)'],
    locations: [0, 0.15, 0.36, 0.46, 0.62, 0.8, 1],
  },
  'collarBody': {
    colors: ['rgb(62,66,71)', 'rgb(138,142,148)', 'rgb(242,244,246)', 'rgb(251,252,253)', 'rgb(207,211,216)', 'rgb(154,158,164)', 'rgb(62,66,71)'],
    locations: [0, 0.15, 0.33, 0.42, 0.58, 0.76, 1],
  },
  'collarNut': {
    colors: ['rgb(84,88,94)', 'rgb(157,161,167)', 'rgb(244,246,248)', 'rgb(251,252,253)', 'rgb(203,207,213)', 'rgb(143,147,153)', 'rgb(84,88,94)'],
    locations: [0, 0.16, 0.36, 0.44, 0.58, 0.78, 1],
  },
  'collarLever': {
    colors: ['rgb(234,236,239)', 'rgb(180,184,190)', 'rgb(106,110,116)'],
    locations: [0, 0.45, 1],
  },
  'collarKnob': {
    colors: ['rgb(244,246,248)', 'rgb(154,158,164)', 'rgb(90,94,100)'],
    locations: [0, 0.58, 1],
  },
} as const;

export const plateMetal = {
  steelDarkEdge: 'rgb(59,65,73)',
  steelLightEdge: 'rgba(255,255,255,0.4)',
  plateHighlight: 'rgba(255,255,255,0.16)',
  plateShade: 'rgba(0,0,0,0.45)',
  knurlDark: 'rgba(0,0,0,0.3)',
  knurlLight: 'rgba(255,255,255,0.16)',
} as const;
