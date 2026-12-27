import { resolveEffectiveCountry, type SupportedCountryOption } from './geoManagement';
import type { Contact } from '../types/contact';

export type ExactGeoCorrectionField = 'governorate' | 'district' | 'subDistrict' | 'village';

export interface ExactGeoCorrectionMatch {
  contact: Contact;
  currentValue: string;
  previewNewValue: string;
  expectedVersion: number;
}

export interface ExactGeoCorrectionPreview {
  country: SupportedCountryOption;
  field: ExactGeoCorrectionField;
  oldText: string;
  newText: string;
  exactLiteralMatch: boolean;
  matches: ExactGeoCorrectionMatch[];
}

/**
 * Checks literal equality WITHOUT Arabic normalization or substring matching.
 * Example: 'آب' matches ONLY 'آب' — NOT 'اب', 'إب', 'أب', 'إبين', 'أبين', or 'آب القديمة'.
 */
export function isExactLiteralFieldMatch(
  actualValue: string | undefined | null,
  oldText: string
): boolean {
  const actual = String(actualValue ?? '').trim();
  const target = oldText.trim();
  if (!target) return false;
  return actual === target;
}

/**
 * Finds all contacts matching the exact literal text in ONLY the specified field
 * within the selected country. Performs ZERO mutations.
 */
export function findExactGeoCorrectionMatches(
  contacts: Contact[],
  params: {
    country: SupportedCountryOption;
    field: ExactGeoCorrectionField;
    oldText: string;
    newText: string;
    exactLiteralMatch?: boolean;
  }
): ExactGeoCorrectionPreview {
  const oldTrimmed = params.oldText.trim();
  const newTrimmed = params.newText.trim();
  const exactLiteralMatch = params.exactLiteralMatch !== false;

  if (!oldTrimmed || !newTrimmed || oldTrimmed === newTrimmed) {
    return {
      country: params.country,
      field: params.field,
      oldText: oldTrimmed,
      newText: newTrimmed,
      exactLiteralMatch,
      matches: [],
    };
  }

  const matches: ExactGeoCorrectionMatch[] = [];
  for (const contact of contacts) {
    const effCountry = resolveEffectiveCountry(contact.country, contact.governorate);
    if (effCountry !== params.country) continue;

    const currentValue = String(contact[params.field] ?? '').trim();
    const isHit = exactLiteralMatch
      ? isExactLiteralFieldMatch(currentValue, oldTrimmed)
      : currentValue === oldTrimmed;

    if (!isHit) continue;

    matches.push({
      contact,
      currentValue: String(contact[params.field] ?? ''),
      previewNewValue: newTrimmed,
      expectedVersion: contact.version,
    });
  }

  return {
    country: params.country,
    field: params.field,
    oldText: oldTrimmed,
    newText: newTrimmed,
    exactLiteralMatch,
    matches,
  };
}
