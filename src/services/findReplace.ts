import { normalizePhoneNumber } from '../data/yemenData';
import type { Contact, ContactCustomField, ContactSocialLinks } from '../types/contact';

type FindReplaceMatchMode = 'partial' | 'exact';

interface FindReplaceOptions {
  findText: string;
  replaceText: string;
  fieldScope: string;
  matchMode: FindReplaceMatchMode;
  ignoreDiacriticsAndTatweel: boolean;
  unifyArabicLetters: boolean;
}

type CoreContactFieldKey =
  | 'name'
  | 'governorate'
  | 'district'
  | 'subDistrict'
  | 'village'
  | 'street'
  | 'batchNumber'
  | 'block';

type SocialFieldKey = keyof ContactSocialLinks;

type EditableContactFieldTarget =
  | { kind: 'core'; key: CoreContactFieldKey }
  | { kind: 'phone'; index: number }
  | { kind: 'social'; key: SocialFieldKey }
  | { kind: 'custom'; index: number; label: string };

export interface FindReplaceMatchRange {
  start: number;
  end: number;
}

interface FindReplaceMatchItem {
  id: string;
  contact: Contact;
  target: EditableContactFieldTarget;
  fieldLabel: string;
  currentValue: string;
  proposedValue: string;
  ranges?: FindReplaceMatchRange[];
  matchCount?: number;
}

interface FieldScopeOption {
  value: string;
  label: string;
}

export type FindReplaceFieldScope =
  | 'all'
  | 'name'
  | 'phones'
  | 'address'
  | 'governorate'
  | 'district'
  | 'subDistrict'
  | 'village'
  | 'street'
  | 'custom_all';

export const FIND_REPLACE_SCOPE_OPTIONS: ReadonlyArray<{
  value: FindReplaceFieldScope;
  label: string;
}> = [
  { value: 'all', label: 'جميع حقول جهات الاتصال' },
  { value: 'name', label: 'الاسم' },
  { value: 'phones', label: 'أرقام الهواتف' },
  { value: 'address', label: 'العنوان بجميع حقوله' },
  { value: 'governorate', label: 'المحافظة' },
  { value: 'district', label: 'المديرية' },
  { value: 'subDistrict', label: 'العزلة/المنطقة' },
  { value: 'village', label: 'القرية/الحي' },
  { value: 'street', label: 'الشارع' },
  { value: 'custom_all', label: 'الحقول الإضافية' },
];

const CORE_FIELD_LABELS: Record<CoreContactFieldKey, string> = {
  name: 'الاسم',
  governorate: 'المحافظة',
  district: 'المديرية',
  subDistrict: 'العزلة',
  village: 'القرية',
  street: 'الشارع',
  batchNumber: 'رقم الدفعة',
  block: 'المربع / البلوك',
};

const SOCIAL_FIELD_LABELS: Record<SocialFieldKey, string> = {
  email: 'البريد الإلكتروني',
  whatsapp: 'واتساب',
  facebook: 'فيسبوك',
  instagram: 'إنستغرام',
};

const DIACRITICS_OR_TATWEEL_RE = /[\u064B-\u065F\u0670\u0640]/;
const PURE_DIACRITICS_OR_TATWEEL_RE = /^[\u064B-\u065F\u0670\u0640]+$/;

function shouldIgnoreDiacriticsForQuery(
  findText: string,
  ignoreDiacriticsAndTatweel: boolean
): boolean {
  if (!ignoreDiacriticsAndTatweel) return false;
  return !PURE_DIACRITICS_OR_TATWEEL_RE.test(findText);
}

function normalizeChar(
  ch: string,
  ignoreDiacriticsAndTatweel: boolean,
  unifyArabicLetters: boolean
): string {
  if (ignoreDiacriticsAndTatweel && DIACRITICS_OR_TATWEEL_RE.test(ch)) {
    return '';
  }
  let out = ch;
  if (unifyArabicLetters) {
    if (out === 'أ' || out === 'إ' || out === 'آ' || out === 'ٱ') {
      out = 'ا';
    } else if (out === 'ى' || out === 'ئ') {
      out = 'ي';
    } else if (out === 'ة') {
      out = 'ه';
    }
  }
  return out.toLowerCase();
}

function normalizeTextForFindReplace(
  input: string,
  options: Pick<FindReplaceOptions, 'ignoreDiacriticsAndTatweel' | 'unifyArabicLetters'>
): string {
  if (!input) return '';
  let result = '';
  for (let i = 0; i < input.length; i++) {
    result += normalizeChar(
      input[i],
      options.ignoreDiacriticsAndTatweel,
      options.unifyArabicLetters
    );
  }
  return result;
}

interface NormalizedTextWithMap {
  normalized: string;
  normToOrigStart: number[];
  normToOrigEnd: number[];
}

function buildNormalizedTextWithMap(
  input: string,
  options: Pick<FindReplaceOptions, 'ignoreDiacriticsAndTatweel' | 'unifyArabicLetters'>
): NormalizedTextWithMap {
  let normalized = '';
  const normToOrigStart: number[] = [];
  const normToOrigEnd: number[] = [];

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const mapped = normalizeChar(
      ch,
      options.ignoreDiacriticsAndTatweel,
      options.unifyArabicLetters
    );
    if (!mapped) continue;
    for (let k = 0; k < mapped.length; k++) {
      normalized += mapped[k];
      normToOrigStart.push(i);
      normToOrigEnd.push(i + 1);
    }
  }

  return { normalized, normToOrigStart, normToOrigEnd };
}

function computeFindAndReplaceValue(
  currentValue: string,
  options: Pick<
    FindReplaceOptions,
    'findText' | 'replaceText' | 'matchMode' | 'ignoreDiacriticsAndTatweel' | 'unifyArabicLetters'
  >
): { matched: boolean; proposedValue: string } {
  const { findText, replaceText, matchMode } = options;
  if (!findText) {
    return { matched: false, proposedValue: currentValue };
  }

  const effectiveOptions = {
    ...options,
    ignoreDiacriticsAndTatweel: shouldIgnoreDiacriticsForQuery(
      findText,
      options.ignoreDiacriticsAndTatweel
    ),
  };

  const normQuery = normalizeTextForFindReplace(findText, effectiveOptions);
  if (!normQuery) {
    return { matched: false, proposedValue: currentValue };
  }

  const { normalized, normToOrigStart, normToOrigEnd } = buildNormalizedTextWithMap(
    currentValue,
    effectiveOptions
  );

  if (!normalized) {
    return { matched: false, proposedValue: currentValue };
  }

  if (matchMode === 'exact') {
    const trimmedCurrent = currentValue.trim();
    const trimmedNormCurrent = normalizeTextForFindReplace(trimmedCurrent, effectiveOptions);
    const trimmedNormQuery = normQuery.trim();
    if (
      normalized === normQuery ||
      (trimmedNormQuery.length > 0 && trimmedNormCurrent === trimmedNormQuery)
    ) {
      return { matched: true, proposedValue: replaceText };
    }
    return { matched: false, proposedValue: currentValue };
  }

  // Partial replacement preserving untouched original characters/diacritics
  const ranges: Array<{ start: number; end: number }> = [];
  let searchFrom = 0;

  while (searchFrom <= normalized.length - normQuery.length) {
    const idx = normalized.indexOf(normQuery, searchFrom);
    if (idx === -1) break;
    const origStart = normToOrigStart[idx];
    let origEnd = normToOrigEnd[idx + normQuery.length - 1];

    // If ignoring diacritics/tatweel, absorb trailing combining marks right after the match end
    if (effectiveOptions.ignoreDiacriticsAndTatweel) {
      while (origEnd < currentValue.length && DIACRITICS_OR_TATWEEL_RE.test(currentValue[origEnd])) {
        origEnd++;
      }
    }

    ranges.push({ start: origStart, end: origEnd });
    searchFrom = idx + normQuery.length;
  }

  if (ranges.length === 0) {
    return { matched: false, proposedValue: currentValue };
  }

  let rebuilt = '';
  let cursor = 0;
  for (const range of ranges) {
    if (range.start < cursor) continue;
    rebuilt += currentValue.slice(cursor, range.start) + replaceText;
    cursor = range.end;
  }
  rebuilt += currentValue.slice(cursor);

  return { matched: true, proposedValue: rebuilt };
}

export function getAvailableFieldScopeOptions(contacts: Contact[]): FieldScopeOption[] {
  const options: FieldScopeOption[] = [
    { value: 'all', label: 'جميع الحقول' },
    { value: 'address', label: 'جميع حقول العنوان' },
    { value: 'name', label: CORE_FIELD_LABELS.name },
    { value: 'governorate', label: CORE_FIELD_LABELS.governorate },
    { value: 'district', label: CORE_FIELD_LABELS.district },
    { value: 'subDistrict', label: CORE_FIELD_LABELS.subDistrict },
    { value: 'village', label: CORE_FIELD_LABELS.village },
    { value: 'street', label: CORE_FIELD_LABELS.street },
    { value: 'batchNumber', label: CORE_FIELD_LABELS.batchNumber },
    { value: 'phones', label: 'أرقام الهواتف' },
  ];

  let hasBlock = false;
  const socialKeys = new Set<SocialFieldKey>();
  const customLabels = new Set<string>();

  for (const contact of contacts) {
    if (contact.deleted === true) continue;
    if (contact.block && contact.block.trim()) hasBlock = true;
    if (contact.social) {
      (Object.keys(SOCIAL_FIELD_LABELS) as SocialFieldKey[]).forEach((key) => {
        const val = contact.social?.[key];
        if (typeof val === 'string' && val.trim()) {
          socialKeys.add(key);
        }
      });
    }
    if (Array.isArray(contact.customFields)) {
      for (const field of contact.customFields) {
        const label = (field.label || '').trim();
        if (label) customLabels.add(label);
      }
    }
  }

  if (hasBlock) {
    options.push({ value: 'block', label: CORE_FIELD_LABELS.block });
  }

  (Object.keys(SOCIAL_FIELD_LABELS) as SocialFieldKey[]).forEach((key) => {
    if (socialKeys.has(key)) {
      options.push({ value: `social:${key}`, label: SOCIAL_FIELD_LABELS[key] });
    }
  });

  if (customLabels.size > 0) {
    options.push({ value: 'custom_all', label: 'جميع الحقول المخصصة' });
    Array.from(customLabels)
      .sort((a, b) => a.localeCompare(b, 'ar'))
      .forEach((label) => {
        options.push({ value: `custom:${label}`, label: `حقل مخصص: ${label}` });
      });
  }

  return options;
}

function buildMatchId(contactId: string, target: EditableContactFieldTarget): string {
  switch (target.kind) {
    case 'core':
      return `${contactId}::core::${target.key}`;
    case 'phone':
      return `${contactId}::phone::${target.index}`;
    case 'social':
      return `${contactId}::social::${target.key}`;
    case 'custom':
      return `${contactId}::custom::${target.index}::${target.label}`;
  }
}

function getTargetFieldLabel(target: EditableContactFieldTarget): string {
  switch (target.kind) {
    case 'core':
      return CORE_FIELD_LABELS[target.key];
    case 'phone':
      return `رقم الهاتف ${target.index + 1}`;
    case 'social':
      return SOCIAL_FIELD_LABELS[target.key];
    case 'custom':
      return target.label ? `حقل إضافي: ${target.label}` : `حقل إضافي ${target.index + 1}`;
  }
}

function shouldInspectTarget(fieldScope: string, target: EditableContactFieldTarget): boolean {
  if (fieldScope === 'all') return true;
  if (fieldScope === 'address') {
    return (
      target.kind === 'core' &&
      (target.key === 'governorate' ||
        target.key === 'district' ||
        target.key === 'subDistrict' ||
        target.key === 'village' ||
        target.key === 'street' ||
        target.key === 'block')
    );
  }
  if (fieldScope === 'phones') return target.kind === 'phone';
  if (fieldScope === 'custom_all') return target.kind === 'custom';
  if (fieldScope.startsWith('social:')) {
    return target.kind === 'social' && target.key === fieldScope.slice('social:'.length);
  }
  if (fieldScope.startsWith('custom:')) {
    return target.kind === 'custom' && target.label === fieldScope.slice('custom:'.length);
  }
  return target.kind === 'core' && target.key === fieldScope;
}

export function scanContactsForFindReplace(
  contacts: Contact[],
  options: FindReplaceOptions
): FindReplaceMatchItem[] {
  if (!options.findText) return [];
  const effectiveOptions: FindReplaceOptions = {
    ...options,
    ignoreDiacriticsAndTatweel: shouldIgnoreDiacriticsForQuery(
      options.findText,
      options.ignoreDiacriticsAndTatweel
    ),
  };
  const normQuery = normalizeTextForFindReplace(effectiveOptions.findText, effectiveOptions);
  if (!normQuery) return [];

  const matches: FindReplaceMatchItem[] = [];
  const coreKeys: CoreContactFieldKey[] = [
    'name',
    'governorate',
    'district',
    'subDistrict',
    'village',
    'street',
    'batchNumber',
    'block',
  ];
  const socialKeys = Object.keys(SOCIAL_FIELD_LABELS) as SocialFieldKey[];

  for (const contact of contacts) {
    if (contact.deleted === true) continue;

    const pushIfMatch = (target: EditableContactFieldTarget, rawValue: unknown) => {
      if (!shouldInspectTarget(options.fieldScope, target)) return;
      const currentValue = typeof rawValue === 'string' ? rawValue : '';
      if (!currentValue) return;
      const { matched, proposedValue } = computeFindAndReplaceValue(currentValue, options);
      if (!matched) return;
      matches.push({
        id: buildMatchId(contact.id, target),
        contact,
        target,
        fieldLabel: getTargetFieldLabel(target),
        currentValue,
        proposedValue,
      });
    };

    for (const key of coreKeys) {
      pushIfMatch({ kind: 'core', key }, contact[key]);
    }

    if (Array.isArray(contact.phones)) {
      contact.phones.forEach((phone, index) => {
        pushIfMatch({ kind: 'phone', index }, phone);
      });
    }

    if (contact.social) {
      for (const key of socialKeys) {
        pushIfMatch({ kind: 'social', key }, contact.social[key]);
      }
    }

    if (Array.isArray(contact.customFields)) {
      contact.customFields.forEach((field, index) => {
        const label = (field.label || '').trim();
        if (!label) return;
        pushIfMatch({ kind: 'custom', index, label }, field.value);
      });
    }
  }

  return matches;
}

/**
 * Finds exact literal, non-overlapping occurrences of `query` inside `text`
 * (Word-style: next search starts at `idx + query.length`).
 * Performs NO trimming, NO normalization, NO diacritic stripping, and NO RegExp conversion.
 */
export function findLiteralNonOverlappingRanges(
  text: string,
  query: string
): FindReplaceMatchRange[] {
  if (!text || !query) return [];
  const ranges: FindReplaceMatchRange[] = [];
  let searchFrom = 0;

  while (searchFrom <= text.length - query.length) {
    const idx = text.indexOf(query, searchFrom);
    if (idx === -1) break;
    ranges.push({ start: idx, end: idx + query.length });
    searchFrom = idx + query.length;
  }

  return ranges;
}

/**
 * Computes exact literal, non-overlapping replacement for a single field value.
 * Preserves all untouched characters, spaces, diacritics, commas, and symbols as-is.
 */
export function computeLiteralFindAndReplaceValue(
  currentValue: string,
  findText: string,
  replaceText: string
): {
  matched: boolean;
  proposedValue: string;
  ranges: FindReplaceMatchRange[];
  matchCount: number;
} {
  const ranges = findLiteralNonOverlappingRanges(currentValue, findText);
  if (ranges.length === 0) {
    return {
      matched: false,
      proposedValue: currentValue,
      ranges: [],
      matchCount: 0,
    };
  }

  let rebuilt = '';
  let cursor = 0;
  for (const range of ranges) {
    rebuilt += currentValue.slice(cursor, range.start) + replaceText;
    cursor = range.end;
  }
  rebuilt += currentValue.slice(cursor);

  return {
    matched: true,
    proposedValue: rebuilt,
    ranges,
    matchCount: ranges.length,
  };
}

interface LiteralFindReplaceScanResult {
  items: FindReplaceMatchItem[];
  totalMatchesCount: number;
  uniqueContactsCount: number;
}

/**
 * Scans contacts strictly using exact literal, non-overlapping matching.
 * Returns per-field match items plus total occurrence count and distinct contact count.
 * Never trims `findText`, never normalizes text, never uses RegExp.
 */
export function scanContactsForLiteralFindReplace(
  contacts: Contact[],
  findText: string,
  replaceText: string,
  fieldScope = 'all'
): LiteralFindReplaceScanResult {
  if (!findText) {
    return { items: [], totalMatchesCount: 0, uniqueContactsCount: 0 };
  }

  const items: FindReplaceMatchItem[] = [];
  const matchedContactIds = new Set<string>();
  let totalMatchesCount = 0;

  const coreKeys: CoreContactFieldKey[] = [
    'name',
    'governorate',
    'district',
    'subDistrict',
    'village',
    'street',
    'batchNumber',
    'block',
  ];
  const socialKeys = Object.keys(SOCIAL_FIELD_LABELS) as SocialFieldKey[];

  for (const contact of contacts) {
    if (!contact || contact.deleted === true) continue;

    const pushIfMatch = (target: EditableContactFieldTarget, rawValue: unknown) => {
      if (!shouldInspectTarget(fieldScope, target)) return;
      const currentValue = typeof rawValue === 'string' ? rawValue : '';
      if (!currentValue) return;
      const { matched, proposedValue, ranges, matchCount } = computeLiteralFindAndReplaceValue(
        currentValue,
        findText,
        replaceText
      );
      if (!matched) return;
      totalMatchesCount += matchCount;
      matchedContactIds.add(contact.id);
      items.push({
        id: buildMatchId(contact.id, target),
        contact,
        target,
        fieldLabel: getTargetFieldLabel(target),
        currentValue,
        proposedValue,
        ranges,
        matchCount,
      });
    };

    for (const key of coreKeys) {
      pushIfMatch({ kind: 'core', key }, contact[key]);
    }

    if (Array.isArray(contact.phones)) {
      contact.phones.forEach((phone, index) => {
        pushIfMatch({ kind: 'phone', index }, phone);
      });
    }

    if (contact.social) {
      for (const key of socialKeys) {
        pushIfMatch({ kind: 'social', key }, contact.social[key]);
      }
    }

    if (Array.isArray(contact.customFields)) {
      contact.customFields.forEach((field, index) => {
        const label = (field.label || '').trim();
        if (!label) return;
        pushIfMatch({ kind: 'custom', index, label }, field.value);
      });
    }
  }

  return {
    items,
    totalMatchesCount,
    uniqueContactsCount: matchedContactIds.size,
  };
}

export interface ContactPatchPayload {
  name?: string;
  batchNumber?: string;
  governorate?: string;
  district?: string;
  subDistrict?: string;
  village?: string;
  street?: string;
  block?: string;
  phones?: string[];
  normalizedPhones?: string[];
  social?: ContactSocialLinks;
  customFields?: ContactCustomField[];
}

interface BuiltContactPatchEntry {
  contact: Contact;
  patch: ContactPatchPayload;
  revertPatch: ContactPatchPayload;
  changedFieldsCount: number;
}

export function buildContactPatchesFromSelections(
  selections: Array<{ item: FindReplaceMatchItem; nextValue: string }>,
  options?: { preserveWhitespace?: boolean }
): BuiltContactPatchEntry[] {
  const preserveWhitespace = Boolean(options?.preserveWhitespace);
  const sanitize = (val: string) => (preserveWhitespace ? val : val.trim());
  const grouped = new Map<
    string,
    Array<{ item: FindReplaceMatchItem; nextValue: string }>
  >();

  for (const entry of selections) {
    const cid = entry.item.contact.id;
    const list = grouped.get(cid);
    if (list) {
      list.push(entry);
    } else {
      grouped.set(cid, [entry]);
    }
  }

  const results: BuiltContactPatchEntry[] = [];

  for (const entries of grouped.values()) {
    const contact = entries[0].item.contact;
    const patch: ContactPatchPayload = {};
    const revertPatch: ContactPatchPayload = {};
    let changedFieldsCount = 0;

    let workingPhones: string[] | null = null;
    let workingSocial: ContactSocialLinks | null = null;
    let workingCustomFields: ContactCustomField[] | null = null;

    let phonesChanged = false;
    let socialChanged = false;
    let customChanged = false;

    for (const { item, nextValue } of entries) {
      const target = item.target;
      if (target.kind === 'core') {
        const cleaned = sanitize(nextValue);
        if (target.key === 'name' && !cleaned.trim()) {
          throw new Error(`لا يمكن ترك اسم جهة الاتصال فارغاً (${contact.name}).`);
        }
        const prevVal = typeof contact[target.key] === 'string' ? (contact[target.key] as string) : '';
        if (cleaned !== prevVal) {
          patch[target.key] = cleaned;
          revertPatch[target.key] = prevVal;
          changedFieldsCount++;
        }
      } else if (target.kind === 'phone') {
        if (!workingPhones) {
          workingPhones = [...(contact.phones || [])];
        }
        if (target.index >= 0 && target.index < workingPhones.length) {
          const cleaned = sanitize(nextValue);
          if (cleaned !== workingPhones[target.index]) {
            workingPhones[target.index] = cleaned;
            phonesChanged = true;
            changedFieldsCount++;
          }
        }
      } else if (target.kind === 'social') {
        if (!workingSocial) {
          workingSocial = { ...(contact.social || {}) };
        }
        const cleaned = sanitize(nextValue);
        const prevVal = workingSocial[target.key] || '';
        if (cleaned !== prevVal) {
          if (cleaned) {
            workingSocial[target.key] = cleaned;
          } else {
            delete workingSocial[target.key];
          }
          socialChanged = true;
          changedFieldsCount++;
        }
      } else if (target.kind === 'custom') {
        if (!workingCustomFields) {
          workingCustomFields = (contact.customFields || []).map((f) => ({ ...f }));
        }
        if (target.index >= 0 && target.index < workingCustomFields.length) {
          const cleaned = sanitize(nextValue);
          if (cleaned !== (workingCustomFields[target.index].value || '')) {
            workingCustomFields[target.index] = {
              ...workingCustomFields[target.index],
              value: cleaned,
            };
            customChanged = true;
            changedFieldsCount++;
          }
        }
      }
    }

    if (phonesChanged && workingPhones) {
      const nextPhones = workingPhones.filter((p) => p.length > 0);
      patch.phones = nextPhones;
      patch.normalizedPhones = nextPhones
        .map((p) => normalizePhoneNumber(p))
        .filter((p) => p.length > 0);
      const prevPhones = [...(contact.phones || [])];
      revertPatch.phones = prevPhones;
      revertPatch.normalizedPhones = [...(contact.normalizedPhones || [])];
    }

    if (socialChanged && workingSocial) {
      patch.social = workingSocial;
      revertPatch.social = { ...(contact.social || {}) };
    }

    if (customChanged && workingCustomFields) {
      patch.customFields = workingCustomFields;
      revertPatch.customFields = (contact.customFields || []).map((f) => ({ ...f }));
    }

    if (changedFieldsCount > 0) {
      results.push({ contact, patch, revertPatch, changedFieldsCount });
    }
  }

  return results;
}

// --- Quick Read-Only Scanners: Arabic Diacritics/Tatweel & Extra Spaces ---

type DiacriticMarkKey =
  | 'fatha'
  | 'damma'
  | 'kasra'
  | 'shadda'
  | 'sukun'
  | 'fathatan'
  | 'dammatan'
  | 'kasratan'
  | 'tatweel';

interface DiacriticMarkDefinition {
  key: DiacriticMarkKey;
  char: string;
  label: string;
}

const DIACRITIC_MARK_DEFINITIONS: DiacriticMarkDefinition[] = [
  { key: 'fatha', char: '\u064E', label: 'الفتحة' },
  { key: 'damma', char: '\u064F', label: 'الضمة' },
  { key: 'kasra', char: '\u0650', label: 'الكسرة' },
  { key: 'shadda', char: '\u0651', label: 'الشدة' },
  { key: 'sukun', char: '\u0652', label: 'السكون' },
  { key: 'fathatan', char: '\u064B', label: 'تنوين الفتح' },
  { key: 'dammatan', char: '\u064C', label: 'تنوين الضم' },
  { key: 'kasratan', char: '\u064D', label: 'تنوين الكسر' },
  { key: 'tatweel', char: '\u0640', label: 'التطويل (ـ)' },
];

const CHAR_TO_MARK_KEY = new Map<string, DiacriticMarkKey>(
  DIACRITIC_MARK_DEFINITIONS.map((d) => [d.char, d.key])
);

type QuickScanFieldCategory = 'الاسم' | 'الأرقام' | 'العنوان' | 'الملاحظات' | 'حقول أخرى';

interface DiacriticFieldHit {
  fieldLabel: string;
  category: QuickScanFieldCategory;
  count: number;
  byMark: Partial<Record<DiacriticMarkKey, number>>;
}

interface DiacriticContactHit {
  contact: Contact;
  totalCount: number;
  fields: DiacriticFieldHit[];
}

interface DiacriticsScanResult {
  totalCount: number;
  contactsCount: number;
  byMarkTotals: Record<DiacriticMarkKey, number>;
  items: DiacriticContactHit[];
}

interface SpacePositionDetail {
  position: 'start' | 'middle' | 'end';
  length: number;
}

interface SpaceFieldHit {
  fieldLabel: string;
  category: QuickScanFieldCategory;
  count: number;
  positions: SpacePositionDetail[];
}

interface SpaceContactHit {
  contact: Contact;
  totalCount: number;
  fields: SpaceFieldHit[];
}

interface SpacesScanResult {
  totalCount: number;
  contactsCount: number;
  items: SpaceContactHit[];
}

interface DiacriticsAndSpacesScanResult {
  diacritics: DiacriticsScanResult | null;
  spaces: SpacesScanResult | null;
}

function emptyMarkTotals(): Record<DiacriticMarkKey, number> {
  return {
    fatha: 0,
    damma: 0,
    kasra: 0,
    shadda: 0,
    sukun: 0,
    fathatan: 0,
    dammatan: 0,
    kasratan: 0,
    tatweel: 0,
  };
}

function getContactTextFieldsForQuickScan(
  contact: Contact
): Array<{ fieldLabel: string; category: QuickScanFieldCategory; value: string }> {
  const fields: Array<{ fieldLabel: string; category: QuickScanFieldCategory; value: string }> = [];

  if (typeof contact.name === 'string' && contact.name.length > 0) {
    fields.push({ fieldLabel: 'الاسم', category: 'الاسم', value: contact.name });
  }

  if (Array.isArray(contact.phones)) {
    contact.phones.forEach((phone, idx) => {
      if (typeof phone === 'string' && phone.length > 0) {
        fields.push({
          fieldLabel: contact.phones.length > 1 ? `رقم الهاتف ${idx + 1}` : 'الأرقام',
          category: 'الأرقام',
          value: phone,
        });
      }
    });
  }

  const addressKeys: Array<Exclude<CoreContactFieldKey, 'name' | 'batchNumber'>> = [
    'governorate',
    'district',
    'subDistrict',
    'village',
    'street',
    'block',
  ];
  for (const key of addressKeys) {
    const val = contact[key];
    if (typeof val === 'string' && val.length > 0) {
      fields.push({
        fieldLabel: `العنوان (${CORE_FIELD_LABELS[key]})`,
        category: 'العنوان',
        value: val,
      });
    }
  }

  if (typeof contact.batchNumber === 'string' && contact.batchNumber.length > 0) {
    fields.push({
      fieldLabel: CORE_FIELD_LABELS.batchNumber,
      category: 'حقول أخرى',
      value: contact.batchNumber,
    });
  }

  if (contact.social) {
    (Object.keys(SOCIAL_FIELD_LABELS) as SocialFieldKey[]).forEach((key) => {
      const val = contact.social?.[key];
      if (typeof val === 'string' && val.length > 0) {
        fields.push({
          fieldLabel: SOCIAL_FIELD_LABELS[key],
          category: key === 'whatsapp' ? 'الأرقام' : 'حقول أخرى',
          value: val,
        });
      }
    });
  }

  if (Array.isArray(contact.customFields)) {
    contact.customFields.forEach((cf) => {
      const label = (cf?.label || '').trim();
      const val = cf?.value;
      if (typeof val === 'string' && val.length > 0) {
        const isNote = /ملاحظ|note/i.test(label);
        fields.push({
          fieldLabel: label ? `الملاحظات (${label})` : 'الملاحظات',
          category: isNote ? 'الملاحظات' : 'حقول أخرى',
          value: val,
        });
      }
    });
  }

  return fields;
}

function analyzeExtraSpaces(value: string): SpacePositionDetail[] {
  const positions: SpacePositionDetail[] = [];
  const re = /\s+/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(value)) !== null) {
    const start = match.index;
    const len = match[0].length;
    const end = start + len;
    if (start === 0) {
      positions.push({ position: 'start', length: len });
    } else if (end === value.length) {
      positions.push({ position: 'end', length: len });
    } else if (len >= 2) {
      positions.push({ position: 'middle', length: len });
    }
  }
  return positions;
}

function scanContactsDiacriticsAndSpacesSync(
  contacts: Contact[],
  options: { checkDiacritics: boolean; checkSpaces: boolean }
): DiacriticsAndSpacesScanResult {
  const diacritics: DiacriticsScanResult | null = options.checkDiacritics
    ? { totalCount: 0, contactsCount: 0, byMarkTotals: emptyMarkTotals(), items: [] }
    : null;
  const spaces: SpacesScanResult | null = options.checkSpaces
    ? { totalCount: 0, contactsCount: 0, items: [] }
    : null;

  for (const contact of contacts) {
    if (!contact || contact.deleted === true) continue;
    const textFields = getContactTextFieldsForQuickScan(contact);
    if (textFields.length === 0) continue;

    let contactDiacriticTotal = 0;
    const diacriticFields: DiacriticFieldHit[] = [];

    let contactSpaceTotal = 0;
    const spaceFields: SpaceFieldHit[] = [];

    for (const f of textFields) {
      if (diacritics) {
        let fieldCount = 0;
        const byMark: Partial<Record<DiacriticMarkKey, number>> = {};
        for (let i = 0; i < f.value.length; i++) {
          const markKey = CHAR_TO_MARK_KEY.get(f.value[i]);
          if (!markKey) continue;
          fieldCount++;
          byMark[markKey] = (byMark[markKey] || 0) + 1;
          diacritics.byMarkTotals[markKey]++;
        }
        if (fieldCount > 0) {
          contactDiacriticTotal += fieldCount;
          diacriticFields.push({
            fieldLabel: f.fieldLabel,
            category: f.category,
            count: fieldCount,
            byMark,
          });
        }
      }

      if (spaces) {
        const positions = analyzeExtraSpaces(f.value);
        if (positions.length > 0) {
          contactSpaceTotal += positions.length;
          spaceFields.push({
            fieldLabel: f.fieldLabel,
            category: f.category,
            count: positions.length,
            positions,
          });
        }
      }
    }

    if (diacritics && contactDiacriticTotal > 0) {
      diacritics.totalCount += contactDiacriticTotal;
      diacritics.contactsCount++;
      diacritics.items.push({
        contact,
        totalCount: contactDiacriticTotal,
        fields: diacriticFields,
      });
    }

    if (spaces && contactSpaceTotal > 0) {
      spaces.totalCount += contactSpaceTotal;
      spaces.contactsCount++;
      spaces.items.push({
        contact,
        totalCount: contactSpaceTotal,
        fields: spaceFields,
      });
    }
  }

  return { diacritics, spaces };
}

/**
 * Chunked async scanner for Arabic diacritics/tatweel and extra spaces inside
 * contacts only. Strictly read-only and yields between chunks to keep UI responsive.
 */
export async function scanContactsDiacriticsAndSpacesAsync(
  contacts: Contact[],
  options: {
    checkDiacritics: boolean;
    checkSpaces: boolean;
    chunkSize?: number;
    isCancelled?: () => boolean;
  }
): Promise<DiacriticsAndSpacesScanResult | null> {
  if (!options.checkDiacritics && !options.checkSpaces) {
    return { diacritics: null, spaces: null };
  }

  const chunkSize = Math.max(100, options.chunkSize ?? 300);
  const isCancelled = options.isCancelled ?? (() => false);

  const diacritics: DiacriticsScanResult | null = options.checkDiacritics
    ? { totalCount: 0, contactsCount: 0, byMarkTotals: emptyMarkTotals(), items: [] }
    : null;
  const spaces: SpacesScanResult | null = options.checkSpaces
    ? { totalCount: 0, contactsCount: 0, items: [] }
    : null;

  for (let i = 0; i < contacts.length; i += chunkSize) {
    if (isCancelled()) return null;
    const slice = contacts.slice(i, i + chunkSize);
    const partial = scanContactsDiacriticsAndSpacesSync(slice, {
      checkDiacritics: options.checkDiacritics,
      checkSpaces: options.checkSpaces,
    });

    if (diacritics && partial.diacritics) {
      diacritics.totalCount += partial.diacritics.totalCount;
      diacritics.contactsCount += partial.diacritics.contactsCount;
      for (const def of DIACRITIC_MARK_DEFINITIONS) {
        diacritics.byMarkTotals[def.key] += partial.diacritics.byMarkTotals[def.key];
      }
      diacritics.items.push(...partial.diacritics.items);
    }

    if (spaces && partial.spaces) {
      spaces.totalCount += partial.spaces.totalCount;
      spaces.contactsCount += partial.spaces.contactsCount;
      spaces.items.push(...partial.spaces.items);
    }

    if (i + chunkSize < contacts.length) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  return { diacritics, spaces };
}

