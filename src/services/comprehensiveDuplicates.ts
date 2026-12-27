import { getPhoneLooseKey, normalizeArabicText } from '../data/yemenData';
import type { Contact } from '../types/contact';
import { normalizePhoneForDedup } from './addressDeduplication';

export type DuplicateType = 'name' | 'phone' | 'full_card';
export type DuplicateFilterCategory = 'all' | DuplicateType;

interface DuplicateGroup {
  id: string;
  type: DuplicateType;
  matchLabel: string;
  contacts: Contact[];
  repeatCount: number;
}

interface GlobalDuplicatesScanSummary {
  totalGroups: number;
  nameGroups: number;
  phoneGroups: number;
  fullCardGroups: number;
  duplicateCardsCount: number;
  scannedContacts: number;
  durationMs: number;
}

export interface GlobalDuplicatesScanResult {
  groups: DuplicateGroup[];
  summary: GlobalDuplicatesScanSummary;
}

export interface ScanProgressInfo {
  percent: number;
  processed: number;
  total: number;
}

/**
 * Normalizes a phone number for cross-card duplicate detection:
 * - Converts Eastern digits to ASCII
 * - Strips spaces, hyphens, parentheses, and symbols
 * - Unifies leading 00 / + and common country prefixes (+967, +970, +972, +253, etc.) and leading 0
 */
function normalizeUnifiedPhoneKey(raw: string): string {
  const cleaned = normalizePhoneForDedup(raw);
  if (!cleaned) return '';
  const loose = getPhoneLooseKey(raw);
  const key = loose && loose.length >= 5 ? loose : cleaned.replace(/\D/g, '');
  if (key.length < 5) return '';
  if (key.startsWith('966') && key.length >= 12) return key.slice(3);
  if (key.startsWith('971') && key.length >= 12) return key.slice(3);
  if (key.startsWith('965') && key.length >= 11) return key.slice(3);
  if (key.startsWith('962') && key.length >= 12) return key.slice(3);
  if (key.startsWith('20') && key.length >= 12) return key.slice(2);
  return key;
}

/**
 * Normalizes a contact name for duplicate comparison:
 * - Normalizes hamza/alef variants, ta marbuta, ya/alef maksura, waw hamza, diacritics
 * - Collapses extra whitespace and punctuation
 * - Removes optional leading Arabic definite article ("ال") on words with >= 4 letters
 */
function normalizeUnifiedNameKey(raw: string): string {
  const base = normalizeArabicText(String(raw || ''))
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ىيئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/[ةه]/g, 'ه')
    .replace(/[\s\-_./\\,،؛:;!؟?'"()[\]{}]+/g, ' ')
    .trim();

  if (!base) return '';
  const words = base
    .split(' ')
    .map((w) => (w.length >= 4 && w.startsWith('ال') ? w.slice(2) : w))
    .filter(Boolean);

  const normalized = words.join(' ').trim();
  return normalized.length >= 2 ? normalized : '';
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function recalculateDuplicatesResult(
  groups: DuplicateGroup[],
  scannedContacts: number,
  durationMs: number
): GlobalDuplicatesScanResult {
  const validGroups = groups.filter((g) => g.contacts.length >= 2);
  let nameGroups = 0;
  let phoneGroups = 0;
  let fullCardGroups = 0;
  const affectedIds = new Set<string>();

  for (const g of validGroups) {
    if (g.type === 'name') nameGroups += 1;
    else if (g.type === 'phone') phoneGroups += 1;
    else if (g.type === 'full_card') fullCardGroups += 1;
    for (const c of g.contacts) {
      affectedIds.add(c.id);
    }
  }

  return {
    groups: validGroups,
    summary: {
      totalGroups: validGroups.length,
      nameGroups,
      phoneGroups,
      fullCardGroups,
      duplicateCardsCount: affectedIds.size,
      scannedContacts,
      durationMs,
    },
  };
}

export function pruneDeletedContactsFromResult(
  prev: GlobalDuplicatesScanResult,
  deletedIds: Set<string>
): GlobalDuplicatesScanResult {
  if (deletedIds.size === 0) return prev;
  const nextGroups: DuplicateGroup[] = [];
  for (const g of prev.groups) {
    const remaining = g.contacts.filter((c) => !deletedIds.has(c.id));
    if (remaining.length >= 2) {
      nextGroups.push({
        ...g,
        contacts: remaining,
        repeatCount: remaining.length,
      });
    }
  }
  return recalculateDuplicatesResult(
    nextGroups,
    Math.max(0, prev.summary.scannedContacts - deletedIds.size),
    prev.summary.durationMs
  );
}

/**
 * Fast chunked non-blocking scan for exactly 3 duplicate types (NO address scanning):
 * 1) full_card: same normalized name AND shared unified phone number
 * 2) phone: shared unified phone number (excluding sets already fully classified as full_card)
 * 3) name: same normalized name (excluding sets already fully classified as full_card)
 */
export async function scanGlobalDuplicatesAsync(
  contacts: Contact[],
  options?: {
    onProgress?: (info: ScanProgressInfo) => void;
    isCancelled?: () => boolean;
    chunkSize?: number;
  }
): Promise<GlobalDuplicatesScanResult | null> {
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const activeContacts = contacts.filter((c) => !c.deleted);
  const total = activeContacts.length;
  const chunkSize = Math.max(50, options?.chunkSize ?? 250);
  const onProgress = options?.onProgress;
  const isCancelled = options?.isCancelled;

  const byPhone = new Map<string, { display: string; contactMap: Map<string, Contact> }>();
  const byName = new Map<string, { display: string; contactMap: Map<string, Contact> }>();
  const byFullCard = new Map<
    string,
    { displayName: string; displayPhone: string; contactMap: Map<string, Contact> }
  >();

  for (let i = 0; i < total; i += chunkSize) {
    if (isCancelled?.()) return null;
    const end = Math.min(total, i + chunkSize);

    for (let j = i; j < end; j++) {
      const c = activeContacts[j];
      const nameKey = normalizeUnifiedNameKey(c.name);
      const cardPhoneKeys = new Set<string>();

      if (nameKey) {
        let nameEntry = byName.get(nameKey);
        if (!nameEntry) {
          nameEntry = { display: c.name.trim(), contactMap: new Map<string, Contact>() };
          byName.set(nameKey, nameEntry);
        }
        nameEntry.contactMap.set(c.id, c);
      }

      for (const rawPhone of c.phones || []) {
        const phoneKey = normalizeUnifiedPhoneKey(rawPhone);
        if (!phoneKey || cardPhoneKeys.has(phoneKey)) continue;
        cardPhoneKeys.add(phoneKey);

        let phoneEntry = byPhone.get(phoneKey);
        if (!phoneEntry) {
          phoneEntry = { display: rawPhone.trim(), contactMap: new Map<string, Contact>() };
          byPhone.set(phoneKey, phoneEntry);
        }
        phoneEntry.contactMap.set(c.id, c);

        if (nameKey) {
          const fullKey = `${nameKey}::${phoneKey}`;
          let fullEntry = byFullCard.get(fullKey);
          if (!fullEntry) {
            fullEntry = {
              displayName: c.name.trim(),
              displayPhone: rawPhone.trim(),
              contactMap: new Map<string, Contact>(),
            };
            byFullCard.set(fullKey, fullEntry);
          }
          fullEntry.contactMap.set(c.id, c);
        }
      }
    }

    onProgress?.({
      percent: total > 0 ? Math.min(80, Math.round((end / total) * 80)) : 80,
      processed: end,
      total,
    });

    if (end < total) {
      await yieldToMainThread();
    }
  }

  if (isCancelled?.()) return null;

  const fullCardSignatures = new Set<string>();
  const groups: DuplicateGroup[] = [];

  // 1) Full card duplicates (exact normalized name + unified phone together)
  const seenFullSignatures = new Set<string>();
  for (const [key, entry] of byFullCard.entries()) {
    if (entry.contactMap.size < 2) continue;
    const sorted = Array.from(entry.contactMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name, 'ar')
    );
    const sig = sorted.map((c) => c.id).sort().join('|');
    if (seenFullSignatures.has(sig)) continue;
    seenFullSignatures.add(sig);
    fullCardSignatures.add(sig);
    groups.push({
      id: `dup_full_${key}_${groups.length}`,
      type: 'full_card',
      matchLabel: `${entry.displayName} · ${entry.displayPhone}`,
      contacts: sorted,
      repeatCount: sorted.length,
    });
  }

  // 2) Phone duplicates (skip sets already captured verbatim as full_card)
  const seenPhoneSignatures = new Set<string>();
  for (const [key, entry] of byPhone.entries()) {
    if (entry.contactMap.size < 2) continue;
    const sorted = Array.from(entry.contactMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name, 'ar')
    );
    const sig = sorted.map((c) => c.id).sort().join('|');
    if (fullCardSignatures.has(sig) || seenPhoneSignatures.has(sig)) continue;
    seenPhoneSignatures.add(sig);
    groups.push({
      id: `dup_phone_${key}_${groups.length}`,
      type: 'phone',
      matchLabel: `رقم مشترك: ${entry.display}`,
      contacts: sorted,
      repeatCount: sorted.length,
    });
  }

  // 3) Name duplicates (skip sets already captured verbatim as full_card)
  const seenNameSignatures = new Set<string>();
  for (const [key, entry] of byName.entries()) {
    if (entry.contactMap.size < 2) continue;
    const sorted = Array.from(entry.contactMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name, 'ar')
    );
    const sig = sorted.map((c) => c.id).sort().join('|');
    if (fullCardSignatures.has(sig) || seenNameSignatures.has(sig)) continue;
    seenNameSignatures.add(sig);
    groups.push({
      id: `dup_name_${key}_${groups.length}`,
      type: 'name',
      matchLabel: `اسم مكرر: ${entry.display}`,
      contacts: sorted,
      repeatCount: sorted.length,
    });
  }

  const typeOrder: Record<DuplicateType, number> = {
    full_card: 0,
    phone: 1,
    name: 2,
  };
  groups.sort((a, b) => {
    if (typeOrder[a.type] !== typeOrder[b.type]) return typeOrder[a.type] - typeOrder[b.type];
    if (b.repeatCount !== a.repeatCount) return b.repeatCount - a.repeatCount;
    return a.matchLabel.localeCompare(b.matchLabel, 'ar');
  });

  const endedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  onProgress?.({
    percent: 100,
    processed: total,
    total,
  });

  return recalculateDuplicatesResult(
    groups,
    total,
    Math.max(1, Math.round(endedAt - startedAt))
  );
}
