import {
  buildContactSearchIndex,
  normalizeBatchNumber,
  normalizeSearchBase,
  normalizeSearchRelaxed,
  searchIndexedContacts,
} from '../src/services/smartSearch.ts';
import type { Contact } from '../src/types/contact.ts';

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

function makeContact(overrides: Partial<Contact> & { id: string; name: string }): Contact {
  return {
    batchNumber: '41',
    country: 'اليمن',
    governorate: 'صنعاء',
    district: 'همدان',
    subDistrict: '',
    village: '',
    street: '',
    block: '',
    phones: ['771000000'],
    normalizedPhones: ['771000000'],
    version: 1,
    createdBy: 'test',
    updatedBy: 'test',
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

const dataset: Contact[] = [
  makeContact({
    id: 'c1',
    name: 'أحمد محمد علي القباطي',
    batchNumber: '41',
    governorate: 'أمانة العاصمة',
    district: 'السبعين',
    village: 'حدة',
    street: 'شارع الخمسين',
    block: 'مربع 4',
    phones: ['+967 771 234 567', '01-456789'],
    normalizedPhones: ['967771234567', '01456789'],
    updatedAt: 5000,
  }),
  makeContact({
    id: 'c2',
    name: 'عبد الرحمن سالم الحمادي',
    batchNumber: '40',
    governorate: 'تعز',
    district: 'القاهرة',
    subDistrict: 'الجمهوري',
    village: 'حوض الأشراف',
    phones: ['0773-987-654', '733112233'],
    normalizedPhones: ['773987654', '733112233'],
    updatedAt: 4000,
  }),
  makeContact({
    id: 'c3',
    name: 'إبراهيم فؤاد رئيس',
    batchNumber: '41',
    governorate: 'الحديدة',
    district: 'الحوك',
    subDistrict: 'منظر',
    village: 'الكثيب',
    phones: ['711556677'],
    normalizedPhones: ['711556677'],
    updatedAt: 3000,
  }),
  makeContact({
    id: 'c4',
    name: 'محمد أحمد صالح',
    batchNumber: '40',
    governorate: 'صنعاء',
    district: 'سنحان وبني بهلول',
    village: 'بيت بوس',
    phones: ['770889900'],
    normalizedPhones: ['770889900'],
    updatedAt: 2000,
  }),
  makeContact({
    id: 'c5',
    name: 'أحمدية سعيد مهيوب',
    batchNumber: '41',
    governorate: 'عدن',
    district: 'صيرة',
    village: 'كريتر',
    phones: ['735443322'],
    normalizedPhones: ['735443322'],
    updatedAt: 1500,
  }),
  makeContact({
    id: 'c6',
    name: 'خالد يحيى الحوثي',
    batchNumber: '42',
    governorate: 'إب',
    district: 'الظهار',
    subDistrict: 'شعب يافع',
    village: 'المعاين',
    phones: ['777654321', '712000999'],
    normalizedPhones: ['777654321', '712000999'],
    updatedAt: 6000,
  }),
  makeContact({
    id: 'c7',
    name: 'سالم علي قاسم',
    batchNumber: '41',
    governorate: 'ذمار',
    district: 'ذمار',
    village: 'السبل',
    phones: ['774012399'],
    normalizedPhones: ['774012399'],
    updatedAt: 1200,
  }),
];

const index = buildContactSearchIndex(dataset);

// 1. Full name + diacritics/non-mutation
{
  const snapshotBefore = JSON.stringify(dataset);
  const res = searchIndexedContacts(index, 'أَحْمَدُ مُحَمَّد عَلِيّ القُبَاطِي', {}, 'asc');
  assert(res.length === 1 && res[0].id === 'c1', 'Test 1: Full name with tashkeel failed');
  assert(JSON.stringify(dataset) === snapshotBefore, 'Original contact objects must never be mutated');
}

// 2. Partial name + relevance order (first name exact > prefix > middle name)
{
  const res = searchIndexedContacts(index, 'أحمد', {}, 'asc');
  const ids = res.map((c) => c.id);
  assert(ids.includes('c1') && ids.includes('c4') && ids.includes('c5'), 'Test 2: Partial name missing matches');
  assert(ids.indexOf('c1') < ids.indexOf('c5'), 'Exact first word أحمد must rank before أحمدية');
  assert(ids.indexOf('c5') < ids.indexOf('c4'), 'Prefix first name أحمدية must rank before middle name أحمد');
}

// 3. Hamza, alef, taa marbuta, compound Arabic names, colloquial geo spelling
{
  assert(normalizeSearchRelaxed('صنعاء') === normalizeSearchRelaxed('صنعا'), 'صنعاء == صنعا');
  assert(normalizeSearchBase('الحديدة') === normalizeSearchBase('الحديده'), 'الحديدة == الحديده');
  assert(normalizeSearchRelaxed('عبد الرحمن') === normalizeSearchRelaxed('عبدالرحمن'), 'عبدالرحمن == عبد الرحمن');

  const rHamza = searchIndexedContacts(index, 'ابراهيم فواد ريس', {}, 'asc');
  assert(rHamza.some((c) => c.id === 'c3'), 'Test 3a: Hamza variations (إ/أ/ؤ/ئ) failed');

  const rCompound = searchIndexedContacts(index, 'عبدالرحمن الحمادي', {}, 'asc');
  assert(rCompound.some((c) => c.id === 'c2'), 'Test 3b: Compound عبد الرحمن <-> عبدالرحمن failed');

  const rGeoColloquial = searchIndexedContacts(index, 'الحديده', {}, 'asc');
  assert(rGeoColloquial.some((c) => c.id === 'c3'), 'Test 3c: الحديده == الحديدة failed');

  const rSanaa = searchIndexedContacts(index, 'صنعا', {}, 'asc');
  assert(rSanaa.some((c) => c.id === 'c4'), 'Test 3d: صنعا == صنعاء failed');
}

// 4. Minor spelling typos without random false positives
{
  const rTypoName = searchIndexedContacts(index, 'محممد القباطي', {}, 'asc');
  assert(rTypoName.length === 1 && rTypoName[0].id === 'c1', 'Test 4a: 1-char typo in name failed');

  const rTypoPlace = searchIndexedContacts(index, 'الحدبيه', {}, 'asc');
  assert(rTypoPlace.some((c) => c.id === 'c3'), 'Test 4b: Minor typo in governorate failed');

  const rUnrelated = searchIndexedContacts(index, 'زكريا طوكيو', {}, 'asc');
  assert(rUnrelated.length === 0, 'Test 4c: Unrelated query must return 0 results');
}

// 5. Full phone number (across formats, +, spaces, dashes, Arabic digits)
{
  const r1 = searchIndexedContacts(index, '771234567', {}, 'asc');
  const r2 = searchIndexedContacts(index, '0771-234-567', {}, 'asc');
  const r3 = searchIndexedContacts(index, '٠٧٧١٢٣٤٥٦٧', {}, 'asc');
  const r4 = searchIndexedContacts(index, '00967 771 234 567', {}, 'asc');
  assert(r1[0]?.id === 'c1', 'Test 5a: Local 9-digit exact match failed');
  assert(r2[0]?.id === 'c1', 'Test 5b: 0771 formatted match failed');
  assert(r3[0]?.id === 'c1', 'Test 5c: Arabic-Indic digit phone match failed');
  assert(r4[0]?.id === 'c1', 'Test 5d: 00967 international phone match failed');
}

// 6. Partial phone number + precision guard against noisy 2-digit interior matches
{
  const rPart = searchIndexedContacts(index, '234567', {}, 'asc');
  assert(rPart.length === 1 && rPart[0].id === 'c1', 'Test 6a: Partial phone suffix failed');

  const rBatch40 = searchIndexedContacts(index, '40', {}, 'asc');
  assert(!rBatch40.some((c) => c.id === 'c7'), 'Test 6b: Searching 40 must NOT match interior phone digits 774012399');
  assert(rBatch40.some((c) => c.id === 'c2' && c.batchNumber === '40'), 'Test 6c: Searching 40 must match Batch 40');
}

// 7. Second / additional phone numbers
{
  const rLandline = searchIndexedContacts(index, '01456789', {}, 'asc');
  assert(rLandline.length === 1 && rLandline[0].id === 'c1', 'Test 7a: 2nd phone landline failed');

  const rSecondMobile = searchIndexedContacts(index, '712000999', {}, 'asc');
  assert(rSecondMobile.length === 1 && rSecondMobile[0].id === 'c6', 'Test 7b: 2nd mobile phone failed');
}

// 8. Governorate & District (plus geo filters)
{
  const rGovDist = searchIndexedContacts(index, 'أمانة العاصمة السبعين', {}, 'asc');
  assert(rGovDist.length === 1 && rGovDist[0].id === 'c1', 'Test 8a: Gov + district query failed');

  const rFiltered = searchIndexedContacts(
    index,
    'خالد',
    { filterGovernorate: 'إب', filterDistrict: 'الظهار' },
    'asc'
  );
  assert(rFiltered.length === 1 && rFiltered[0].id === 'c6', 'Test 8b: Geo filter + smart search failed');

  const rFilteredMiss = searchIndexedContacts(
    index,
    'خالد',
    { filterGovernorate: 'عدن' },
    'asc'
  );
  assert(rFilteredMiss.length === 0, 'Test 8c: Geo filter must restrict results cleanly');
}

// 9. Village, Street, and historical Block (المربع) + compound full address
{
  assert(searchIndexedContacts(index, 'حدة', {}, 'asc')[0]?.id === 'c1', 'Test 9a: Village match failed');
  assert(searchIndexedContacts(index, 'شارع الخمسين', {}, 'asc')[0]?.id === 'c1', 'Test 9b: Street match failed');
  assert(searchIndexedContacts(index, 'مربع 4', {}, 'asc')[0]?.id === 'c1', 'Test 9c: Historical block match failed');
}

// 10. Name + Governorate combined
{
  const r = searchIndexedContacts(index, 'سالم تعز', {}, 'asc');
  assert(r.length === 1 && r[0].id === 'c2', 'Test 10: Name + governorate failed');
}

// 11. Name + Batch Number combined (including new batch 42)
{
  const r40 = searchIndexedContacts(index, 'أحمد 40', {}, 'asc');
  assert(r40.length === 1 && r40[0].id === 'c4', 'Test 11a: Name + batch 40 failed');

  const r42 = searchIndexedContacts(index, 'خالد 42', {}, 'asc');
  assert(r42.length === 1 && r42[0].id === 'c6', 'Test 11b: Name + new batch 42 failed');
}

// 12. Offline search (zero network/Firestore dependencies; works on cloned cached array)
{
  const offlineClone: Contact[] = JSON.parse(JSON.stringify(dataset));
  const offlineIndex = buildContactSearchIndex(offlineClone);
  const offlineRes = searchIndexedContacts(offlineIndex, 'قباطي صنعاء', {}, 'asc');
  // c1 is أمانة العاصمة, not صنعاء — verify strictness AND valid offline hit for حدة
  assert(offlineRes.length === 0, 'Test 12a: Offline strict AND check failed');
  const offlineHit = searchIndexedContacts(offlineIndex, 'قباطي حدة', {}, 'asc');
  assert(offlineHit.length === 1 && offlineHit[0].id === 'c1', 'Test 12b: Offline local search failed');
}

// 13. High-volume benchmark (3,000 contacts indexed & searched cleanly under strict latency)
{
  const largeList: Contact[] = [];
  for (let i = 0; i < 3000; i++) {
    largeList.push(
      makeContact({
        id: `bulk_${i}`,
        name: i === 1500 ? 'زيد عبد الله المقطري' : `طالب رقم ${i} المنصور`,
        batchNumber: i % 2 === 0 ? '41' : '40',
        governorate: i % 3 === 0 ? 'تعز' : 'صنعاء',
        district: i % 3 === 0 ? 'المظفر' : 'السبعين',
        village: i === 1500 ? 'المقاطرة' : `قرية ${i % 50}`,
        phones: [`77${String(1000000 + i)}`],
        normalizedPhones: [`77${String(1000000 + i)}`],
      })
    );
  }
  const tBuildStart = performance.now();
  const largeIndex = buildContactSearchIndex(largeList);
  const buildMs = performance.now() - tBuildStart;

  const tSearchStart = performance.now();
  const hit = searchIndexedContacts(largeIndex, 'المقطري عبدالله تعز', {}, 'asc');
  const searchMs = performance.now() - tSearchStart;

  assert(hit.length === 1 && hit[0].id === 'bulk_1500', 'Test 13a: High-volume accuracy failed');
  assert(searchMs < 150, `Test 13b: Search took too long (${searchMs.toFixed(1)}ms)`);
  console.log(`Benchmark (3,000 contacts): index=${buildMs.toFixed(1)}ms, search=${searchMs.toFixed(1)}ms`);
}

// 14. Multi-word out-of-order query + Al-article stripping + Arabic A-Z / Z-A / Recent sort
{
  const rOutOfOrder = searchIndexedContacts(index, 'القباطي حدة 41 أحمد', {}, 'asc');
  assert(rOutOfOrder.length === 1 && rOutOfOrder[0].id === 'c1', 'Test 14a: Out-of-order multi-word query failed');

  const rWithoutAl = searchIndexedContacts(index, 'حوثي ظهار', {}, 'asc');
  assert(rWithoutAl.length === 1 && rWithoutAl[0].id === 'c6', 'Test 14b: Definite-article ال tolerance failed');

  const desc = searchIndexedContacts(index, '', { filterBatch: '41' }, 'desc');
  const asc = searchIndexedContacts(index, '', { filterBatch: '41' }, 'asc');
  assert(asc[0].id !== desc[0].id, 'Test 14c: Asc vs Desc sort order check failed');

  const recent = searchIndexedContacts(index, '', {}, 'recent');
  assert(recent[0].id === 'c6', 'Test 14d: Recent sort order check failed');
}

// 15. Batch normalization (spaces, directional marks, Arabic-Indic & Persian digits)
{
  assert(normalizeBatchNumber(' ٤١ ') === '41', 'Test 15a: Arabic-Indic digits + spaces must normalize to 41');
  assert(normalizeBatchNumber('۴۱\u200F') === '41', 'Test 15b: Persian digits + RTL mark must normalize to 41');

  const dirtyDataset: Contact[] = [
    makeContact({ id: 'b1', name: 'سجل عادي', batchNumber: '41' }),
    makeContact({ id: 'b2', name: 'سجل بأرقام هندية', batchNumber: ' ٤١\u200F ' }),
    makeContact({ id: 'b3', name: 'سجل أربعون', batchNumber: '40' }),
  ];
  const dirtyIndex = buildContactSearchIndex(dirtyDataset);
  const filtered41 = searchIndexedContacts(dirtyIndex, '', { filterBatch: ' 41\u200E ' }, 'asc');
  assert(filtered41.length === 2, 'Test 15c: Normalized batch 41 filter must include both 41 records without dropping dirty record');
}

console.log('ALL 15 SMART SEARCH SCENARIOS PASSED SUCCESSFULLY');
