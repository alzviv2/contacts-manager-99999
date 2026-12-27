import type { ContactViewMode, DisplayPreferences, ThemeId } from '../types/contact';
import { VALID_THEME_IDS } from '../services/themeEngine';

const PREFS_STORAGE_KEY = 'contacts_display_prefs_v2';
const LEGACY_PREFS_STORAGE_KEY = 'contacts_display_prefs_v1';

export const MIN_FONT_SIZE = 8;
export const MAX_FONT_SIZE = 18;
export const DEFAULT_FONT_SIZE = 14;

type FontSizeTier = 'sm' | 'md' | 'lg';

export const FONT_SIZE_RANGES: Record<
  FontSizeTier,
  { min: number; max: number; default: number; label: string }
> = {
  sm: { min: 8, max: 12, default: 8, label: 'صغير' },
  md: { min: 13, max: 16, default: 13, label: 'متوسط' },
  lg: { min: 17, max: 18, default: 17, label: 'كبير' },
};

export function getFontSizeTier(size: number): FontSizeTier {
  const clamped = normalizeFontSize(size);
  if (clamped <= FONT_SIZE_RANGES.sm.max) return 'sm';
  if (clamped <= FONT_SIZE_RANGES.md.max) return 'md';
  return 'lg';
}

export function updateSearchPlaceholder(count: number): string {
  const safeCount = Math.max(0, Math.floor(Number.isFinite(count) ? count : 0));
  if (safeCount === 0) return 'ابحث عن 0 جهات اتصال...';
  if (safeCount === 1) return 'ابحث عن جهة اتصال واحدة...';
  return `ابحث عن ${safeCount} جهة اتصال...`;
}

export function normalizeFontSize(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(value)));
  }
  if (value === 'sm') return FONT_SIZE_RANGES.sm.default;
  if (value === 'md') return FONT_SIZE_RANGES.md.default;
  if (value === 'lg') return FONT_SIZE_RANGES.lg.default;
  const parsed = typeof value === 'string' ? Number(value) : NaN;
  if (Number.isFinite(parsed)) {
    return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(parsed)));
  }
  return DEFAULT_FONT_SIZE;
}

export const DEFAULT_PREFS: DisplayPreferences = {
  fontSize: DEFAULT_FONT_SIZE,
  cardDensity: 'comfortable',
  viewMode: 'detailed',
  sortOrder: 'asc',
  filterBatch: '',
  filterCountry: '',
  filterGovernorate: '',
  filterDistrict: '',
  filterSubDistrict: '',
  theme: 'light',
  showResultsBar: true,
  showCountBadge: true,
  showCountInSearch: true,
};

const VALID_CARD_DENSITIES = new Set<DisplayPreferences['cardDensity']>([
  'compact',
  'comfortable',
  'spacious',
]);
const VALID_VIEW_MODES = new Set<ContactViewMode>(['detailed', 'classic']);
const VALID_SORT_ORDERS = new Set<DisplayPreferences['sortOrder']>(['asc', 'desc', 'recent']);
const VALID_THEMES = VALID_THEME_IDS;

/**
 * Normalizes display preferences and permanently enforces:
 * - showResultsBar = true
 * - showCountBadge = true
 * - showCountInSearch = true
 * even if legacy/corrupted storage values previously saved false.
 */
export function enforcePermanentDisplayPrefs(
  raw?: Partial<DisplayPreferences> | null
): DisplayPreferences {
  const input = raw || {};
  return {
    fontSize: normalizeFontSize(input.fontSize),
    cardDensity: VALID_CARD_DENSITIES.has(input.cardDensity as DisplayPreferences['cardDensity'])
      ? (input.cardDensity as DisplayPreferences['cardDensity'])
      : DEFAULT_PREFS.cardDensity,
    viewMode: VALID_VIEW_MODES.has(input.viewMode as ContactViewMode)
      ? (input.viewMode as ContactViewMode)
      : DEFAULT_PREFS.viewMode,
    sortOrder: VALID_SORT_ORDERS.has(input.sortOrder as DisplayPreferences['sortOrder'])
      ? (input.sortOrder as DisplayPreferences['sortOrder'])
      : DEFAULT_PREFS.sortOrder,
    filterBatch: typeof input.filterBatch === 'string' ? input.filterBatch : '',
    filterCountry: '',
    filterGovernorate: typeof input.filterGovernorate === 'string' ? input.filterGovernorate : '',
    filterDistrict: typeof input.filterDistrict === 'string' ? input.filterDistrict : '',
    filterSubDistrict: typeof input.filterSubDistrict === 'string' ? input.filterSubDistrict : '',
    theme: VALID_THEMES.has(input.theme as ThemeId) ? (input.theme as ThemeId) : DEFAULT_PREFS.theme,
    // Permanent ON flags (cannot be disabled)
    showResultsBar: true,
    showCountBadge: true,
    showCountInSearch: true,
  };
}

export function loadPreferences(storage?: Storage): DisplayPreferences {
  const store = storage || (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!store) return { ...DEFAULT_PREFS };
  try {
    const raw = store.getItem(PREFS_STORAGE_KEY);
    if (!raw) {
      const legacy = store.getItem(LEGACY_PREFS_STORAGE_KEY);
      if (legacy) {
        const parsed = JSON.parse(legacy) as Partial<DisplayPreferences>;
        return enforcePermanentDisplayPrefs(parsed);
      }
      return { ...DEFAULT_PREFS };
    }
    const parsed = JSON.parse(raw) as Partial<DisplayPreferences>;
    return enforcePermanentDisplayPrefs(parsed);
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePreferences(prefs: DisplayPreferences, storage?: Storage): DisplayPreferences {
  const normalized = enforcePermanentDisplayPrefs(prefs);
  const store = storage || (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (store) {
    try {
      store.setItem(PREFS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage quota errors
    }
  }
  return normalized;
}
