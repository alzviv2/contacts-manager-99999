import type { Contact } from '../types/contact';

type FieldDiffKind = 'value' | 'format_only';

export interface FieldDiffEntry {
  key: string;
  label: string;
  localValue: string;
  cloudValue: string;
  diffKind: FieldDiffKind;
  isPhoneField: boolean;
}

interface ComparedModifiedContact {
  id: string;
  name: string;
  localHash: string;
  cloudHash: string;
  local: Contact;
  cloud: Contact;
  diffs: FieldDiffEntry[];
  category: 'modified' | 'format_only';
}

interface ComparedContactEntry {
  id: string;
  name: string;
  contact: Contact;
  hash: string;
}

interface DatabaseComparisonSummary {
  localTotal: number;
  cloudTotal: number;
  localOnlyCount: number;
  cloudOnlyCount: number;
  modifiedCount: number;
  formatOnlyCount: number;
  identicalCount: number;
  isFullyIdentical: boolean;
  durationMs: number;
}

export interface DatabaseComparisonResult {
  sourceLabel: string;
  summary: DatabaseComparisonSummary;
  localOnly: ComparedContactEntry[];
  cloudOnly: ComparedContactEntry[];
  modified: ComparedModifiedContact[];
  formatOnly: ComparedModifiedContact[];
  identical: ComparedContactEntry[];
  comparedAt: number;
}

export interface ComparisonProgressInfo {
  phase: 'reading_local' | 'fetching' | 'hashing_local' | 'hashing_cloud' | 'comparing' | 'done';
  label: string;
  percent: number;
  processed: number;
  total: number;
}

interface CompareDatabasesOptions {
  sourceLabel?: string;
  chunkSize?: number;
  isCancelled?: () => boolean;
  onProgress?: (info: ComparisonProgressInfo) => void;
}

// Only pure technical/internal metadata keys are excluded from comparison & hashing.
// All data fields (including phones, normalizedPhones, version, updatedAt, etc.) are included.
const PURE_TECHNICAL_KEYS = new Set([
  'id',
  '__typename',
  '_localOnly',
  '_raw',
  '_cacheTime',
  '_dirty',
]);

const FIELD_LABELS: Record<string, string> = {
  name: 'الاسم',
  phone: 'رقم الهاتف',
  mobile: 'رقم الجوال',
  tel: 'رقم الهاتف',
  phoneNumber: 'رقم الهاتف',
  number: 'الرقم',
  primaryPhone: 'الرقم الأساسي',
  secondaryPhone: 'الرقم الثانوي',
  homePhone: 'هاتف المنزل',
  workPhone: 'هاتف العمل',
  whatsapp: 'واتساب',
  phones: 'أرقام الهاتف',
  normalizedPhones: 'الأرقام الموحّدة',
  phoneNumbers: 'أرقام الهاتف',
  numbers: 'الأرقام',
  extraPhones: 'أرقام إضافية',
  batchNumber: 'رقم الدفعة / التصنيف',
  country: 'الدولة',
  governorate: 'المحافظة',
  district: 'المديرية',
  subDistrict: 'العزلة',
  village: 'القرية',
  street: 'الشارع',
  block: 'المربع / البلوك',
  social: 'روابط التواصل والبريد',
  customFields: 'الحقول الإضافية / الملاحظات',
  notes: 'ملاحظات',
  category: 'التصنيف',
  version: 'رقم الإصدار',
  createdBy: 'أُنشئ بواسطة',
  updatedBy: 'عُدّل بواسطة',
  createdAt: 'تاريخ الإنشاء',
  updatedAt: 'تاريخ آخر تعديل',
  deleted: 'حالة الحذف',
  deletedAt: 'تاريخ الحذف',
  deletedBy: 'حُذف بواسطة',
  deleteReason: 'سبب الحذف',
};

const TIMESTAMP_KEYS = new Set(['createdAt', 'updatedAt', 'deletedAt']);

const SOCIAL_LABELS: Record<string, string> = {
  email: 'البريد',
  whatsapp: 'واتساب',
  facebook: 'فيسبوك',
  instagram: 'إنستغرام',
  phone: 'هاتف',
  telegram: 'تيليجرام',
};

const PHONE_KEY_REGEX =
  /(phone|mobile|tel|whatsapp|cell|fax|number|numbers|هاتف|رقم|أرقام|ارقام|جوال|موبايل|تلفون|واتس)/i;

const ARABIC_DIGIT_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
  '۰': '0',
  '۱': '1',
  '۲': '2',
  '۳': '3',
  '۴': '4',
  '۵': '5',
  '۶': '6',
  '۷': '7',
  '۸': '8',
  '۹': '9',
};

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function cleanGeneralText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isTimestampKey(key: string): boolean {
  const leaf = key.split('.').pop() || key;
  return TIMESTAMP_KEYS.has(leaf) || /At$/.test(leaf);
}

function isPhoneFieldKey(key: string): boolean {
  const leaf = key.split('.').pop() || key;
  return PHONE_KEY_REGEX.test(leaf) || PHONE_KEY_REGEX.test(key);
}

function toAsciiDigits(input: string): string {
  return input.replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGIT_MAP[ch] || ch);
}

function looksLikePhoneString(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (!/^[\d٠-٩۰-۹+\-()\s./]+$/.test(trimmed)) return false;
  const digits = toAsciiDigits(trimmed).replace(/\D/g, '');
  return digits.length >= 6 && digits.length <= 16;
}

/**
 * Extracts effective digit sequence ONLY to classify whether two already-different
 * raw phone strings are a real digit change (`value`) vs formatting-only (`format_only`).
 * NEVER used to hide differences during hashing or equality checks.
 */
function extractEffectivePhoneDigits(raw: string): string {
  const ascii = toAsciiDigits(raw);
  let digits = ascii.replace(/\D/g, '');
  if (!digits) return '';
  // Normalize Yemen international prefix (00967 / 967) only when full length matches
  if (digits.startsWith('00967') && digits.length >= 12) {
    digits = digits.slice(5);
  } else if (digits.startsWith('967') && digits.length >= 10) {
    digits = digits.slice(3);
  } else if (digits.startsWith('00') && digits.length > 10) {
    // Strip international exit code 00 so +966... and 00966... match on digits,
    // while keeping country code (966 vs 967) so country code changes remain real diffs.
    digits = digits.slice(2);
  }
  // Strip single domestic trunk '0' before 9-digit mobile starting with 7 (e.g. 077... vs 77...)
  if (digits.length === 10 && digits.startsWith('07')) {
    digits = digits.slice(1);
  }
  return digits;
}

function comparePhoneScalars(localRaw: string, cloudRaw: string): FieldDiffKind | null {
  if (localRaw === cloudRaw) return null;
  if (!localRaw || !cloudRaw) return 'value';
  const localDigits = extractEffectivePhoneDigits(localRaw);
  const cloudDigits = extractEffectivePhoneDigits(cloudRaw);
  if (localDigits && cloudDigits && localDigits === cloudDigits) {
    return 'format_only';
  }
  return 'value';
}

function extractPhoneScalarFromItem(item: unknown): string | null {
  if (item === null || item === undefined) return null;
  if (typeof item === 'string') return item;
  if (typeof item === 'number') return String(item);
  if (typeof item === 'object') {
    const obj = item as Record<string, unknown>;
    for (const k of ['number', 'phone', 'value', 'raw', 'tel', 'mobile']) {
      if (typeof obj[k] === 'string' || typeof obj[k] === 'number') {
        return String(obj[k]);
      }
    }
  }
  return null;
}

/**
 * Determines if two already-different canonical values represent ONLY a formatting
 * difference on phone numbers (`format_only`) or a real data difference (`value`).
 */
function classifyDiffKind(
  key: string,
  localVal: unknown,
  cloudVal: unknown
): { diffKind: FieldDiffKind; isPhoneField: boolean } {
  const keyIsPhone = isPhoneFieldKey(key);

  // Scalar strings / numbers
  const localIsScalar = typeof localVal === 'string' || typeof localVal === 'number';
  const cloudIsScalar = typeof cloudVal === 'string' || typeof cloudVal === 'number';
  if (localIsScalar && cloudIsScalar) {
    const ls = String(localVal);
    const cs = String(cloudVal);
    const isPhone = keyIsPhone || (looksLikePhoneString(ls) && looksLikePhoneString(cs));
    if (isPhone) {
      const kind = comparePhoneScalars(ls, cs) ?? 'value';
      return { diffKind: kind, isPhoneField: true };
    }
    return { diffKind: 'value', isPhoneField: false };
  }

  // Arrays of phone numbers / objects containing phone numbers
  if (Array.isArray(localVal) && Array.isArray(cloudVal)) {
    if (localVal.length === cloudVal.length && localVal.length > 0) {
      const localScalars = localVal.map(extractPhoneScalarFromItem);
      const cloudScalars = cloudVal.map(extractPhoneScalarFromItem);
      const allExtractable =
        localScalars.every((s): s is string => s !== null) &&
        cloudScalars.every((s): s is string => s !== null);

      if (allExtractable) {
        const looksPhoneList =
          keyIsPhone ||
          localScalars.every((s, idx) => looksLikePhoneString(s) && looksLikePhoneString(cloudScalars[idx]));
        if (looksPhoneList) {
          let sawFormatOnly = false;
          let sawValueDiff = false;
          for (let i = 0; i < localScalars.length; i++) {
            const cmp = comparePhoneScalars(localScalars[i], cloudScalars[i]);
            if (cmp === 'value') sawValueDiff = true;
            else if (cmp === 'format_only') sawFormatOnly = true;
          }
          if (!sawValueDiff && sawFormatOnly) {
            return { diffKind: 'format_only', isPhoneField: true };
          }
          return { diffKind: 'value', isPhoneField: true };
        }
      }
    }
    return { diffKind: 'value', isPhoneField: keyIsPhone };
  }

  return { diffKind: 'value', isPhoneField: keyIsPhone };
}

/**
 * Normalizes equivalent timestamp representations (epoch ms, numeric ms string,
 * ISO date string, Date, Firestore Timestamp-like) into canonical epoch milliseconds.
 */
function normalizeTimestampValue(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    if (value === 0) return 0;
    return value > 0 && value < 1e11 ? Math.round(value * 1000) : Math.round(value);
  }

  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? Math.round(ms) : null;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      if (Number.isFinite(num)) {
        if (num === 0) return 0;
        return num > 0 && num < 1e11 ? Math.round(num * 1000) : Math.round(num);
      }
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed)) {
      return Math.round(parsed);
    }
    return null;
  }

  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.toMillis === 'function') {
      try {
        const ms = Number((obj.toMillis as () => number)());
        if (Number.isFinite(ms)) return Math.round(ms);
      } catch {
        // ignore fallback
      }
    }
    if (typeof obj.toDate === 'function') {
      try {
        const d = (obj.toDate as () => Date)();
        if (d instanceof Date && Number.isFinite(d.getTime())) {
          return Math.round(d.getTime());
        }
      } catch {
        // ignore fallback
      }
    }
    const sec =
      typeof obj.seconds === 'number'
        ? obj.seconds
        : typeof obj._seconds === 'number'
        ? obj._seconds
        : null;
    if (sec !== null && Number.isFinite(sec)) {
      const nano =
        typeof obj.nanoseconds === 'number'
          ? obj.nanoseconds
          : typeof obj._nanoseconds === 'number'
          ? obj._nanoseconds
          : 0;
      return Math.round(sec * 1000 + nano / 1e6);
    }
  }

  return null;
}

/**
 * Recursively canonicalizes values WITHOUT stripping phone formatting or hiding any
 * real difference. Phone strings keep their exact raw characters (spaces, symbols,
 * country prefix, Arabic/Latin digits).
 */
function canonicalizeValue(value: unknown, keyPath = '', forcePreserveRaw = false): unknown {
  if (keyPath && isTimestampKey(keyPath)) {
    const normalizedTs = normalizeTimestampValue(value);
    if (normalizedTs !== null) return normalizedTs === 0 ? null : normalizedTs;
  }

  if (value === undefined || value === null) return null;

  const preserveRaw = forcePreserveRaw || isPhoneFieldKey(keyPath);

  if (typeof value === 'string') {
    if (preserveRaw) {
      return value === '' ? null : value;
    }
    const cleaned = cleanGeneralText(value);
    return cleaned === '' ? null : cleaned;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    return Object.is(value, -0) ? 0 : value;
  }

  if (typeof value === 'boolean') {
    const leaf = keyPath.split('.').pop() || keyPath;
    return leaf === 'deleted' && value === false ? null : value;
  }

  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? Math.round(value.getTime()) : null;
  }

  if (Array.isArray(value)) {
    const leaf = keyPath.split('.').pop() || keyPath;
    if (leaf === 'customFields') {
      const mapped = value
        .map((item) => {
          if (!item || typeof item !== 'object') return canonicalizeValue(item, keyPath, preserveRaw);
          const entry = item as Record<string, unknown>;
          const label = typeof entry.label === 'string' ? cleanGeneralText(entry.label) : '';
          const rawFieldVal = entry.value ?? '';
          const isPhoneCustom = PHONE_KEY_REGEX.test(label);
          const valStr =
            typeof rawFieldVal === 'string'
              ? isPhoneCustom
                ? rawFieldVal
                : cleanGeneralText(rawFieldVal)
              : String(rawFieldVal);
          if (!label && !valStr.trim()) return null;
          return { label, value: valStr };
        })
        .filter((item) => item !== null && item !== undefined);
      return mapped.length === 0 ? null : mapped;
    }

    const mapped = value
      .map((item) => canonicalizeValue(item, keyPath, preserveRaw))
      .filter((item) => item !== null && item !== undefined);
    return mapped.length === 0 ? null : mapped;
  }

  if (typeof value === 'object') {
    const asObj = value as Record<string, unknown>;
    if (
      typeof asObj.toMillis === 'function' ||
      (typeof asObj.seconds === 'number' &&
        (Object.keys(asObj).length <= 2 || 'nanoseconds' in asObj)) ||
      (typeof asObj._seconds === 'number' &&
        (Object.keys(asObj).length <= 2 || '_nanoseconds' in asObj))
    ) {
      const ts = normalizeTimestampValue(value);
      if (ts !== null) return ts === 0 ? null : ts;
    }

    if (isPlainObject(value) || typeof value === 'object') {
      const sortedKeys = Object.keys(asObj).sort();
      const result: Record<string, unknown> = {};
      let hasMeaningfulKey = false;
      for (const k of sortedKeys) {
        if (typeof asObj[k] === 'function') continue;
        const childPath = keyPath ? `${keyPath}.${k}` : k;
        const normalized = canonicalizeValue(asObj[k], childPath, preserveRaw);
        if (normalized !== null && normalized !== undefined) {
          result[k] = normalized;
          hasMeaningfulKey = true;
        }
      }
      return hasMeaningfulKey ? result : null;
    }
  }

  return String(value);
}

/**
 * Produces a stable canonical representation of ALL fields of a contact,
 * excluding ONLY pure technical keys. Phone formatting is strictly preserved.
 */
function canonicalizeContactFields(contact: Contact): Record<string, unknown> {
  const raw = contact as unknown as Record<string, unknown>;
  const sortedKeys = Object.keys(raw).sort();
  const canonical: Record<string, unknown> = {};

  for (const key of sortedKeys) {
    if (PURE_TECHNICAL_KEYS.has(key)) continue;
    const rawVal = raw[key];
    if (typeof rawVal === 'function') continue;
    const normalized = canonicalizeValue(rawVal, key, isPhoneFieldKey(key));
    if (normalized !== null && normalized !== undefined) {
      canonical[key] = normalized;
    }
  }

  return canonical;
}

/**
 * Fast deterministic 64-bit hash (dual 32-bit FNV-1a + length) over ALL
 * canonical contact fields including exact raw phone strings.
 */
function computeCanonicalHash(serialized: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < serialized.length; i++) {
    const ch = serialized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  const lenPart = serialized.length.toString(16).padStart(4, '0');
  return `${part1}${part2}-${lenPart}`;
}

export function computeContactFingerprint(contact: Contact): {
  hash: string;
  canonical: Record<string, unknown>;
  serialized: string;
} {
  const canonical = canonicalizeContactFields(contact);
  const serialized = JSON.stringify(canonical);
  const hash = computeCanonicalHash(serialized);
  return { hash, canonical, serialized };
}

function getFieldLabel(key: string): string {
  if (FIELD_LABELS[key]) return FIELD_LABELS[key];
  if (key.startsWith('social.')) {
    const sub = key.slice('social.'.length);
    return `التواصل - ${SOCIAL_LABELS[sub] || sub}`;
  }
  if (key.startsWith('customFields:')) {
    const label = key.slice('customFields:'.length);
    return `حقل إضافي: ${label}`;
  }
  if (key.includes('.')) {
    const [root, ...rest] = key.split('.');
    return `${FIELD_LABELS[root] || root} (${rest.join('.')})`;
  }
  return key;
}

function formatTimestampForDisplay(ms: number): string {
  try {
    return new Date(ms).toLocaleString('ar-YE-u-nu-latn', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return String(ms);
  }
}

function formatFieldValueForDisplay(value: unknown, key?: string): string {
  if (value === null || value === undefined) return '— (فارغ)';

  if (key && isTimestampKey(key) && typeof value === 'number') {
    return formatTimestampForDisplay(value);
  }

  if (typeof value === 'boolean') {
    return value ? 'نعم' : 'لا';
  }

  if (typeof value === 'string' || typeof value === 'number') {
    return String(value);
  }

  if (Array.isArray(value)) {
    if (value.length === 0) return '— (فارغ)';
    return value
      .map((item) => {
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          if ('label' in obj && 'value' in obj) {
            return `${String(obj.label)}: ${String(obj.value ?? '')}`;
          }
          return JSON.stringify(item);
        }
        return String(item);
      })
      .join(' ، ');
  }

  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length === 0) return '— (فارغ)';
    return keys
      .map((k) => `${SOCIAL_LABELS[k] || k}: ${typeof obj[k] === 'object' ? JSON.stringify(obj[k]) : String(obj[k])}`)
      .join(' | ');
  }

  return String(value);
}

/**
 * Compares nested plain objects and customFields granularly so every changed
 * subfield (including social.whatsapp, extra nested phone maps, and individual
 * customFields entries) shows up with its exact local vs cloud values.
 */
function collectFieldDiffsRecursive(
  keyPath: string,
  localVal: unknown,
  cloudVal: unknown,
  out: FieldDiffEntry[]
): void {
  if (JSON.stringify(localVal) === JSON.stringify(cloudVal)) {
    return;
  }

  // Granular diff for customFields by entry label
  if (
    keyPath === 'customFields' &&
    (Array.isArray(localVal) || localVal === null) &&
    (Array.isArray(cloudVal) || cloudVal === null)
  ) {
    const localArr = (Array.isArray(localVal) ? localVal : []) as Array<{
      label?: string;
      value?: unknown;
    }>;
    const cloudArr = (Array.isArray(cloudVal) ? cloudVal : []) as Array<{
      label?: string;
      value?: unknown;
    }>;
    const localByLabel = new Map<string, unknown[]>();
    const cloudByLabel = new Map<string, unknown[]>();

    for (const item of localArr) {
      const lbl = String(item?.label || '').trim() || '(بدون عنوان)';
      const list = localByLabel.get(lbl) || [];
      list.push(item?.value ?? '');
      localByLabel.set(lbl, list);
    }
    for (const item of cloudArr) {
      const lbl = String(item?.label || '').trim() || '(بدون عنوان)';
      const list = cloudByLabel.get(lbl) || [];
      list.push(item?.value ?? '');
      cloudByLabel.set(lbl, list);
    }

    const allLabels = Array.from(new Set([...localByLabel.keys(), ...cloudByLabel.keys()]));
    for (const lbl of allLabels) {
      const lvList = localByLabel.get(lbl);
      const cvList = cloudByLabel.get(lbl);
      const lv = lvList ? (lvList.length === 1 ? lvList[0] : lvList) : null;
      const cv = cvList ? (cvList.length === 1 ? cvList[0] : cvList) : null;
      if (JSON.stringify(lv) === JSON.stringify(cv)) continue;
      const fieldKey = `customFields:${lbl}`;
      const { diffKind, isPhoneField } = classifyDiffKind(fieldKey, lv, cv);
      out.push({
        key: fieldKey,
        label: getFieldLabel(fieldKey),
        localValue: formatFieldValueForDisplay(lv, fieldKey),
        cloudValue: formatFieldValueForDisplay(cv, fieldKey),
        diffKind,
        isPhoneField,
      });
    }
    return;
  }

  // Recurse into plain nested objects (e.g., social, metadata, nested phone structs)
  if (
    (isPlainObject(localVal) || localVal === null) &&
    (isPlainObject(cloudVal) || cloudVal === null) &&
    (isPlainObject(localVal) || isPlainObject(cloudVal))
  ) {
    const lObj = isPlainObject(localVal) ? localVal : {};
    const cObj = isPlainObject(cloudVal) ? cloudVal : {};
    const subKeys = Array.from(new Set([...Object.keys(lObj), ...Object.keys(cObj)])).sort();
    for (const sub of subKeys) {
      const childPath = `${keyPath}.${sub}`;
      collectFieldDiffsRecursive(
        childPath,
        sub in lObj ? lObj[sub] : null,
        sub in cObj ? cObj[sub] : null,
        out
      );
    }
    return;
  }

  const { diffKind, isPhoneField } = classifyDiffKind(keyPath, localVal, cloudVal);
  out.push({
    key: keyPath,
    label: getFieldLabel(keyPath),
    localValue: formatFieldValueForDisplay(localVal, keyPath),
    cloudValue: formatFieldValueForDisplay(cloudVal, keyPath),
    diffKind,
    isPhoneField,
  });
}

function buildFieldDiffs(
  localCanonical: Record<string, unknown>,
  cloudCanonical: Record<string, unknown>
): FieldDiffEntry[] {
  const allKeys = new Set<string>([
    ...Object.keys(localCanonical),
    ...Object.keys(cloudCanonical),
  ]);

  const preferredOrder = [
    'phones',
    'phone',
    'mobile',
    'tel',
    'phoneNumber',
    'number',
    'normalizedPhones',
    'name',
    'batchNumber',
    'country',
    'governorate',
    'district',
    'subDistrict',
    'village',
    'street',
    'block',
    'social',
    'customFields',
    'notes',
    'category',
    'version',
    'updatedAt',
    'updatedBy',
    'createdAt',
    'createdBy',
    'deleted',
    'deletedAt',
  ];

  const orderedKeys = Array.from(allKeys).sort((a, b) => {
    const ia = preferredOrder.indexOf(a);
    const ib = preferredOrder.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  });

  const diffs: FieldDiffEntry[] = [];
  for (const key of orderedKeys) {
    const lv = key in localCanonical ? localCanonical[key] : null;
    const cv = key in cloudCanonical ? cloudCanonical[key] : null;
    collectFieldDiffsRecursive(key, lv, cv, diffs);
  }

  return diffs;
}

/**
 * Compares local contacts (or backup contacts) against cloud contacts card-by-card
 * by unique `id`, using fast deterministic hashing over ALL data fields (including
 * exact raw phone formatting) and chunked async yielding.
 * Strictly read-only — never mutates input arrays or any database state.
 */
export async function compareDatabasesAsync(
  localContacts: Contact[],
  cloudContacts: Contact[],
  options: CompareDatabasesOptions = {}
): Promise<DatabaseComparisonResult | null> {
  const startTime = Date.now();
  const chunkSize = Math.max(50, options.chunkSize ?? 250);
  const sourceLabel = options.sourceLabel || 'القاعدة المحلية';
  const isCancelled = options.isCancelled ?? (() => false);
  const report = options.onProgress;

  const totalUnits = Math.max(1, localContacts.length + cloudContacts.length + localContacts.length);
  let completedUnits = 0;

  // Phase 1: Hash local contacts
  const localIndex = new Map<
    string,
    { contact: Contact; hash: string; canonical: Record<string, unknown>; serialized: string }
  >();
  for (let i = 0; i < localContacts.length; i += chunkSize) {
    if (isCancelled()) return null;
    const end = Math.min(localContacts.length, i + chunkSize);
    for (let j = i; j < end; j++) {
      const c = localContacts[j];
      if (!c || !c.id) continue;
      const fp = computeContactFingerprint(c);
      localIndex.set(c.id, { contact: c, ...fp });
    }
    completedUnits = end;
    report?.({
      phase: 'hashing_local',
      label: `حساب بصمات ${sourceLabel}...`,
      percent: Math.min(99, Math.round((completedUnits / totalUnits) * 100)),
      processed: end,
      total: localContacts.length,
    });
    if (end < localContacts.length) await yieldToEventLoop();
  }

  // Phase 2: Hash cloud contacts
  const cloudIndex = new Map<
    string,
    { contact: Contact; hash: string; canonical: Record<string, unknown>; serialized: string }
  >();
  for (let i = 0; i < cloudContacts.length; i += chunkSize) {
    if (isCancelled()) return null;
    const end = Math.min(cloudContacts.length, i + chunkSize);
    for (let j = i; j < end; j++) {
      const c = cloudContacts[j];
      if (!c || !c.id) continue;
      const fp = computeContactFingerprint(c);
      cloudIndex.set(c.id, { contact: c, ...fp });
    }
    completedUnits = localContacts.length + end;
    report?.({
      phase: 'hashing_cloud',
      label: 'حساب بصمات القاعدة السحابية...',
      percent: Math.min(99, Math.round((completedUnits / totalUnits) * 100)),
      processed: end,
      total: cloudContacts.length,
    });
    if (end < cloudContacts.length) await yieldToEventLoop();
  }

  // Phase 3: Compare by unique ID using hash short-circuit
  const localOnly: ComparedContactEntry[] = [];
  const cloudOnly: ComparedContactEntry[] = [];
  const modified: ComparedModifiedContact[] = [];
  const formatOnly: ComparedModifiedContact[] = [];
  const identical: ComparedContactEntry[] = [];

  const localEntries = Array.from(localIndex.entries());
  for (let i = 0; i < localEntries.length; i += chunkSize) {
    if (isCancelled()) return null;
    const end = Math.min(localEntries.length, i + chunkSize);
    for (let j = i; j < end; j++) {
      const [id, localEntry] = localEntries[j];
      const cloudEntry = cloudIndex.get(id);
      if (!cloudEntry) {
        localOnly.push({
          id,
          name: cleanGeneralText(localEntry.contact.name || '') || '(بدون اسم)',
          contact: localEntry.contact,
          hash: localEntry.hash,
        });
        continue;
      }

      if (localEntry.hash === cloudEntry.hash && localEntry.serialized === cloudEntry.serialized) {
        identical.push({
          id,
          name: cleanGeneralText(localEntry.contact.name || '') || '(بدون اسم)',
          contact: localEntry.contact,
          hash: localEntry.hash,
        });
        continue;
      }

      const diffs = buildFieldDiffs(localEntry.canonical, cloudEntry.canonical);
      if (diffs.length === 0) {
        identical.push({
          id,
          name: cleanGeneralText(localEntry.contact.name || '') || '(بدون اسم)',
          contact: localEntry.contact,
          hash: localEntry.hash,
        });
        continue;
      }

      const hasRealValueDiff = diffs.some((d) => d.diffKind === 'value');
      const cardName =
        cleanGeneralText(localEntry.contact.name || '') ||
        cleanGeneralText(cloudEntry.contact.name || '') ||
        '(بدون اسم)';

      if (hasRealValueDiff) {
        modified.push({
          id,
          name: cardName,
          localHash: localEntry.hash,
          cloudHash: cloudEntry.hash,
          local: localEntry.contact,
          cloud: cloudEntry.contact,
          diffs,
          category: 'modified',
        });
      } else {
        formatOnly.push({
          id,
          name: cardName,
          localHash: localEntry.hash,
          cloudHash: cloudEntry.hash,
          local: localEntry.contact,
          cloud: cloudEntry.contact,
          diffs,
          category: 'format_only',
        });
      }
    }
    completedUnits = localContacts.length + cloudContacts.length + end;
    report?.({
      phase: 'comparing',
      label: 'مقارنة البطاقات واستخراج الفروق...',
      percent: Math.min(99, Math.round((completedUnits / totalUnits) * 100)),
      processed: end,
      total: localEntries.length,
    });
    if (end < localEntries.length) await yieldToEventLoop();
  }

  for (const [id, cloudEntry] of cloudIndex.entries()) {
    if (!localIndex.has(id)) {
      cloudOnly.push({
        id,
        name: cleanGeneralText(cloudEntry.contact.name || '') || '(بدون اسم)',
        contact: cloudEntry.contact,
        hash: cloudEntry.hash,
      });
    }
  }

  const sortByName = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name, 'ar');
  localOnly.sort(sortByName);
  cloudOnly.sort(sortByName);
  modified.sort(sortByName);
  formatOnly.sort(sortByName);
  identical.sort(sortByName);

  const isFullyIdentical =
    localOnly.length === 0 &&
    cloudOnly.length === 0 &&
    modified.length === 0 &&
    formatOnly.length === 0;

  report?.({
    phase: 'done',
    label: 'اكتملت المقارنة',
    percent: 100,
    processed: totalUnits,
    total: totalUnits,
  });

  return {
    sourceLabel,
    summary: {
      localTotal: localIndex.size,
      cloudTotal: cloudIndex.size,
      localOnlyCount: localOnly.length,
      cloudOnlyCount: cloudOnly.length,
      modifiedCount: modified.length,
      formatOnlyCount: formatOnly.length,
      identicalCount: identical.length,
      isFullyIdentical,
      durationMs: Math.max(1, Date.now() - startTime),
    },
    localOnly,
    cloudOnly,
    modified,
    formatOnly,
    identical,
    comparedAt: Date.now(),
  };
}

/**
 * Extracts a Contact[] list safely from an uploaded JSON backup file.
 * Supports `{ contacts: [...] }`, `{ data: [...] }`, or a plain `[...]`.
 */
export function parseBackupContactsFromJson(rawJson: string): Contact[] {
  const parsed: unknown = JSON.parse(rawJson);
  let list: unknown[] | null = null;
  if (Array.isArray(parsed)) {
    list = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.contacts)) {
      list = obj.contacts;
    } else if (Array.isArray(obj.data)) {
      list = obj.data;
    }
  }
  if (!list) {
    throw new Error('ملف النسخة الاحتياطية لا يحتوي على قائمة جهات اتصال صالحة.');
  }
  const validContacts = list.filter(
    (item): item is Contact =>
      Boolean(item) && typeof item === 'object' && typeof (item as Contact).id === 'string'
  );
  if (validContacts.length === 0 && list.length > 0) {
    throw new Error('لم يُعثر على بطاقات بمعرّف فريد (id) داخل ملف النسخة الاحتياطية.');
  }
  return validContacts;
}

export interface BackupStateFingerprint {
  backupId: string;
  backupCreatedAt: number;
  checksum: string;
  overallHash: string;
  contactCount: number;
  contactHashes: Record<string, string>;
}

interface FingerprintDiffSummary {
  addedCount: number;
  modifiedCount: number;
  deletedCount: number;
  hasChanges: boolean;
  addedIds: string[];
  modifiedIds: string[];
  deletedIds: string[];
}

export const BACKUP_FINGERPRINT_META_KEY = 'last_backup_fingerprint_v1';

/**
 * Computes a deterministic per-card hash map and single overall dataset hash
 * over ALL fields (including exact raw phone strings), yielding between chunks
 * so large datasets never freeze the UI.
 */
export async function computeDatasetFingerprintAsync(
  contacts: Contact[],
  options: { chunkSize?: number; isCancelled?: () => boolean } = {}
): Promise<{ overallHash: string; contactHashes: Record<string, string>; contactCount: number } | null> {
  const chunkSize = Math.max(50, options.chunkSize ?? 250);
  const isCancelled = options.isCancelled ?? (() => false);
  const contactHashes: Record<string, string> = {};
  const entries: Array<[string, string]> = [];

  for (let i = 0; i < contacts.length; i += chunkSize) {
    if (isCancelled()) return null;
    const end = Math.min(contacts.length, i + chunkSize);
    for (let j = i; j < end; j++) {
      const c = contacts[j];
      if (!c || !c.id) continue;
      const fp = computeContactFingerprint(c);
      contactHashes[c.id] = fp.hash;
      entries.push([c.id, fp.hash]);
    }
    if (end < contacts.length) {
      await yieldToEventLoop();
    }
  }

  // Deduplicate by id (last wins if duplicate ids exist) and sort deterministically
  const byId = new Map<string, string>(entries);
  const sortedIds = Array.from(byId.keys()).sort();
  const combined = sortedIds.map((id) => `${id}:${byId.get(id)}`).join('\n');
  const overallHash = computeCanonicalHash(combined);

  return {
    overallHash,
    contactHashes: Object.fromEntries(sortedIds.map((id) => [id, byId.get(id)!])),
    contactCount: sortedIds.length,
  };
}

/**
 * Compares two per-card hash maps to immediately produce exact added, modified,
 * and deleted counts/IDs without needing to load full backup card bodies.
 */
export function diffFingerprintMaps(
  currentHashes: Record<string, string>,
  backupHashes: Record<string, string>
): FingerprintDiffSummary {
  const addedIds: string[] = [];
  const modifiedIds: string[] = [];
  const deletedIds: string[] = [];

  for (const id of Object.keys(currentHashes)) {
    if (!(id in backupHashes)) {
      addedIds.push(id);
    } else if (currentHashes[id] !== backupHashes[id]) {
      modifiedIds.push(id);
    }
  }
  for (const id of Object.keys(backupHashes)) {
    if (!(id in currentHashes)) {
      deletedIds.push(id);
    }
  }

  return {
    addedCount: addedIds.length,
    modifiedCount: modifiedIds.length,
    deletedCount: deletedIds.length,
    hasChanges: addedIds.length > 0 || modifiedIds.length > 0 || deletedIds.length > 0,
    addedIds,
    modifiedIds,
    deletedIds,
  };
}

function deterministicStringifyForChecksum(obj: unknown): string {
  if (obj === null || obj === undefined) return '';
  if (typeof obj !== 'object') return JSON.stringify(obj);
  if (Array.isArray(obj)) {
    return '[' + obj.map(deterministicStringifyForChecksum).join(',') + ']';
  }
  const keys = Object.keys(obj as Record<string, unknown>).sort();
  const entries: string[] = [];
  for (const k of keys) {
    const val = (obj as Record<string, unknown>)[k];
    if (val !== undefined) {
      entries.push(`${JSON.stringify(k)}:${deterministicStringifyForChecksum(val)}`);
    }
  }
  return '{' + entries.join(',') + '}';
}

/**
 * Computes the same SHA-256 checksum used by `createCloudBackup` so we can detect
 * an unchanged dataset against `BackupMetadata.checksum` with zero chunk reads.
 */
export async function computeContactsSha256Hex(contacts: Contact[]): Promise<string> {
  const serialized = deterministicStringifyForChecksum(contacts);
  const bytes = new TextEncoder().encode(serialized);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

