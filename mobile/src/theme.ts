import { Platform, TextStyle } from 'react-native';

// Palette of the playful design: a cream page with ambient light, white glass cards, ink text and buttons,
// sun yellow for what's active or important, and soft pastel tiles.
export const colors = {
  bg: '#FFFAEB', // app background (cream)
  sun: '#FFE94D', // active tab, highlight cards, stickers
  ink: '#111111', // text, main buttons
  white: '#FFFFFF',
  cream: '#FFFAEB', // soft fills inside white cards (note bubbles, time slots)
  butter: '#FFF1C2',
  blush: '#FFD6E5',
  pink: '#FF4F8B',
  pinkSoft: '#FF9CC0',
  rose: '#E8336F',
  roseDeep: '#B0124E', // destructive text
  violet: '#5B3FD9', // icon on lilac
  lilac: '#E6DEFF',
  lilacDeep: '#CBBEFF',
  peach: '#FFD3BF',
  sky: '#D6EBFF',
  skyDeep: '#9CC7FF',
  mint: '#3FE0A6', // stickers, accept
  mintSoft: '#C9F5E3',
  green: '#14734F', // text on mint and white (5.9:1 on white)
  greenDot: '#1FBF86', // switches that are on, live dots
  greenDeep: '#12704E',
  greenSoft: '#E7F5EE',
  amber: '#E99A24',
  amberSoft: '#FDF3E2',
  amberDeep: '#8A5A0F',
  amberSticker: '#FFD28A',
  red: '#B42343', // errors (6.4:1 on white)
  redSoft: '#FCEBEE',
  redDeep: '#A8304A',
  sos: '#D92D4A', // the SOS button, always this red
  gray900: '#222222',
  gray800: '#2A2A2A',
  gray600: '#4A4A4A', // secondary text
  gray500: '#666666',
  gray400: '#8A8A8A',
  gray350: '#9A9A9A',
  gray300: '#BDBDBD',
  hairline: 'rgba(17,17,17,.08)', // dividers, card edges
  line: 'rgba(17,17,17,.12)', // fields and secondary buttons
  outline: 'rgba(17,17,17,.3)', // outlines of small controls (checkboxes, radio dots)
  track: 'rgba(17,17,17,.12)', // segmented controls, empty bars
  scrim: 'rgba(17,17,17,.35)',
  glass: 'rgba(255,255,255,.78)',
  nav: 'rgba(17,17,17,.92)',
  navText: 'rgba(255,255,255,.75)',
  shimmerA: '#F3EEDD',
} as const;

/** Soft shadows (the design's layered glass): cards, small raised parts, ink buttons, floating bars, stickers. */
export const shadows = {
  card: { boxShadow: '0 12px 32px rgba(120,80,0,0.12)' },
  soft: { boxShadow: '0 4px 12px rgba(120,80,0,0.08)' },
  button: { boxShadow: '0 10px 24px rgba(0,0,0,0.18)' },
  float: { boxShadow: '0 16px 40px rgba(0,0,0,0.25)' },
  sticker: { boxShadow: '0 4px 12px rgba(0,0,0,0.14)' },
} as const;

export type Weight = 400 | 500 | 600 | 700 | 800;

const DM: Record<Weight, string> = {
  400: 'DMSans_400Regular',
  500: 'DMSans_500Medium',
  600: 'DMSans_600SemiBold',
  700: 'DMSans_700Bold',
  800: 'DMSans_700Bold', // the design only loads DM Sans up to 700
};

const BRIC: Record<Weight, string> = {
  400: 'BricolageGrotesque_600SemiBold',
  500: 'BricolageGrotesque_600SemiBold',
  600: 'BricolageGrotesque_600SemiBold',
  700: 'BricolageGrotesque_700Bold',
  800: 'BricolageGrotesque_800ExtraBold',
};

export const mono = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, Menlo, monospace' });

export type FontKind = 'body' | 'display' | 'mono';

export function font(kind: FontKind, weight: Weight = 400): TextStyle {
  if (kind === 'mono') return { fontFamily: mono, fontWeight: String(weight) as TextStyle['fontWeight'] };
  return { fontFamily: (kind === 'display' ? BRIC : DM)[weight] };
}

/** Converts the design's em letter-spacing to RN points. */
export const em = (size: number, value: number) => size * value;

/**
 * The size scales the app uses: four text sizes (Txt and H `size`, `fontSize`) and the corner radii (`borderRadius`,
 * `radius`). 34 titles, 22 section headings, 17 body text and buttons, 13 labels and small print. Corners: 4 and 8 for
 * tiny parts (bars, checkboxes), 16 tiles and fields, 24 cards, 32 big cards and sheets, 999 fully round (circles and
 * pills: React Native caps a radius at half the element's size).
 * `node scripts/check-sizes.mjs` checks that every literal size in the app is on these scales (CI runs it).
 */
export const TEXT_SIZES = [13, 17, 22, 34] as const;
export const RADII = [4, 8, 16, 24, 32, 999] as const;

/** Line height for each text size: keeps text on the 8-point grid. */
export const LINE: Record<number, number> = { 13: 16, 17: 24, 22: 32, 34: 40 };
