import type { Contact, ContactCustomField, ContactSocialLinks } from '../types/contact';

export interface ContactAddressFields {
  governorate: string;
  district: string;
  subDistrict: string;
  street: string;
  village: string;
}

interface DuplicateAddressCandidate {
  contact: Contact;
  originalFields: ContactAddressFields;
  proposedFields: ContactAddressFields;
  currentAddress: string;
  proposedAddress: string;
  duplicatedParts: string[];
}

interface ContactInternalDuplicatesResult {
  hasDuplicates: boolean;
  duplicatePhoneIndices: number[];
  duplicatedPhones: string[];
  dedupedPhones: string[];
  duplicateEmailFieldIndices: number[];
  duplicatedEmails: string[];
  addressCandidate: DuplicateAddressCandidate | null;
  duplicateSummaryLines: string[];
  signature: string;
}

export const ADDRESS_FIELD_ORDER: Array<keyof ContactAddressFields> = [
  'governorate',
  'district',
  'subDistrict',
  'street',
  'village',
];

export const ADDRESS_FIELD_LABELS_AR: Record<keyof ContactAddressFields, string> = {
  governorate: 'المحافظة',
  district: 'المديرية',
  subDistrict: 'العزلة / المنطقة',
  street: 'الشارع',
  village: 'القرية / الحي',
};

function normalizeEasternDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * Normalizes a single address segment for duplicate comparison:
 * - Converts Eastern Arabic/Persian numerals to ASCII digits
 * - Removes Arabic diacritics (tashkeel) and tatweel/kashida
 * - Unifies Alef variants (أ إ آ ٱ -> ا)
 * - Unifies Ya / Alef Maksura / Hamza-on-Ya (ى ي ئ -> ي)
 * - Unifies Ta Marbuta and Ha (ة ه -> ه)
 * - Strips whitespace and punctuation/symbols
 * - Lowercases Latin letters
 */
export function normalizeAddressPartForDedup(value: string): string {
  return normalizeEasternDigits(String(value || ''))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ىيئ]/g, 'ي')
    .replace(/[ةه]/g, 'ه')
    .replace(/[\s\-_./\\,،؛:;!؟?'"()[\]{}+*=<>~`@#$%^&|]+/g, '')
    .trim()
    .toLowerCase();
}

/**
 * Normalizes a phone number for intra-card duplicate comparison:
 * - Ignores whitespace, symbols/punctuation, and casing
 * - Treats leading '+' and '00' equivalently (e.g. +966 50-123 and 00966 50 123)
 */
export function normalizePhoneForDedup(value: string): string {
  const ascii = normalizeEasternDigits(String(value || '')).trim();
  if (!ascii) return '';
  const stripped = ascii.replace(/[\s\-_.()/\\,،؛:;'"[\]{}*#]+/g, '').toLowerCase();
  if (!stripped) return '';
  if (stripped.startsWith('+')) {
    return stripped.slice(1).replace(/^00/, '');
  }
  if (stripped.startsWith('00')) {
    return stripped.slice(2);
  }
  return stripped;
}

/**
 * Normalizes an email address for intra-card duplicate comparison:
 * - Strips whitespace and case differences
 */
function normalizeEmailForDedup(value: string): string {
  return String(value || '')
    .replace(/^mailto:/i, '')
    .replace(/\s+/g, '')
    .trim()
    .toLowerCase();
}

function splitAddressSegmentParts(value: string): string[] {
  return String(value || '')
    .split(/\s+[-–—]\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function extractContactAddressFields(contact: Contact): ContactAddressFields {
  return {
    governorate: String(contact.governorate || '').trim(),
    district: String(contact.district || '').trim(),
    subDistrict: String(contact.subDistrict || '').trim(),
    street: String(contact.street || '').trim(),
    village: String(contact.village || '').trim(),
  };
}

export function formatAddressFieldsForDisplay(fields: ContactAddressFields): string {
  const parts: string[] = [];
  for (const key of ADDRESS_FIELD_ORDER) {
    const segs = splitAddressSegmentParts(fields[key]);
    for (const seg of segs) {
      parts.push(seg);
    }
  }
  return parts.join(' - ');
}

export function areAddressFieldsEqual(
  a: ContactAddressFields,
  b: ContactAddressFields
): boolean {
  return (
    a.governorate.trim() === b.governorate.trim() &&
    a.district.trim() === b.district.trim() &&
    a.subDistrict.trim() === b.subDistrict.trim() &&
    a.street.trim() === b.street.trim() &&
    a.village.trim() === b.village.trim()
  );
}

/**
 * Inspects a single contact's address fields independently (never comparing across contacts).
 * Returns null if no duplicate address part is found inside this contact.
 */
function analyzeContactDuplicateAddress(
  contact: Contact
): DuplicateAddressCandidate | null {
  const originalFields = extractContactAddressFields(contact);
  const seenKeys = new Set<string>();
  const duplicatedParts: string[] = [];
  const proposedFields: ContactAddressFields = {
    governorate: '',
    district: '',
    subDistrict: '',
    street: '',
    village: '',
  };

  for (const key of ADDRESS_FIELD_ORDER) {
    const segments = splitAddressSegmentParts(originalFields[key]);
    const keptSegments: string[] = [];

    for (const segment of segments) {
      const normalizedKey = normalizeAddressPartForDedup(segment);
      if (!normalizedKey) continue;

      if (seenKeys.has(normalizedKey)) {
        duplicatedParts.push(segment);
      } else {
        seenKeys.add(normalizedKey);
        keptSegments.push(segment);
      }
    }

    proposedFields[key] = keptSegments.join(' - ');
  }

  if (duplicatedParts.length === 0) {
    return null;
  }

  const currentAddress = formatAddressFieldsForDisplay(originalFields);
  const proposedAddress = formatAddressFieldsForDisplay(proposedFields);

  return {
    contact,
    originalFields,
    proposedFields,
    currentAddress,
    proposedAddress,
    duplicatedParts,
  };
}

export function scanContactsForDuplicateAddresses(
  contacts: Contact[]
): DuplicateAddressCandidate[] {
  const results: DuplicateAddressCandidate[] = [];
  for (const contact of contacts) {
    if (contact.deleted === true) continue;
    const candidate = analyzeContactDuplicateAddress(contact);
    if (candidate) {
      results.push(candidate);
    }
  }
  return results;
}

const EMAIL_LABEL_REGEX = /(?:بريد|ايميل|إيميل|email|e-mail|mail)/i;

/**
 * Checks a SINGLE contact card's own phones, emails, and address segments for duplicates.
 * Never compares one contact against any other contact.
 */
export function analyzeContactInternalDuplicates(draft: {
  governorate?: string;
  district?: string;
  subDistrict?: string;
  street?: string;
  village?: string;
  phones?: string[];
  customFields?: ContactCustomField[];
  social?: ContactSocialLinks;
}): ContactInternalDuplicatesResult {
  const rawPhones = Array.isArray(draft.phones) ? draft.phones : [];
  const seenPhones = new Set<string>();
  const duplicatePhoneIndices: number[] = [];
  const duplicatedPhones: string[] = [];
  const dedupedPhones: string[] = [];

  rawPhones.forEach((rawPhone, idx) => {
    const trimmed = String(rawPhone || '').trim();
    if (!trimmed) return;
    const norm = normalizePhoneForDedup(trimmed);
    if (!norm) {
      dedupedPhones.push(trimmed);
      return;
    }
    if (seenPhones.has(norm)) {
      duplicatePhoneIndices.push(idx);
      duplicatedPhones.push(trimmed);
    } else {
      seenPhones.add(norm);
      dedupedPhones.push(trimmed);
    }
  });

  // Emails within this single card (social.email + email-like custom fields)
  const seenEmails = new Set<string>();
  const duplicateEmailFieldIndices: number[] = [];
  const duplicatedEmails: string[] = [];

  const socialEmailRaw = String(draft.social?.email || '').trim();
  if (socialEmailRaw) {
    for (const token of socialEmailRaw.split(/[,;؛\s]+/).filter(Boolean)) {
      const normEmail = normalizeEmailForDedup(token);
      if (!normEmail) continue;
      if (seenEmails.has(normEmail)) {
        duplicatedEmails.push(token);
      } else {
        seenEmails.add(normEmail);
      }
    }
  }

  const customFields = Array.isArray(draft.customFields) ? draft.customFields : [];
  customFields.forEach((field, idx) => {
    const label = String(field?.label || '').trim();
    const val = String(field?.value || '').trim();
    if (!val) return;
    const looksLikeEmailField = EMAIL_LABEL_REGEX.test(label) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val);
    if (!looksLikeEmailField) return;
    const normEmail = normalizeEmailForDedup(val);
    if (!normEmail) return;
    if (seenEmails.has(normEmail)) {
      duplicateEmailFieldIndices.push(idx);
      duplicatedEmails.push(val);
    } else {
      seenEmails.add(normEmail);
    }
  });

  // Intra-card address parts
  const tempContact: Contact = {
    id: '__draft__',
    name: '',
    batchNumber: '',
    country: '',
    governorate: String(draft.governorate || ''),
    district: String(draft.district || ''),
    subDistrict: String(draft.subDistrict || ''),
    street: String(draft.street || ''),
    village: String(draft.village || ''),
    phones: rawPhones,
    normalizedPhones: rawPhones,
    version: 1,
    createdBy: '',
    updatedBy: '',
    createdAt: 0,
    updatedAt: 0,
  };
  const addressCandidate = analyzeContactDuplicateAddress(tempContact);

  const duplicateSummaryLines: string[] = [];
  if (duplicatedPhones.length > 0) {
    duplicateSummaryLines.push(`أرقام مكررة داخل البطاقة: ${duplicatedPhones.join(' ، ')}`);
  }
  if (duplicatedEmails.length > 0) {
    duplicateSummaryLines.push(`بريد إلكتروني مكرر داخل البطاقة: ${duplicatedEmails.join(' ، ')}`);
  }
  if (addressCandidate && addressCandidate.duplicatedParts.length > 0) {
    duplicateSummaryLines.push(
      `أجزاء عنوان مكررة داخل البطاقة: ${addressCandidate.duplicatedParts.join(' ، ')}`
    );
  }

  const hasDuplicates = duplicateSummaryLines.length > 0;
  const signature = JSON.stringify({
    phones: duplicatePhoneIndices.map((i) => normalizePhoneForDedup(rawPhones[i] || '')),
    emails: duplicatedEmails.map((e) => normalizeEmailForDedup(e)),
    address: addressCandidate?.duplicatedParts.map((p) => normalizeAddressPartForDedup(p)) || [],
  });

  return {
    hasDuplicates,
    duplicatePhoneIndices,
    duplicatedPhones,
    dedupedPhones,
    duplicateEmailFieldIndices,
    duplicatedEmails,
    addressCandidate,
    duplicateSummaryLines,
    signature,
  };
}
