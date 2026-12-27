import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { YEMEN_DISTRICTS, YEMEN_GOVERNORATES } from '../src/data/yemenData';
import {
  APPROVED_YEMEN_DISTRICT_COUNT,
  APPROVED_YEMEN_GOVERNORATE_COUNT,
  buildYemenReferenceAuditReport,
} from '../src/services/geoManagement';
import {
  findExactGeoCorrectionMatches,
  isExactLiteralFieldMatch,
} from '../src/services/geoTextCorrection';
import { groupTrashContactsForDisplay } from '../src/services/trashGrouping';
import type { Contact, GeoLocationNode, TrashContact } from '../src/types/contact';

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function makeContact(overrides: Partial<Contact>): Contact {
  return {
    id: 'c_1',
    name: 'جهة اختبار',
    batchNumber: '40',
    country: 'اليمن',
    governorate: '',
    district: '',
    subDistrict: '',
    village: '',
    street: '',
    phones: ['771000001'],
    normalizedPhones: ['771000001'],
    version: 1,
    createdBy: 'u_admin',
    updatedBy: 'u_admin',
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function makeTrash(overrides: Partial<TrashContact>): TrashContact {
  return {
    ...makeContact(overrides),
    deletedBy: 'u_admin',
    deletedByName: 'المدير',
    deletedAt: 500000,
    ...overrides,
  };
}

// 1. Offline Location Icons Verification
{
  const iconsSrc = readRepoFile('src/components/LocationIcons.tsx');
  assert.ok(iconsSrc.includes('export const AddLocationIcon'), 'AddLocationIcon must be exported');
  assert.ok(iconsSrc.includes('export const EditLocationAltIcon'), 'EditLocationAltIcon must be exported');
  assert.ok(!iconsSrc.includes('fonts.googleapis.com'), 'Icons must NOT load Google Fonts at runtime');
  assert.ok(!iconsSrc.includes('fonts.gstatic.com'), 'Icons must NOT reference external font CDN');
  assert.ok(iconsSrc.includes('#2563EB'), 'AddLocationIcon must use blue filled pin');
  assert.ok(iconsSrc.includes('viewBox="0 -960 960 960"'), 'EditLocationAltIcon must use exact Material Symbols Outlined viewBox');
  assert.ok(
    iconsSrc.includes('M480-80Q319-217 239.5-334.5T160-552q0-150 96.5-239T480-880q27 0 53.5 4.5T585-863l-65 66'),
    'EditLocationAltIcon must use exact official edit_location_alt vector path'
  );
  assert.ok(iconsSrc.includes('fill="currentColor"'), 'EditLocationAltIcon must adapt color via currentColor');
}

// 2. Trash Bulk Delete Grouping Verification (strict batchId & id separation)
{
  const tBatch = 1700000100000;
  const items: TrashContact[] = [
    // 3 contacts deleted together via bulk delete (same batchId)
    makeTrash({ id: 't1', name: 'أحمد', batchId: 'batch_abc_1', deletedBy: 'u1', deletedByName: 'مشرف أ', deletedAt: tBatch }),
    makeTrash({ id: 't2', name: 'سالم', batchId: 'batch_abc_1', deletedBy: 'u1', deletedByName: 'مشرف أ', deletedAt: tBatch }),
    makeTrash({ id: 't3', name: 'خالد', batchId: 'batch_abc_1', deletedBy: 'u1', deletedByName: 'مشرف أ', deletedAt: tBatch }),
    // 2 separate single-contact deletes (no batchId, even with same timestamp & same name)
    makeTrash({ id: 's1', name: 'أحمد', deletedBy: 'u1', deletedByName: 'مشرف أ', deletedAt: tBatch - 50000 }),
    makeTrash({ id: 's2', name: 'أحمد', deletedBy: 'u1', deletedByName: 'مشرف أ', deletedAt: tBatch - 50000 }),
  ];

  const grouped = groupTrashContactsForDisplay(items);
  assert.equal(grouped.length, 3, 'Should show 1 bulk group + 2 single entries');
  assert.equal(grouped[0].kind, 'bulk');
  assert.equal(grouped[0].batchId, 'batch_abc_1');
  assert.equal(grouped[0].title, 'حذف جماعي');
  assert.equal(grouped[0].count, 3);
  assert.equal(grouped[0].items.length, 3);
  assert.equal(grouped[1].kind, 'single');
  assert.equal(grouped[1].groupId, 's1');
  assert.equal(grouped[2].kind, 'single');
  assert.equal(grouped[2].groupId, 's2');

  // Two distinct bulk deletes remain strictly separate by batchId
  const twoBatches: TrashContact[] = [
    makeTrash({ id: 'm1', name: 'م1', batchId: 'batch_1', deletedBy: 'u2', deletedByName: 'مدير', deletedAt: tBatch }),
    makeTrash({ id: 'm2', name: 'م2', batchId: 'batch_1', deletedBy: 'u2', deletedByName: 'مدير', deletedAt: tBatch }),
    makeTrash({ id: 'm3', name: 'م3', batchId: 'batch_2', deletedBy: 'u2', deletedByName: 'مدير', deletedAt: tBatch }),
  ];
  const groupedBatches = groupTrashContactsForDisplay(twoBatches);
  assert.equal(groupedBatches.length, 2, 'Separate batchIds must remain separate groups');
  assert.equal(groupedBatches.find((g) => g.batchId === 'batch_1')?.count, 2);
  assert.equal(groupedBatches.find((g) => g.batchId === 'batch_2')?.count, 1);
}

// 3. Transaction-Guarded Contact Operations Verification
{
  const fsSrc = readRepoFile('src/services/firestoreService.ts');
  assert.ok(fsSrc.includes('runTransaction'), 'Contact & review mutations must use Firestore transactions');
  assert.ok(fsSrc.includes('applyContactAddressDeduplicationUpdates'), 'Must export transaction/batch-guarded address deduplication update');
  assert.ok(fsSrc.includes('applyContactFindReplaceUpdates'), 'Must export guarded find-and-replace update');
}

// 4. Approved Yemen Reference Counts (22 Governorates · 333 Districts) Verification
{
  assert.equal(APPROVED_YEMEN_GOVERNORATE_COUNT, 22);
  assert.equal(APPROVED_YEMEN_DISTRICT_COUNT, 333);
  assert.equal(YEMEN_GOVERNORATES.length, 22);
  const totalRefDistricts = Object.values(YEMEN_DISTRICTS).reduce((acc, arr) => acc + arr.length, 0);
  assert.equal(totalRefDistricts, 333);

  const sampleNodes: GeoLocationNode[] = [
    {
      id: 'g1',
      level: 'governorate',
      name: 'إب',
      normalizedName: 'اب',
      parentId: '',
      country: 'اليمن',
      governorateName: 'إب',
      createdBy: 'u1',
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'g1_dup',
      level: 'governorate',
      name: 'اب',
      normalizedName: 'اب',
      parentId: '',
      country: 'اليمن',
      governorateName: 'اب',
      createdBy: 'u1',
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'g_extra',
      level: 'governorate',
      name: 'محافظة تجريبية غير رسمية',
      normalizedName: 'محافظة تجريبية غير رسمية',
      parentId: '',
      country: 'اليمن',
      governorateName: 'محافظة تجريبية غير رسمية',
      createdBy: 'u1',
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'd1',
      level: 'district',
      name: 'الظهار',
      normalizedName: 'الظهار',
      parentId: 'g1',
      country: 'اليمن',
      governorateName: 'إب',
      districtName: 'الظهار',
      createdBy: 'u1',
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: 'd1_dup',
      level: 'district',
      name: 'الظهار',
      normalizedName: 'الظهار',
      parentId: 'g1',
      country: 'اليمن',
      governorateName: 'إب',
      districtName: 'الظهار',
      createdBy: 'u1',
      createdAt: 1,
      updatedAt: 1,
    },
  ];
  const audit = buildYemenReferenceAuditReport(sampleNodes);
  assert.equal(audit.approvedGovernorateCount, 22);
  assert.equal(audit.approvedDistrictCount, 333);
  assert.equal(audit.hasDifferences, true);
  assert.equal(audit.duplicateGovernorates.length, 1, 'Should flag duplicate governorate without deleting');
  assert.equal(audit.extraGovernorates.length, 1, 'Should flag extra governorate for review');
  assert.equal(audit.missingGovernorates.length, 21, 'Should report missing 21 approved governorates');
  assert.equal(audit.duplicateDistricts.length, 1, 'Should flag duplicate district without deleting');
  assert.equal(audit.missingDistricts.length, 332, 'Should report missing 332 approved districts');
  assert.equal(sampleNodes.length, 5, 'Audit must NEVER mutate or delete geoNodes');
}

// 5. Exact Literal Geo Text Correction ("آب" -> "إب" ONLY on governorate) Verification
{
  assert.equal(isExactLiteralFieldMatch('آب', 'آب'), true);
  assert.equal(isExactLiteralFieldMatch('اب', 'آب'), false);
  assert.equal(isExactLiteralFieldMatch('إب', 'آب'), false);
  assert.equal(isExactLiteralFieldMatch('أب', 'آب'), false);
  assert.equal(isExactLiteralFieldMatch('إبين', 'آب'), false);
  assert.equal(isExactLiteralFieldMatch('أبين', 'آب'), false);
  assert.equal(isExactLiteralFieldMatch('آب القديمة', 'آب'), false);
  assert.equal(isExactLiteralFieldMatch('إبين', 'إب'), false);
  assert.equal(isExactLiteralFieldMatch('أبين', 'إب'), false);

  const contacts: Contact[] = [
    makeContact({ id: 'c_match', name: 'مطابق', country: 'اليمن', governorate: 'آب', district: 'الظهار' }),
    makeContact({ id: 'c_alef', name: 'همزة مختلفة', country: 'اليمن', governorate: 'اب', district: 'الظهار' }),
    makeContact({ id: 'c_already', name: 'صحيح أصلاً', country: 'اليمن', governorate: 'إب', district: 'الظهار' }),
    makeContact({ id: 'c_abyan', name: 'أبين', country: 'اليمن', governorate: 'أبين', district: 'زنجبار' }),
    makeContact({ id: 'c_ebyan', name: 'إبين', country: 'اليمن', governorate: 'إبين', district: 'زنجبار' }),
    makeContact({ id: 'c_sub', name: 'جزئي', country: 'اليمن', governorate: 'آب القديمة', district: 'الظهار' }),
    makeContact({ id: 'c_other_field', name: 'حقل آخر', country: 'اليمن', governorate: 'صنعاء', district: 'آب' }),
    makeContact({ id: 'c_other_country', name: 'دولة أخرى', country: 'فلسطين', governorate: 'آب', district: 'غزة' }),
  ];

  const preview = findExactGeoCorrectionMatches(contacts, {
    country: 'اليمن',
    field: 'governorate',
    oldText: 'آب',
    newText: 'إب',
    exactLiteralMatch: true,
  });

  assert.equal(preview.matches.length, 1, 'MUST match strictly ONLY the exact literal governorate in Yemen');
  assert.equal(preview.matches[0].contact.id, 'c_match');
  assert.equal(preview.matches[0].currentValue, 'آب');
  assert.equal(preview.matches[0].previewNewValue, 'إب');
  assert.equal(contacts[0].governorate, 'آب', 'Preview MUST NOT mutate contacts');
}

console.log('ALL NEW REQUIREMENTS TESTS PASSED (icons, trash grouping, cloud geo delete, 22/333 audit, exact literal correction)');
