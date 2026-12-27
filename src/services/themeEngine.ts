import type { DisplayPreferences, ThemeGroupId, ThemeId } from '../types/contact';

interface ThemePaletteFields {
  bg: string;
  surface: string;
  elevated: string;
  accent: string;
  accentSoft: string;
  text: string;
  textMuted: string;
  border: string;
  onAccent: string;
}

interface ThemeDefinition {
  id: ThemeId;
  groupId: ThemeGroupId;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  isDark: boolean;
  gradient: string;
  previewBg: string;
  previewSurface: string;
  previewElevated: string;
  previewAccent: string;
  previewAccentSoft: string;
  previewSecondary: string;
  previewText: string;
  previewTextMuted: string;
  previewBorder: string;
  previewOnAccent: string;
  cssVars: Record<string, string>;
}

interface ThemeGroupDefinition {
  id: ThemeGroupId;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  defaultThemeId: ThemeId;
}

export const THEME_GROUPS: ThemeGroupDefinition[] = [
  {
    id: 'light',
    nameAr: 'فاتح',
    nameEn: 'Light',
    descriptionAr: 'مجموعة الأنماط الفاتحة والملونة (16 نمطًا)',
    defaultThemeId: 'light',
  },
  {
    id: 'dark',
    nameAr: 'داكن',
    nameEn: 'Dark',
    descriptionAr: 'أنماط ليلية عميقة تقلل إجهاد العين وتبرز التفاصيل',
    defaultThemeId: 'dark',
  },
];

function buildThemeCssVars(p: ThemePaletteFields, gradient: string): Record<string, string> {
  return {
    '--app-bg': p.bg,
    '--app-bg-gradient': gradient,
    '--app-surface': p.surface,
    '--app-elevated': p.elevated,
    '--app-surface-muted': p.elevated,
    '--app-header-bg': p.elevated,
    '--app-primary': p.accent,
    '--app-primary-strong': p.accent,
    '--app-accent': p.accent,
    '--accent': p.accent,
    '--app-accent-soft': p.accentSoft,
    '--app-text': p.text,
    '--app-text-muted': p.textMuted,
    '--app-border': p.border,
    '--app-on-accent': p.onAccent,
  };
}

function makeTheme(
  id: ThemeId,
  groupId: ThemeGroupId,
  nameAr: string,
  nameEn: string,
  isDark: boolean,
  p: ThemePaletteFields
): ThemeDefinition {
  const gradient = isDark
    ? `linear-gradient(135deg, ${p.bg} 0%, ${p.elevated} 60%, ${p.accentSoft} 100%)`
    : `linear-gradient(135deg, ${p.bg} 0%, ${p.elevated} 55%, ${p.accentSoft} 100%)`;

  return {
    id,
    groupId,
    nameAr,
    nameEn,
    descriptionAr: `نمط ${nameAr} بتدرج لوني متناسق وعصري`,
    isDark,
    gradient,
    previewBg: p.bg,
    previewSurface: p.surface,
    previewElevated: p.elevated,
    previewAccent: p.accent,
    previewAccentSoft: p.accentSoft,
    previewSecondary: p.border,
    previewText: p.text,
    previewTextMuted: p.textMuted,
    previewBorder: p.border,
    previewOnAccent: p.onAccent,
    cssVars: buildThemeCssVars(p, gradient),
  };
}

export const THEME_DEFINITIONS: ThemeDefinition[] = [
  // ==========================================
  // 1. فاتح (Light) — 16 نمطًا
  // ==========================================
  makeTheme('light_stained_glass', 'light', 'الزجاج الملون', 'Stained Glass', false, {
    bg: '#f5f3ff',
    surface: '#ffffff',
    elevated: '#e0e7ff',
    accent: '#7c3aed',
    accentSoft: '#fef08a',
    text: '#1e1b4b',
    textMuted: '#4338ca',
    border: '#f59e0b',
    onAccent: '#ffffff',
  }),
  makeTheme('light_paper', 'light', 'الورق', 'Paper', false, {
    bg: '#faf7f2',
    surface: '#ffffff',
    elevated: '#f0e9df',
    accent: '#57534e',
    accentSoft: '#e7e5e4',
    text: '#1c1917',
    textMuted: '#57534e',
    border: '#a8a29e',
    onAccent: '#ffffff',
  }),
  makeTheme('light', 'light', 'النهاري الفاتح', 'Light', false, {
    bg: '#f4f7f5',
    surface: '#ffffff',
    elevated: '#e6f4ed',
    accent: '#0f766e',
    accentSoft: '#ccfbf1',
    text: '#0f172a',
    textMuted: '#475569',
    border: '#14b8a6',
    onAccent: '#ffffff',
  }),
  makeTheme('cherry_berry_red', 'light', 'الكرزي', 'Cherry', false, {
    bg: '#fff1f2',
    surface: '#ffffff',
    elevated: '#ffe4e6',
    accent: '#9f1239',
    accentSoft: '#fecdd3',
    text: '#4c0519',
    textMuted: '#881337',
    border: '#e11d48',
    onAccent: '#ffffff',
  }),
  makeTheme('cherry_sunset_pink', 'light', 'الوردي الغروب', 'Sunset Pink', false, {
    bg: '#fdf4ff',
    surface: '#ffffff',
    elevated: '#fae8ff',
    accent: '#c026d3',
    accentSoft: '#f5d0fe',
    text: '#4a044e',
    textMuted: '#86198f',
    border: '#e879f9',
    onAccent: '#ffffff',
  }),
  makeTheme('cherry_pastel', 'light', 'الباستيل', 'Pastel', false, {
    bg: '#fdfbf7',
    surface: '#ffffff',
    elevated: '#f3e8ff',
    accent: '#7c3aed',
    accentSoft: '#fce7f3',
    text: '#312e81',
    textMuted: '#6b7280',
    border: '#fbcfe8',
    onAccent: '#ffffff',
  }),
  makeTheme('cherry_lavender', 'light', 'اللافندر', 'Lavender', false, {
    bg: '#faf5ff',
    surface: '#ffffff',
    elevated: '#f3e8ff',
    accent: '#9333ea',
    accentSoft: '#e9d5ff',
    text: '#3b0764',
    textMuted: '#7e22ce',
    border: '#c084fc',
    onAccent: '#ffffff',
  }),
  makeTheme('sunset_sunrise', 'light', 'شروق الشمس', 'Sunrise', false, {
    bg: '#fff7ed',
    surface: '#ffffff',
    elevated: '#ffedd5',
    accent: '#ea580c',
    accentSoft: '#fed7aa',
    text: '#431407',
    textMuted: '#9a3412',
    border: '#fb923c',
    onAccent: '#ffffff',
  }),
  makeTheme('sunset_autumn', 'light', 'الخريفي', 'Autumn', false, {
    bg: '#fff7ed',
    surface: '#ffedd5',
    elevated: '#fed7aa',
    accent: '#c2410c',
    accentSoft: '#fdba74',
    text: '#431407',
    textMuted: '#7c2d12',
    border: '#ea580c',
    onAccent: '#ffffff',
  }),
  makeTheme('sunset_gold', 'light', 'الذهبي', 'Gold', false, {
    bg: '#fffbeb',
    surface: '#ffffff',
    elevated: '#fef3c7',
    accent: '#b45309',
    accentSoft: '#fde68a',
    text: '#451a03',
    textMuted: '#78350f',
    border: '#d97706',
    onAccent: '#ffffff',
  }),
  makeTheme('sunset_arabian', 'light', 'العربي التقليدي', 'Traditional Arabic', false, {
    bg: '#fefce8',
    surface: '#ffffff',
    elevated: '#fef08a',
    accent: '#854d0e',
    accentSoft: '#fde047',
    text: '#422006',
    textMuted: '#713f12',
    border: '#ca8a04',
    onAccent: '#ffffff',
  }),
  makeTheme('sunset_coffee', 'light', 'القهوة', 'Coffee', false, {
    bg: '#f5ebe0',
    surface: '#fffaf5',
    elevated: '#e6ccb2',
    accent: '#7f5539',
    accentSoft: '#ddb892',
    text: '#3e2723',
    textMuted: '#5d4037',
    border: '#9c6644',
    onAccent: '#ffffff',
  }),
  makeTheme('ocean', 'light', 'المحيط الأزرق', 'Ocean', false, {
    bg: '#f0f9ff',
    surface: '#ffffff',
    elevated: '#e0f2fe',
    accent: '#0284c7',
    accentSoft: '#bae6fd',
    text: '#082f49',
    textMuted: '#0369a1',
    border: '#38bdf8',
    onAccent: '#ffffff',
  }),
  makeTheme('forest_royal_blue', 'light', 'الأزرق الملكي', 'Royal Blue', false, {
    bg: '#eff6ff',
    surface: '#ffffff',
    elevated: '#dbeafe',
    accent: '#1d4ed8',
    accentSoft: '#bfdbfe',
    text: '#172554',
    textMuted: '#1e40af',
    border: '#60a5fa',
    onAccent: '#ffffff',
  }),
  makeTheme('forest', 'light', 'الغابة الخضراء', 'Forest', false, {
    bg: '#f0fdf4',
    surface: '#ffffff',
    elevated: '#dcfce7',
    accent: '#15803d',
    accentSoft: '#bbf7d0',
    text: '#052e16',
    textMuted: '#166534',
    border: '#4ade80',
    onAccent: '#ffffff',
  }),
  makeTheme('forest_summer', 'light', 'الصيفي', 'Summer', false, {
    bg: '#fefce8',
    surface: '#ffffff',
    elevated: '#fef9c3',
    accent: '#0d9488',
    accentSoft: '#ccfbf1',
    text: '#134e4a',
    textMuted: '#115e59',
    border: '#2dd4bf',
    onAccent: '#ffffff',
  }),

  // ==========================================
  // 2. داكن (Dark) — 7 أنماط
  // ==========================================
  makeTheme('dark_volcanic', 'dark', 'البركاني', 'Volcanic', true, {
    bg: '#18181b',
    surface: '#27272a',
    elevated: '#3f3f46',
    accent: '#ea580c',
    accentSoft: '#7c2d12',
    text: '#fafafa',
    textMuted: '#d4d4d8',
    border: '#fb923c',
    onAccent: '#18181b',
  }),
  makeTheme('dark_desert_night', 'dark', 'الصحراء الليلية', 'Desert Night', true, {
    bg: '#111827',
    surface: '#1f2937',
    elevated: '#374151',
    accent: '#d97706',
    accentSoft: '#422006',
    text: '#fef3c7',
    textMuted: '#d6d3d1',
    border: '#fcd34d',
    onAccent: '#111827',
  }),
  makeTheme('dark_lightning', 'dark', 'البرق', 'Lightning', true, {
    bg: '#09090b',
    surface: '#18181b',
    elevated: '#27272a',
    accent: '#facc15',
    accentSoft: '#422006',
    text: '#fafafa',
    textMuted: '#d4d4d8',
    border: '#facc15',
    onAccent: '#09090b',
  }),
  makeTheme('dark_royal', 'dark', 'الملكي', 'Royal', true, {
    bg: '#0f172a',
    surface: '#1e293b',
    elevated: '#312e81',
    accent: '#eab308',
    accentSoft: '#422006',
    text: '#fefce8',
    textMuted: '#cbd5e1',
    border: '#eab308',
    onAccent: '#0f172a',
  }),
  makeTheme('dark', 'dark', 'الليلي الداكن', 'Dark', true, {
    bg: '#0b1220',
    surface: '#131c2e',
    elevated: '#1b2840',
    accent: '#2dd4bf',
    accentSoft: '#134e4a',
    text: '#f8fafc',
    textMuted: '#94a3b8',
    border: '#2dd4bf',
    onAccent: '#042f2e',
  }),
  makeTheme('dark_neon', 'dark', 'النيون', 'Neon', true, {
    bg: '#050505',
    surface: '#111111',
    elevated: '#1a1a2e',
    accent: '#00f5d4',
    accentSoft: '#1b3b3a',
    text: '#ffffff',
    textMuted: '#a0f0e0',
    border: '#00f5d4',
    onAccent: '#000000',
  }),
  makeTheme('dark_moon', 'dark', 'القمر', 'Moon', true, {
    bg: '#18181b',
    surface: '#27272a',
    elevated: '#3f3f46',
    accent: '#e4e4e7',
    accentSoft: '#52525b',
    text: '#fafafa',
    textMuted: '#d4d4d8',
    border: '#e4e4e7',
    onAccent: '#18181b',
  }),
];

export const VALID_THEME_IDS = new Set<ThemeId>(THEME_DEFINITIONS.map((t) => t.id));

export function getThemesByGroup(groupId: ThemeGroupId): ThemeDefinition[] {
  return THEME_DEFINITIONS.filter((t) => t.groupId === groupId);
}

export function getThemeDefinition(themeId: ThemeId): ThemeDefinition {
  return THEME_DEFINITIONS.find((t) => t.id === themeId) || THEME_DEFINITIONS.find((t) => t.id === 'light')!;
}

export function getThemeGroupForTheme(themeId: ThemeId): ThemeGroupId {
  return getThemeDefinition(themeId).groupId;
}

export function applyThemeToDocument(
  themeId: ThemeId,
  fontSize: DisplayPreferences['fontSize'] = 14,
  cardDensity: DisplayPreferences['cardDensity'] = 'comfortable'
): void {
  if (typeof document === 'undefined') return;
  const def = getThemeDefinition(themeId);
  const root = document.documentElement;
  const safeFontSize = Math.min(18, Math.max(8, Math.round(Number(fontSize) || 14)));

  root.setAttribute('data-theme', def.id);
  root.setAttribute('data-theme-group', def.groupId);
  root.setAttribute('data-font-size', String(safeFontSize));
  root.setAttribute('data-card-density', cardDensity);
  root.style.fontSize = '14px';
  root.style.setProperty('--selected-font', `${safeFontSize}px`);
  root.style.setProperty('--font-scale', (safeFontSize / 14).toFixed(4));

  if (def.isDark) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  for (const [k, v] of Object.entries(def.cssVars)) {
    root.style.setProperty(k, v);
  }
}
