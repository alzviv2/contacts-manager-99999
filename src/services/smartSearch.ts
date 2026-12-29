import {
  normalizeGovernorateName,
  toAsciiDigits,
} from '../data/yemenData';
import type { Contact, DisplayPreferences } from '../types/contact';

interface SearchFilters {
  filterBatch?: string;
  filterGovernorate?: string;
  filterDistrict?: string;
  filterSubDistrict?: string;
}

interface SearchIndexedContact {
  contact: Contact;
  nameBase: string;
  nameRelaxed: string;
  nameSpaceless: string;
  nameWordsBase: string[];
  nameWordsRelaxed: string[];
  nameSearchTokens: string[];
  batchNorm: string;
  govBase: string;
  govRelaxed: string;
  distBase: string;
  distRelaxed: string;
  subDistBase: string;
  subDistRelaxed: string;
  villageBase: string;
  villageRelaxed: string;
  streetBase: string;
  streetRelaxed: string;
  blockBase: string;
  blockRelaxed: string;
  geoFieldsBase: string[];
  geoFieldsRelaxed: string[];
  compoundAddressBase: string;
  compoundAddressRelaxed: string;
  addressWordsRelaxed: string[];
  customFieldsRelaxed: string;
  customFieldsWordsRelaxed: string[];
  allWordsRelaxed: string[];
  phoneForms: string[];
  tsRecent: number;
  govCanonicalNorm: string;
  batchPriority: number;
  nameSortRank: number;
}

const ARABIC_DIACRITICS_REGEX = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const INVISIBLE_MARKS_REGEX = /[\u200B-\u200F\u202A-\u202E\uFEFF]/g;
const SEPARATOR_CHARS_REGEX = /[/\\,،.\-_()[\]:;"'«»]+/g;

export function normalizeBatchNumber(raw: unknown): string {
  return toAsciiDigits(String(raw ?? ''))
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .replace(/\s+/g, '')
    .trim();
}

export function normalizeSearchBase(input: string): string {
  if (!input) return '';
  return toAsciiDigits(String(input))
    .replace(INVISIBLE_MARKS_REGEX, '')
    .replace(ARABIC_DIACRITICS_REGEX, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(SEPARATOR_CHARS_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function normalizeCompoundArabicSpacing(text: string): string {
  if (!text) return '';
  return text
    .replace(/(^|\s)عبد\s+(ال\S+|الله|ربه)(?=\s|$)/g, '$1عبد$2')
    .replace(/(^|\s)ابو\s+(\S+)(?=\s|$)/g, '$1ابو$2')
    .replace(/(^|\s)ذو\s+(يزن)(?=\s|$)/g, '$1ذو$2')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeSearchRelaxed(input: string): string {
  const base = normalizeSearchBase(input);
  if (!base) return '';
  const noHamza = base.replace(/\u0621/g, '');
  return normalizeCompoundArabicSpacing(noHamza);
}

function stripDefiniteAl(token: string): string {
  if (token.length >= 4 && token.startsWith('ال')) {
    return token.slice(2);
  }
  return token;
}

function expandCompoundToken(token: string): string[] {
  const out = [token];
  const abdMatch = token.match(/^عبد(ال.+|الله|ربه)$/);
  if (abdMatch) {
    out.push('عبد', abdMatch[1]);
  }
  const abuMatch = token.match(/^ابو(.{2,})$/);
  if (abuMatch) {
    out.push('ابو', abuMatch[1]);
  }
  const alStripped = stripDefiniteAl(token);
  if (alStripped !== token) {
    out.push(alStripped);
  }
  return out;
}

function tokenizeNormalized(text: string): string[] {
  if (!text) return [];
  return text.split(' ').filter(Boolean);
}

function buildStoredPhoneDigitForms(rawPhones: string[]): string[] {
  const forms = new Set<string>();
  for (const raw of rawPhones) {
    const ascii = toAsciiDigits(String(raw || ''))
      .replace(INVISIBLE_MARKS_REGEX, '')
      .trim();
    if (!ascii) continue;
    const digits = ascii.replace(/\D/g, '');
    if (!digits) continue;
    forms.add(digits);

    let stripped00 = digits;
    if (stripped00.startsWith('00')) {
      stripped00 = stripped00.slice(2);
      if (stripped00) forms.add(stripped00);
    }

    if (stripped00.startsWith('967') && stripped00.length >= 10) {
      const local = stripped00.slice(3);
      if (local) {
        forms.add(local);
        if (!local.startsWith('0') && local.length === 9) {
          forms.add(`0${local}`);
        }
      }
    } else if (stripped00.startsWith('0') && stripped00.length >= 9) {
      const withoutZero = stripped00.slice(1);
      if (withoutZero) {
        forms.add(withoutZero);
        if (withoutZero.length === 9 && withoutZero.startsWith('7')) {
          forms.add(`967${withoutZero}`);
        }
      }
    } else if (stripped00.length === 9 && stripped00.startsWith('7')) {
      forms.add(`0${stripped00}`);
      forms.add(`967${stripped00}`);
    }
  }
  return Array.from(forms);
}

function buildQueryPhoneDigitForms(digits: string): string[] {
  const forms = new Set<string>();
  if (!digits) return [];
  forms.add(digits);
  let working = digits;
  if (working.startsWith('00')) {
    working = working.slice(2);
    if (working) forms.add(working);
  }
  if (working.startsWith('967') && working.length >= 5) {
    const local = working.slice(3);
    if (local) {
      forms.add(local);
      if (local.startsWith('7')) forms.add(`0${local}`);
    }
  }
  if (working.startsWith('0') && working.length >= 3) {
    const withoutZero = working.slice(1);
    if (withoutZero) forms.add(withoutZero);
  }
  return Array.from(forms);
}

const MAX_FAST_DP = 64;
const dpRow0 = new Int32Array(MAX_FAST_DP);
const dpRow1 = new Int32Array(MAX_FAST_DP);
const dpRow2 = new Int32Array(MAX_FAST_DP);

function boundedDamerauDistance(a: string, b: string, maxDist: number): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (a === b) return 0;
  if (lenA === 0) return lenB <= maxDist ? lenB : maxDist + 1;
  if (lenB === 0) return lenA <= maxDist ? lenA : maxDist + 1;

  // Guaranteed mathematical lower bound: each char in `a` absent from `b` needs >= 1 edit
  let missing = 0;
  for (let i = 0; i < lenA; i++) {
    if (b.indexOf(a[i]) === -1) {
      missing++;
      if (missing > maxDist) return maxDist + 1;
    }
  }

  if (lenA < MAX_FAST_DP && lenB < MAX_FAST_DP) {
    let prevPrev = dpRow0;
    let prev = dpRow1;
    let curr = dpRow2;
    for (let j = 0; j <= lenB; j++) prev[j] = j;

    for (let i = 1; i <= lenA; i++) {
      curr[0] = i;
      let rowMin = i;
      const chA = a[i - 1];
      for (let j = 1; j <= lenB; j++) {
        const chB = b[j - 1];
        const cost = chA === chB ? 0 : 1;
        let val = prev[j] + 1;
        const ins = curr[j - 1] + 1;
        if (ins < val) val = ins;
        const sub = prev[j - 1] + cost;
        if (sub < val) val = sub;
        if (i > 1 && j > 1 && chA === b[j - 2] && a[i - 2] === chB) {
          const trans = prevPrev[j - 2] + 1;
          if (trans < val) val = trans;
        }
        curr[j] = val;
        if (val < rowMin) rowMin = val;
      }
      if (rowMin > maxDist) return maxDist + 1;
      const tmp = prevPrev;
      prevPrev = prev;
      prev = curr;
      curr = tmp;
    }
    return prev[lenB];
  }

  const dp: number[][] = Array.from({ length: lenA + 1 }, () =>
    new Array<number>(lenB + 1).fill(0)
  );
  for (let i = 0; i <= lenA; i++) dp[i][0] = i;
  for (let j = 0; j <= lenB; j++) dp[0][j] = j;

  for (let i = 1; i <= lenA; i++) {
    let rowMin = maxDist + 1;
    const chA = a[i - 1];
    for (let j = 1; j <= lenB; j++) {
      const chB = b[j - 1];
      const cost = chA === chB ? 0 : 1;
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && chA === b[j - 2] && a[i - 2] === chB) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }

  return dp[lenA][lenB];
}

function allowedTypoDistance(qTok: string, targetTok: string): number {
  const maxLen = Math.max(qTok.length, targetTok.length);
  if (maxLen <= 3) return 0;
  if (maxLen === 4) {
    if (qTok[0] !== targetTok[0] && qTok[qTok.length - 1] !== targetTok[targetTok.length - 1]) {
      return 0;
    }
    return 1;
  }
  if (maxLen <= 6) return 1;
  return 2;
}

function buildSearchIndexedContact(
  contact: Contact,
  govNormCache?: Map<string, string>
): SearchIndexedContact {
  const nameBase = normalizeSearchBase(contact.name);
  const nameRelaxed = normalizeSearchRelaxed(contact.name);
  const nameWordsBase = tokenizeNormalized(nameBase);
  const nameWordsRelaxed = tokenizeNormalized(nameRelaxed);

  const nameTokenSet = new Set<string>();
  for (const w of nameWordsBase) {
    nameTokenSet.add(w);
    const noHamza = w.replace(/\u0621/g, '');
    if (noHamza) nameTokenSet.add(noHamza);
  }
  for (const w of nameWordsRelaxed) {
    for (const exp of expandCompoundToken(w)) {
      nameTokenSet.add(exp);
    }
  }

  const govBase = normalizeSearchBase(contact.governorate);
  const govRelaxed = normalizeSearchRelaxed(contact.governorate);
  const distBase = normalizeSearchBase(contact.district);
  const distRelaxed = normalizeSearchRelaxed(contact.district);
  const subDistBase = normalizeSearchBase(contact.subDistrict || '');
  const subDistRelaxed = normalizeSearchRelaxed(contact.subDistrict || '');
  const villageBase = normalizeSearchBase(contact.village || '');
  const villageRelaxed = normalizeSearchRelaxed(contact.village || '');
  const streetBase = normalizeSearchBase(contact.street || '');
  const streetRelaxed = normalizeSearchRelaxed(contact.street || '');
  const blockBase = normalizeSearchBase(contact.block || '');
  const blockRelaxed = normalizeSearchRelaxed(contact.block || '');
  const batchNorm = normalizeBatchNumber(contact.batchNumber);

  const geoFieldsBase = [
    govBase,
    distBase,
    subDistBase,
    villageBase,
    streetBase,
    blockBase,
  ].filter(Boolean);

  const geoFieldsRelaxed = [
    govRelaxed,
    distRelaxed,
    subDistRelaxed,
    villageRelaxed,
    streetRelaxed,
    blockRelaxed,
  ].filter(Boolean);

  const compoundPartsBase = [
    normalizeSearchBase(contact.country || ''),
    ...geoFieldsBase,
  ].filter(Boolean);
  const compoundPartsRelaxed = [
    normalizeSearchRelaxed(contact.country || ''),
    ...geoFieldsRelaxed,
  ].filter(Boolean);

  const compoundAddressBase = compoundPartsBase.join(' ');
  const compoundAddressRelaxed = compoundPartsRelaxed.join(' ');

  const addrTokenSet = new Set<string>();
  for (const part of geoFieldsRelaxed) {
    for (const w of tokenizeNormalized(part)) {
      for (const exp of expandCompoundToken(w)) {
        addrTokenSet.add(exp);
      }
    }
  }

  const customFieldParts: string[] = [];
  const customFieldTokenSet = new Set<string>();
  for (const cf of contact.customFields || []) {
    const lRelax = normalizeSearchRelaxed(cf.label || '');
    const vRelax = normalizeSearchRelaxed(cf.value || '');
    if (lRelax) {
      customFieldParts.push(lRelax);
      for (const w of tokenizeNormalized(lRelax)) {
        for (const exp of expandCompoundToken(w)) {
          customFieldTokenSet.add(exp);
        }
      }
    }
    if (vRelax) {
      customFieldParts.push(vRelax);
      for (const w of tokenizeNormalized(vRelax)) {
        for (const exp of expandCompoundToken(w)) {
          customFieldTokenSet.add(exp);
        }
      }
    }
  }
  const customFieldsRelaxed = customFieldParts.join(' ');

  const allWordsSet = new Set<string>([...nameTokenSet, ...addrTokenSet, ...customFieldTokenSet]);
  if (batchNorm) allWordsSet.add(batchNorm);
  if (contact.social?.email) {
    for (const w of tokenizeNormalized(normalizeSearchBase(contact.social.email))) {
      allWordsSet.add(w);
    }
  }

  const phoneInputs = [
    ...(Array.isArray(contact.phones) ? contact.phones : []),
    ...(Array.isArray(contact.normalizedPhones) ? contact.normalizedPhones : []),
    contact.social?.whatsapp || '',
  ];
  const phoneForms = buildStoredPhoneDigitForms(phoneInputs);

  let govCanonicalNorm = govNormCache?.get(contact.governorate);
  if (govCanonicalNorm === undefined) {
    govCanonicalNorm = normalizeSearchRelaxed(
      normalizeGovernorateName(contact.governorate) || contact.governorate
    );
    govNormCache?.set(contact.governorate, govCanonicalNorm);
  }
  const batchPriority = DEFAULT_BATCH_PRIORITY.get(batchNorm) ?? 100;

  return {
    contact,
    nameBase,
    nameRelaxed,
    nameSpaceless: nameRelaxed.replace(/\s+/g, ''),
    nameWordsBase,
    nameWordsRelaxed,
    nameSearchTokens: Array.from(nameTokenSet),
    batchNorm,
    govBase,
    govRelaxed,
    distBase,
    distRelaxed,
    subDistBase,
    subDistRelaxed,
    villageBase,
    villageRelaxed,
    streetBase,
    streetRelaxed,
    blockBase,
    blockRelaxed,
    geoFieldsBase,
    geoFieldsRelaxed,
    compoundAddressBase,
    compoundAddressRelaxed,
    addressWordsRelaxed: Array.from(addrTokenSet),
    customFieldsRelaxed,
    customFieldsWordsRelaxed: Array.from(customFieldTokenSet),
    allWordsRelaxed: Array.from(allWordsSet),
    phoneForms,
    tsRecent: Math.max(contact.updatedAt || 0, contact.createdAt || 0),
    govCanonicalNorm,
    batchPriority,
    nameSortRank: 0,
  };
}

export function buildContactSearchIndex(contacts: Contact[]): SearchIndexedContact[] {
  const seen = new Set<string>();
  const govNormCache = new Map<string, string>();
  const out: SearchIndexedContact[] = [];
  for (const c of contacts) {
    if (!c || !c.id || seen.has(c.id)) continue;
    seen.add(c.id);
    out.push(buildSearchIndexedContact(c, govNormCache));
  }
  if (out.length > 0) {
    const rankOrder = out
      .slice()
      .sort((a, b) => arabicCollator.compare(a.contact.name, b.contact.name));
    let rank = 0;
    for (let i = 0; i < rankOrder.length; i++) {
      if (
        i > 0 &&
        arabicCollator.compare(rankOrder[i - 1].contact.name, rankOrder[i].contact.name) !== 0
      ) {
        rank += 1;
      }
      rankOrder[i].nameSortRank = rank;
    }
  }
  return out;
}

const NUMERIC_OR_PHONE_TOKEN_REGEX = /^[\d\s+\-().\u200E\u200F]+$/;

type TokenKind =
  | 'exact_name_word'
  | 'prefix_name_word'
  | 'substr_name'
  | 'exact_phone'
  | 'prefix_phone'
  | 'substr_phone'
  | 'exact_batch'
  | 'exact_geo_word'
  | 'prefix_geo_word'
  | 'substr_geo'
  | 'fuzzy';

interface TokenMatchResult {
  kind: TokenKind;
  edits: number;
  inName: boolean;
  inGeo: boolean;
  inPhone: boolean;
  inBatch: boolean;
}

function matchNumericToken(
  rawNumeric: string,
  entry: SearchIndexedContact,
  isSingleTokenQuery: boolean
): TokenMatchResult | null {
  const digits = toAsciiDigits(rawNumeric).replace(/\D/g, '');
  if (!digits) return null;
  const qForms = buildQueryPhoneDigitForms(digits);

  const batchExact = entry.batchNorm === digits;
  const phoneExact = entry.phoneForms.some((pf) => qForms.some((qf) => pf === qf));
  if (phoneExact) {
    return {
      kind: 'exact_phone',
      edits: 0,
      inName: false,
      inGeo: false,
      inPhone: true,
      inBatch: batchExact,
    };
  }
  if (batchExact) {
    return {
      kind: 'exact_batch',
      edits: 0,
      inName: false,
      inGeo: false,
      inPhone: false,
      inBatch: true,
    };
  }

  // Require >= 2 digits for phone prefix; require >= 3 digits for interior phone substring
  const phonePrefix =
    digits.length >= 2 &&
    entry.phoneForms.some((pf) => qForms.some((qf) => qf.length >= 2 && pf.startsWith(qf)));
  if (phonePrefix) {
    return {
      kind: 'prefix_phone',
      edits: 0,
      inName: false,
      inGeo: false,
      inPhone: true,
      inBatch: false,
    };
  }

  const phoneSubstr =
    digits.length >= 3 &&
    entry.phoneForms.some((pf) => qForms.some((qf) => qf.length >= 3 && pf.includes(qf)));
  if (phoneSubstr) {
    return {
      kind: 'substr_phone',
      edits: 0,
      inName: false,
      inGeo: false,
      inPhone: true,
      inBatch: false,
    };
  }

  if ((digits.length >= 2 || !isSingleTokenQuery) && entry.addressWordsRelaxed.some((w) => w === digits)) {
    return {
      kind: 'exact_geo_word',
      edits: 0,
      inName: false,
      inGeo: true,
      inPhone: false,
      inBatch: false,
    };
  }

  if (!isSingleTokenQuery && entry.batchNorm.startsWith(digits) && digits.length >= 2) {
    return {
      kind: 'exact_batch',
      edits: 0,
      inName: false,
      inGeo: false,
      inPhone: false,
      inBatch: true,
    };
  }

  if (entry.customFieldsWordsRelaxed.some((w) => w === digits || (digits.length >= 3 && w.includes(digits)))) {
    return {
      kind: 'substr_geo',
      edits: 0,
      inName: false,
      inGeo: false,
      inPhone: false,
      inBatch: false,
    };
  }

  return null;
}

function matchTextToken(
  qTokRelaxed: string,
  qTokStrippedAl: string,
  entry: SearchIndexedContact
): TokenMatchResult | null {
  if (!qTokRelaxed) return null;
  const isSingleChar = qTokRelaxed.length === 1;

  // 1. Exact word in name
  if (
    entry.nameWordsRelaxed.includes(qTokRelaxed) ||
    entry.nameSearchTokens.includes(qTokRelaxed) ||
    (qTokStrippedAl !== qTokRelaxed && entry.nameSearchTokens.includes(qTokStrippedAl))
  ) {
    return {
      kind: 'exact_name_word',
      edits: 0,
      inName: true,
      inGeo: false,
      inPhone: false,
      inBatch: false,
    };
  }

  // 2. Prefix of word in name
  if (
    entry.nameSearchTokens.some((w) => w.startsWith(qTokRelaxed)) ||
    (qTokStrippedAl !== qTokRelaxed &&
      entry.nameSearchTokens.some((w) => w.startsWith(qTokStrippedAl)))
  ) {
    return {
      kind: 'prefix_name_word',
      edits: 0,
      inName: true,
      inGeo: false,
      inPhone: false,
      inBatch: false,
    };
  }

  // 3. Exact word in address / geo
  if (
    entry.addressWordsRelaxed.includes(qTokRelaxed) ||
    (qTokStrippedAl !== qTokRelaxed && entry.addressWordsRelaxed.includes(qTokStrippedAl))
  ) {
    return {
      kind: 'exact_geo_word',
      edits: 0,
      inName: false,
      inGeo: true,
      inPhone: false,
      inBatch: false,
    };
  }

  // 4. Prefix of word in address / geo
  if (
    entry.addressWordsRelaxed.some((w) => w.startsWith(qTokRelaxed)) ||
    (qTokStrippedAl !== qTokRelaxed &&
      entry.addressWordsRelaxed.some((w) => w.startsWith(qTokStrippedAl)))
  ) {
    return {
      kind: 'prefix_geo_word',
      edits: 0,
      inName: false,
      inGeo: true,
      inPhone: false,
      inBatch: false,
    };
  }

  // 5. Substring match inside name or address (require length >= 2 to prevent 1-char noise)
  if (!isSingleChar) {
    if (
      entry.nameRelaxed.includes(qTokRelaxed) ||
      entry.nameSpaceless.includes(qTokRelaxed) ||
      (qTokStrippedAl !== qTokRelaxed && entry.nameRelaxed.includes(qTokStrippedAl))
    ) {
      return {
        kind: 'substr_name',
        edits: 0,
        inName: true,
        inGeo: false,
        inPhone: false,
        inBatch: false,
      };
    }

    if (
      entry.compoundAddressRelaxed.includes(qTokRelaxed) ||
      (qTokStrippedAl !== qTokRelaxed && entry.compoundAddressRelaxed.includes(qTokStrippedAl))
    ) {
      return {
        kind: 'substr_geo',
        edits: 0,
        inName: false,
        inGeo: true,
        inPhone: false,
        inBatch: false,
      };
    }

    if (entry.batchNorm === qTokRelaxed) {
      return {
        kind: 'exact_batch',
        edits: 0,
        inName: false,
        inGeo: false,
        inPhone: false,
        inBatch: true,
      };
    }

    if (entry.customFieldsRelaxed.includes(qTokRelaxed)) {
      return {
        kind: 'substr_geo',
        edits: 0,
        inName: false,
        inGeo: false,
        inPhone: false,
        inBatch: false,
      };
    }
  }

  if (
    entry.customFieldsWordsRelaxed.includes(qTokRelaxed) ||
    entry.customFieldsWordsRelaxed.some((w) => w.startsWith(qTokRelaxed)) ||
    (qTokStrippedAl !== qTokRelaxed &&
      entry.customFieldsWordsRelaxed.some((w) => w.startsWith(qTokStrippedAl)))
  ) {
    return {
      kind: 'prefix_geo_word',
      edits: 0,
      inName: false,
      inGeo: false,
      inPhone: false,
      inBatch: false,
    };
  }

  // 6. Bounded Damerau-Levenshtein typo tolerance on words
  if (qTokRelaxed.length >= 3) {
    let bestEdits = 99;
    let bestInName = false;
    let bestInGeo = false;

    for (const targetWord of entry.nameSearchTokens) {
      const maxD = allowedTypoDistance(qTokRelaxed, targetWord);
      if (maxD > 0) {
        const d = boundedDamerauDistance(qTokRelaxed, targetWord, maxD);
        if (d <= maxD && d < bestEdits) {
          bestEdits = d;
          bestInName = true;
          bestInGeo = false;
        }
      }
      if (qTokStrippedAl !== qTokRelaxed && qTokStrippedAl.length >= 3) {
        const strippedTarget = stripDefiniteAl(targetWord);
        const maxDAl = allowedTypoDistance(qTokStrippedAl, strippedTarget);
        if (maxDAl > 0) {
          const d = boundedDamerauDistance(qTokStrippedAl, strippedTarget, maxDAl);
          if (d <= maxDAl && d < bestEdits) {
            bestEdits = d;
            bestInName = true;
            bestInGeo = false;
          }
        }
      }
    }

    for (const targetWord of entry.addressWordsRelaxed) {
      const maxD = allowedTypoDistance(qTokRelaxed, targetWord);
      if (maxD > 0) {
        const d = boundedDamerauDistance(qTokRelaxed, targetWord, maxD);
        if (d <= maxD && d < bestEdits) {
          bestEdits = d;
          bestInName = false;
          bestInGeo = true;
        }
      }
      if (qTokStrippedAl !== qTokRelaxed && qTokStrippedAl.length >= 3) {
        const strippedTarget = stripDefiniteAl(targetWord);
        const maxDAl = allowedTypoDistance(qTokStrippedAl, strippedTarget);
        if (maxDAl > 0) {
          const d = boundedDamerauDistance(qTokStrippedAl, strippedTarget, maxDAl);
          if (d <= maxDAl && d < bestEdits) {
            bestEdits = d;
            bestInName = false;
            bestInGeo = true;
          }
        }
      }
    }

    if (bestEdits <= 2) {
      return {
        kind: 'fuzzy',
        edits: bestEdits,
        inName: bestInName,
        inGeo: bestInGeo,
        inPhone: false,
        inBatch: false,
      };
    }
  }

  return null;
}

function orderedPrefixInName(queryWords: string[], nameWords: string[]): boolean {
  if (queryWords.length === 0 || queryWords.length > nameWords.length) return false;
  for (let i = 0; i < queryWords.length; i++) {
    if (!nameWords[i].startsWith(queryWords[i])) return false;
  }
  return true;
}

interface ParsedQuery {
  rawTrimmed: string;
  qBase: string;
  qRelaxed: string;
  qSpaceless: string;
  isPureNumericPhone: boolean;
  pureDigits: string;
  tokens: Array<{
    raw: string;
    relaxed: string;
    strippedAl: string;
    isNumeric: boolean;
  }>;
}

function parseSearchQuery(rawQuery: string): ParsedQuery | null {
  const rawTrimmed = rawQuery.trim();
  if (!rawTrimmed) return null;

  const asciiRaw = toAsciiDigits(rawTrimmed).replace(INVISIBLE_MARKS_REGEX, '').trim();
  const pureDigits = asciiRaw.replace(/\D/g, '');
  const isPureNumericPhone =
    pureDigits.length > 0 && NUMERIC_OR_PHONE_TOKEN_REGEX.test(asciiRaw);

  const qBase = normalizeSearchBase(rawTrimmed);
  const qRelaxed = normalizeSearchRelaxed(rawTrimmed);
  const qSpaceless = qRelaxed.replace(/\s+/g, '');

  const rawTokens = isPureNumericPhone
    ? [asciiRaw]
    : tokenizeNormalized(qRelaxed);

  const tokens = rawTokens
    .map((tok) => {
      const isNum = NUMERIC_OR_PHONE_TOKEN_REGEX.test(tok) && /\d/.test(tok);
      return {
        raw: tok,
        relaxed: tok,
        strippedAl: isNum ? tok : stripDefiniteAl(tok),
        isNumeric: isNum,
      };
    })
    .filter((t) => t.relaxed.length > 0);

  if (tokens.length === 0) return null;

  return {
    rawTrimmed,
    qBase,
    qRelaxed,
    qSpaceless,
    isPureNumericPhone,
    pureDigits,
    tokens,
  };
}

function scoreIndexedContact(
  entry: SearchIndexedContact,
  parsed: ParsedQuery
): number | null {
  // Fast path & exact full-field checks
  if (parsed.isPureNumericPhone) {
    const res = matchNumericToken(parsed.rawTrimmed, entry, true);
    if (!res) return null;
    if (res.kind === 'exact_phone') return 20;
    if (res.kind === 'exact_batch') return 30;
    if (res.kind === 'prefix_phone') return 150;
    if (res.kind === 'substr_phone') return 280;
    if (res.kind === 'exact_geo_word') return 310;
    return 330;
  }

  // Check whole-query exact/prefix matches first (preserves exact rank tiers)
  if (entry.nameBase === parsed.qBase) return 10;
  if (
    entry.nameRelaxed === parsed.qRelaxed ||
    (parsed.qSpaceless.length >= 4 && entry.nameSpaceless === parsed.qSpaceless)
  ) {
    return 15;
  }

  const singleTokenQuery = parsed.tokens.length === 1;
  const results: TokenMatchResult[] = [];

  for (const tok of parsed.tokens) {
    const hit = tok.isNumeric
      ? matchNumericToken(tok.raw, entry, singleTokenQuery)
      : matchTextToken(tok.relaxed, tok.strippedAl, entry);
    if (!hit) return null; // Every query token must match
    results.push(hit);
  }

  const hasFuzzy = results.some((r) => r.kind === 'fuzzy');
  const totalEdits = results.reduce((acc, r) => acc + r.edits, 0);

  if (!hasFuzzy) {
    // Check exact full geo field match
    if (entry.geoFieldsBase.includes(parsed.qBase)) return 40;
    if (entry.geoFieldsRelaxed.includes(parsed.qRelaxed)) return 45;

    // Exact first name word match (ranks ahead of longer words sharing prefix like أحمد vs أحمدية)
    if (entry.nameWordsBase.length > 0 && entry.nameWordsBase[0] === parsed.qBase) {
      return 80;
    }
    if (entry.nameWordsRelaxed.length > 0 && entry.nameWordsRelaxed[0] === parsed.qRelaxed) {
      return 85;
    }

    // Prefix on full name
    if (entry.nameBase.startsWith(parsed.qBase)) return 100;
    if (
      entry.nameRelaxed.startsWith(parsed.qRelaxed) ||
      (parsed.qSpaceless.length >= 3 && entry.nameSpaceless.startsWith(parsed.qSpaceless))
    ) {
      return 110;
    }

    // Ordered multi-word prefix on name (e.g. "احمد مح" -> "أحمد محمد")
    const textTokens = parsed.tokens.filter((t) => !t.isNumeric).map((t) => t.relaxed);
    if (
      textTokens.length === parsed.tokens.length &&
      orderedPrefixInName(textTokens, entry.nameWordsRelaxed)
    ) {
      return 120;
    }

    // First word of name starts with single token
    if (
      singleTokenQuery &&
      entry.nameWordsRelaxed.length > 0 &&
      entry.nameWordsRelaxed[0].startsWith(parsed.tokens[0].relaxed)
    ) {
      return 125;
    }

    // Prefix on geo field
    if (entry.geoFieldsRelaxed.some((g) => g.startsWith(parsed.qRelaxed))) {
      return 180;
    }

    // All tokens matched inside name (any order)
    if (results.every((r) => r.inName)) {
      if (results.some((r) => r.kind === 'substr_name')) return 240;
      if (results.some((r) => r.kind === 'prefix_name_word')) return 225;
      return 210;
    }

    // All tokens matched inside geo/address
    if (results.every((r) => r.inGeo)) {
      return 310;
    }

    // Combined cross-field match (e.g. Name + Governorate, Name + Batch, Name + Phone)
    const startsWithFirstName =
      entry.nameWordsRelaxed.length > 0 &&
      parsed.tokens.some(
        (t) => !t.isNumeric && entry.nameWordsRelaxed[0].startsWith(t.relaxed)
      );
    const hasName = results.some((r) => r.inName);
    if (hasName && startsWithFirstName) return 340;
    if (hasName) return 355;
    return 370;
  }

  // Fuzzy bucket (strictly below all exact/prefix/partial/cross-field matches)
  const allFuzzyInName = results.every((r) => r.inName);
  const nonNamePenalty = allFuzzyInName ? 0 : 15;
  return 500 + totalEdits * 20 + nonNamePenalty;
}

const DEFAULT_BATCH_PRIORITY = new Map<string, number>([
  ['41', 0],
  ['40', 1],
]);

const arabicCollator = new Intl.Collator('ar', {
  sensitivity: 'base',
  numeric: true,
});

function compareIndexedContactsDefault(
  a: SearchIndexedContact,
  b: SearchIndexedContact,
  sortOrder: DisplayPreferences['sortOrder'],
  filterBatch: string
): number {
  if (sortOrder === 'recent') {
    if (b.tsRecent !== a.tsRecent) return b.tsRecent - a.tsRecent;
    return a.nameSortRank - b.nameSortRank;
  }

  if (!filterBatch && a.batchPriority !== b.batchPriority) {
    return a.batchPriority - b.batchPriority;
  }

  const cmp = a.nameSortRank - b.nameSortRank;
  return sortOrder === 'asc' ? cmp : -cmp;
}

interface NormalizedSearchFilters {
  batch: string;
  govNorm: string;
  distNorm: string;
  subNorm: string;
}

function normalizeSearchFilters(filters: SearchFilters): NormalizedSearchFilters {
  const fGov = (filters.filterGovernorate || '').trim();
  const fDist = (filters.filterDistrict || '').trim();
  const fSub = (filters.filterSubDistrict || '').trim();
  return {
    batch: normalizeBatchNumber(filters.filterBatch),
    govNorm: fGov ? normalizeSearchRelaxed(normalizeGovernorateName(fGov) || fGov) : '',
    distNorm: fDist ? normalizeSearchRelaxed(fDist) : '',
    subNorm: fSub ? normalizeSearchRelaxed(fSub) : '',
  };
}

function matchesLocationFilter(
  entry: SearchIndexedContact,
  filters: NormalizedSearchFilters
): boolean {
  if (filters.batch && entry.batchNorm !== filters.batch) {
    return false;
  }
  if (filters.govNorm && entry.govCanonicalNorm !== filters.govNorm) {
    return false;
  }
  if (filters.distNorm && entry.distRelaxed !== filters.distNorm) {
    return false;
  }
  if (filters.subNorm && entry.subDistRelaxed !== filters.subNorm) {
    return false;
  }
  return true;
}

export function searchIndexedContacts(
  index: SearchIndexedContact[],
  rawQuery: string,
  filters: SearchFilters,
  sortOrder: DisplayPreferences['sortOrder']
): Contact[] {
  const parsed = parseSearchQuery(rawQuery);
  const normFilters = normalizeSearchFilters(filters);
  const filterBatch = normFilters.batch;

  if (!parsed) {
    const filtered: SearchIndexedContact[] = [];
    for (const entry of index) {
      if (matchesLocationFilter(entry, normFilters)) {
        filtered.push(entry);
      }
    }
    filtered.sort((a, b) => compareIndexedContactsDefault(a, b, sortOrder, filterBatch));
    return filtered.map((e) => e.contact);
  }

  const scored: Array<{ entry: SearchIndexedContact; bucket: number }> = [];
  for (const entry of index) {
    if (!matchesLocationFilter(entry, normFilters)) continue;
    const bucket = scoreIndexedContact(entry, parsed);
    if (bucket !== null) {
      scored.push({ entry, bucket });
    }
  }

  scored.sort((a, b) => {
    if (a.bucket !== b.bucket) return a.bucket - b.bucket;
    return compareIndexedContactsDefault(a.entry, b.entry, sortOrder, filterBatch);
  });

  return scored.map((s) => s.entry.contact);
}
