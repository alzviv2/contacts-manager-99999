import type * as XLSXTypes from 'xlsx';
import {
  DJIBOUTI_DISTRICTS,
  DJIBOUTI_GOVERNORATES,
  PALESTINE_DISTRICTS,
  PALESTINE_GOVERNORATES,
  YEMEN_GOVERNORATES,
  cleanAddressSegment,
  normalizeArabicGeoKey,
  normalizeCountryName,
  normalizeGovernorateName,
  normalizePhoneNumber,
  toAsciiDigits,
} from '../data/yemenData';
import type { Contact } from '../types/contact';
import { downloadBlobFile } from '../utils/browserHelpers';

export type ExportFormat = 'xlsx' | 'csv' | 'vcf' | 'html';

const UNIFIED_EXPORT_HEADERS = [
  'الاسم',
  'المحافظة',
  'المديرية',
  'العزلة / المنطقة',
  'القرية / الحي',
  'الشارع',
  'رقم الهاتف 1',
  'رقم الهاتف 2',
  'رقم الهاتف 3',
  'الدفعة',
] as const;

function sanitizeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'contacts';
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeCsvCell(text: string): string {
  const safe = text.replace(/"/g, '""');
  return `"${safe}"`;
}

function getUnifiedPhoneSlots(c: Contact): [string, string, string] {
  const cleaned = (c.phones || []).map((p) => p.trim()).filter(Boolean);
  const p1 = cleaned[0] || '';
  const p2 = cleaned[1] || '';
  const p3 = cleaned.length > 3 ? cleaned.slice(2).join(' | ') : cleaned[2] || '';
  return [p1, p2, p3];
}

function buildUnifiedRowCells(c: Contact): string[] {
  const [p1, p2, p3] = getUnifiedPhoneSlots(c);
  return [
    (c.name || '').trim(),
    cleanAddressSegment(c.governorate || ''),
    cleanAddressSegment(c.district || ''),
    cleanAddressSegment(c.subDistrict || ''),
    cleanAddressSegment(c.village || ''),
    cleanAddressSegment(c.street || ''),
    p1,
    p2,
    p3,
    (c.batchNumber || '').trim(),
  ];
}

function formatContactFullAddress(c: Contact): string {
  return [
    c.governorate,
    c.district,
    c.subDistrict || '',
    c.street || '',
    c.village,
  ]
    .map((part) => cleanAddressSegment(part || ''))
    .filter((part, idx, arr) => part.length > 0 && (idx === 0 || part !== arr[idx - 1]))
    .join(' - ');
}

function formatContactPhonesForExport(c: Contact): string {
  return (c.phones || [])
    .map((p) => p.trim())
    .filter(Boolean)
    .join(' | ');
}

function formatCustomFieldsForExport(c: Contact): string {
  return (c.customFields || [])
    .filter((f) => f && f.label.trim())
    .map((f) => (f.value.trim() ? `${f.label.trim()}: ${f.value.trim()}` : f.label.trim()))
    .join(' | ');
}

type VcfVersion = '2.1' | '3.0' | '4.0';

function resolveCountryForPhoneExport(
  country?: string,
  governorate?: string,
  district?: string
): 'اليمن' | 'فلسطين' | 'جيبوتي' | '' {
  const normCountry = normalizeCountryName(country || '');
  if (normCountry === 'اليمن' || normCountry === 'فلسطين' || normCountry === 'جيبوتي') {
    return normCountry;
  }

  const normGov = normalizeArabicGeoKey(normalizeGovernorateName(governorate || '') || governorate || '');
  if (
    normGov === normalizeArabicGeoKey('فلسطين') ||
    PALESTINE_GOVERNORATES.some((g) => normalizeArabicGeoKey(g) === normGov)
  ) {
    return 'فلسطين';
  }
  if (
    normGov === normalizeArabicGeoKey('جيبوتي') ||
    DJIBOUTI_GOVERNORATES.some((g) => normalizeArabicGeoKey(g) === normGov)
  ) {
    return 'جيبوتي';
  }
  if (YEMEN_GOVERNORATES.some((g) => normalizeArabicGeoKey(g) === normGov)) {
    return 'اليمن';
  }

  const normDist = normalizeArabicGeoKey(district || '');
  if (normDist) {
    for (const dList of Object.values(DJIBOUTI_DISTRICTS)) {
      if (dList.some((d) => normalizeArabicGeoKey(d) === normDist)) return 'جيبوتي';
    }
    for (const dList of Object.values(PALESTINE_DISTRICTS)) {
      if (dList.some((d) => normalizeArabicGeoKey(d) === normDist)) return 'فلسطين';
    }
  }

  return '';
}

/**
 * Normalizes phone numbers for VCF / WhatsApp export based on the contact's selected country:
 * - Converts Eastern Arabic / Persian digits (٠-٩, ۰-۹) to Western (0-9).
 * - Never duplicates an existing international country prefix (+967, +970, +253, etc.).
 * - Applies +967 for اليمن, +970 for فلسطين, and +253 for جيبوتي when the number is local.
 * - Never adds Yemen's +967 code to Palestine or Djibouti numbers.
 */
export function formatPhoneForWhatsAppVCard(
  phone: string,
  country?: string,
  governorate?: string,
  district?: string
): string {
  if (!phone) return '';
  const westernDigits = toAsciiDigits(phone);
  let cleaned = westernDigits.replace(/[^\d+]/g, '').trim();
  if (!cleaned) return phone.trim();

  if (cleaned.startsWith('00')) {
    cleaned = '+' + cleaned.slice(2);
  }

  // Already an international number starting with '+': prevent duplicate country codes
  if (cleaned.startsWith('+')) {
    if (/^\+967967\d{8,9}$/.test(cleaned)) return `+${cleaned.slice(4)}`;
    if (/^\+970970\d{7,10}$/.test(cleaned)) return `+${cleaned.slice(4)}`;
    if (/^\+972972\d{7,10}$/.test(cleaned)) return `+${cleaned.slice(4)}`;
    if (/^\+253253\d{6,9}$/.test(cleaned)) return `+${cleaned.slice(4)}`;
    return cleaned;
  }

  const resolvedCountry = resolveCountryForPhoneExport(country, governorate, district);

  if (resolvedCountry === 'فلسطين') {
    if (/^(?:970|972)\d{7,10}$/.test(cleaned)) return `+${cleaned}`;
    if (/^0\d{7,10}$/.test(cleaned)) return `+970${cleaned.slice(1)}`;
    if (/^\d{7,10}$/.test(cleaned)) return `+970${cleaned}`;
    return cleaned;
  }

  if (resolvedCountry === 'جيبوتي') {
    if (/^253\d{6,9}$/.test(cleaned)) return `+${cleaned}`;
    if (/^0\d{6,9}$/.test(cleaned)) return `+253${cleaned.slice(1)}`;
    if (/^\d{6,9}$/.test(cleaned)) return `+253${cleaned}`;
    return cleaned;
  }

  if (resolvedCountry === 'اليمن' || country === undefined) {
    if (/^967\d{8,9}$/.test(cleaned)) return `+${cleaned}`;
    if (/^7\d{8}$/.test(cleaned)) return `+967${cleaned}`;
    if (/^07\d{8}$/.test(cleaned)) return `+967${cleaned.slice(1)}`;
    if (resolvedCountry === 'اليمن' && /^0[1-6]\d{6,7}$/.test(cleaned)) {
      return `+967${cleaned.slice(1)}`;
    }
    return cleaned;
  }

  // Unspecified country: preserve existing international prefixes without blindly assuming Yemen
  if (/^(?:967\d{8,9}|970\d{7,10}|972\d{7,10}|253\d{6,9})$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  return cleaned;
}

/**
 * Builds a direct WhatsApp chat URL (https://wa.me/<digits>) supporting
 * country codes (Yemen +967, Palestine +970/+972, Djibouti +253, and international).
 */
export function buildWhatsAppChatUrl(
  phone: string,
  country?: string,
  governorate?: string,
  district?: string
): string {
  if (!phone || !phone.trim()) return '';
  const formatted = formatPhoneForWhatsAppVCard(phone, country, governorate, district);
  const digits = formatted.replace(/\D/g, '');
  return digits ? `https://wa.me/${digits}` : '';
}

/**
 * Builds a direct native WhatsApp app URL (whatsapp://send?phone=<digits>)
 * that launches the WhatsApp app directly without opening WhatsApp Web.
 */
export function buildWhatsAppAppUrl(
  phone: string,
  country?: string,
  governorate?: string,
  district?: string
): string {
  if (!phone || !phone.trim()) return '';
  const formatted = formatPhoneForWhatsAppVCard(phone, country, governorate, district);
  const digits = formatted.replace(/\D/g, '');
  return digits ? `whatsapp://send?phone=${digits}` : '';
}

/**
 * Escapes text values according to vCard 3.0 (RFC 2426) & 4.0 (RFC 6350).
 * Backslashes, commas, and semicolons are escaped with '\'. Newlines become '\n'.
 */
function escapeVCardValue(val: string): string {
  return val
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/**
 * Encodes text into Quoted-Printable format according to vCard 2.1 specs.
 * Encodes non-ASCII (Arabic) bytes and semicolons (;) to =XX and wraps with soft line breaks (=\r\n) at <= 74 chars.
 */
function encodeQuotedPrintable(str: string): string {
  const encoder = new TextEncoder();
  const bytes = encoder.encode(str);
  let result = '';
  let lineLen = 0;

  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    let rep = '';
    if (((b >= 33 && b <= 60) || (b >= 62 && b <= 126)) && b !== 59) {
      rep = String.fromCharCode(b);
    } else {
      rep = '=' + b.toString(16).toUpperCase().padStart(2, '0');
    }

    if (lineLen + rep.length > 74) {
      result += '=\r\n';
      lineLen = 0;
    }
    result += rep;
    lineLen += rep.length;
  }
  return result;
}

/**
 * Folds a vCard line safely according to RFC 2426 / RFC 6350 (folding at <= 75 bytes).
 * CRITICAL: Never breaks in the middle of a multi-byte UTF-8 character!
 */
export function foldVCardLine(line: string, maxBytes = 75): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= maxBytes) return line;

  const chars = Array.from(line);
  let currentLine = '';
  let currentBytes = 0;
  const foldedLines: string[] = [];

  for (const char of chars) {
    const charBytes = encoder.encode(char).length;
    const limit = foldedLines.length === 0 ? maxBytes : maxBytes - 1;
    if (currentBytes + charBytes > limit) {
      foldedLines.push(currentLine);
      currentLine = ' ' + char;
      currentBytes = 1 + charBytes;
    } else {
      currentLine += char;
      currentBytes += charBytes;
    }
  }
  if (currentLine) foldedLines.push(currentLine);
  return foldedLines.join('\r\n');
}

export function buildVcfString(contacts: Contact[], version: VcfVersion = '3.0'): string {
  if (contacts.length === 0) return '';

  const cards = contacts.map((c) => {
    const cleanGov = cleanAddressSegment(c.governorate || '');
    const cleanDist = cleanAddressSegment(c.district || '');
    const cleanSub = cleanAddressSegment(c.subDistrict || '');
    const cleanStreet = cleanAddressSegment(c.street || '');
    const cleanVillage = cleanAddressSegment(c.village || '');
    const adrRegion = [cleanGov, cleanDist, cleanSub]
      .filter(Boolean)
      .join(' - ');
    const fullAddress = formatContactFullAddress(c);
    const customText = formatCustomFieldsForExport(c);
    const normalizedCountry = normalizeCountryName(c.country || '');
    const countryName =
      normalizedCountry === 'اليمن'
        ? 'اليمن'
        : normalizedCountry === 'فلسطين'
        ? 'فلسطين'
        : normalizedCountry === 'جيبوتي'
        ? 'جيبوتي'
        : (c.country || '').trim();

    const noteParts: string[] = [];
    if (c.batchNumber?.trim()) noteParts.push(`الدفعة: ${c.batchNumber.trim()}`);
    if (fullAddress) noteParts.push(`العنوان: ${fullAddress}`);
    if (customText) noteParts.push(`حقول إضافية: ${customText}`);
    const combinedNote = noteParts.join(' — ');

    const rawPhones = (c.phones || []).map((p) => p.trim()).filter(Boolean);
    const formattedPhones: Array<{ raw: string; wa: string }> = [];
    const seenFormattedPhoneKeys = new Set<string>();
    for (const p of rawPhones) {
      const wa = formatPhoneForWhatsAppVCard(p, c.country, c.governorate, c.district);
      const effectiveVal = wa || p;
      const dedupKey = normalizePhoneNumber(effectiveVal) || effectiveVal;
      if (seenFormattedPhoneKeys.has(dedupKey)) continue;
      seenFormattedPhoneKeys.add(dedupKey);
      formattedPhones.push({ raw: p, wa });
    }

    const lines: string[] = [];

    if (version === '2.1') {
      lines.push('BEGIN:VCARD');
      lines.push('VERSION:2.1');
      lines.push(`UID:${c.id}`);

      const encodedName = encodeQuotedPrintable(c.name.trim());
      lines.push(`FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:${encodedName}`);
      lines.push(`N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:;${encodedName};;;`);

      formattedPhones.forEach((p, idx) => {
        const type = idx === 0 ? 'CELL;VOICE;PREF' : 'CELL;VOICE';
        lines.push(`TEL;${type}:${p.wa || p.raw}`);
      });

      if (cleanStreet || cleanVillage || adrRegion || countryName) {
        const encodedStreet = encodeQuotedPrintable(cleanStreet);
        const encodedVillage = encodeQuotedPrintable(cleanVillage);
        const encodedRegion = encodeQuotedPrintable(adrRegion);
        const encodedCountry = encodeQuotedPrintable(countryName);
        lines.push(
          `ADR;HOME;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:;;${encodedStreet};${encodedVillage};${encodedRegion};;${encodedCountry}`
        );
      }

      if (cleanGov) {
        lines.push(`X-GOVERNORATE;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:${encodeQuotedPrintable(cleanGov)}`);
      }
      if (cleanDist) {
        lines.push(`X-DISTRICT;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:${encodeQuotedPrintable(cleanDist)}`);
      }
      if (cleanSub) {
        lines.push(`X-SUBDISTRICT;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:${encodeQuotedPrintable(cleanSub)}`);
      }
      if (cleanVillage) {
        lines.push(`X-VILLAGE;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:${encodeQuotedPrintable(cleanVillage)}`);
      }
      if (cleanStreet) {
        lines.push(`X-STREET;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:${encodeQuotedPrintable(cleanStreet)}`);
      }

      if (c.batchNumber?.trim()) {
        const cleanBatch = c.batchNumber.trim();
        const orgBatch = /^(?:الدفعة|batch)\b/i.test(cleanBatch) ? cleanBatch : `الدفعة ${cleanBatch}`;
        const encodedBatch = encodeQuotedPrintable(orgBatch);
        lines.push(`ORG;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:${encodedBatch}`);
        if (/[^\x20-\x7E]/.test(cleanBatch)) {
          lines.push(`X-BATCH;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:${encodeQuotedPrintable(cleanBatch)}`);
        } else {
          lines.push(`X-BATCH:${cleanBatch}`);
        }
      }

      if (c.social?.email?.trim()) {
        const emailVal = c.social.email.trim();
        if (/[^\x20-\x7E]/.test(emailVal)) {
          lines.push(`EMAIL;INTERNET;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:${encodeQuotedPrintable(emailVal)}`);
        } else {
          lines.push(`EMAIL;INTERNET:${emailVal}`);
        }
      }
      if (c.social?.whatsapp?.trim()) {
        lines.push(
          `X-WHATSAPP:${formatPhoneForWhatsAppVCard(c.social.whatsapp.trim(), c.country, c.governorate) || c.social.whatsapp.trim()}`
        );
      }
      if (c.social?.facebook?.trim()) {
        lines.push(`X-SOCIALPROFILE;TYPE=facebook;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:${encodeQuotedPrintable(c.social.facebook.trim())}`);
      }
      if (c.social?.instagram?.trim()) {
        lines.push(`X-SOCIALPROFILE;TYPE=instagram;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:${encodeQuotedPrintable(c.social.instagram.trim())}`);
      }

      for (const cf of c.customFields || []) {
        if (cf.label.trim()) {
          lines.push(
            `X-CUSTOM;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:${encodeQuotedPrintable(
              `${cf.label.trim()}=${cf.value.trim()}`
            )}`
          );
        }
      }

      if (combinedNote) {
        lines.push(`NOTE;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:${encodeQuotedPrintable(combinedNote)}`);
      }

      lines.push('END:VCARD');
      return lines.join('\r\n');
    }

    if (version === '4.0') {
      lines.push('BEGIN:VCARD');
      lines.push('VERSION:4.0');
      lines.push(`UID:urn:uuid:${c.id}`);
      lines.push(`FN:${escapeVCardValue(c.name.trim())}`);
      lines.push(`N:;${escapeVCardValue(c.name.trim())};;;`);

      formattedPhones.forEach((p, idx) => {
        const type = idx === 0 ? 'cell,voice,pref' : 'cell,voice';
        const val = p.wa || p.raw;
        const digitsOnly = val.replace(/\D/g, '');
        const telVal = val.startsWith('+')
          ? val
          : !val.startsWith('0') && digitsOnly.length >= 10
          ? `+${digitsOnly}`
          : val;
        lines.push(`TEL;TYPE="${type}";VALUE=uri:tel:${telVal}`);
      });

      if (cleanStreet || cleanVillage || adrRegion || countryName) {
        const adrParts = [
          '',
          '',
          escapeVCardValue(cleanStreet),
          escapeVCardValue(cleanVillage),
          escapeVCardValue(adrRegion),
          '',
          escapeVCardValue(countryName),
        ];
        lines.push(`ADR;TYPE=home:;;${adrParts.slice(2).join(';')}`);
      }

      if (cleanGov) {
        lines.push(`X-GOVERNORATE:${escapeVCardValue(cleanGov)}`);
      }
      if (cleanDist) {
        lines.push(`X-DISTRICT:${escapeVCardValue(cleanDist)}`);
      }
      if (cleanSub) {
        lines.push(`X-SUBDISTRICT:${escapeVCardValue(cleanSub)}`);
      }
      if (cleanVillage) {
        lines.push(`X-VILLAGE:${escapeVCardValue(cleanVillage)}`);
      }
      if (cleanStreet) {
        lines.push(`X-STREET:${escapeVCardValue(cleanStreet)}`);
      }

      if (c.batchNumber?.trim()) {
        const cleanBatch = c.batchNumber.trim();
        const orgBatch = /^(?:الدفعة|batch)\b/i.test(cleanBatch) ? cleanBatch : `الدفعة ${cleanBatch}`;
        lines.push(`ORG:${escapeVCardValue(orgBatch)}`);
        lines.push(`X-BATCH:${escapeVCardValue(cleanBatch)}`);
      }

      if (c.social?.email?.trim()) {
        lines.push(`EMAIL:${escapeVCardValue(c.social.email.trim())}`);
      }
      if (c.social?.whatsapp?.trim()) {
        lines.push(
          `X-WHATSAPP:${escapeVCardValue(
            formatPhoneForWhatsAppVCard(c.social.whatsapp.trim(), c.country, c.governorate) ||
              c.social.whatsapp.trim()
          )}`
        );
      }
      if (c.social?.facebook?.trim()) {
        lines.push(`X-SOCIALPROFILE;TYPE=facebook:${escapeVCardValue(c.social.facebook.trim())}`);
      }
      if (c.social?.instagram?.trim()) {
        lines.push(`X-SOCIALPROFILE;TYPE=instagram:${escapeVCardValue(c.social.instagram.trim())}`);
      }

      for (const cf of c.customFields || []) {
        if (cf.label.trim()) {
          lines.push(`X-CUSTOM:${escapeVCardValue(`${cf.label.trim()}=${cf.value.trim()}`)}`);
        }
      }

      if (combinedNote) {
        lines.push(`NOTE:${escapeVCardValue(combinedNote)}`);
      }

      lines.push('END:VCARD');
      return lines.map((l) => foldVCardLine(l)).join('\r\n');
    }

    // Default: version 3.0 (Optimized for WhatsApp, Android, iOS, Google Contacts)
    lines.push('BEGIN:VCARD');
    lines.push('VERSION:3.0');
    lines.push(`UID:${c.id}`);
    lines.push(`FN;CHARSET=UTF-8:${escapeVCardValue(c.name.trim())}`);
    lines.push(`N;CHARSET=UTF-8:;${escapeVCardValue(c.name.trim())};;;`);

    formattedPhones.forEach((p, idx) => {
      const phoneVal = p.wa || p.raw;
      const waDigits = phoneVal.startsWith('+') ? phoneVal.slice(1).replace(/\D/g, '') : '';
      const prefPart = idx === 0 ? ';TYPE=PREF' : '';
      if (waDigits.length >= 9) {
        lines.push(`TEL;TYPE=CELL;TYPE=VOICE${prefPart};waid=${waDigits}:${phoneVal}`);
      } else {
        lines.push(`TEL;TYPE=CELL;TYPE=VOICE${prefPart}:${phoneVal}`);
      }
    });

    if (cleanStreet || cleanVillage || adrRegion || countryName) {
      const adrParts = [
        '',
        '',
        escapeVCardValue(cleanStreet),
        escapeVCardValue(cleanVillage),
        escapeVCardValue(adrRegion),
        '',
        escapeVCardValue(countryName),
      ];
      lines.push(`ADR;TYPE=HOME;CHARSET=UTF-8:${adrParts.join(';')}`);
    }

    if (cleanGov) {
      lines.push(`X-GOVERNORATE;CHARSET=UTF-8:${escapeVCardValue(cleanGov)}`);
    }
    if (cleanDist) {
      lines.push(`X-DISTRICT;CHARSET=UTF-8:${escapeVCardValue(cleanDist)}`);
    }
    if (cleanSub) {
      lines.push(`X-SUBDISTRICT;CHARSET=UTF-8:${escapeVCardValue(cleanSub)}`);
    }
    if (cleanVillage) {
      lines.push(`X-VILLAGE;CHARSET=UTF-8:${escapeVCardValue(cleanVillage)}`);
    }
    if (cleanStreet) {
      lines.push(`X-STREET;CHARSET=UTF-8:${escapeVCardValue(cleanStreet)}`);
    }

    if (c.batchNumber?.trim()) {
      const cleanBatch = c.batchNumber.trim();
      const orgBatch = /^(?:الدفعة|batch)\b/i.test(cleanBatch) ? cleanBatch : `الدفعة ${cleanBatch}`;
      lines.push(`ORG;CHARSET=UTF-8:${escapeVCardValue(orgBatch)}`);
      lines.push(`X-BATCH;CHARSET=UTF-8:${escapeVCardValue(cleanBatch)}`);
    }

    if (c.social?.email?.trim()) {
      lines.push(`EMAIL;TYPE=INTERNET:${escapeVCardValue(c.social.email.trim())}`);
    }
    if (c.social?.whatsapp?.trim()) {
      lines.push(
        `X-WHATSAPP;CHARSET=UTF-8:${escapeVCardValue(
          formatPhoneForWhatsAppVCard(c.social.whatsapp.trim(), c.country, c.governorate) ||
            c.social.whatsapp.trim()
        )}`
      );
    }
    if (c.social?.facebook?.trim()) {
      lines.push(`X-SOCIALPROFILE;TYPE=facebook;CHARSET=UTF-8:${escapeVCardValue(c.social.facebook.trim())}`);
    }
    if (c.social?.instagram?.trim()) {
      lines.push(`X-SOCIALPROFILE;TYPE=instagram;CHARSET=UTF-8:${escapeVCardValue(c.social.instagram.trim())}`);
    }

    for (const cf of c.customFields || []) {
      if (cf.label.trim()) {
        lines.push(`X-CUSTOM;CHARSET=UTF-8:${escapeVCardValue(`${cf.label.trim()}=${cf.value.trim()}`)}`);
      }
    }

    if (combinedNote) {
      lines.push(`NOTE;CHARSET=UTF-8:${escapeVCardValue(combinedNote)}`);
    }

    lines.push('END:VCARD');
    return lines.map((l) => foldVCardLine(l)).join('\r\n');
  });

  return cards.join('\r\n') + '\r\n';
}

export function buildHtmlDocumentString(
  contacts: Contact[],
  title: string,
  dateStamp: string
): string {
  const hasCustom = contacts.some((c) => (c.customFields?.length || 0) > 0);
  const headers = hasCustom
    ? [...UNIFIED_EXPORT_HEADERS, 'الحقول الإضافية']
    : [...UNIFIED_EXPORT_HEADERS];

  const rowsHtml = contacts
    .map((c, i) => {
      const [name, gov, dist, subDist, village, street, p1, p2, p3, batch] =
        buildUnifiedRowCells(c);
      const customCell = hasCustom ? `<td>${escapeHtml(formatCustomFieldsForExport(c))}</td>` : '';
      return `
      <tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(name)}</td>
        <td>${escapeHtml(gov)}</td>
        <td>${escapeHtml(dist)}</td>
        <td>${escapeHtml(subDist)}</td>
        <td>${escapeHtml(village)}</td>
        <td>${escapeHtml(street)}</td>
        <td dir="ltr">${escapeHtml(p1)}</td>
        <td dir="ltr">${escapeHtml(p2)}</td>
        <td dir="ltr">${escapeHtml(p3)}</td>
        <td>${escapeHtml(batch)}</td>
        ${customCell}
      </tr>`;
    })
    .join('');

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="robots" content="noindex, nofollow" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: 'Simplified Arabic', 'Traditional Arabic', Tahoma, Arial, sans-serif; background: #f8fafc; color: #0f172a; margin: 24px; direction: rtl; }
    h1 { font-size: 20px; margin-bottom: 12px; color: #004D46; }
    p { font-size: 13px; color: #475569; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #cbd5e1; }
    th, td { border: 1px solid #e2e8f0; padding: 8px 10px; text-align: right; font-size: 13px; }
    th { background: #004D46; color: #fff; font-weight: 600; }
    tr:nth-child(even) { background: #f8fafc; }
  </style>
</head>
<body>
  <h1>دليل الدفعة 40 و41 (${contacts.length} جهة)</h1>
  <p>تاريخ التصدير: ${escapeHtml(dateStamp)}</p>
  <table>
    <thead>
      <tr>
        <th>#</th>
        ${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`;
}

export function buildCsvString(contacts: Contact[]): string {
  const hasCustom = contacts.some((c) => (c.customFields?.length || 0) > 0);
  const headers = hasCustom
    ? [...UNIFIED_EXPORT_HEADERS, 'الحقول الإضافية']
    : [...UNIFIED_EXPORT_HEADERS];
  const rows = contacts.map((c) => {
    const cells = buildUnifiedRowCells(c);
    if (hasCustom) cells.push(formatCustomFieldsForExport(c));
    return cells.map(escapeCsvCell);
  });
  return '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
}

export async function buildXlsxWorkbook(contacts: Contact[]): Promise<XLSXTypes.WorkBook> {
  const XLSX = await import('xlsx');
  const hasCustom = contacts.some((c) => (c.customFields?.length || 0) > 0);
  const headers = hasCustom
    ? [...UNIFIED_EXPORT_HEADERS, 'الحقول الإضافية']
    : [...UNIFIED_EXPORT_HEADERS];
  const aoa: string[][] = [headers];

  for (const c of contacts) {
    const cells = buildUnifiedRowCells(c);
    if (hasCustom) cells.push(formatCustomFieldsForExport(c));
    aoa.push(cells);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 28 },
    { wch: 18 },
    { wch: 20 },
    { wch: 22 },
    { wch: 20 },
    { wch: 20 },
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
    { wch: 12 },
    ...(hasCustom ? [{ wch: 30 }] : []),
  ];

  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
  for (let R = range.s.r; R <= range.e.r; R++) {
    for (let C = range.s.c; C <= range.e.c; C++) {
      const addr = XLSX.utils.encode_cell({ r: R, c: C });
      const cell = ws[addr];
      if (cell) {
        cell.t = 's';
        cell.z = '@';
      }
    }
  }

  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.utils.book_append_sheet(wb, ws, 'جهات الاتصال');
  return wb;
}

export async function exportContacts(
  contacts: Contact[],
  format: ExportFormat,
  baseFilename = 'جهات_الاتصال',
  vcfVersion: VcfVersion = '3.0'
): Promise<void> {
  const safeName = sanitizeFilename(baseFilename);
  const dateStamp = new Date().toISOString().slice(0, 10);

  if (format === 'vcf') {
    const vcf = buildVcfString(contacts, vcfVersion);
    const blob = new Blob([vcf], { type: 'text/vcard;charset=utf-8' });
    downloadBlobFile(blob, `${safeName}_${dateStamp}.vcf`);
    return;
  }

  if (format === 'csv') {
    const csvContent = buildCsvString(contacts);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    downloadBlobFile(blob, `${safeName}_${dateStamp}.csv`);
    return;
  }

  if (format === 'html') {
    const html = buildHtmlDocumentString(contacts, safeName, dateStamp);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    downloadBlobFile(blob, `${safeName}_${dateStamp}.html`);
    return;
  }

  const XLSX = await import('xlsx');
  const wb = await buildXlsxWorkbook(contacts);
  XLSX.writeFile(wb, `${safeName}_${dateStamp}.xlsx`);
}

export function buildContactTextSummary(contacts: Contact[]): string {
  return contacts
    .map((c, idx) => {
      const lines: string[] = [];
      const batch = (c.batchNumber || '').trim();
      if (contacts.length > 1) {
        lines.push(`${idx + 1}. ${c.name.trim()}${batch ? ` (الدفعة ${batch})` : ''}`);
      } else {
        lines.push(`${c.name.trim()}${batch ? ` — الدفعة ${batch}` : ''}`);
      }
      const addr = formatContactFullAddress(c);
      if (addr) {
        lines.push(`العنوان: ${addr}`);
      }
      const phones = formatContactPhonesForExport(c);
      if (phones) {
        lines.push(`الهاتف: ${phones}`);
      }
      return lines.join('\n');
    })
    .join('\n\n');
}

/**
 * Builds an Android Intent URI that opens the device's native Contacts app
 * directly on the "New Contact" screen pre-filled with name, phones, batch,
 * address, email, and notes.
 */
export function buildAndroidInsertContactIntentUrl(contact: Contact): string {
  const cleanPhones = (contact.phones || [])
    .map((p) => {
      const trimmed = String(p || '').trim();
      if (!trimmed) return '';
      return (
        formatPhoneForWhatsAppVCard(
          trimmed,
          contact.country,
          contact.governorate,
          contact.district
        ) || trimmed
      );
    })
    .filter(Boolean);

  const addressParts = [
    contact.country,
    contact.governorate,
    contact.district,
    contact.subDistrict,
    contact.village,
    contact.street,
    contact.block,
  ]
    .map((s) => (s || '').trim())
    .filter(Boolean);

  const extraLines: string[] = [];
  if (cleanPhones.length > 3) {
    extraLines.push(`أرقام إضافية: ${cleanPhones.slice(3).join('، ')}`);
  }
  for (const cf of contact.customFields || []) {
    if (cf.label.trim()) {
      extraLines.push(`${cf.label.trim()}: ${cf.value.trim() || '—'}`);
    }
  }

  const extras: string[] = [];
  if (contact.name?.trim()) {
    extras.push(`S.name=${encodeURIComponent(contact.name.trim())}`);
  }
  if (cleanPhones[0]) {
    extras.push(`S.phone=${encodeURIComponent(cleanPhones[0])}`);
  }
  if (cleanPhones[1]) {
    extras.push(`S.secondary_phone=${encodeURIComponent(cleanPhones[1])}`);
  }
  if (cleanPhones[2]) {
    extras.push(`S.tertiary_phone=${encodeURIComponent(cleanPhones[2])}`);
  }
  if (contact.batchNumber?.trim()) {
    const cleanBatch = contact.batchNumber.trim();
    const orgBatch = /^(?:الدفعة|batch)\b/i.test(cleanBatch) ? cleanBatch : `الدفعة ${cleanBatch}`;
    extras.push(`S.company=${encodeURIComponent(orgBatch)}`);
  }
  if (addressParts.length > 0) {
    extras.push(`S.postal=${encodeURIComponent(addressParts.join(' - '))}`);
  }
  if (contact.social?.email?.trim()) {
    extras.push(`S.email=${encodeURIComponent(contact.social.email.trim())}`);
  }
  if (extraLines.length > 0) {
    extras.push(`S.notes=${encodeURIComponent(extraLines.join('\n'))}`);
  }

  const extrasSegment = extras.length > 0 ? `${extras.join(';')};` : '';
  return `intent:#Intent;action=android.intent.action.INSERT;type=vnd.android.cursor.dir/contact;${extrasSegment}end;`;
}

