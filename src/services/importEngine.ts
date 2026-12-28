import type * as XLSXTypes from 'xlsx';
import {
  DEFAULT_COUNTRY,
  cleanAddressSegment,
  getDistrictsForLocation,
  inferCountryFromGovernorate,
  isNoiseAddressToken,
  isProtectedVerbatimLocation,
  normalizeArabicGeoKey,
  normalizeArabicText,
  normalizeDistrictName,
  normalizeGovernorateName,
  normalizePhoneNumber,
  getPhoneLooseKey,
  splitFullAddress,
  toAsciiDigits,
} from '../data/yemenData';
import type { Contact, ContactCustomField, ContactSocialLinks } from '../types/contact';

export type ImportMode = 'batch' | 'bulk';
type ImportGeoMode = 'raw';
export type ImportUpdateStrategy = 'merge' | 'replace';
export type ImportRowAction = 'create' | 'update' | 'unchanged' | 'review' | 'skip';

export const MAX_IMPORT_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB

export interface InvalidImportRowReason {
  rowIndex: number;
  sheetName?: string;
  name: string;
  reason: string;
}

export interface ParsedWorksheet {
  sheetName: string;
  sheetIndex: number;
  rawRows: string[][];
  detectedHeaders: string[];
  detectedRecordCount: number;
}

export interface WorksheetConfig {
  sheetName: string;
  selected: boolean;
  batchSource: 'records' | 'sheet_override';
  sheetBatchNumber: string;
}

export type ConfirmedGeoField = 'governorate' | 'district' | 'subDistrict' | 'village' | 'keep_unclassified';

export interface ParsedImportRecord {
  rowIndex: number;
  sheetName?: string;
  sourceSheets?: string[];
  externalId: string;
  name: string;
  batchNumber: string;
  country: string;
  governorate: string;
  district: string;
  subDistrict: string;
  village: string;
  street: string;
  block: string;
  rawAddress: string;
  phones: string[];
  phoneSlots?: [string, string, string];
  social?: ContactSocialLinks;
  customFields?: ContactCustomField[];
  vcfVersion?: string;
  unconfirmedLocationText?: string;
  confirmedLocationLevel?: ConfirmedGeoField;
  addressNeedsReview: boolean;
  reviewReason?: string;
}

export interface VcfDetectedMetadata {
  versions: string[];
  cardCount: number;
}

interface ImportCandidate {
  contact: Contact;
  reason: string;
}

export interface ImportPlanItem {
  rowIndex: number;
  sheetName?: string;
  sourceSheets: string[];
  record: ParsedImportRecord;
  action: ImportRowAction;
  matchedContact: Contact | null;
  candidates: ImportCandidate[];
  reason: string;
  wasInFileDuplicate: boolean;
  crossSheetDuplicate: boolean;
  mergedPreview: {
    name: string;
    batchNumber: string;
    country: string;
    governorate: string;
    district: string;
    subDistrict: string;
    village: string;
    street: string;
    block: string;
    phones: string[];
    addedPhonesCount: number;
    social?: ContactSocialLinks;
    customFields?: ContactCustomField[];
  };
}

export interface ImportPlanSummary {
  totalParsed: number;
  newCount: number;
  updateCount: number;
  unchangedCount: number;
  duplicateCount: number;
  inFileDuplicateCount: number;
  reviewCount: number;
  items: ImportPlanItem[];
}

function cleanPhoneString(raw: string): string {
  return raw.replace(/[\u200E\u200F\u202A-\u202E]/g, '').trim();
}

function splitPhoneCell(raw: string): string[] {
  if (!raw) return [];
  const cleaned = cleanPhoneString(raw);
  if (!cleaned) return [];
  return cleaned
    .split(/\s*(?:\/|\||،|,|;|\n|\r)+\s*/)
    .map((p) => cleanPhoneString(p))
    .filter((p) => p.length > 0 && /\d/.test(p));
}

function cleanBatchCell(raw: string): string {
  const trimmed = raw.replace(/[\u200E\u200F\u202A-\u202E]/g, '').trim();
  if (!trimmed) return '';
  const norm = normalizeArabicText(trimmed);
  if (
    norm === 'غير محدد' ||
    norm === 'غير معروف' ||
    norm === 'لا يوجد' ||
    norm === 'بدون' ||
    norm === 'null' ||
    norm === 'none' ||
    norm === 'n/a' ||
    trimmed === '-' ||
    trimmed === '--'
  ) {
    return '';
  }
  return trimmed;
}

function isInvalidContactName(rawName: string): boolean {
  const trimmed = rawName.replace(/[\u200E\u200F\u202A-\u202E]/g, '').trim();
  if (!trimmed || trimmed.length < 2) return true;
  if (isNoiseAddressToken(trimmed)) return true;
  const asciiDigits = toAsciiDigits(trimmed).replace(/[\s+\-()./]/g, '');
  if (/^\d+$/.test(asciiDigits)) return true;
  return false;
}

export function decodeTextBuffer(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length === 0) return '';

  // BOM checks
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }

  // Try strict UTF-8 first
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Fallback to Windows-1256 (common Arabic Excel ANSI CSV export)
    try {
      return new TextDecoder('windows-1256').decode(bytes);
    } catch {
      return new TextDecoder('utf-8').decode(bytes);
    }
  }
}

function decodeQuotedPrintableBytes(str: string, charset = 'utf-8'): string {
  const clean = str.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    if (
      clean[i] === '=' &&
      i + 2 < clean.length &&
      /[0-9A-Fa-f]{2}/.test(clean.slice(i + 1, i + 3))
    ) {
      bytes.push(parseInt(clean.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(clean.charCodeAt(i) & 0xff);
    }
  }
  const u8 = new Uint8Array(bytes);
  const lowerCharset = charset.toLowerCase();
  if (lowerCharset.includes('1256') || lowerCharset.includes('cp1256')) {
    try {
      return new TextDecoder('windows-1256').decode(u8);
    } catch {
      return new TextDecoder('utf-8').decode(u8);
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(u8);
  } catch {
    try {
      return new TextDecoder('windows-1256').decode(u8);
    } catch {
      return new TextDecoder('utf-8').decode(u8);
    }
  }
}

function decodeBase64VCardBytes(str: string, charset = 'utf-8'): string {
  const cleaned = str.replace(/\s+/g, '');
  try {
    const binary = atob(cleaned);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    if (charset.toLowerCase().includes('1256')) {
      return new TextDecoder('windows-1256').decode(bytes);
    }
    return decodeTextBuffer(bytes);
  } catch {
    return str;
  }
}

function splitUnescapedSemicolons(val: string): string[] {
  const parts: string[] = [];
  let current = '';
  for (let i = 0; i < val.length; i++) {
    const ch = val[i];
    if (ch === '\\' && i + 1 < val.length) {
      current += ch + val[i + 1];
      i++;
    } else if (ch === ';') {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

function unescapeVCardValue(val: string): string {
  return val
    .replace(/\\([\\,;nN])/g, (_, ch: string) => {
      if (ch === 'n' || ch === 'N') return ' ';
      return ch;
    })
    .trim();
}

function mergeCustomFieldLists(
  existing: ContactCustomField[] = [],
  incoming: ContactCustomField[] = []
): ContactCustomField[] {
  const result: ContactCustomField[] = [];
  const seen = new Map<string, number>();

  const pushField = (cf: ContactCustomField) => {
    const label = (cf.label || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const value = (cf.value || '').trim().slice(0, 400);
    if (!label) return;
    const key = normalizeArabicText(label);
    if (!key) return;
    if (seen.has(key)) {
      const idx = seen.get(key)!;
      if (!result[idx].value && value) {
        result[idx] = { label: result[idx].label, value };
      }
      return;
    }
    seen.set(key, result.length);
    result.push({ label, value });
  };

  for (const cf of existing) pushField(cf);
  for (const cf of incoming) pushField(cf);
  return result.slice(0, 20);
}

function parseCustomFieldsText(raw: string): ContactCustomField[] {
  if (!raw.trim()) return [];
  const parts = raw
    .split(/\s*\|\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  const parsed: ContactCustomField[] = [];
  for (const part of parts) {
    const sepIdx = part.indexOf(':');
    const eqIdx = part.indexOf('=');
    const splitAt =
      sepIdx > 0 && (eqIdx < 0 || sepIdx < eqIdx)
        ? sepIdx
        : eqIdx > 0
        ? eqIdx
        : -1;
    if (splitAt > 0) {
      const label = part.slice(0, splitAt).trim();
      const value = part.slice(splitAt + 1).trim();
      if (label) parsed.push({ label, value });
    } else {
      parsed.push({ label: part, value: '' });
    }
  }
  return mergeCustomFieldLists([], parsed);
}

function mergeSocialLinks(
  existing?: ContactSocialLinks,
  incoming?: ContactSocialLinks
): ContactSocialLinks | undefined {
  const email = (existing?.email || '').trim() || (incoming?.email || '').trim();
  const whatsapp = (existing?.whatsapp || '').trim() || (incoming?.whatsapp || '').trim();
  const facebook = (existing?.facebook || '').trim() || (incoming?.facebook || '').trim();
  const instagram = (existing?.instagram || '').trim() || (incoming?.instagram || '').trim();
  const merged: ContactSocialLinks = {};
  if (email) merged.email = email.slice(0, 160);
  if (whatsapp) merged.whatsapp = whatsapp.slice(0, 80);
  if (facebook) merged.facebook = facebook.slice(0, 240);
  if (instagram) merged.instagram = instagram.slice(0, 240);
  return Object.keys(merged).length > 0 ? merged : undefined;
}

function isUnsafeKey(key: string): boolean {
  return key === '__proto__' || key === 'constructor' || key === 'prototype';
}

function sanitizeSheetNames(names: string[]): string[] {
  return names.filter((n) => !isUnsafeKey(n));
}

function extractExcelCellText(cell: XLSXTypes.CellObject | undefined): string {
  if (!cell) return '';
  let raw = '';
  if (cell.t === 'n' && typeof cell.v === 'number') {
    const w = typeof cell.w === 'string' ? cell.w.trim() : '';
    if (w && !/[eE][+\-]?\d/.test(w)) {
      raw = w;
    } else {
      raw = Number.isInteger(cell.v) ? cell.v.toFixed(0) : String(cell.v);
    }
  } else if (typeof cell.w === 'string' && cell.w.trim().length > 0) {
    raw = cell.w;
  } else if (cell.v !== undefined && cell.v !== null) {
    raw = String(cell.v);
  }
  return raw.replace(/[\u200E\u200F\u202A-\u202E]/g, '').trim();
}

function parseCsvRows(text: string): string[][] {
  const cleanText = text.replace(/^\uFEFF/, '');
  const sampleLines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 5);
  const sampleText = sampleLines.join('\n');
  const commaCount = (sampleText.match(/,/g) || []).length;
  const semiCount = (sampleText.match(/;/g) || []).length;
  const tabCount = (sampleText.match(/\t/g) || []).length;
  const delimiter = tabCount > commaCount && tabCount > semiCount ? '\t' : semiCount > commaCount ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    const next = cleanText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(current.trim());
        current = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(current.trim());
        if (row.some((c) => c !== '')) rows.push(row);
        row = [];
        current = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(current.trim());
        if (row.some((c) => c !== '')) rows.push(row);
        row = [];
        current = '';
      } else {
        current += ch;
      }
    }
  }
  if (current.length > 0 || row.length > 0) {
    row.push(current.trim());
    if (row.some((c) => c !== '')) rows.push(row);
  }
  return rows;
}

const KNOWN_HEADER_TOKENS = [
  'الاسم',
  'الاسم الكامل',
  'الاسم الرباعي',
  'الاسم الثلاثي',
  'اسم الطالب',
  'اسم الخريج',
  'name',
  'full name',
  'رقم الدفعة',
  'الدفعة',
  'دفعة',
  'batch',
  'cohort',
  'الدولة',
  'البلد',
  'country',
  'المحافظة',
  'governorate',
  'المديرية',
  'district',
  'العزلة / الشارع',
  'العزلة / المنطقة',
  'العزلة',
  'المنطقة الفرعية',
  'المنطقة',
  'subdistrict',
  'القرية',
  'القرية / الحي',
  'الحي',
  'village',
  'الشارع',
  'street',
  'العنوان',
  'address',
  'رقم الهاتف 1',
  'رقم الهاتف 2',
  'رقم الهاتف 3',
  'هاتف',
  'جوال',
  'التلفون',
  'تليفون',
  'موبايل',
  'phone',
  'mobile',
  'tel',
];

function detectHeaderRowIndex(rows: string[][]): { index: number; score: number } {
  const maxScan = Math.min(rows.length - 1, 15);
  let bestIdx = 0;
  let bestScore = -1;

  for (let r = 0; r <= maxScan; r++) {
    const row = rows[r];
    if (!row || row.every((c) => !c.trim())) continue;
    let score = 0;
    for (const cell of row) {
      const n = normalizeArabicText(cell);
      if (!n) continue;
      if (
        KNOWN_HEADER_TOKENS.some(
          (tok) => n === normalizeArabicText(tok) || n.includes(normalizeArabicText(tok))
        )
      ) {
        score++;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = r;
    }
  }

  return { index: bestScore >= 1 ? bestIdx : 0, score: Math.max(0, bestScore) };
}

function findColumnIndex(
  headers: string[],
  candidates: string[],
  excludePredicate?: (normHeader: string, idx: number) => boolean
): number {
  const normCandidates = candidates.map((c) => normalizeArabicText(c));
  for (const nc of normCandidates) {
    const exactIdx = headers.findIndex(
      (h, idx) => h === nc && !(excludePredicate && excludePredicate(h, idx))
    );
    if (exactIdx >= 0) return exactIdx;
  }
  for (const nc of normCandidates) {
    const partialIdx = headers.findIndex(
      (h, idx) => h.includes(nc) && !(excludePredicate && excludePredicate(h, idx))
    );
    if (partialIdx >= 0) return partialIdx;
  }
  return -1;
}

function mapTabularRowsToRecords(
  rows: string[][],
  fallbackBatch: string,
  mode: ImportMode,
  sheetName?: string,
  _geoMode: ImportGeoMode = 'raw',
  invalidCollector?: InvalidImportRowReason[]
): ParsedImportRecord[] {
  if (rows.length === 0) return [];

  const headerDetect = detectHeaderRowIndex(rows);
  const hasExplicitHeader = headerDetect.score >= 1;
  if (hasExplicitHeader && headerDetect.index >= rows.length - 1) return [];
  if (!hasExplicitHeader && rows.length < 1) return [];

  const headerRowIdx = hasExplicitHeader ? headerDetect.index : -1;
  const headers = hasExplicitHeader
    ? rows[headerRowIdx].map((h) => normalizeArabicText(h))
    : [];
  const records: ParsedImportRecord[] = [];

  const idIdx = hasExplicitHeader ? findColumnIndex(headers, ['id', 'معرف السجل', 'المعرف', 'uid']) : -1;
  const batchIdx = hasExplicitHeader
    ? findColumnIndex(headers, [
        'رقم الدفعة',
        'الدفعة',
        'دفعة',
        'batch',
        'batchnumber',
        'batch number',
        'cohort',
      ])
    : -1;
  const countryIdx = hasExplicitHeader
    ? findColumnIndex(headers, ['الدولة', 'دولة', 'البلد', 'country', 'nation'])
    : -1;
  const govIdx = hasExplicitHeader
    ? findColumnIndex(headers, [
        'المحافظة',
        'محافظة',
        'governorate',
        'gov',
      ])
    : -1;
  const distIdx = hasExplicitHeader
    ? findColumnIndex(headers, [
        'المديرية',
        'مديرية',
        'المنطقة الإدارية',
        'district',
      ])
    : -1;
  const combinedSlot3Idx = hasExplicitHeader
    ? findColumnIndex(
        headers,
        ['العزلة / الشارع', 'العزلة أو الشارع', 'العزلة/الشارع'],
        (_h, idx) => idx === distIdx || idx === govIdx
      )
    : -1;
  const subDistIdx = hasExplicitHeader
    ? findColumnIndex(
        headers,
        [
          'العزلة / المنطقة',
          'العزلة أو المنطقة',
          'العزلة',
          'عزلة',
          'المنطقة الفرعية',
          'مخلاف',
          'subdistrict',
          'sub_district',
          'sub-district',
          'sub district',
        ],
        (_h, idx) => idx === distIdx || idx === combinedSlot3Idx
      )
    : -1;
  const ambiguousAreaIdx = hasExplicitHeader
    ? findColumnIndex(
        headers,
        ['المنطقة', 'منطقة', 'area', 'region'],
        (_h, idx) => idx === distIdx || idx === subDistIdx || idx === govIdx || idx === combinedSlot3Idx
      )
    : -1;
  const villIdx = hasExplicitHeader
    ? findColumnIndex(
        headers,
        ['القرية / الحي', 'القرية أو الحي', 'القرية', 'قرية', 'الحي', 'حي', 'حارة', 'village', 'neighborhood'],
        (_h, idx) =>
          idx === distIdx || idx === subDistIdx || idx === ambiguousAreaIdx || idx === combinedSlot3Idx
      )
    : -1;
  const streetIdx = hasExplicitHeader
    ? findColumnIndex(headers, ['الشارع', 'شارع', 'street'], (_h, idx) => idx === combinedSlot3Idx)
    : -1;
  const blockIdx = hasExplicitHeader ? findColumnIndex(headers, ['المربع', 'مربع', 'block', 'بلوك']) : -1;
  const fullAddrIdx = hasExplicitHeader
    ? findColumnIndex(headers, ['العنوان الكامل', 'العنوان', 'السكن', 'address', 'location'])
    : -1;
  const customFieldsIdx = hasExplicitHeader
    ? findColumnIndex(headers, ['الحقول الإضافية', 'حقول اضافية', 'custom fields', 'customfields'])
    : -1;

  const reservedNonNameCols = new Set(
    [
      idIdx,
      batchIdx,
      countryIdx,
      govIdx,
      distIdx,
      combinedSlot3Idx,
      subDistIdx,
      ambiguousAreaIdx,
      villIdx,
      streetIdx,
      blockIdx,
      fullAddrIdx,
      customFieldsIdx,
    ].filter((i) => i >= 0)
  );
  const nameIdx = hasExplicitHeader
    ? findColumnIndex(
        headers,
        [
          'الاسم الكامل',
          'الاسم الرباعي',
          'الاسم الثلاثي',
          'اسم جهة الاتصال',
          'اسم الطالب',
          'اسم الخريج',
          'الاسم',
          'full name',
          'fullname',
          'name',
          'اسم',
        ],
        (h, idx) =>
          reservedNonNameCols.has(idx) ||
          h.includes('محافظ') ||
          h.includes('دول') ||
          h.includes('مديري') ||
          h.includes('عزل') ||
          h.includes('قري') ||
          h.includes('شارع') ||
          h.includes('مربع') ||
          h.includes('دفعه')
      )
    : -1;

  const phoneCols: number[] = [];
  if (hasExplicitHeader) {
    headers.forEach((h, idx) => {
      if (reservedNonNameCols.has(idx) || idx === nameIdx) return;
      if (
        h === 'رقم' ||
        /^رقم\s*\d+$/.test(h) ||
        h.includes('هاتف') ||
        h.includes('جوال') ||
        h.includes('تلفون') ||
        h.includes('تليفون') ||
        h.includes('موبايل') ||
        h.includes('تواصل') ||
        h.includes('اتصال') ||
        h.includes('ارقام') ||
        h.includes('phone') ||
        h.includes('tel') ||
        h.includes('mobile') ||
        h.includes('cell')
      ) {
        phoneCols.push(idx);
      }
    });
  } else if (rows[0]) {
    // Headerless fallback: accept ONLY when rows clearly represent contact tuples (name + 7+ digit phone)
    rows[0].forEach((cell, idx) => {
      if (idx !== 0 && /\d{7,}/.test(toAsciiDigits(cell))) phoneCols.push(idx);
    });
  }

  // Strict non-contact rejection: reject files/sheets lacking both a contact Name field and contact attributes
  const hasAnyContactColumn =
    phoneCols.length > 0 ||
    batchIdx >= 0 ||
    govIdx >= 0 ||
    distIdx >= 0 ||
    combinedSlot3Idx >= 0 ||
    subDistIdx >= 0 ||
    villIdx >= 0 ||
    streetIdx >= 0 ||
    fullAddrIdx >= 0;
  if (hasExplicitHeader && (nameIdx < 0 || !hasAnyContactColumn)) {
    return [];
  }
  if (!hasExplicitHeader && phoneCols.length === 0) {
    return [];
  }

  const effectiveNameIdx = nameIdx >= 0 ? nameIdx : 0;

  for (let r = headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every((c) => !c.trim())) continue;

    const name = (row[effectiveNameIdx] || '').replace(/\s+/g, ' ').trim();
    if (isInvalidContactName(name)) {
      invalidCollector?.push({
        rowIndex: r + 1,
        sheetName,
        name: name || 'بدون اسم',
        reason: 'الاسم فارغ أو غير صالح (أرقام أو رموز فقط)',
      });
      continue;
    }

    const externalId = idIdx >= 0 ? (row[idIdx] || '').trim() : '';
    const fileBatch = batchIdx >= 0 ? cleanBatchCell(row[batchIdx] || '') : '';
    const batchNumber =
      mode === 'batch' ? cleanBatchCell(fallbackBatch) : fileBatch || cleanBatchCell(fallbackBatch);

    const rawGovCell = govIdx >= 0 ? cleanAddressSegment(row[govIdx] || '') : '';
    const rawDist = distIdx >= 0 ? cleanAddressSegment(row[distIdx] || '') : '';
    const combinedSlot3Val =
      combinedSlot3Idx >= 0 ? cleanAddressSegment(row[combinedSlot3Idx] || '') : '';
    let subDistrict = subDistIdx >= 0 ? cleanAddressSegment(row[subDistIdx] || '') : '';
    const ambiguousArea = ambiguousAreaIdx >= 0 ? cleanAddressSegment(row[ambiguousAreaIdx] || '') : '';
    const village = villIdx >= 0 ? cleanAddressSegment(row[villIdx] || '') : '';
    let street = streetIdx >= 0 ? cleanAddressSegment(row[streetIdx] || '') : '';

    const isAmanatCell =
      normalizeArabicGeoKey(normalizeGovernorateName(rawGovCell) || rawGovCell) ===
      normalizeArabicGeoKey('أمانة العاصمة');
    if (combinedSlot3Val) {
      if (isAmanatCell) street = street || combinedSlot3Val;
      else subDistrict = subDistrict || combinedSlot3Val;
    }

    const rawAddressCell = fullAddrIdx >= 0 ? (row[fullAddrIdx] || '').trim() : '';
    const rawAddress = [rawAddressCell, ambiguousArea].filter(Boolean).join(' - ');

    const resolvedGeo = {
      country: '',
      governorate: rawGovCell,
      district: rawDist,
      subDistrict,
      village,
      street,
      block: '',
      unconfirmedLocationText: '',
      addressNeedsReview: false,
      reviewReason: '',
    };

    const phones: string[] = [];
    const seenNorm = new Set<string>();
    const rawSlots: string[] = ['', '', ''];
    phoneCols.forEach((pIdx, colPos) => {
      const rawCell = row[pIdx] || '';
      const parts = splitPhoneCell(rawCell);
      if (colPos < 3 && parts.length > 0 && !rawSlots[colPos]) {
        rawSlots[colPos] = parts[0];
      }
      for (const p of parts) {
        const norm = normalizePhoneNumber(p) || p;
        if (!seenNorm.has(norm)) {
          seenNorm.add(norm);
          phones.push(p);
        }
      }
    });
    const phoneSlots: [string, string, string] = [
      rawSlots[0] || phones[0] || '',
      rawSlots[1] || phones[1] || '',
      rawSlots[2] || phones[2] || '',
    ];

    const rawCustomCell = customFieldsIdx >= 0 ? (row[customFieldsIdx] || '').trim() : '';
    const customFields = parseCustomFieldsText(rawCustomCell);

    records.push({
      rowIndex: r + 1,
      sheetName,
      sourceSheets: sheetName ? [sheetName] : undefined,
      externalId,
      name,
      batchNumber,
      country: resolvedGeo.country,
      governorate: resolvedGeo.governorate,
      district: resolvedGeo.district,
      subDistrict: resolvedGeo.subDistrict,
      village: resolvedGeo.village,
      street: resolvedGeo.street,
      block: '',
      rawAddress,
      phones,
      phoneSlots,
      ...(customFields.length > 0 ? { customFields } : {}),
      ...(resolvedGeo.unconfirmedLocationText
        ? { unconfirmedLocationText: resolvedGeo.unconfirmedLocationText }
        : {}),
      addressNeedsReview: resolvedGeo.addressNeedsReview,
      ...(resolvedGeo.reviewReason ? { reviewReason: resolvedGeo.reviewReason } : {}),
    });
  }

  return records;
}

export function detectVcfMetadata(text: string): VcfDetectedMetadata {
  const cleanText = text.replace(/^\uFEFF/, '');
  const lines = cleanText.split(/\r?\n/);
  const versionsSet = new Set<string>();
  let cardCount = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    const upper = line.toUpperCase();
    if (upper === 'BEGIN:VCARD') {
      cardCount++;
    } else if (upper.startsWith('VERSION:') || upper.startsWith('VERSION;')) {
      const colonIdx = line.indexOf(':');
      if (colonIdx >= 0) {
        const ver = line.slice(colonIdx + 1).trim();
        if (ver) versionsSet.add(ver);
      }
    }
  }

  return {
    versions: Array.from(versionsSet),
    cardCount,
  };
}

function unfoldVCardLines(rawText: string): string[] {
  const rawLines = rawText.replace(/^\uFEFF/, '').split(/\r?\n/);
  const unfolded: string[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    let curr = rawLines[i];
    if (!curr) continue;

    while (i + 1 < rawLines.length) {
      const next = rawLines[i + 1];
      const nextTrimmedUpper = next.trim().toUpperCase();
      if (nextTrimmedUpper === 'BEGIN:VCARD' || nextTrimmedUpper === 'END:VCARD') {
        break;
      }

      const isQpLine = /^[^:]*ENCODING=(?:QUOTED-PRINTABLE|QP)/i.test(curr);
      if (curr.endsWith('=') && isQpLine) {
        curr = curr.slice(0, -1) + (next.startsWith(' ') || next.startsWith('\t') ? next.slice(1) : next);
        i++;
        continue;
      }

      if (next.startsWith(' ') || next.startsWith('\t')) {
        curr += next.slice(1);
        i++;
        continue;
      }

      break;
    }

    unfolded.push(curr);
  }

  return unfolded;
}

export function parseVcfContent(
  text: string,
  fallbackBatch: string,
  mode: ImportMode,
  _geoMode: ImportGeoMode = 'raw',
  invalidCollector?: InvalidImportRowReason[]
): ParsedImportRecord[] {
  const lines = unfoldVCardLines(text);
  const records: ParsedImportRecord[] = [];

  // Track cards by normalized name and normalized phones to prevent duplicate names or contacts
  const seenByName = new Map<string, number[]>();
  const seenByPhone = new Map<string, number>();
  const seenByLoosePhone = new Map<string, number>();

  let inCard = false;
  let cardIndex = 0;
  let cardVersion = '3.0';
  let externalId = '';
  let name = '';
  let explicitBatch = '';
  let fileBatch = '';
  let hasPrefixedOrgBatch = false;
  let orgFallbackBatch = '';
  let rawAddress = '';
  let country = '';
  let governorate = '';
  let district = '';
  let subDistrict = '';
  let village = '';
  let street = '';
  let block = '';
  let phones: string[] = [];
  let social: ContactSocialLinks = {};
  let customFields: ContactCustomField[] = [];

  let cardSeq = 0;
  const flushCard = () => {
    cardSeq++;
    const trimmedName = name.trim();
    if (isInvalidContactName(trimmedName)) {
      invalidCollector?.push({
        rowIndex: cardSeq,
        name: trimmedName || 'بطاقة بدون اسم',
        reason: 'اسم جهة الاتصال في بطاقة الاتصال فارغ أو غير صالح',
      });
      return;
    }

    // Deduplicate phone numbers within this individual card (exact or +967/+970/+972/+253/local equivalent)
    const uniquePhones: string[] = [];
    const seenPhonesInCard = new Set<string>();
    const seenLooseInCard = new Set<string>();
    for (const p of phones) {
      const cleanP = p.trim();
      if (!cleanP) continue;
      const norm = normalizePhoneNumber(cleanP) || cleanP;
      const loose = getPhoneLooseKey(cleanP);
      if (seenPhonesInCard.has(norm)) continue;
      if (loose && seenLooseInCard.has(loose)) continue;
      seenPhonesInCard.add(norm);
      if (loose) seenLooseInCard.add(loose);
      uniquePhones.push(cleanP);
    }

    // Fallback: if ADR was absent/empty but NOTE provided a full address, extract components from rawAddress
    if (
      rawAddress &&
      !governorate &&
      !district &&
      !subDistrict &&
      !village &&
      !street
    ) {
      const fallbackSplit = splitFullAddress(rawAddress, country);
      if (fallbackSplit.governorate) governorate = fallbackSplit.governorate;
      if (fallbackSplit.district) district = fallbackSplit.district;
      if (fallbackSplit.subDistrict) subDistrict = fallbackSplit.subDistrict;
      if (fallbackSplit.village) village = fallbackSplit.village;
      if (fallbackSplit.street) street = fallbackSplit.street;
    }

    const effectiveBatch =
      mode === 'batch'
        ? cleanBatchCell(fallbackBatch)
        : cleanBatchCell(explicitBatch) ||
          cleanBatchCell(fileBatch) ||
          cleanBatchCell(orgFallbackBatch) ||
          cleanBatchCell(fallbackBatch);

    const resolvedGeo = {
      country: '',
      governorate,
      district,
      subDistrict,
      village,
      street,
      block: '',
      unconfirmedLocationText: '',
      addressNeedsReview: false,
      reviewReason: '',
    };

    const cleanCustom = mergeCustomFieldLists([], customFields);
    const cleanSocial = mergeSocialLinks(undefined, social);

    // Check for duplicate contact or duplicate name within this VCF file
    const normName = normalizeArabicText(trimmedName);
    let mergeTargetIdx: number | undefined;

    for (const p of uniquePhones) {
      const np = normalizePhoneNumber(p) || p;
      const candidateIdx =
        (np && seenByPhone.has(np) ? seenByPhone.get(np) : undefined) ??
        (() => {
          const lp = getPhoneLooseKey(p);
          return lp ? seenByLoosePhone.get(lp) : undefined;
        })();
      if (candidateIdx !== undefined) {
        const existingRec = records[candidateIdx];
        if (
          existingRec &&
          (!normName ||
            normalizeArabicText(existingRec.name) === normName ||
            similarityScore(existingRec.name, trimmedName) >= 0.7)
        ) {
          mergeTargetIdx = candidateIdx;
          break;
        }
      }
    }

    if (mergeTargetIdx === undefined && normName) {
      const sameNameList = seenByName.get(normName) || [];
      for (const candidateIdx of sameNameList) {
        const existingRec = records[candidateIdx];
        if (!existingRec) continue;
        const rBatch = normalizeArabicText(effectiveBatch);
        const eBatch = normalizeArabicText(existingRec.batchNumber);
        const rGov = normalizeArabicText(resolvedGeo.governorate);
        const eGov = normalizeArabicText(existingRec.governorate);
        const batchCompatible = !rBatch || !eBatch || rBatch === eBatch;
        const govCompatible = !rGov || !eGov || rGov === eGov;
        if (batchCompatible && govCompatible) {
          mergeTargetIdx = candidateIdx;
          break;
        }
      }
    }

    if (mergeTargetIdx !== undefined) {
      const existingRecord = records[mergeTargetIdx];
      if (existingRecord) {
        if (!existingRecord.externalId && externalId) existingRecord.externalId = externalId;
        if (!existingRecord.batchNumber && effectiveBatch) existingRecord.batchNumber = effectiveBatch;
        if (!existingRecord.country && resolvedGeo.country) existingRecord.country = resolvedGeo.country;
        if (!existingRecord.governorate && resolvedGeo.governorate) {
          existingRecord.governorate = resolvedGeo.governorate;
        }
        if (!existingRecord.district && resolvedGeo.district) existingRecord.district = resolvedGeo.district;
        if (!existingRecord.subDistrict && resolvedGeo.subDistrict) {
          existingRecord.subDistrict = resolvedGeo.subDistrict;
        }
        if (!existingRecord.village && resolvedGeo.village) existingRecord.village = resolvedGeo.village;
        if (!existingRecord.street && resolvedGeo.street) existingRecord.street = resolvedGeo.street;
        if (!existingRecord.rawAddress && rawAddress) existingRecord.rawAddress = rawAddress;
        if (existingRecord.governorate) existingRecord.addressNeedsReview = false;

        for (const up of uniquePhones) {
          const upNorm = normalizePhoneNumber(up) || up;
          const upLoose = getPhoneLooseKey(up);
          const alreadyHasPhone = existingRecord.phones.some((ep) => {
            const epNorm = normalizePhoneNumber(ep) || ep;
            if (epNorm === upNorm) return true;
            if (upLoose) {
              const epLoose = getPhoneLooseKey(ep);
              if (epLoose && epLoose === upLoose) return true;
            }
            return false;
          });
          if (!alreadyHasPhone) {
            existingRecord.phones.push(up);
            if (upNorm) seenByPhone.set(upNorm, mergeTargetIdx);
            if (upLoose && !seenByLoosePhone.has(upLoose)) seenByLoosePhone.set(upLoose, mergeTargetIdx);
          }
        }
        existingRecord.phoneSlots = [
          existingRecord.phones[0] || '',
          existingRecord.phones[1] || '',
          existingRecord.phones[2] || '',
        ];
        if (cleanCustom.length > 0) {
          existingRecord.customFields = mergeCustomFieldLists(
            existingRecord.customFields || [],
            cleanCustom
          );
        }
        if (cleanSocial) {
          existingRecord.social = mergeSocialLinks(existingRecord.social, cleanSocial);
        }
      }
      return;
    }

    const recordArrayIdx = records.length;
    cardIndex++;
    if (normName) {
      const arr = seenByName.get(normName) || [];
      arr.push(recordArrayIdx);
      seenByName.set(normName, arr);
    }
    for (const up of uniquePhones) {
      const upNorm = normalizePhoneNumber(up) || up;
      if (upNorm) seenByPhone.set(upNorm, recordArrayIdx);
      const upLoose = getPhoneLooseKey(up);
      if (upLoose && !seenByLoosePhone.has(upLoose)) seenByLoosePhone.set(upLoose, recordArrayIdx);
    }

    records.push({
      rowIndex: cardIndex,
      externalId,
      name: trimmedName,
      batchNumber: effectiveBatch,
      country: resolvedGeo.country,
      governorate: resolvedGeo.governorate,
      district: resolvedGeo.district,
      subDistrict: resolvedGeo.subDistrict,
      village: resolvedGeo.village,
      street: resolvedGeo.street,
      block: '',
      rawAddress,
      phones: uniquePhones,
      phoneSlots: [uniquePhones[0] || '', uniquePhones[1] || '', uniquePhones[2] || ''],
      vcfVersion: cardVersion,
      ...(cleanSocial ? { social: cleanSocial } : {}),
      ...(cleanCustom.length > 0 ? { customFields: cleanCustom } : {}),
      ...(resolvedGeo.unconfirmedLocationText
        ? { unconfirmedLocationText: resolvedGeo.unconfirmedLocationText }
        : {}),
      addressNeedsReview: resolvedGeo.addressNeedsReview,
      ...(resolvedGeo.reviewReason ? { reviewReason: resolvedGeo.reviewReason } : {}),
    });
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const upper = line.toUpperCase();

    if (upper === 'BEGIN:VCARD') {
      if (inCard) flushCard();
      inCard = true;
      cardVersion = '3.0';
      externalId = '';
      name = '';
      explicitBatch = '';
      fileBatch = '';
      hasPrefixedOrgBatch = false;
      orgFallbackBatch = '';
      rawAddress = '';
      country = '';
      governorate = '';
      district = '';
      subDistrict = '';
      village = '';
      street = '';
      block = '';
      phones = [];
      social = {};
      customFields = [];
      continue;
    }
    if (upper === 'END:VCARD') {
      if (inCard) flushCard();
      inCard = false;
      continue;
    }
    if (!inCard) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx < 0) continue;
    const keyPart = line.slice(0, colonIdx).toUpperCase();
    const rawValPart = line.slice(colonIdx + 1);

    // Auto-detect version (2.1, 3.0, or 4.0)
    if (keyPart === 'VERSION' || keyPart.startsWith('VERSION;')) {
      cardVersion = rawValPart.trim() || '3.0';
      continue;
    }

    const isQp = keyPart.includes('ENCODING=QUOTED-PRINTABLE') || keyPart.includes('ENCODING=QP');
    const isBase64 = keyPart.includes('ENCODING=B') || keyPart.includes('ENCODING=BASE64');
    const charsetMatch = keyPart.match(/CHARSET=([^;:]+)/);
    const charset = charsetMatch ? charsetMatch[1] : 'utf-8';

    const decodeSegment = (seg: string): string => {
      if (isQp) return decodeQuotedPrintableBytes(seg, charset);
      if (isBase64) return decodeBase64VCardBytes(seg, charset);
      return seg;
    };

    const baseProp = keyPart.split(';')[0].replace(/^[A-Z0-9_-]+\./, '');

    if (baseProp === 'UID') {
      const uidRaw = unescapeVCardValue(decodeSegment(rawValPart));
      externalId = uidRaw.replace(/^urn:uuid:/i, '').trim();
    } else if (baseProp === 'FN') {
      const fnVal = unescapeVCardValue(decodeSegment(rawValPart));
      if (fnVal) name = fnVal;
    } else if (baseProp === 'N' && !name) {
      const rawSegments = splitUnescapedSemicolons(rawValPart).map((s) =>
        unescapeVCardValue(decodeSegment(s))
      );
      // vCard N format: Family;Given;Middle;Prefix;Suffix -> Given Middle Family
      const assembled = [
        rawSegments[3] || '',
        rawSegments[1] || '',
        rawSegments[2] || '',
        rawSegments[0] || '',
        rawSegments[4] || '',
      ]
        .filter(Boolean)
        .join(' ')
        .trim();
      const fallbackN = assembled || rawSegments.filter(Boolean).join(' ').trim();
      if (fallbackN) name = fallbackN;
    } else if (baseProp === 'TEL') {
      let cleanVal = unescapeVCardValue(decodeSegment(rawValPart));
      // Strip uri:tel: or tel: prefix while preserving '+'
      cleanVal = cleanVal.replace(/^(?:uri:)?tel:/i, '').trim();
      for (const p of splitPhoneCell(cleanVal)) {
        const trimmedP = p.trim();
        if (!trimmedP) continue;
        const normalizedP = normalizePhoneNumber(trimmedP);
        phones.push(normalizedP || trimmedP);
      }
    } else if (baseProp === 'ADR') {
      const adrParts = splitUnescapedSemicolons(rawValPart).map((s) =>
        unescapeVCardValue(decodeSegment(s))
      );
      const adrPo = adrParts[0] || '';
      const adrExt = adrParts[1] || '';
      const adrStreet = adrParts[2] || '';
      const adrLocality = adrParts[3] || '';
      const adrRegion = adrParts[4] || '';
      const adrCountry = adrParts[6] || '';
      if (adrPo && !block) block = adrPo;
      if (adrRegion) {
        const regionParts = adrRegion
          .split(/\s*(?:-|–|—)\s*/)
          .map((p) => p.trim())
          .filter(Boolean);
        const addrCountryCtx =
          country ||
          (regionParts[0] ? inferCountryFromGovernorate(regionParts[0]) : '') ||
          undefined;
        if (regionParts.length >= 3) {
          if (!governorate) governorate = normalizeGovernorateName(regionParts[0], addrCountryCtx);
          if (
            !district &&
            !isProtectedVerbatimLocation(regionParts[1]) &&
            (!subDistrict || normalizeArabicText(subDistrict) !== normalizeArabicText(regionParts[1]))
          ) {
            district = regionParts[1];
          }
          const third = regionParts.slice(2).join(' - ').trim();
          if (!subDistrict && !isProtectedVerbatimLocation(third)) subDistrict = third;
        } else if (regionParts.length === 2) {
          if (!governorate) {
            governorate = normalizeGovernorateName(regionParts[0], addrCountryCtx);
          }
          if (/^(?:عزلة|عزله|مخلاف)\s+/.test(regionParts[1])) {
            if (!subDistrict && !isProtectedVerbatimLocation(regionParts[1])) {
              subDistrict = regionParts[1];
            }
          } else if (
            !district &&
            !isProtectedVerbatimLocation(regionParts[1]) &&
            (!subDistrict || normalizeArabicText(subDistrict) !== normalizeArabicText(regionParts[1]))
          ) {
            district = regionParts[1];
          }
        } else if (regionParts.length === 1 && !governorate && !isProtectedVerbatimLocation(regionParts[0])) {
          governorate = normalizeGovernorateName(regionParts[0], addrCountryCtx);
        }
      }
      if (adrExt && !isProtectedVerbatimLocation(adrExt)) {
        if (!subDistrict && (!district || normalizeArabicText(district) !== normalizeArabicText(adrExt))) {
          subDistrict = cleanAddressSegment(adrExt);
        }
      }
      if (adrLocality && !isProtectedVerbatimLocation(adrLocality)) {
        const cleanLocality = cleanAddressSegment(adrLocality);
        const effAddrCountry =
          country || inferCountryFromGovernorate(governorate) || DEFAULT_COUNTRY;
        const knownDists = governorate
          ? getDistrictsForLocation(effAddrCountry, governorate)
          : [];
        const normLocalityDist = normalizeDistrictName(
          cleanLocality,
          effAddrCountry,
          governorate
        );
        const isKnownDistrict = knownDists.some(
          (d) => normalizeArabicText(d) === normalizeArabicText(normLocalityDist)
        );
        if (!district && (isKnownDistrict || /^(?:مديرية|مديريه|دائرة|دائره)\s+/.test(cleanLocality))) {
          district = normLocalityDist;
        } else if (!village) {
          village = adrLocality;
        }
      }
      if (adrStreet && !street && !isProtectedVerbatimLocation(adrStreet)) {
        street = adrStreet;
      }
      const joined = [adrCountry, adrRegion, adrLocality, adrStreet, adrPo].filter(Boolean).join(' - ');
      if (joined) rawAddress = joined;
    } else if (baseProp === 'LABEL') {
      const val = unescapeVCardValue(decodeSegment(rawValPart));
      if (val && !rawAddress) rawAddress = val;
    } else if (baseProp === 'X-COUNTRY' || baseProp === 'COUNTRY') {
      // Country option removed
      country = '';
    } else if (baseProp === 'X-GOVERNORATE') {
      const val = cleanAddressSegment(unescapeVCardValue(decodeSegment(rawValPart)));
      if (val && !isProtectedVerbatimLocation(val)) {
        governorate = normalizeGovernorateName(
          val,
          country || inferCountryFromGovernorate(val) || undefined
        );
      }
    } else if (baseProp === 'X-DISTRICT') {
      const val = cleanAddressSegment(unescapeVCardValue(decodeSegment(rawValPart)));
      if (val && !isProtectedVerbatimLocation(val)) {
        district = val;
      }
    } else if (baseProp === 'X-SUBDISTRICT') {
      const val = cleanAddressSegment(unescapeVCardValue(decodeSegment(rawValPart)));
      if (val && !isProtectedVerbatimLocation(val)) {
        subDistrict = val;
        if (district && normalizeArabicText(district) === normalizeArabicText(val)) {
          district = '';
        }
      } else if (val && isProtectedVerbatimLocation(val) && !rawAddress) {
        rawAddress = val;
      }
    } else if (baseProp === 'X-VILLAGE') {
      const val = cleanAddressSegment(unescapeVCardValue(decodeSegment(rawValPart)));
      if (val) {
        village = val;
        if (district && normalizeArabicText(district) === normalizeArabicText(val)) {
          district = '';
        }
      }
    } else if (baseProp === 'X-STREET') {
      const val = cleanAddressSegment(unescapeVCardValue(decodeSegment(rawValPart)));
      if (val) street = val;
    } else if (baseProp === 'X-BLOCK') {
      const val = cleanAddressSegment(unescapeVCardValue(decodeSegment(rawValPart)));
      if (val && !block) block = val;
    } else if (baseProp === 'EMAIL') {
      const val = unescapeVCardValue(decodeSegment(rawValPart));
      if (val && !social.email) social.email = val;
    } else if (baseProp === 'X-WHATSAPP') {
      const val = unescapeVCardValue(decodeSegment(rawValPart)).replace(/^(?:uri:)?tel:/i, '').trim();
      if (val && !social.whatsapp) social.whatsapp = val;
    } else if (baseProp === 'X-SOCIALPROFILE' || baseProp === 'URL' || baseProp === 'IMPP') {
      const val = unescapeVCardValue(decodeSegment(rawValPart));
      if (val) {
        const lowerVal = val.toLowerCase();
        if ((keyPart.includes('FACEBOOK') || lowerVal.includes('facebook.com')) && !social.facebook) {
          social.facebook = val;
        } else if ((keyPart.includes('INSTAGRAM') || lowerVal.includes('instagram.com')) && !social.instagram) {
          social.instagram = val;
        } else if ((keyPart.includes('WHATSAPP') || lowerVal.includes('wa.me/') || lowerVal.includes('whatsapp:')) && !social.whatsapp) {
          social.whatsapp = val.replace(/^whatsapp:/i, '').trim();
        }
      }
    } else if (baseProp === 'X-CUSTOM') {
      const decoded = unescapeVCardValue(decodeSegment(rawValPart));
      const eqIdx = decoded.indexOf('=');
      if (eqIdx > 0) {
        const label = decoded.slice(0, eqIdx).trim();
        const value = decoded.slice(eqIdx + 1).trim();
        if (label) {
          customFields = mergeCustomFieldLists(customFields, [{ label, value }]);
        }
      }
    } else if (baseProp === 'X-BATCH') {
      const cleaned = unescapeVCardValue(decodeSegment(rawValPart))
        .replace(/^الدفعة\s*:?\s*/i, '')
        .trim();
      if (cleaned) explicitBatch = cleaned;
    } else if (baseProp === 'ORG' || baseProp === 'CATEGORIES') {
      const orgParts = splitUnescapedSemicolons(rawValPart)
        .map((s) => unescapeVCardValue(decodeSegment(s)))
        .filter(Boolean);
      const explicitToken = orgParts.find((p) => /^(?:الدفعة|batch)/i.test(p));
      if (explicitToken) {
        const cleaned = explicitToken.replace(/^(?:الدفعة|batch)\s*[:\-]?\s*/i, '').trim();
        if (cleaned && !hasPrefixedOrgBatch) {
          fileBatch = cleaned;
          hasPrefixedOrgBatch = true;
        }
      } else if (orgParts[0]) {
        const cleaned = orgParts[0].trim();
        if (cleaned && !orgFallbackBatch) {
          orgFallbackBatch = cleaned;
        }
      }
    } else if (baseProp === 'NOTE') {
      const note = unescapeVCardValue(decodeSegment(rawValPart));
      const batchMatch = note.match(/(?:الدفعة|batch)\s*[:\-]?\s*([^\n,;—]+)/i);
      if (batchMatch && !hasPrefixedOrgBatch && !fileBatch) {
        fileBatch = batchMatch[1].trim();
      }
      const addrMatch = note.match(/(?:العنوان|address)\s*[:\-]?\s*([^\n—]+)/i);
      if (addrMatch && !rawAddress) rawAddress = addrMatch[1].trim();
      const customMatch = note.match(/حقول\s+إضافية\s*[:\-]?\s*([^\n—]+)/i);
      if (customMatch && customMatch[1]) {
        const parsedNoteCustom = parseCustomFieldsText(customMatch[1]);
        if (parsedNoteCustom.length > 0) {
          customFields = mergeCustomFieldLists(customFields, parsedNoteCustom);
        }
      }
    }
  }

  if (inCard) {
    flushCard();
  }

  return records;
}

async function extractWorksheetsFromWorkbookBuffer(buffer: ArrayBuffer | Uint8Array): Promise<ParsedWorksheet[]> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(buffer, { type: 'array', cellText: true, sheetRows: 25000 });
  return sanitizeSheetNames(workbook.SheetNames || []).map((sheetName, sheetIndex) => {
    const sheet = Object.prototype.hasOwnProperty.call(workbook.Sheets, sheetName)
      ? workbook.Sheets[sheetName]
      : undefined;
    const ref = sheet?.['!ref'];
    const rawRows: string[][] = [];

    if (sheet && ref) {
      const range = XLSX.utils.decode_range(ref);
      for (let R = range.s.r; R <= range.e.r; R++) {
        const row: string[] = [];
        let hasContent = false;
        for (let C = range.s.c; C <= range.e.c; C++) {
          const val = extractExcelCellText(sheet[XLSX.utils.encode_cell({ r: R, c: C })]);
          if (val.length > 0) hasContent = true;
          row.push(val);
        }
        if (hasContent) rawRows.push(row);
      }
    }

    const headerDetect = rawRows.length >= 2 ? detectHeaderRowIndex(rawRows) : { index: 0, score: 0 };
    const detectedHeaders = rawRows[headerDetect.index] || [];
    const sampleRecords = mapTabularRowsToRecords(rawRows, '', 'bulk', sheetName, 'raw');

    return {
      sheetName,
      sheetIndex,
      rawRows,
      detectedHeaders,
      detectedRecordCount: sampleRecords.length,
    };
  });
}

export async function readExcelWorksheets(file: File): Promise<ParsedWorksheet[]> {
  if (file.size > MAX_IMPORT_FILE_SIZE_BYTES) {
    const maxMb = Math.round(MAX_IMPORT_FILE_SIZE_BYTES / (1024 * 1024));
    throw new Error(`حجم الملف يتجاوز الحد الأقصى المسموح به للاستيراد (${maxMb} ميجابايت).`);
  }
  const buffer = await file.arrayBuffer();
  return extractWorksheetsFromWorkbookBuffer(buffer);
}

export function parseSelectedWorksheets(
  worksheets: ParsedWorksheet[],
  configs: WorksheetConfig[],
  globalMode: ImportMode,
  globalBatchNumber: string,
  geoMode: ImportGeoMode = 'raw',
  invalidCollector?: InvalidImportRowReason[]
): ParsedImportRecord[] {
  const configMap = new Map(configs.map((c) => [c.sheetName, c]));
  const combined: ParsedImportRecord[] = [];

  for (const ws of worksheets) {
    const cfg = configMap.get(ws.sheetName);
    if (cfg && !cfg.selected) continue;

    const effectiveMode: ImportMode =
      cfg?.batchSource === 'sheet_override' ? 'batch' : globalMode;
    const effectiveBatch =
      cfg?.batchSource === 'sheet_override'
        ? cfg.sheetBatchNumber.trim()
        : cfg?.sheetBatchNumber.trim() || globalBatchNumber.trim();

    const parsed = mapTabularRowsToRecords(
      ws.rawRows,
      effectiveBatch,
      effectiveMode,
      ws.sheetName,
      geoMode,
      invalidCollector
    );
    combined.push(...parsed);
  }

  return combined;
}

function parseCsvText(
  text: string,
  mode: ImportMode,
  batchNumberForMode: string,
  geoMode: ImportGeoMode = 'raw',
  invalidCollector?: InvalidImportRowReason[]
): ParsedImportRecord[] {
  const rows = parseCsvRows(text);
  return mapTabularRowsToRecords(rows, batchNumberForMode, mode, undefined, geoMode, invalidCollector);
}

export async function parseImportFile(
  file: File,
  mode: ImportMode,
  batchNumberForMode: string,
  geoMode: ImportGeoMode = 'raw',
  invalidCollector?: InvalidImportRowReason[]
): Promise<ParsedImportRecord[]> {
  if (file.size > MAX_IMPORT_FILE_SIZE_BYTES) {
    const maxMb = Math.round(MAX_IMPORT_FILE_SIZE_BYTES / (1024 * 1024));
    throw new Error(`حجم الملف يتجاوز الحد الأقصى المسموح به للاستيراد (${maxMb} ميجابايت).`);
  }

  const ext = (file.name.split('.').pop() || '').toLowerCase();

  if (ext === 'xlsx') {
    const worksheets = await readExcelWorksheets(file);
    const defaultConfigs: WorksheetConfig[] = worksheets.map((ws) => ({
      sheetName: ws.sheetName,
      selected: true,
      batchSource: mode === 'batch' ? 'sheet_override' : 'records',
      sheetBatchNumber: batchNumberForMode,
    }));
    return parseSelectedWorksheets(
      worksheets,
      defaultConfigs,
      mode,
      batchNumberForMode,
      geoMode,
      invalidCollector
    );
  }

  const buffer = await file.arrayBuffer();
  const text = decodeTextBuffer(buffer);

  if (ext === 'csv') {
    return parseCsvText(text, mode, batchNumberForMode, geoMode, invalidCollector);
  }

  if (ext === 'vcf' || ext === 'vcard') {
    return parseVcfContent(text, batchNumberForMode, mode, geoMode, invalidCollector);
  }

  throw new Error('صيغة الملف غير مدعومة؛ الصيغ المعتمدة للاستيراد هي: إكسل وجداول نصية وبطاقات اتصال فقط');
}

function similarityScore(a: string, b: string): number {
  const na = normalizeArabicText(a);
  const nb = normalizeArabicText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.85;
  const tokensA = new Set(na.split(' ').filter(Boolean));
  const tokensB = new Set(nb.split(' ').filter(Boolean));
  let overlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) overlap++;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  return union > 0 ? overlap / union : 0;
}

export function computeMergedContactFields(
  existing: Contact | null,
  record: ParsedImportRecord,
  strategy: ImportUpdateStrategy
): {
  name: string;
  batchNumber: string;
  country: string;
  governorate: string;
  district: string;
  subDistrict: string;
  village: string;
  street: string;
  block: string;
  phones: string[];
  addedPhonesCount: number;
  social?: ContactSocialLinks;
  customFields: ContactCustomField[];
  hasAnyChange: boolean;
} {
  if (!existing) {
    const nextCustom = mergeCustomFieldLists([], record.customFields || []);
    const nextSocial = mergeSocialLinks(undefined, record.social);
    return {
      name: record.name.trim(),
      batchNumber: record.batchNumber.trim(),
      country: record.country.trim(),
      governorate: record.governorate.trim(),
      district: record.district.trim(),
      subDistrict: (record.subDistrict || '').trim(),
      village: record.village.trim(),
      street: record.street.trim(),
      block: '',
      phones: record.phones,
      addedPhonesCount: record.phones.length,
      ...(nextSocial ? { social: nextSocial } : {}),
      customFields: nextCustom,
      hasAnyChange: true,
    };
  }

  const nextName = record.name.trim() ? record.name.trim() : existing.name;
  const nextBatch = record.batchNumber.trim() ? record.batchNumber.trim() : existing.batchNumber;
  const nextCountry = record.country.trim() ? record.country.trim() : existing.country || '';
  const nextGov = record.governorate.trim() ? record.governorate.trim() : existing.governorate;
  const nextDist = record.district.trim() ? record.district.trim() : existing.district;
  const nextSubDist = (record.subDistrict || '').trim()
    ? (record.subDistrict || '').trim()
    : existing.subDistrict || '';
  const nextVill = record.village.trim() ? record.village.trim() : existing.village;
  const nextStreet = record.street.trim() ? record.street.trim() : existing.street || '';
  const nextBlock = '';

  // Never erase existing phone numbers: always keep existing phones and append new normalized ones
  const existingPhones = [...existing.phones];
  const existingNorms = new Set(existingPhones.map((p) => normalizePhoneNumber(p) || p));
  const existingLooseKeys = new Set(
    existingPhones.map((p) => getPhoneLooseKey(p)).filter(Boolean)
  );
  const isVcfSource = Boolean(record.vcfVersion);
  let addedPhonesCount = 0;

  for (const p of record.phones) {
    const clean = p.trim();
    if (!clean) continue;
    const norm = normalizePhoneNumber(clean) || clean;
    const loose = getPhoneLooseKey(clean);
    if (existingNorms.has(norm)) continue;
    if (isVcfSource && loose && existingLooseKeys.has(loose)) continue;
    existingNorms.add(norm);
    if (loose) existingLooseKeys.add(loose);
    existingPhones.push(clean);
    addedPhonesCount++;
  }

  const existingCustom = existing.customFields || [];
  const nextCustomFields = mergeCustomFieldLists(existingCustom, record.customFields || []);
  const customFieldsChanged =
    nextCustomFields.length !== existingCustom.length ||
    nextCustomFields.some(
      (cf, i) => cf.label !== existingCustom[i]?.label || cf.value !== existingCustom[i]?.value
    );

  const nextSocial = mergeSocialLinks(existing.social, record.social);
  const socialChanged =
    (nextSocial?.email || '') !== (existing.social?.email || '') ||
    (nextSocial?.whatsapp || '') !== (existing.social?.whatsapp || '') ||
    (nextSocial?.facebook || '') !== (existing.social?.facebook || '') ||
    (nextSocial?.instagram || '') !== (existing.social?.instagram || '');

  void strategy;

  const hasAnyChange =
    nextName !== existing.name ||
    nextBatch !== existing.batchNumber ||
    nextCountry !== (existing.country || '') ||
    nextGov !== existing.governorate ||
    nextDist !== existing.district ||
    nextSubDist !== (existing.subDistrict || '') ||
    nextVill !== existing.village ||
    nextStreet !== (existing.street || '') ||
    addedPhonesCount > 0 ||
    socialChanged ||
    customFieldsChanged;

  return {
    name: nextName,
    batchNumber: nextBatch,
    country: nextCountry,
    governorate: nextGov,
    district: nextDist,
    subDistrict: nextSubDist,
    village: nextVill,
    street: nextStreet,
    block: nextBlock,
    phones: existingPhones.slice(0, 20),
    addedPhonesCount,
    ...(nextSocial ? { social: nextSocial } : {}),
    customFields: nextCustomFields,
    hasAnyChange,
  };
}

export function buildSmartImportPlan(
  parsedRecords: ParsedImportRecord[],
  existingContacts: Contact[],
  strategy: ImportUpdateStrategy = 'merge'
): ImportPlanSummary {
  const consolidated: Array<{
    record: ParsedImportRecord;
    wasInFileDuplicate: boolean;
    crossSheetDuplicate: boolean;
    sourceSheets: string[];
  }> = [];
  const fileIdIndex = new Map<string, number>();
  const filePhoneIndex = new Map<string, number>();
  const fileNameIndices = new Map<string, number[]>();

  for (const rec of parsedRecords) {
    const normPhones = rec.phones.map((p) => normalizePhoneNumber(p) || p).filter(Boolean);
    const normName = normalizeArabicText(rec.name);
    const recSheet = rec.sheetName?.trim();

    let dupIdx: number | undefined;
    if (rec.externalId && fileIdIndex.has(rec.externalId)) {
      dupIdx = fileIdIndex.get(rec.externalId);
    }
    if (dupIdx === undefined) {
      for (const np of normPhones) {
        if (filePhoneIndex.has(np)) {
          dupIdx = filePhoneIndex.get(np);
          break;
        }
      }
    }
    if (dupIdx === undefined && normName) {
      const sameNameIndices = fileNameIndices.get(normName) || [];
      for (const idx of sameNameIndices) {
        const existingRec = consolidated[idx].record;
        const rBatch = normalizeArabicText(rec.batchNumber);
        const eBatch = normalizeArabicText(existingRec.batchNumber);
        const rGov = normalizeArabicText(rec.governorate);
        const eGov = normalizeArabicText(existingRec.governorate);
        const rDist = normalizeArabicText(rec.district);
        const eDist = normalizeArabicText(existingRec.district);

        const batchConfirmed = Boolean(rBatch && eBatch && rBatch === eBatch);
        const govCompatible = !rGov || !eGov || rGov === eGov;
        const distCompatible = !rDist || !eDist || rDist === eDist;

        if (batchConfirmed && govCompatible && distCompatible) {
          dupIdx = idx;
          break;
        }
      }
    }

    if (dupIdx !== undefined) {
      const entry = consolidated[dupIdx];
      const target = entry.record;
      entry.wasInFileDuplicate = true;
      if (recSheet && !entry.sourceSheets.includes(recSheet)) {
        entry.sourceSheets.push(recSheet);
        entry.crossSheetDuplicate = true;
      }
      target.sourceSheets = [...entry.sourceSheets];

      if (!target.externalId && rec.externalId) target.externalId = rec.externalId;
      if (!target.batchNumber && rec.batchNumber) target.batchNumber = rec.batchNumber;
      if (!target.country && rec.country) target.country = rec.country;
      if (!target.governorate && rec.governorate) target.governorate = rec.governorate;
      if (!target.district && rec.district) target.district = rec.district;
      if (!target.subDistrict && rec.subDistrict) target.subDistrict = rec.subDistrict;
      if (!target.village && rec.village) target.village = rec.village;
      if (!target.street && rec.street) target.street = rec.street;
      if (!target.block && rec.block) target.block = rec.block;
      if (!target.rawAddress && rec.rawAddress) target.rawAddress = rec.rawAddress;
      if (target.governorate) target.addressNeedsReview = false;

      const existingNorms = new Set(target.phones.map((p) => normalizePhoneNumber(p) || p));
      for (const p of rec.phones) {
        const np = normalizePhoneNumber(p) || p;
        if (!existingNorms.has(np)) {
          existingNorms.add(np);
          target.phones.push(p);
          filePhoneIndex.set(np, dupIdx);
        }
      }
      if (rec.customFields && rec.customFields.length > 0) {
        target.customFields = mergeCustomFieldLists(target.customFields || [], rec.customFields);
      }
      if (rec.social) {
        target.social = mergeSocialLinks(target.social, rec.social);
      }
    } else {
      const idx = consolidated.length;
      const initialSheets = recSheet ? [recSheet] : [];
      consolidated.push({
        record: {
          ...rec,
          phones: [...rec.phones],
          sourceSheets: initialSheets,
        },
        wasInFileDuplicate: false,
        crossSheetDuplicate: false,
        sourceSheets: initialSheets,
      });
      if (rec.externalId) fileIdIndex.set(rec.externalId, idx);
      for (const np of normPhones) filePhoneIndex.set(np, idx);
      if (normName) {
        const arr = fileNameIndices.get(normName) || [];
        arr.push(idx);
        fileNameIndices.set(normName, arr);
      }
    }
  }

  const byId = new Map<string, Contact>();
  const byPhone = new Map<string, Contact[]>();
  const byLoosePhone = new Map<string, Contact[]>();
  const byNormName = new Map<string, Contact[]>();

  for (const c of existingContacts) {
    byId.set(c.id, c);
    const exactNorms = new Set(c.phones.map((p) => normalizePhoneNumber(p) || p));
    for (const np of exactNorms) {
      if (!np) continue;
      const arr = byPhone.get(np) || [];
      arr.push(c);
      byPhone.set(np, arr);
    }
    const looseNorms = new Set(c.phones.map((p) => getPhoneLooseKey(p)).filter(Boolean));
    for (const lnp of looseNorms) {
      const arr = byLoosePhone.get(lnp) || [];
      arr.push(c);
      byLoosePhone.set(lnp, arr);
    }
    const nn = normalizeArabicText(c.name);
    if (nn) {
      const arr = byNormName.get(nn) || [];
      arr.push(c);
      byNormName.set(nn, arr);
    }
  }

  const items: ImportPlanItem[] = [];
  const inFileDuplicateCount = parsedRecords.length - consolidated.length;
  let duplicateCount = inFileDuplicateCount;

  for (const { record, wasInFileDuplicate, crossSheetDuplicate, sourceSheets } of consolidated) {
    let matched: Contact | null = null;
    const candidateMap = new Map<string, ImportCandidate>();
    let reason = '';

    if (record.externalId && byId.has(record.externalId)) {
      matched = byId.get(record.externalId)!;
      reason = 'مطابقة عبر معرف السجل في السحابة';
    }

    if (!matched && record.phones.length > 0) {
      const phoneMatches = new Map<string, Contact>();
      for (const p of record.phones) {
        const np = normalizePhoneNumber(p) || p;
        const hits = byPhone.get(np) || [];
        for (const h of hits) {
          phoneMatches.set(h.id, h);
          candidateMap.set(h.id, { contact: h, reason: `تطابق رقم الهاتف (${p})` });
        }
      }
      if (phoneMatches.size === 1) {
        const onlyHit = Array.from(phoneMatches.values())[0];
        const nameCompatible =
          !record.name.trim() ||
          normalizeArabicText(onlyHit.name) === normalizeArabicText(record.name) ||
          similarityScore(onlyHit.name, record.name) >= 0.6;
        if (nameCompatible) {
          matched = onlyHit;
          reason = 'مطابقة مؤكدة عبر رقم الهاتف (تحديث السجل الموجود دون تكرار)';
        } else {
          reason = 'تطابق رقم الهاتف مع اختلاف الاسم — يرجى المراجعة والمقارنة اليدوية';
        }
      } else if (phoneMatches.size > 1) {
        reason = 'تطابق رقم الهاتف مع أكثر من جهة اتصال — يرجى الاختيار اليدوي';
      } else {
        // Non-destructive check for leading-zero or country-prefix similarity (never auto-merged for tabular imports;
        // for VCF imports, exact normalized name + single matching loose phone key confirms the exported +967 round-trip)
        const looseMatches = new Map<string, Contact>();
        for (const p of record.phones) {
          const lp = getPhoneLooseKey(p);
          if (!lp) continue;
          const looseHits = byLoosePhone.get(lp) || [];
          for (const h of looseHits) {
            looseMatches.set(h.id, h);
            if (!candidateMap.has(h.id)) {
              candidateMap.set(h.id, {
                contact: h,
                reason: `تشابه محتمل في الهاتف (${p}) باختلاف الصفر البادئ أو البادئة — للمراجعة دون دمج تلقائي`,
              });
            }
          }
        }
        if (record.vcfVersion && looseMatches.size === 1) {
          const onlyLoose = Array.from(looseMatches.values())[0];
          if (
            record.name.trim() &&
            normalizeArabicText(onlyLoose.name) === normalizeArabicText(record.name)
          ) {
            matched = onlyLoose;
            candidateMap.clear();
            reason = 'مطابقة مؤكدة عبر الاسم والهاتف المصدّر بصيغة دولية (دون تكرار)';
          }
        }
        if (!matched && candidateMap.size > 0) {
          reason = 'يوجد تشابه هاتف باختلاف الصفر البادئ أو البادئة — يرجى المراجعة اليدوية دون دمج تلقائي';
        }
      }
    }

    if (!matched && candidateMap.size === 0) {
      const normName = normalizeArabicText(record.name);
      const exactNameHits = byNormName.get(normName) || [];

      if (exactNameHits.length > 0) {
        const strongMatches = exactNameHits.filter((c) => {
          const rBatch = normalizeArabicText(record.batchNumber);
          const eBatch = normalizeArabicText(c.batchNumber);
          const sameConfirmedBatch = Boolean(rBatch && eBatch && rBatch === eBatch);
          const sameGov =
            !record.governorate ||
            !c.governorate ||
            normalizeArabicText(c.governorate) === normalizeArabicText(record.governorate);
          const sameDist =
            !record.district ||
            !c.district ||
            normalizeArabicText(c.district) === normalizeArabicText(record.district);
          return sameConfirmedBatch && sameGov && sameDist;
        });

        if (strongMatches.length === 1 && exactNameHits.length === 1) {
          matched = strongMatches[0];
          reason = 'مطابقة عبر الاسم ورقم الدفعة (تحديث دون تكرار عند اختلاف العزلة أو العنوان الفرعي)';
        } else {
          for (const h of exactNameHits) {
            candidateMap.set(h.id, {
              contact: h,
              reason: 'تطابق في الاسم مع اختلاف العنوان أو عدم تأكيد الدفعة — يرجى المقارنة اليدوية',
            });
          }
          reason = 'تطابق الاسم مع عدم اليقين أو اختلاف البيانات — يرجى المراجعة والمقارنة اليدوية';
        }
      } else {
        const similarHits = existingContacts.filter((c) => {
          const sim = similarityScore(c.name, record.name);
          if (sim < 0.8) return false;
          const rBatch = normalizeArabicText(record.batchNumber);
          const eBatch = normalizeArabicText(c.batchNumber);
          return !rBatch || !eBatch || rBatch === eBatch;
        });
        if (similarHits.length > 0) {
          for (const h of similarHits.slice(0, 5)) {
            candidateMap.set(h.id, {
              contact: h,
              reason: 'اسم مشابه في الدليل — يرجى المقارنة بين البيانات القديمة والجديدة',
            });
          }
          reason = 'أسماء متشابهة — لا يُعتمد تلقائياً؛ يرجى المراجعة والاختيار اليدوي';
        }
      }
    }

    let action: ImportRowAction;
    if (
      record.unconfirmedLocationText ||
      record.addressNeedsReview ||
      candidateMap.size > 1 ||
      (candidateMap.size === 1 && !matched)
    ) {
      action = 'review';
      if (!reason) {
        reason = record.reviewReason || 'بيانات غير مكتملة أو غير مؤكدة — تحتاج مراجعة يدوية';
      }
    } else if (matched) {
      const preview = computeMergedContactFields(matched, record, strategy);
      if (preview.hasAnyChange) {
        action = 'update';
        duplicateCount++;
      } else {
        action = 'unchanged';
        duplicateCount++;
        reason = 'البيانات مطابقة تماماً دون تغيير';
      }
    } else {
      action = 'create';
      reason = 'جهة اتصال جديدة';
    }

    if (crossSheetDuplicate) {
      reason = `${reason} (تم دمج التكرار بين الصفحات: ${sourceSheets.join('، ')})`;
    } else if (wasInFileDuplicate) {
      reason = `${reason} (تم دمج تكرار داخل الملف)`;
    }

    const merged = computeMergedContactFields(matched, record, strategy);
    items.push({
      rowIndex: record.rowIndex,
      sheetName: record.sheetName,
      sourceSheets,
      record,
      action,
      matchedContact: matched,
      candidates: Array.from(candidateMap.values()),
      reason,
      wasInFileDuplicate,
      crossSheetDuplicate,
      mergedPreview: {
        name: merged.name,
        batchNumber: merged.batchNumber,
        country: merged.country,
        governorate: merged.governorate,
        district: merged.district,
        subDistrict: merged.subDistrict,
        village: merged.village,
        street: merged.street,
        block: merged.block,
        phones: merged.phones,
        addedPhonesCount: merged.addedPhonesCount,
        ...(merged.social ? { social: merged.social } : {}),
        customFields: merged.customFields,
      },
    });
  }

  return recalculatePlanSummary(items, duplicateCount, inFileDuplicateCount);
}

export function recalculatePlanSummary(
  items: ImportPlanItem[],
  inFileOrDetectedDupes?: number,
  inFileDupesCount = 0
): ImportPlanSummary {
  let newCount = 0;
  let updateCount = 0;
  let unchangedCount = 0;
  let reviewCount = 0;

  for (const item of items) {
    if (item.action === 'create') newCount++;
    else if (item.action === 'update') updateCount++;
    else if (item.action === 'unchanged') unchangedCount++;
    else if (item.action === 'review') reviewCount++;
  }

  const computedMatchedDupes = items.filter(
    (i) => i.action === 'update' || i.action === 'unchanged'
  ).length;
  const dupes =
    inFileOrDetectedDupes !== undefined
      ? inFileOrDetectedDupes
      : computedMatchedDupes + inFileDupesCount;

  return {
    totalParsed: items.length,
    newCount,
    updateCount,
    unchangedCount,
    duplicateCount: dupes,
    inFileDuplicateCount: inFileDupesCount,
    reviewCount,
    items,
  };
}
