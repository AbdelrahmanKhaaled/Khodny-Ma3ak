/**
 * Khodny Maak design tokens — single source of truth.
 * Light values come from "Foundations — Color & Type" (Figma V2). Dark values are a derived,
 * contrast-checked extension (proposed) because the Foundations file defines light only.
 */
export type ThemeMode = 'light' | 'dark';

export const palette = {
  light: {
    brand: '#12304A',
    brandDeep: '#091F33',
    action: '#1769AA',
    actionHover: '#125A93',
    sky: '#65A9D4',
    canvas: '#F7FAFC',
    card: '#FFFFFF',
    highlight: '#EAF4FA',
    border: '#DFE8EF',
    borderStrong: '#C9D7E2',
    text: '#152A3B',
    textSecondary: '#687B8C',
    textSecondaryStrong: '#5A6D7E',
    onAction: '#FFFFFF',
    success: '#16856E',
    successText: '#126B58',
    successBg: '#E8F3F1',
    warning: '#C58425',
    warningText: '#8F5D10',
    warningBg: '#F9F3E9',
    error: '#D84D57',
    errorText: '#B83A44',
    errorBg: '#FBEDEE',
    neutralBg: '#EEF2F5',
    neutralText: '#5A6D7E',
    overlay: 'rgba(9, 31, 51, 0.48)',
  },
  dark: {
    brand: '#CFE3F2',
    brandDeep: '#050F1A',
    action: '#4C9BD6',
    actionHover: '#65A9D4',
    sky: '#65A9D4',
    canvas: '#08131E',
    card: '#0E1D2B',
    highlight: '#132B40',
    border: '#1E3346',
    borderStrong: '#2A4458',
    text: '#E6EEF5',
    textSecondary: '#93A6B7',
    textSecondaryStrong: '#AFC0CF',
    onAction: '#06131F',
    success: '#3DB394',
    successText: '#5CC9AB',
    successBg: '#10302A',
    warning: '#E0A445',
    warningText: '#EDB861',
    warningBg: '#33270F',
    error: '#EC6F78',
    errorText: '#F28C93',
    errorBg: '#3A1A1E',
    neutralBg: '#16283A',
    neutralText: '#AFC0CF',
    overlay: 'rgba(2, 8, 14, 0.66)',
  },
} as const;

export type Palette = { [K in keyof (typeof palette)['light']]: string };

/**
 * Categorical chart/service colors — fixed order (local, international, rides), validated with the dataviz
 * palette validator (lightness band, chroma, CVD & normal-vision separation, contrast) in both modes.
 * Deliberately distinct from the reserved status colors.
 */
export const serviceColors = {
  light: { local_shipping: '#1769AA', international_shipping: '#0E9384', passenger_rides: '#7A5AF8' },
  dark: { local_shipping: '#3B86CC', international_shipping: '#34B08A', passenger_rides: '#9B86F5' },
} as const;
export const chartSlots = {
  light: ['#1769AA', '#0E9384', '#7A5AF8'],
  dark: ['#3B86CC', '#34B08A', '#9B86F5'],
} as const;

export const fontFamily = "'Almarai', 'Segoe UI', Tahoma, system-ui, sans-serif";

/** Text styles from Foundations (size / line-height / weight). */
export const typeScale = {
  display: { size: 24, lineHeight: 1.2, weight: 800 },
  titleOnboarding: { size: 20, lineHeight: 1.4, weight: 800 },
  titleScreen: { size: 20, lineHeight: 1.2, weight: 700 },
  titleTab: { size: 18, lineHeight: 1.2, weight: 700 },
  titleCard: { size: 16, lineHeight: 1.3, weight: 700 },
  button: { size: 14, lineHeight: 1.2, weight: 700 },
  bodyLarge: { size: 16, lineHeight: 1.5, weight: 400 },
  body: { size: 14, lineHeight: 1.5, weight: 400 },
  label: { size: 14, lineHeight: 1.2, weight: 400 },
  labelStrong: { size: 14, lineHeight: 1.2, weight: 700 },
  price: { size: 14, lineHeight: 1.2, weight: 800 },
  numericLarge: { size: 24, lineHeight: 1.2, weight: 400 },
  caption: { size: 12, lineHeight: 1.5, weight: 400 },
  captionStrong: { size: 12, lineHeight: 1.2, weight: 700 },
  micro: { size: 10, lineHeight: 1.2, weight: 400 },
} as const;

export const spacing = { unit: 4, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, '2xl': 32, '3xl': 48 } as const;

export const radius = { xs: 6, sm: 8, md: 12, lg: 16, xl: 20, pill: 999 } as const;

export const shadows = {
  none: 'none',
  hairline: '0 1px 0 rgba(18, 48, 74, 0.04)',
  card: '0 1px 2px rgba(18, 48, 74, 0.05)',
  raised: '0 8px 24px -12px rgba(9, 31, 51, 0.18)',
  overlay: '0 24px 48px -16px rgba(9, 31, 51, 0.32)',
} as const;

export const motionTokens = {
  duration: { instant: 0.12, fast: 0.18, base: 0.26, slow: 0.42, ambient: 18 },
  ease: {
    standard: [0.2, 0, 0, 1] as const,
    emphasized: [0.3, 0, 0, 1] as const,
    exit: [0.4, 0, 1, 1] as const,
  },
  stagger: 0.045,
} as const;

export const layout = {
  sidebarWidth: 272,
  sidebarCollapsed: 84,
  topbarHeight: 68,
  contentMax: 1680,
} as const;
