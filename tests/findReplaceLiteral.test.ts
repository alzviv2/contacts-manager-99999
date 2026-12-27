import assert from 'node:assert/strict';
import {
  buildContactPatchesFromSelections,
  computeLiteralFindAndReplaceValue,
  FIND_REPLACE_SCOPE_OPTIONS,
  findLiteralNonOverlappingRanges,
  scanContactsForLiteralFindReplace,
} from '../src/services/findReplace';
import type { Contact } from '../src/types/contact';

function makeContact(overrides: Partial<Contact> & { id: string; name: string }): Contact {
  return {
    country: '',
    governorate: '',
    district: '',
    subDistrict: '',
    village: '',
    street: '',
    batchNumber: '',
    phones: [],
    normalizedPhones: [],
    version: 1,
    createdAt: 1,
    createdBy: 'test',
    updatedAt: 1,
    updatedBy: 'test',
    ...overrides,
  };
}

const fixtures: Contact[] = [
  makeContact({
    id: 'c1',
    name: 'مُحَمَّدُ صالح',
    street: 'الشارع   الأول، حي (النور). a+b* = 5',
    village: 'قرية, test a+b* and aab + aaa',
    phones: ['777123456'],
    normalizedPhones: ['777123456'],
    customFields: [{ label: 'ملاحظات', value: 'مُحَمَّدِ لا يطابق مُحَمَّدُ | x*y+z.(1)' }],
  }),
  makeContact({
    id: 'c2',
    name: '  خالد  ',
    street: 'خالد خالد   خالد',
    district: 'مديرية 7، حارة, 7',
    phones: ['733777700'],
    normalizedPhones: ['733777700'],
  }),
  makeContact({
    id: 'c3',
    name: 'محمد بدون تشكيل',
    street: 'أحمد @ # -',
    deleted: false,
  }),
  makeContact({
    id: 'c4',
    name: 'مُحَمَّدُ محذوف',
    street: '   a+b* (.)،,',
    deleted: true,
  }),
];

const originalSnapshot = JSON.stringify(fixtures);

// 1. البحث عن حرف منفرد
{
  const r = scanContactsForLiteralFindReplace(fixtures, 'خ', '');
  assert.equal(r.uniqueContactsCount, 1);
  assert.equal(r.totalMatchesCount, 4); // 1 in name + 3 in street
}

// 2. البحث عن كلمة كاملة
{
  const r = scanContactsForLiteralFindReplace(fixtures, 'خالد', '');
  assert.equal(r.uniqueContactsCount, 1);
  assert.equal(r.totalMatchesCount, 4);
}

// 3. البحث عن رقم منفرد
{
  const r = scanContactsForLiteralFindReplace(fixtures, '5', '');
  assert.equal(r.uniqueContactsCount, 1);
  assert.equal(r.totalMatchesCount, 2); // '5' in c1.street + '777123456'
  const r7 = scanContactsForLiteralFindReplace(fixtures, '7', '');
  assert.equal(r7.uniqueContactsCount, 2);
}

// 4. البحث عن مسافة واحدة
{
  const singleSpace = scanContactsForLiteralFindReplace(fixtures, ' ', '');
  assert.ok(singleSpace.totalMatchesCount > 0);
  const c2Name = singleSpace.items.find((i) => i.contact.id === 'c2' && i.fieldLabel === 'الاسم');
  assert.ok(c2Name);
  assert.equal(c2Name!.matchCount, 4); // 2 leading + 2 trailing
}

// 5. البحث عن مسافتين متتاليتين داخل ثلاث مسافات => مطابقة واحدة فقط
{
  const ranges = findLiteralNonOverlappingRanges('   ', '  ');
  assert.equal(ranges.length, 1);
  assert.deepEqual(ranges, [{ start: 0, end: 2 }]);

  const c1Street = scanContactsForLiteralFindReplace(fixtures, '  ', ' ');
  const hit = c1Street.items.find((i) => i.contact.id === 'c1' && i.fieldLabel === 'الشارع');
  assert.ok(hit);
  assert.equal(hit!.matchCount, 1);
  assert.equal(hit!.proposedValue, 'الشارع  الأول، حي (النور). a+b* = 5');
}

// 6. البحث عن فاصلة عربية
{
  const r = scanContactsForLiteralFindReplace(fixtures, '،', '');
  assert.equal(r.uniqueContactsCount, 2);
  assert.equal(r.totalMatchesCount, 2);
}

// 7. البحث عن فاصلة إنجليزية
{
  const r = scanContactsForLiteralFindReplace(fixtures, ',', '');
  assert.equal(r.uniqueContactsCount, 2);
  assert.equal(r.totalMatchesCount, 2);
}

// 8. البحث عن رمز منفرد
{
  const r = scanContactsForLiteralFindReplace(fixtures, '@', '');
  assert.equal(r.uniqueContactsCount, 1);
  assert.equal(r.totalMatchesCount, 1);
}

// 9. البحث عن علامة تشكيل منفردة (الفتحة \u064E)
{
  const r = scanContactsForLiteralFindReplace(fixtures, '\u064E', '');
  assert.equal(r.uniqueContactsCount, 1);
  assert.equal(r.totalMatchesCount, 6); // 2 in c1.name + 4 in c1.customFields[0] (two مُحَمَّد...)
}

// 10 & 11. كلمة تحتوي على تشكيل مطابق ولا تطابق مختلفة التشكيل أو بدون تشكيل
{
  const r = scanContactsForLiteralFindReplace(fixtures, 'مُحَمَّدُ', '');
  assert.equal(r.uniqueContactsCount, 1); // c4 is deleted
  assert.equal(r.totalMatchesCount, 2); // c1.name + once inside c1.customFields (does NOT match مُحَمَّدِ or محمد)

  const rDiff = scanContactsForLiteralFindReplace(fixtures, 'مُحَمَّدِ', '');
  assert.equal(rDiff.uniqueContactsCount, 1);
  assert.equal(rDiff.totalMatchesCount, 1); // only in c1.customFields

  const rPlain = scanContactsForLiteralFindReplace(fixtures, 'محمد', '');
  assert.equal(rPlain.uniqueContactsCount, 1);
  assert.equal(rPlain.totalMatchesCount, 1); // only c3
}

// 12. الرموز "(" و "." و "+" و "*" كنصوص حرفية
{
  const openParen = scanContactsForLiteralFindReplace(fixtures, '(', '');
  assert.equal(openParen.totalMatchesCount, 2);
  const dot = scanContactsForLiteralFindReplace(fixtures, '.', '');
  assert.equal(dot.totalMatchesCount, 2);
  const plus = scanContactsForLiteralFindReplace(fixtures, '+', '');
  assert.equal(plus.totalMatchesCount, 4); // c1.street (1) + c1.village (2) + c1.customFields (1)
  const star = scanContactsForLiteralFindReplace(fixtures, '*', '');
  assert.equal(star.totalMatchesCount, 3);
}

// 13. البحث عن "a+b*" كنص حرفي
{
  const r = scanContactsForLiteralFindReplace(fixtures, 'a+b*', 'XYZ');
  assert.equal(r.uniqueContactsCount, 1);
  assert.equal(r.totalMatchesCount, 2);
  const streetItem = r.items.find((i) => i.fieldLabel === 'الشارع')!;
  const villageItem = r.items.find((i) => i.fieldLabel === 'القرية')!;
  assert.equal(streetItem.proposedValue, 'الشارع   الأول، حي (النور). XYZ = 5');
  assert.equal(villageItem.proposedValue, 'قرية, test XYZ and aab + aaa');
}

// 14 & 15. نص مكرر عدة مرات داخل جهة اتصال واحدة وعدّ الجهات المختلفة
{
  const r = scanContactsForLiteralFindReplace(fixtures, 'خالد', 'سالم');
  assert.equal(r.totalMatchesCount, 4);
  assert.equal(r.uniqueContactsCount, 1);
}

// 16. عدم احتساب المطابقات المتداخلة
{
  assert.equal(findLiteralNonOverlappingRanges('aaa', 'aa').length, 1);
  assert.equal(findLiteralNonOverlappingRanges('aaaa', 'aa').length, 2);
  assert.equal(findLiteralNonOverlappingRanges('   ', '  ').length, 1);
  assert.equal(findLiteralNonOverlappingRanges('    ', '  ').length, 2);
  assert.equal(findLiteralNonOverlappingRanges('abababa', 'aba').length, 2);
}

// 17 & 18. التحديث الفوري أثناء الكتابة والحذف والعودة للحالة الابتدائية عند المسح
{
  const s1 = scanContactsForLiteralFindReplace(fixtures, 'a', '');
  const s2 = scanContactsForLiteralFindReplace(fixtures, 'a+', '');
  const s3 = scanContactsForLiteralFindReplace(fixtures, 'a+b*', '');
  const s4 = scanContactsForLiteralFindReplace(fixtures, '', '');
  assert.ok(s1.totalMatchesCount >= s2.totalMatchesCount);
  assert.ok(s2.totalMatchesCount >= s3.totalMatchesCount);
  assert.deepEqual(s4, { items: [], totalMatchesCount: 0, uniqueContactsCount: 0 });
}

// 19, 20, 21. الاستبدال الفردي والكلي والحذف عند ترك النص البديل فارغاً مع الحفاظ على المسافات غير المستبدلة
{
  // Bulk replacement preserving untouched leading/trailing spaces
  const scan = scanContactsForLiteralFindReplace(fixtures, 'خالد', 'علي');
  const bulkPatches = buildContactPatchesFromSelections(
    scan.items.map((item) => ({ item, nextValue: item.proposedValue })),
    { preserveWhitespace: true }
  );
  assert.equal(bulkPatches.length, 1);
  assert.equal(bulkPatches[0].patch.name, '  علي  ');
  assert.equal(bulkPatches[0].patch.street, 'علي علي   علي');

  // Individual replacement leaving only the first field selected
  const singlePatch = buildContactPatchesFromSelections(
    [{ item: scan.items[0], nextValue: scan.items[0].proposedValue }],
    { preserveWhitespace: true }
  );
  assert.equal(singlePatch.length, 1);
  assert.equal(singlePatch[0].patch.name, '  علي  ');
  assert.equal(singlePatch[0].patch.street, undefined);

  // Empty replacement deletes ONLY matched occurrences
  const del = computeLiteralFindAndReplaceValue('الشارع   الأول، a+b*', 'a+b*', '');
  assert.equal(del.matched, true);
  assert.equal(del.matchCount, 1);
  assert.equal(del.proposedValue, 'الشارع   الأول، ');

  // Deleting double space inside triple space removes only 1 pair, leaving 1 space
  const delSp = computeLiteralFindAndReplaceValue('   ', '  ', '');
  assert.equal(delSp.matchCount, 1);
  assert.equal(delSp.proposedValue, ' ');

  // Match count strictly equals number of non-overlapping replacements performed
  const repRes = computeLiteralFindAndReplaceValue('aaaaXaaaa', 'aa', '#');
  assert.equal(repRes.matchCount, 4);
  assert.equal(repRes.proposedValue, '##X##');

  // Preserving untouched spaces when deleting a symbol in a custom field
  const symScan = scanContactsForLiteralFindReplace(fixtures, 'a+b*', '');
  const symPatches = buildContactPatchesFromSelections(
    symScan.items.map((item) => ({ item, nextValue: item.proposedValue })),
    { preserveWhitespace: true }
  );
  assert.equal(symPatches[0].patch.street, 'الشارع   الأول، حي (النور).  = 5');

  // Verify name cannot be left completely empty after replacement
  const emptyNameScan = scanContactsForLiteralFindReplace(
    [makeContact({ id: 'n1', name: '  أ  ' })],
    'أ',
    ''
  );
  assert.throws(() =>
    buildContactPatchesFromSelections(
      [{ item: emptyNameScan.items[0], nextValue: emptyNameScan.items[0].proposedValue }],
      { preserveWhitespace: true }
    )
  );
}

// 23. التأكد من عدم تعديل البيانات الأصلية إطلاقًا
assert.equal(JSON.stringify(fixtures), originalSnapshot);

// 24. اختبارات نطاقات البحث العشرة والمثال الإلزامي (إب) دون أي تعديل على بيانات حقيقية
{
  assert.deepEqual(
    FIND_REPLACE_SCOPE_OPTIONS.map((o) => o.label),
    [
      'جميع حقول جهات الاتصال',
      'الاسم',
      'أرقام الهواتف',
      'العنوان بجميع حقوله',
      'المحافظة',
      'المديرية',
      'العزلة/المنطقة',
      'القرية/الحي',
      'الشارع',
      'الحقول الإضافية',
    ]
  );

  const scopeFixtures: Contact[] = [
    makeContact({
      id: 's1',
      name: 'أحمد إب',
      governorate: 'إب',
      district: 'مديرية إب',
      subDistrict: 'عزلة إب',
      village: 'قرية إب',
      street: 'شارع إب العام',
      block: 'مربع إب',
      batchNumber: 'إب-1',
      phones: ['777001122', '733001199'],
      normalizedPhones: ['777001122', '733001199'],
      social: { email: 'ib@example.com', whatsapp: '777001122', facebook: 'صفحة إب' },
      customFields: [
        { label: 'ملاحظات المكتب', value: 'فرع إب الرئيسي' },
        { label: 'التخصص', value: 'تجارة عامة' },
      ],
    }),
    makeContact({
      id: 's2',
      name: 'سالم علي',
      governorate: 'صنعاء',
      district: 'إب الجديدة',
      subDistrict: 'عزلة أخرى',
      village: 'قرية النور',
      street: 'شارع السبعين',
      phones: ['777009988'],
      normalizedPhones: ['777009988'],
      customFields: [{ label: 'وصف الموقع', value: 'مقابل مكتب إب' }],
    }),
  ];

  const scopeSnapshot = JSON.stringify(scopeFixtures);

  // المثال الإلزامي: البحث عن "إب" في نطاق "المحافظة" يستبدل المحافظة فقط
  const govScan = scanContactsForLiteralFindReplace(scopeFixtures, 'إب', 'تعز', 'governorate');
  assert.equal(govScan.uniqueContactsCount, 1);
  assert.equal(govScan.totalMatchesCount, 1);
  assert.equal(govScan.items.length, 1);
  assert.equal(govScan.items[0].contact.name, 'أحمد إب');
  assert.equal(govScan.items[0].fieldLabel, 'المحافظة');

  const govPatches = buildContactPatchesFromSelections(
    govScan.items.map((item) => ({ item, nextValue: item.proposedValue })),
    { preserveWhitespace: true }
  );
  assert.equal(govPatches.length, 1);
  assert.deepEqual(govPatches[0].patch, { governorate: 'تعز' });
  assert.deepEqual(govPatches[0].revertPatch, { governorate: 'إب' });

  // المثال الإلزامي: البحث عن "إب" في "جميع حقول جهات الاتصال" يعرض كل المطابقات مع اسم الحقل
  const allScan = scanContactsForLiteralFindReplace(scopeFixtures, 'إب', 'تعز', 'all');
  assert.equal(allScan.uniqueContactsCount, 2);
  assert.equal(allScan.totalMatchesCount, 12);
  assert.equal(allScan.items.length, 12);
  assert.ok(allScan.items.some((i) => i.contact.id === 's1' && i.fieldLabel === 'الاسم'));
  assert.ok(allScan.items.some((i) => i.contact.id === 's1' && i.fieldLabel === 'المحافظة'));
  assert.ok(allScan.items.some((i) => i.contact.id === 's1' && i.fieldLabel === 'المديرية'));
  assert.ok(allScan.items.some((i) => i.contact.id === 's1' && i.fieldLabel === 'العزلة'));
  assert.ok(allScan.items.some((i) => i.contact.id === 's1' && i.fieldLabel === 'القرية'));
  assert.ok(allScan.items.some((i) => i.contact.id === 's1' && i.fieldLabel === 'الشارع'));
  assert.ok(allScan.items.some((i) => i.contact.id === 's1' && i.fieldLabel === 'فيسبوك'));
  assert.ok(
    allScan.items.some((i) => i.contact.id === 's1' && i.fieldLabel === 'حقل إضافي: ملاحظات المكتب')
  );
  assert.ok(
    allScan.items.some((i) => i.contact.id === 's2' && i.fieldLabel === 'حقل إضافي: وصف الموقع')
  );

  // نطاق "الاسم"
  const nameScan = scanContactsForLiteralFindReplace(scopeFixtures, 'إب', 'تعز', 'name');
  assert.equal(nameScan.uniqueContactsCount, 1);
  assert.equal(nameScan.totalMatchesCount, 1);
  assert.equal(nameScan.items[0].fieldLabel, 'الاسم');
  const namePatches = buildContactPatchesFromSelections(
    nameScan.items.map((item) => ({ item, nextValue: item.proposedValue })),
    { preserveWhitespace: true }
  );
  assert.deepEqual(namePatches[0].patch, { name: 'أحمد تعز' });

  // نطاق "أرقام الهواتف"
  const phoneScan = scanContactsForLiteralFindReplace(scopeFixtures, '0011', '9988', 'phones');
  assert.equal(phoneScan.uniqueContactsCount, 1);
  assert.equal(phoneScan.totalMatchesCount, 2);
  assert.deepEqual(
    phoneScan.items.map((i) => i.fieldLabel),
    ['رقم الهاتف 1', 'رقم الهاتف 2']
  );
  const phonePatches = buildContactPatchesFromSelections(
    phoneScan.items.map((item) => ({ item, nextValue: item.proposedValue })),
    { preserveWhitespace: true }
  );
  assert.equal(phonePatches.length, 1);
  assert.deepEqual(phonePatches[0].patch.phones, ['777998822', '733998899']);
  assert.equal((phonePatches[0].patch as Record<string, unknown>).name, undefined);

  // استبدال رقم هاتف واحد فقط في نطاق "أرقام الهواتف"
  const singlePhonePatch = buildContactPatchesFromSelections(
    [{ item: phoneScan.items[0], nextValue: phoneScan.items[0].proposedValue }],
    { preserveWhitespace: true }
  );
  assert.deepEqual(singlePhonePatch[0].patch.phones, ['777998822', '733001199']);

  // نطاق "العنوان بجميع حقوله" لا يشمل الاسم أو الدفعة أو فيسبوك أو الحقول الإضافية
  const addressScan = scanContactsForLiteralFindReplace(scopeFixtures, 'إب', 'تعز', 'address');
  assert.equal(addressScan.uniqueContactsCount, 2);
  assert.equal(addressScan.totalMatchesCount, 7); // s1: gov, dist, sub, vil, st, block (6) + s2: dist (1)
  assert.ok(addressScan.items.every((i) => i.target.kind === 'core' && i.target.key !== 'name' && i.target.key !== 'batchNumber'));

  // نطاقات حقول العنوان الفردية
  for (const [scope, expectedLabel] of [
    ['district', 'المديرية'],
    ['subDistrict', 'العزلة'],
    ['village', 'القرية'],
    ['street', 'الشارع'],
  ] as const) {
    const res = scanContactsForLiteralFindReplace(scopeFixtures, 'إب', 'تعز', scope);
    assert.ok(res.items.length >= 1, `Expected matches for scope ${scope}`);
    assert.ok(res.items.every((i) => i.fieldLabel === expectedLabel));
    const patches = buildContactPatchesFromSelections(
      res.items.map((item) => ({ item, nextValue: item.proposedValue })),
      { preserveWhitespace: true }
    );
    for (const p of patches) {
      assert.deepEqual(Object.keys(p.patch), [scope]);
    }
  }

  // نطاق "الحقول الإضافية" يقتصر على الحقول الإضافية ويعرض اسم الحقل الفعلي
  const customScan = scanContactsForLiteralFindReplace(scopeFixtures, 'إب', 'تعز', 'custom_all');
  assert.equal(customScan.uniqueContactsCount, 2);
  assert.equal(customScan.totalMatchesCount, 2);
  assert.deepEqual(
    customScan.items.map((i) => i.fieldLabel),
    ['حقل إضافي: ملاحظات المكتب', 'حقل إضافي: وصف الموقع']
  );
  const customPatches = buildContactPatchesFromSelections(
    customScan.items.map((item) => ({ item, nextValue: item.proposedValue })),
    { preserveWhitespace: true }
  );
  assert.equal(customPatches.length, 2);
  assert.deepEqual(customPatches[0].patch.customFields, [
    { label: 'ملاحظات المكتب', value: 'فرع تعز الرئيسي' },
    { label: 'التخصص', value: 'تجارة عامة' },
  ]);
  assert.equal(customPatches[0].patch.governorate, undefined);
  assert.equal(customPatches[0].patch.name, undefined);

  assert.equal(JSON.stringify(scopeFixtures), scopeSnapshot);
}

console.log('FIND_REPLACE_LITERAL_ALL_TESTS_PASSED');
