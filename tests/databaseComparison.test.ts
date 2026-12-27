import assert from 'node:assert/strict';
import {
  compareDatabasesAsync,
  computeContactFingerprint,
  computeDatasetFingerprintAsync,
  diffFingerprintMaps,
  parseBackupContactsFromJson,
} from '../src/services/databaseComparison';
import type { Contact } from '../src/types/contact';

function makeBaseContact(overrides: Record<string, unknown> = {}): Contact {
  return {
    id: 'contact-1',
    name: 'محمد صالح',
    batchNumber: '1',
    country: '',
    governorate: 'صنعاء',
    district: 'التحرير',
    subDistrict: '',
    village: '',
    street: 'شارع الزبيري',
    block: '',
    phones: ['771234567'],
    normalizedPhones: ['771234567'],
    version: 3,
    createdBy: 'u1',
    updatedBy: 'u1',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  } as Contact;
}

async function runTests() {
  // 1. Editing ONLY a phone digit locally (same name, updatedAt, version, normalizedPhones)
  {
    const local = [makeBaseContact({ phones: ['771234568'] })];
    const cloud = [makeBaseContact({ phones: ['771234567'] })];

    assert.notEqual(
      computeContactFingerprint(local[0]).hash,
      computeContactFingerprint(cloud[0]).hash,
      'Hash must differ when a phone digit changes'
    );

    const res = await compareDatabasesAsync(local, cloud);
    assert.ok(res);
    assert.equal(res.summary.isFullyIdentical, false);
    assert.equal(res.summary.modifiedCount, 1);
    assert.equal(res.summary.formatOnlyCount, 0);
    assert.equal(res.summary.identicalCount, 0);
    assert.equal(res.modified[0].id, 'contact-1');
    const phoneDiff = res.modified[0].diffs.find((d) => d.key === 'phones');
    assert.ok(phoneDiff, 'phones diff must be present');
    assert.equal(phoneDiff.diffKind, 'value');
    assert.equal(phoneDiff.localValue, '771234568');
    assert.equal(phoneDiff.cloudValue, '771234567');
  }

  // 2. Editing another text field locally (after/alongside phone)
  {
    const local = [
      makeBaseContact({
        phones: ['771234568'],
        street: 'شارع حدة الجديد',
        customFields: [{ label: 'ملاحظة', value: 'نص معدل' }],
      }),
    ];
    const cloud = [
      makeBaseContact({
        phones: ['771234567'],
        street: 'شارع الزبيري',
        customFields: [{ label: 'ملاحظة', value: 'نص قديم' }],
      }),
    ];
    const res = await compareDatabasesAsync(local, cloud);
    assert.ok(res);
    assert.equal(res.summary.modifiedCount, 1);
    const keys = res.modified[0].diffs.map((d) => d.key);
    assert.ok(keys.includes('phones'));
    assert.ok(keys.includes('street'));
    assert.ok(keys.includes('customFields:ملاحظة'));
  }

  // 3. Phone stored in single field, multi-phone array, social.whatsapp, and customFields
  {
    const local = [
      makeBaseContact({
        id: 'shapes-1',
        phone: '733000112',
        phones: ['771234567', '733111229'],
        social: { whatsapp: '777111223' },
        customFields: [{ label: 'هاتف بديل', value: '711000002' }],
      }),
    ];
    const cloud = [
      makeBaseContact({
        id: 'shapes-1',
        phone: '733000111',
        phones: ['771234567', '733111222'],
        social: { whatsapp: '777111222' },
        customFields: [{ label: 'هاتف بديل', value: '711000001' }],
      }),
    ];
    const res = await compareDatabasesAsync(local, cloud);
    assert.ok(res);
    assert.equal(res.summary.modifiedCount, 1);
    const keys = res.modified[0].diffs.map((d) => d.key).sort();
    assert.deepEqual(keys, ['customFields:هاتف بديل', 'phone', 'phones', 'social.whatsapp']);
    assert.ok(res.modified[0].diffs.every((d) => d.diffKind === 'value'));
  }

  // 4. Formatting-only phone difference classified as format_only (NOT identical & NOT value change)
  {
    const local = [
      makeBaseContact({ id: 'fmt-1', phones: ['+967 771 234 567'] }),
      makeBaseContact({ id: 'fmt-2', phones: ['٧٧١-٢٣٤-٥٦٧'] }),
      makeBaseContact({ id: 'fmt-3', phones: ['00966 50 123 4567'] }),
    ];
    const cloud = [
      makeBaseContact({ id: 'fmt-1', phones: ['771234567'] }),
      makeBaseContact({ id: 'fmt-2', phones: ['771234567'] }),
      makeBaseContact({ id: 'fmt-3', phones: ['+966 50 123 4567'] }),
    ];
    const res = await compareDatabasesAsync(local, cloud);
    assert.ok(res);
    assert.equal(res.summary.isFullyIdentical, false);
    assert.equal(res.summary.modifiedCount, 0);
    assert.equal(res.summary.formatOnlyCount, 3);
    assert.equal(res.summary.identicalCount, 0);
    assert.ok(res.formatOnly.every((item) => item.diffs[0].diffKind === 'format_only'));
  }

  // 5. Country code change must be treated as REAL difference (modified), NOT format_only
  {
    const local = [makeBaseContact({ id: 'cc-1', phones: ['+966771234567'] })];
    const cloud = [makeBaseContact({ id: 'cc-1', phones: ['+967771234567'] })];
    const res = await compareDatabasesAsync(local, cloud);
    assert.ok(res);
    assert.equal(res.summary.modifiedCount, 1);
    assert.equal(res.summary.formatOnlyCount, 0);
    assert.equal(res.modified[0].diffs[0].diffKind, 'value');
  }

  // 6. Fully identical (ignoring general text extra spaces, key order, equivalent timestamps)
  {
    const local = [
      makeBaseContact({
        id: 'same-1',
        name: '  أحمد   علي ',
        createdAt: 1700000000000,
        updatedAt: '2023-11-14T22:13:20.000Z',
        deleted: false,
      }),
    ];
    const cloud = [
      makeBaseContact({
        id: 'same-1',
        name: 'أحمد علي',
        createdAt: { seconds: 1700000000, nanoseconds: 0 },
        updatedAt: 1700000000000,
      }),
    ];
    const res = await compareDatabasesAsync(local, cloud);
    assert.ok(res);
    assert.equal(res.summary.isFullyIdentical, true);
    assert.equal(res.summary.identicalCount, 1);
  }

  // 7. local_only and cloud_only + backup parser
  {
    const local = [makeBaseContact({ id: 'local-only' })];
    const cloud = [makeBaseContact({ id: 'cloud-only' })];
    const res = await compareDatabasesAsync(local, cloud);
    assert.ok(res);
    assert.equal(res.summary.localOnlyCount, 1);
    assert.equal(res.summary.cloudOnlyCount, 1);
    assert.equal(parseBackupContactsFromJson(JSON.stringify({ contacts: local })).length, 1);
  }

  // 8. Dataset fingerprint hash diffing (minimal cloud reads path)
  {
    const backupState = [
      makeBaseContact({ id: 'b1', name: 'علي', phones: ['771111111'] }),
      makeBaseContact({ id: 'b2', name: 'سالم', phones: ['772222222'] }),
      makeBaseContact({ id: 'b3', name: 'عمر', phones: ['773333333'] }),
    ];
    const fpBackup = await computeDatasetFingerprintAsync(backupState);
    assert.ok(fpBackup);

    // Unchanged state -> identical overallHash
    const fpSame = await computeDatasetFingerprintAsync([...backupState].reverse());
    assert.ok(fpSame);
    assert.equal(fpSame.overallHash, fpBackup.overallHash);
    assert.equal(diffFingerprintMaps(fpSame.contactHashes, fpBackup.contactHashes).hasChanges, false);

    // Modified phone on b1, deleted b3, added b4
    const changedState = [
      makeBaseContact({ id: 'b1', name: 'علي', phones: ['771111119'] }),
      makeBaseContact({ id: 'b2', name: 'سالم', phones: ['772222222'] }),
      makeBaseContact({ id: 'b4', name: 'جديد', phones: ['774444444'] }),
    ];
    const fpChanged = await computeDatasetFingerprintAsync(changedState);
    assert.ok(fpChanged);
    assert.notEqual(fpChanged.overallHash, fpBackup.overallHash);
    const diff = diffFingerprintMaps(fpChanged.contactHashes, fpBackup.contactHashes);
    assert.equal(diff.hasChanges, true);
    assert.equal(diff.addedCount, 1);
    assert.equal(diff.modifiedCount, 1);
    assert.equal(diff.deletedCount, 1);
    assert.deepEqual(diff.addedIds, ['b4']);
    assert.deepEqual(diff.modifiedIds, ['b1']);
    assert.deepEqual(diff.deletedIds, ['b3']);
  }

  console.log('DATABASE_COMPARISON_ALL_TESTS_PASSED');
}

void runTests();
