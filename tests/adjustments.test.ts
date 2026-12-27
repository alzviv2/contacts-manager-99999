import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import type { Contact, GeoLocationNode } from '../src/types/contact.ts';
import { buildContactSearchIndex, searchIndexedContacts } from '../src/services/smartSearch.ts';
import {
  buildCsvString,
  buildHtmlDocumentString,
  buildVcfString,
  buildWhatsAppChatUrl,
  buildXlsxWorkbook,
  foldVCardLine,
  formatPhoneForWhatsAppVCard,
} from '../src/services/exportEngine.ts';
import {
  buildSmartImportPlan,
  detectVcfMetadata,
  parseVcfContent,
} from '../src/services/importEngine.ts';
import { sanitizeCustomFields } from '../src/services/firestoreService.ts';
import { evaluateGeoDeletionSafety } from '../src/services/geoManagement.ts';
import {
  COUNTRIES,
  DJIBOUTI_GOVERNORATES,
  PALESTINE_GOVERNORATES,
  getDistrictsForLocation,
  getGovernoratesForCountry,
  getSelectableGovernorates,
  getVillagesForLocation,
  YEMEN_GOVERNORATES,
} from '../src/data/yemenData.ts';
import { CLOUD_APP_URL } from '../src/firebase.ts';
import {
  getThemesByGroup,
  THEME_DEFINITIONS,
  THEME_GROUPS,
  VALID_THEME_IDS,
} from '../src/services/themeEngine.ts';
import {
  DEFAULT_FONT_SIZE,
  DEFAULT_PREFS,
  enforcePermanentDisplayPrefs,
  FONT_SIZE_RANGES,
  getFontSizeTier,
  normalizeFontSize,
  updateSearchPlaceholder,
} from '../src/utils/displayPrefs.ts';

function makeContact(overrides: Partial<Contact> = {}): Contact {
  return {
    id: 'c_test_1',
    name: 'علي حسن محمد',
    batchNumber: '41',
    country: 'اليمن',
    governorate: 'أمانة العاصمة',
    district: 'السبعين',
    subDistrict: '',
    village: 'حدة',
    street: 'شارع الستين',
    block: '',
    phones: ['777123456'],
    normalizedPhones: ['777123456'],
    customFields: [
      { label: 'التخصص', value: 'هندسة برمجيات' },
      { label: 'جهة العمل', value: 'مستشفى الثورة' },
    ],
    version: 1,
    createdBy: 'u1',
    updatedBy: 'u1',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function collectFiles(dirRel: string, exts: string[]): string[] {
  const root = path.resolve(process.cwd(), dirRel);
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'build' || entry.name === 'dist') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (exts.some((ext) => entry.name.endsWith(ext))) {
        out.push(full);
      }
    }
  };
  walk(root);
  return out;
}

async function runTests(): Promise<void> {
  // 1. Custom fields sanitization & deduplication
  {
    const cleaned = sanitizeCustomFields([
      { label: ' التخصص ', value: ' طب بشري ' },
      { label: 'التخصص', value: 'مكرر' },
      { label: '   ', value: 'قيمة بلا اسم' },
      { label: 'ملاحظات', value: '' },
    ]);
    assert.equal(cleaned.length, 2, 'Duplicate normalized labels and blank labels must be dropped');
    assert.equal(cleaned[0].label, 'التخصص');
    assert.equal(cleaned[0].value, 'طب بشري');
    assert.equal(cleaned[1].label, 'ملاحظات');
    assert.equal(cleaned[1].value, '');
  }

  // 2. Smart search indexing includes customFields labels & values
  {
    const contactWithField = makeContact();
    const otherContact = makeContact({
      id: 'c_test_2',
      name: 'خالد صالح أحمد',
      customFields: [{ label: 'المسمى', value: 'محاسب قانوني' }],
    });
    const index = buildContactSearchIndex([contactWithField, otherContact]);
    const byValue = searchIndexedContacts(index, 'برمجيات', {}, 'asc');
    assert.equal(byValue.length, 1);
    assert.equal(byValue[0].id, 'c_test_1');

    const byLabel = searchIndexedContacts(index, 'جهة العمل', {}, 'asc');
    assert.equal(byLabel.length, 1);
    assert.equal(byLabel[0].id, 'c_test_1');
  }

  // 3. Export Engine includes customFields in VCF, CSV, HTML, XLSX
  {
    const cWith = makeContact();
    const vcf = buildVcfString([cWith]);
    assert.match(vcf, /X-CUSTOM;CHARSET=UTF-8:التخصص=هندسة برمجيات/);
    assert.match(vcf, /التخصص: هندسة برمجيات/);

    const csv = buildCsvString([cWith]);
    assert.match(csv, /الحقول الإضافية/);
    assert.match(csv, /التخصص: هندسة برمجيات/);

    const html = buildHtmlDocumentString([cWith], 'دليل الدفعة 40 و41', '2026-12-13');
    assert.match(html, /الحقول الإضافية/);
    assert.match(html, /مستشفى الثورة/);

    const wb = buildXlsxWorkbook([cWith]);
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]]);
    assert.equal(rows.length, 1);
    assert.ok(String(rows[0]['الحقول الإضافية'] || '').includes('التخصص: هندسة برمجيات'));

    // Without custom fields, column is omitted cleanly
    const cWithout = makeContact({ id: 'c_plain', customFields: undefined });
    assert.ok(!buildCsvString([cWithout]).includes('الحقول الإضافية'));
  }

  // 4. Guarded Geographic Deletion Safety Evaluation & Unused Modals Removed
  {

    // Runtime check: evaluateGeoDeletionSafety allows unlinked childless governorate, blocks linked/parent ones
    const freeGov: GeoLocationNode = {
      id: 'gov_free_test',
      level: 'governorate',
      name: 'محافظة اختبار',
      normalizedName: 'محافظة اختبار',
      parentId: '',
      country: 'اليمن',
      governorateName: 'محافظة اختبار',
      createdBy: 'sys',
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    };
    const linkedGov: GeoLocationNode = {
      id: 'gov_amanat',
      level: 'governorate',
      name: 'أمانة العاصمة',
      normalizedName: 'امانة العاصمة',
      parentId: '',
      country: 'اليمن',
      governorateName: 'أمانة العاصمة',
      createdBy: 'sys',
      createdAt: 1700000000000,
      updatedAt: 1700000000000,
    };
    const linkedContact = makeContact({ id: 'c_gov', governorate: 'أمانة العاصمة' });
    const safetyReport = evaluateGeoDeletionSafety(
      [
        {
          selectionKey: 'node:gov_free_test',
          level: 'governorate',
          name: freeGov.name,
          displayName: freeGov.name,
          country: 'اليمن',
          governorate: freeGov.name,
          district: '',
          subDistrict: '',
          village: '',
          street: '',
          node: freeGov,
          linkedContactCount: 0,
          childGeoCount: 0,
          isNamelessOrEmpty: false,
        },
        {
          selectionKey: 'node:gov_amanat',
          level: 'governorate',
          name: linkedGov.name,
          displayName: linkedGov.name,
          country: 'اليمن',
          governorate: linkedGov.name,
          district: '',
          subDistrict: '',
          village: '',
          street: '',
          node: linkedGov,
          linkedContactCount: 0,
          childGeoCount: 0,
          isNamelessOrEmpty: false,
        },
      ],
      [freeGov, linkedGov],
      [linkedContact]
    );
    assert.equal(safetyReport.allowedItems.length, 1);
    assert.equal(safetyReport.allowedItems[0].node?.id, 'gov_free_test');
    assert.equal(safetyReport.blockedEntries.length, 1);
    assert.equal(safetyReport.blockedEntries[0].item.node?.id, 'gov_amanat');

    // Verify GeoLocationsModal and ContactDetailsModal are cleanly removed
    assert.equal(fs.existsSync(path.resolve(process.cwd(), 'src/components/GeoLocationsModal.tsx')), false);
    assert.equal(fs.existsSync(path.resolve(process.cwd(), 'src/components/ContactDetailsModal.tsx')), false);
  }

  // 5. Dynamic Cloud URL & Super Admin Gating + Pinned Top-Left Close + Activity Log ("سجل النشاط") + Unified Display Button
  {
    assert.equal(typeof CLOUD_APP_URL, 'string');
    const firebaseSrc = readRepoFile('src/firebase.ts');
    assert.match(firebaseSrc, /resolveCloudAppUrl/);
    const appSrc = readRepoFile('src/App.tsx');
    assert.match(appSrc, /فتح الموقع السحابي/);
    assert.match(appSrc, /لم يتم نشر نسخة الويب بعد/);
    assert.ok(!appSrc.includes('Web App'), 'Web App badge must be removed from Cloud URL button');
    assert.match(appSrc, /CLOUD_APP_URL/);
    assert.match(appSrc, /clearUserSessionCache/);
    assert.match(appSrc, /سجل النشاط/);
    assert.match(appSrc, /setShowDisplaySizeModal\(true\)/);

    const auditSrc = readRepoFile('src/components/AuditLogsModal.tsx');
    assert.match(auditSrc, /سجل النشاط/);
    assert.match(auditSrc, /sticky top-0/);

    const trashSrc = readRepoFile('src/components/TrashModal.tsx');
    assert.match(trashSrc, /sticky top-0/);
  }

  // 6. Visitor Mode & Cache Preservation
  {
    const offlineDbSrc = readRepoFile('src/services/offlineDb.ts');
    const clearFnMatch = offlineDbSrc.match(/export async function clearUserSessionCache[\s\S]*?\n\}/);
    assert.ok(clearFnMatch, 'clearUserSessionCache must exist');
    assert.ok(clearFnMatch![0].includes("'session_cache'"));
    assert.ok(!clearFnMatch![0].includes("'contacts'"), 'Sign-out must not wipe local contacts cache');
    assert.ok(!clearFnMatch![0].includes("'geo_locations'"), 'Sign-out must not wipe local geo cache');
  }

  // 7. Android API 23 -> 35/37 Compatibility, Custom Fields, Visitor Mode, & Cloud Button
  {
    const gradleSrc = readRepoFile('android-native-backup/app/build.gradle.kts');
    assert.match(gradleSrc, /minSdk\s*=\s*23/);
    assert.match(gradleSrc, /compileSdk\s*=\s*35/);
    assert.match(gradleSrc, /targetSdk\s*=\s*35/);
    assert.match(gradleSrc, /CLOUD_APP_URL/);

    const manifestSrc = readRepoFile('android-native-backup/app/src/main/AndroidManifest.xml');
    assert.match(manifestSrc, /com\.whatsapp/);
    assert.match(manifestSrc, /android:usesCleartextTraffic="false"/);

    assert.ok(
      fs.existsSync(path.resolve(process.cwd(), 'android-native-backup/app/src/main/res/mipmap-anydpi/ic_launcher.xml')),
      'Pre-API 26 launcher fallback xml must exist'
    );
    assert.ok(
      fs.existsSync(path.resolve(process.cwd(), 'android-native-backup/app/src/main/res/mipmap-anydpi/ic_launcher_round.xml')),
      'Pre-API 26 round launcher fallback xml must exist'
    );

    const appUpdateMgrSrc = readRepoFile('android-native-backup/app/src/main/java/com/contacts/manager/update/AppUpdateManager.kt');
    assert.match(appUpdateMgrSrc, /Build\.VERSION_CODES\.N/);
    assert.match(appUpdateMgrSrc, /contentLengthLong/);

    const vmSrc = readRepoFile('android-native-backup/app/src/main/java/com/contacts/manager/ui/ContactsViewModel.kt');
    assert.match(vmSrc, /Build\.VERSION_CODES\.N/);
    assert.match(vmSrc, /registerNetworkCallback/);
    assert.match(vmSrc, /clearUserSessionOnly/);

    const repoSrc = readRepoFile('android-native-backup/app/src/main/java/com/contacts/manager/data/remote/FirebaseSyncRepository.kt');
    assert.match(repoSrc, /suspend fun clearUserSessionOnly/);

    const mainActSrc = readRepoFile('android-native-backup/app/src/main/java/com/contacts/manager/MainActivity.kt');
    assert.match(mainActSrc, /فتح الموقع السحابي/);
    assert.match(mainActSrc, /BuildConfig\.CLOUD_APP_URL/);
    assert.match(mainActSrc, /الحقول الإضافية/);
    assert.match(mainActSrc, /requireAuthorizedAction/);
  }

  // 8. Zero Phone Auth & Zero Old Activity Label Across Web Codebase
  {
    const webFiles = collectFiles('src', ['.ts', '.tsx']);
    for (const file of webFiles) {
      const content = fs.readFileSync(file, 'utf8');
      assert.ok(
        !/PhoneAuthProvider|RecaptchaVerifier|signInWithPhoneNumber/.test(content),
        `Phone Auth reference found in ${file}`
      );
      assert.ok(
        !content.includes('سجل التغييرات والعمليات والتراجع') && !content.includes('سجل التغييرات'),
        `Old activity log label found in ${file}`
      );
    }
    const androidFiles = collectFiles('android', ['.kt', '.kts', '.xml']);
    for (const file of androidFiles) {
      const content = fs.readFileSync(file, 'utf8');
      assert.ok(
        !/PhoneAuthProvider|RecaptchaVerifier|signInWithPhoneNumber/.test(content),
        `Phone Auth reference found in ${file}`
      );
    }
  }

  // 9. VCF Export & Import (2.1 / 3.0 / 4.0), WhatsApp formatting, Line Folding, & Deduplication
  {
    assert.equal(formatPhoneForWhatsAppVCard('٠٧٧٧١٢٣٤٥٦'), '+967777123456');
    assert.equal(formatPhoneForWhatsAppVCard('777123456'), '+967777123456');
    assert.equal(formatPhoneForWhatsAppVCard('00967777123456'), '+967777123456');
    assert.equal(buildWhatsAppChatUrl('٠٧٧٧١٢٣٤٥٦'), 'https://wa.me/967777123456');
    assert.equal(buildWhatsAppChatUrl('777123456', 'اليمن'), 'https://wa.me/967777123456');
    assert.equal(buildWhatsAppChatUrl('0599123456', 'فلسطين'), 'https://wa.me/970599123456');
    assert.equal(buildWhatsAppChatUrl('77123456', 'جيبوتي'), 'https://wa.me/25377123456');

    const longArabic = 'NOTE;CHARSET=UTF-8:' + 'ملاحظة طويلة باللغة العربية لاختبار تقسيم الأسطر الطويلة بدقة '.repeat(4);
    const folded = foldVCardLine(longArabic, 75);
    const foldedParts = folded.split('\r\n');
    assert.ok(foldedParts.length > 1, 'Long Arabic line must fold');
    const enc = new TextEncoder();
    for (const part of foldedParts) {
      assert.ok(enc.encode(part).length <= 75, 'Each folded line must be <= 75 UTF-8 bytes');
      assert.ok(!part.includes('\uFFFD'), 'Folding must never split a UTF-8 character');
    }

    const c1 = makeContact({
      id: 'c_vcf_1',
      name: 'علي حسن محمد',
      batchNumber: '41',
      governorate: 'إب',
      district: 'الظهار',
      subDistrict: 'عزلة الشرف',
      village: 'حي المنصوب',
      street: '',
      phones: ['777123456', '733987654'],
      social: {
        email: 'ali@example.com',
        whatsapp: '777123456',
        facebook: 'https://facebook.com/ali.hassan',
        instagram: 'https://instagram.com/ali.h',
      },
      customFields: [
        { label: 'التخصص', value: 'هندسة برمجيات' },
        { label: 'ملاحظة', value: '' },
      ],
    });
    const c2 = makeContact({
      id: 'c_vcf_2',
      name: 'صالح أحمد ناجي',
      batchNumber: '40',
      governorate: 'أمانة العاصمة',
      district: 'السبعين',
      subDistrict: '',
      village: 'حدة',
      street: 'شارع الستين',
      phones: ['0711223344'],
      customFields: undefined,
    });

    // Default export version must be 3.0
    const vcfDefault = buildVcfString([c1, c2]);
    assert.match(vcfDefault, /VERSION:3\.0/);

    // vCard 3.0 (default + WhatsApp waid + FN & N + ADR & NOTE + ORG & X-BATCH + separate TELs)
    const vcf30 = buildVcfString([c1, c2], '3.0');
    assert.match(vcf30, /VERSION:3\.0/);
    assert.match(vcf30, /FN;CHARSET=UTF-8:علي حسن محمد/);
    assert.match(vcf30, /N;CHARSET=UTF-8:;علي حسن محمد;;;/);
    assert.match(vcf30, /TEL;TYPE=CELL;TYPE=VOICE;TYPE=PREF;waid=967777123456:\+967777123456/);
    assert.match(vcf30, /TEL;TYPE=CELL;TYPE=VOICE;waid=967733987654:\+967733987654/);
    assert.match(vcf30, /TEL;TYPE=CELL;TYPE=VOICE;TYPE=PREF;waid=967711223344:\+967711223344/);
    assert.match(vcf30, /ORG;CHARSET=UTF-8:الدفعة 41/);
    assert.match(vcf30, /X-BATCH;CHARSET=UTF-8:41/);
    assert.match(vcf30, /العنوان:/);
    const meta30 = detectVcfMetadata(vcf30);
    assert.deepEqual(meta30.versions, ['3.0']);
    assert.equal(meta30.cardCount, 2);

    const parsed30 = parseVcfContent(vcf30, '', 'bulk', 'raw');
    assert.equal(parsed30.length, 2);
    assert.equal(parsed30[0].name, 'علي حسن محمد');
    assert.equal(parsed30[0].batchNumber, '41');
    assert.equal(parsed30[0].governorate, 'إب');
    assert.equal(parsed30[0].district, 'الظهار');
    assert.equal(parsed30[0].subDistrict, 'عزلة الشرف');
    assert.equal(parsed30[0].village, 'حي المنصوب');
    assert.deepEqual(parsed30[0].phones, ['+967777123456', '+967733987654']);
    assert.equal(parsed30[0].social?.email, 'ali@example.com');
    assert.equal(parsed30[0].social?.whatsapp, '+967777123456');
    assert.equal(parsed30[0].social?.facebook, 'https://facebook.com/ali.hassan');
    assert.equal(parsed30[0].social?.instagram, 'https://instagram.com/ali.h');
    assert.equal(parsed30[0].customFields?.length, 2);
    assert.equal(parsed30[0].customFields?.[0].value, 'هندسة برمجيات');

    // Re-import round-trip against existing contacts (with UID AND without UID) -> ZERO duplicates & zero duplicate phones
    const reimportWithUid = buildSmartImportPlan(parsed30, [c1, c2], 'merge');
    assert.equal(reimportWithUid.newCount, 0, 'Export -> Import must not create duplicates');
    assert.equal(reimportWithUid.unchangedCount, 2, 'Export -> Import must recognize existing contacts cleanly');
    assert.deepEqual(reimportWithUid.items[0].mergedPreview.phones, ['777123456', '733987654']);

    const vcf30NoUid = vcf30.replace(/^UID:.*$/gm, '');
    const parsed30NoUid = parseVcfContent(vcf30NoUid, '', 'bulk', 'raw');
    const reimportNoUid = buildSmartImportPlan(parsed30NoUid, [c1, c2], 'merge');
    assert.equal(reimportNoUid.newCount, 0, 'Export -> Import without UID must still match existing contacts without duplicates');
    assert.equal(reimportNoUid.unchangedCount, 2);

    // vCard 2.1 (Quoted-Printable + Arabic + semicolons + Arabic batch)
    const cArabicBatch = makeContact({
      id: 'c_vcf_3',
      name: 'ياسر عبد الله قاسم',
      batchNumber: 'التمهيدية',
      governorate: 'إب',
      district: '',
      subDistrict: 'عزلة الشرف',
      village: 'قرية الأمل',
      street: '',
      phones: ['770000111'],
      customFields: undefined,
    });
    const vcf21 = buildVcfString([c1, c2, cArabicBatch], '2.1');
    assert.match(vcf21, /VERSION:2\.1/);
    assert.match(vcf21, /ENCODING=QUOTED-PRINTABLE/);
    const parsed21 = parseVcfContent(vcf21, '', 'bulk', 'raw');
    assert.equal(parsed21.length, 3);
    assert.equal(parsed21[0].name, 'علي حسن محمد');
    assert.equal(parsed21[0].batchNumber, '41');
    assert.equal(parsed21[1].street, 'شارع الستين');
    assert.equal(parsed21[0].customFields?.[0].label, 'التخصص');
    assert.equal(parsed21[0].social?.email, 'ali@example.com');
    assert.equal(parsed21[0].social?.facebook, 'https://facebook.com/ali.hassan');
    assert.equal(parsed21[2].batchNumber, 'التمهيدية');
    assert.equal(parsed21[2].district, '');
    assert.equal(parsed21[2].subDistrict, 'عزلة الشرف');
    assert.equal(parsed21[2].village, 'قرية الأمل');

    // vCard 4.0 (VALUE=uri:tel:+967... & N/ADR/UID + NOTE fallback)
    const vcf40 = buildVcfString([c1, c2], '4.0');
    assert.match(vcf40, /VERSION:4\.0/);
    assert.match(vcf40, /TEL;TYPE="cell,voice,pref";VALUE=uri:tel:\+967777123456/);
    const parsed40 = parseVcfContent(vcf40, '', 'bulk', 'raw');
    assert.equal(parsed40.length, 2);
    assert.equal(parsed40[0].externalId, 'c_vcf_1');
    assert.equal(parsed40[0].phones[0], '+967777123456');
    assert.equal(parsed40[0].social?.email, 'ali@example.com');
    assert.equal(parsed40[0].social?.instagram, 'https://instagram.com/ali.h');
    assert.equal(parsed40[1].street, 'شارع الستين');
    assert.equal(parsed40[1].batchNumber, '40');

    // Mixed-version (2.1 + 3.0 + 4.0) inside a SINGLE VCF file with distinct contacts
    const mixedThreeVersionsVcf = [
      buildVcfString([makeContact({ id: 'mix_21', name: 'سعيد محمد هائل', phones: ['771111111'] })], '2.1'),
      buildVcfString([makeContact({ id: 'mix_30', name: 'نادر قاسم صالح', phones: ['772222222'] })], '3.0'),
      buildVcfString([makeContact({ id: 'mix_40', name: 'وليد عبده مرشد', phones: ['773333333'] })], '4.0'),
    ].join('');
    const mixedThreeMeta = detectVcfMetadata(mixedThreeVersionsVcf);
    assert.deepEqual(mixedThreeMeta.versions, ['2.1', '3.0', '4.0']);
    assert.equal(mixedThreeMeta.cardCount, 3);
    const parsedMixedThree = parseVcfContent(mixedThreeVersionsVcf, '', 'bulk', 'raw');
    assert.equal(parsedMixedThree.length, 3);
    assert.deepEqual(
      parsedMixedThree.map((r) => r.name),
      ['سعيد محمد هائل', 'نادر قاسم صالح', 'وليد عبده مرشد']
    );

    // Mixed-version + FN preferred over N + NOTE address fallback + duplicate contact merging inside a single VCF
    const dupVcf = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'N:المتوكل;أحمد;علي;;',
      'FN:أحمد علي المتوكل',
      'TEL;TYPE=CELL:+967777111222',
      'ORG:جامعة صنعاء;الدفعة 41',
      'X-BATCH:41',
      'NOTE:العنوان: أمانة العاصمة - السبعين - شارع تعز - حدة',
      'END:VCARD',
      'BEGIN:VCARD',
      'VERSION:4.0',
      'FN:أحمد علي المتوكل',
      'TEL;VALUE=uri:tel:+967733444555',
      'TEL;VALUE=uri:tel:777111222',
      'X-VILLAGE:حدة',
      'END:VCARD',
    ].join('\r\n');
    const dupMeta = detectVcfMetadata(dupVcf);
    assert.deepEqual(dupMeta.versions, ['3.0', '4.0']);
    assert.equal(dupMeta.cardCount, 2);
    const mergedDup = parseVcfContent(dupVcf, '', 'bulk', 'raw');
    assert.equal(mergedDup.length, 1, 'Duplicate name/contact in VCF must merge cleanly');
    assert.equal(mergedDup[0].name, 'أحمد علي المتوكل');
    assert.deepEqual(mergedDup[0].phones, ['+967777111222', '+967733444555']);
    assert.equal(mergedDup[0].governorate, 'أمانة العاصمة');
    assert.equal(mergedDup[0].district, 'السبعين');
    assert.equal(mergedDup[0].street, 'شارع تعز');
    assert.equal(mergedDup[0].village, 'حدة');
    assert.equal(mergedDup[0].batchNumber, '41');

    const plan = buildSmartImportPlan(mergedDup, [c1], 'merge');
    assert.equal(plan.newCount, 1);

    // External Android/iPhone VCF 3.0 edge cases: generic ORG + explicit NOTE batch, group prefix, escaped chars, & +972 loose match
    const externalVcf30 = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:سامي محمود الخطيب',
      'N:الخطيب;سامي;محمود;;',
      'HOME.TEL;TYPE=CELL:+972 59-912-3456',
      'TEL;TYPE=VOICE:0599123456',
      'HOME.ADR;TYPE=HOME;CHARSET=UTF-8:;;شارع الشهداء\\, مقابل المسجد;حلحول;الخليل - مديرية شمال الخليل;;فلسطين',
      'ORG:شركة النور التجارية',
      'NOTE:الدفعة: 41 — ملاحظة: سطر1\\nسطر2\\\\نهاية',
      'END:VCARD',
    ].join('\r\n');
    const parsedExternalRaw = parseVcfContent(externalVcf30, '', 'bulk', 'raw');
    assert.equal(parsedExternalRaw.length, 1);
    assert.equal(parsedExternalRaw[0].batchNumber, '41', 'Explicit NOTE batch must override generic ORG company name');
    assert.equal(parsedExternalRaw[0].country, 'فلسطين');
    assert.equal(parsedExternalRaw[0].governorate, 'الخليل');
    assert.equal(parsedExternalRaw[0].district, 'مديرية شمال الخليل');
    assert.equal(parsedExternalRaw[0].village, 'حلحول');
    assert.equal(parsedExternalRaw[0].street, 'شارع الشهداء, مقابل المسجد');
    assert.equal(parsedExternalRaw[0].phones.length, 1, '0599123456 and +972599123456 must deduplicate');
    assert.equal(parsedExternalRaw[0].phones[0], '+972599123456');
  }

  // 10. Unified VCF UI (NO vCard version selection prompt) & Multi-Format Backup Download
  {
    const exportModalSrc = readRepoFile('src/components/ExportModal.tsx');
    assert.match(exportModalSrc, /label:\s*'VCF'/);
    assert.ok(!exportModalSrc.includes('إصدار vCard'), 'ExportModal must not prompt for vCard version');
    assert.ok(!/vCard\s*(2\.1|3\.0|4\.0)/.test(exportModalSrc), 'ExportModal must not list vCard 2.1/3.0/4.0');

    const backupsModalSrc = readRepoFile('src/components/BackupsModal.tsx');
    assert.match(backupsModalSrc, /BACKUP_DOWNLOAD_FORMATS/);
    assert.match(backupsModalSrc, /exportContacts/);
    assert.match(backupsModalSrc, /label:\s*'VCF'/);
    assert.ok(!backupsModalSrc.includes('إصدار vCard'), 'BackupsModal must not prompt for vCard version');
    assert.ok(!/vCard\s*(2\.1|3\.0|4\.0)/.test(backupsModalSrc), 'BackupsModal must not list vCard 2.1/3.0/4.0');
  }

  // 11. Country-scoped Djibouti & Palestine geo hierarchies, Yemeni-only default list, side-by-side 2-col 6-field address, (+) icon button, 48px rotating gear button, & complete WhatsApp share removal
  {
    assert.deepEqual([...COUNTRIES], ['اليمن', 'فلسطين', 'جيبوتي']);
    const legacyForeignContact = makeContact({
      id: 'c_legacy_foreign',
      country: 'فلسطين',
      governorate: 'القدس',
    });
    const legacyDjiboutiContact = makeContact({
      id: 'c_legacy_dj',
      country: 'جيبوتي',
      governorate: 'مدينة جيبوتي',
    });
    for (const cFilter of ['', 'اليمن']) {
      const govs = getGovernoratesForCountry(cFilter, [], [legacyForeignContact, legacyDjiboutiContact]);
      assert.equal(govs.length, YEMEN_GOVERNORATES.length);
      assert.ok(govs.includes('صنعاء'));
      assert.ok(!govs.includes('القدس'), 'القدس must not appear in Yemen governorates');
      assert.ok(!govs.includes('رام الله'), 'رام الله must not appear in Yemen governorates');
      assert.ok(!govs.includes('الخليل'), 'الخليل must not appear in Yemen governorates');
      assert.ok(!govs.includes('مدينة جيبوتي'), 'مدينة جيبوتي must not appear in Yemen governorates');
      assert.ok(!govs.includes('جيبوتي'), 'جيبوتي must not appear in Yemen governorates');
      assert.ok(!govs.includes('فلسطين'), 'فلسطين must not appear in Yemen governorates');
    }
    const selectableGovs = getSelectableGovernorates([], [legacyForeignContact, legacyDjiboutiContact]);
    assert.equal(selectableGovs.length, YEMEN_GOVERNORATES.length);
    assert.ok(!selectableGovs.includes('القدس'));
    assert.ok(!selectableGovs.includes('مدينة جيبوتي'));
    assert.ok(!selectableGovs.includes('فلسطين'));

    // Palestine country-scoped governorates, directorates, & neighborhoods/towns
    const palestineGovs = getGovernoratesForCountry('فلسطين');
    assert.deepEqual(palestineGovs, [...PALESTINE_GOVERNORATES]);
    const jerusalemDists = getDistrictsForLocation('فلسطين', 'القدس');
    assert.ok(jerusalemDists.includes('البلدة القديمة ووسط القدس'));
    assert.ok(jerusalemDists.includes('أحياء القدس الشرقية'));
    const jerusalemVillages = getVillagesForLocation('فلسطين', 'القدس', 'أحياء القدس الشرقية', '');
    assert.ok(jerusalemVillages.includes('الشيخ جراح'));
    assert.ok(jerusalemVillages.includes('سلوان'));
    const ramallahDists = getDistrictsForLocation('فلسطين', 'رام الله');
    assert.ok(ramallahDists.includes('مدينة رام الله'));
    assert.ok(ramallahDists.includes('مدينة البيرة'));
    const hebronDists = getDistrictsForLocation('فلسطين', 'الخليل');
    assert.deepEqual(hebronDists, ['مديرية شمال الخليل', 'مديرية وسط الخليل', 'مديرية جنوب الخليل']);
    const northHebronTowns = getVillagesForLocation('فلسطين', 'الخليل', 'مديرية شمال الخليل', '');
    assert.ok(northHebronTowns.includes('حلحول'));
    assert.ok(northHebronTowns.includes('سعير'));

    // Djibouti country-scoped governorate, 3 arrondissements/districts, & neighborhoods
    const djiboutiGovs = getGovernoratesForCountry('جيبوتي');
    assert.deepEqual(djiboutiGovs, [...DJIBOUTI_GOVERNORATES]);
    const djiboutiDists = getDistrictsForLocation('جيبوتي', 'مدينة جيبوتي');
    assert.deepEqual(djiboutiDists, ['دائرة البلاتوه والمرفأ', 'دائرة بولاوس', 'دائرة بلبلا']);
    const plateauNeighborhoods = getVillagesForLocation('جيبوتي', 'مدينة جيبوتي', 'دائرة البلاتوه والمرفأ', '');
    assert.ok(plateauNeighborhoods.includes('حي البلاتوه'));
    assert.ok(plateauNeighborhoods.includes('حي المرفأ'));
    const boulaosNeighborhoods = getVillagesForLocation('جيبوتي', 'مدينة جيبوتي', 'دائرة بولاوس', '');
    assert.ok(boulaosNeighborhoods.includes('حي أمبولي'));
    const balbalaNeighborhoods = getVillagesForLocation('جيبوتي', 'مدينة جيبوتي', 'دائرة بلبلا', '');
    assert.ok(balbalaNeighborhoods.includes('بلبلا القديمة'));
    assert.ok(balbalaNeighborhoods.includes('حي الشيخ عثمان'));

    // Phone country code normalization & anti-duplication
    assert.equal(formatPhoneForWhatsAppVCard('0599123456', 'فلسطين'), '+970599123456');
    assert.equal(formatPhoneForWhatsAppVCard('599123456', 'فلسطين'), '+970599123456');
    assert.equal(formatPhoneForWhatsAppVCard('+970599123456', 'فلسطين'), '+970599123456');
    assert.equal(formatPhoneForWhatsAppVCard('00970599123456', 'فلسطين'), '+970599123456');
    assert.equal(formatPhoneForWhatsAppVCard('77123456', 'جيبوتي'), '+25377123456');
    assert.equal(formatPhoneForWhatsAppVCard('+25377123456', 'جيبوتي'), '+25377123456');
    assert.equal(formatPhoneForWhatsAppVCard('77123456', '', 'مدينة جيبوتي', 'دائرة بلبلا'), '+25377123456');
    assert.equal(formatPhoneForWhatsAppVCard('+967777123456', 'اليمن'), '+967777123456');
    assert.equal(formatPhoneForWhatsAppVCard('+967967777123456', 'اليمن'), '+967777123456');

    const palestineContact = makeContact({
      id: 'c_ps_1',
      name: 'محمود خالد التميمي',
      country: 'فلسطين',
      governorate: 'رام الله',
      district: 'مدينة رام الله',
      subDistrict: 'منطقة الإرسال',
      village: 'حي الإرسال',
      street: 'شارع القدس',
      phones: ['0599123456', '+970568112233'],
    });
    const palestineVcf = buildVcfString([palestineContact]);
    const palestineVcfUnfolded = palestineVcf.replace(/\r?\n[ \t]/g, '');
    assert.match(palestineVcf, /waid=970599123456:\+970599123456/);
    assert.match(palestineVcf, /waid=970568112233:\+970568112233/);
    assert.ok(!palestineVcfUnfolded.includes('+967'), 'Palestine VCF must never include +967');
    assert.ok(!palestineVcfUnfolded.includes('اليمن'), 'Palestine VCF must never inject اليمن');
    assert.match(palestineVcfUnfolded, /;فلسطين/);

    const djiboutiContact = makeContact({
      id: 'c_dj_1',
      name: 'إسماعيل حسن علمي',
      country: 'جيبوتي',
      governorate: 'مدينة جيبوتي',
      district: 'دائرة بلبلا',
      subDistrict: '',
      village: 'بلبلا القديمة',
      street: 'شارع بلبلا الرئيسي',
      phones: ['77123456'],
    });
    const djiboutiVcf = buildVcfString([djiboutiContact]);
    const djiboutiVcfUnfolded = djiboutiVcf.replace(/\r?\n[ \t]/g, '');
    assert.match(djiboutiVcf, /waid=25377123456:\+25377123456/);
    assert.ok(!djiboutiVcfUnfolded.includes('+967'), 'Djibouti VCF must never include +967');
    assert.ok(!djiboutiVcfUnfolded.includes('اليمن'), 'Djibouti VCF must never inject اليمن');
    assert.match(djiboutiVcfUnfolded, /;جيبوتي/);

    const noCountryContact = makeContact({
      id: 'c_no_country',
      country: '',
      governorate: 'إب',
      district: 'الظهار',
      subDistrict: '',
      village: 'حي المنصوب',
      street: 'شارع العدين',
      phones: ['777123456'],
    });
    const noCountryVcf = buildVcfString([noCountryContact]);
    assert.ok(
      !noCountryVcf.includes('اليمن'),
      'VCF export must not add اليمن to address when country is not selected as اليمن'
    );
    const parsedNoCountry = parseVcfContent(noCountryVcf, '', 'bulk', 'raw');
    assert.equal(parsedNoCountry[0].country, '', 'Re-importing VCF with omitted country must keep country empty');
    assert.equal(parsedNoCountry[0].street, 'شارع العدين', 'Re-importing VCF must preserve street across all governorates');
    const reimportNoCountry = buildSmartImportPlan(parsedNoCountry, [noCountryContact], 'merge');
    assert.equal(reimportNoCountry.unchangedCount, 1, 'No-country contact round-trip must be unchanged');

    // Round-trip re-import for Palestine & Djibouti preserves all fields and creates zero duplicates
    const parsedPs = parseVcfContent(palestineVcf, '', 'bulk', 'raw');
    assert.equal(parsedPs.length, 1);
    assert.equal(parsedPs[0].country, 'فلسطين');
    assert.equal(parsedPs[0].governorate, 'رام الله');
    assert.equal(parsedPs[0].district, 'مدينة رام الله');
    assert.equal(parsedPs[0].street, 'شارع القدس');
    const reimportPs = buildSmartImportPlan(parsedPs, [palestineContact], 'merge');
    assert.equal(reimportPs.newCount, 0);
    assert.equal(reimportPs.unchangedCount, 1);
    assert.equal(reimportPs.items[0].mergedPreview.phones.length, 2);

    const parsedDj = parseVcfContent(djiboutiVcf, '', 'bulk', 'raw');
    assert.equal(parsedDj.length, 1);
    assert.equal(parsedDj[0].country, 'جيبوتي');
    assert.equal(parsedDj[0].governorate, 'مدينة جيبوتي');
    assert.equal(parsedDj[0].district, 'دائرة بلبلا');
    assert.equal(parsedDj[0].village, 'بلبلا القديمة');
    assert.equal(parsedDj[0].street, 'شارع بلبلا الرئيسي');
    const reimportDj = buildSmartImportPlan(parsedDj, [djiboutiContact], 'merge');
    assert.equal(reimportDj.newCount, 0);
    assert.equal(reimportDj.unchangedCount, 1);

    // UI assertions: ContactFormModal phone row (unified Icon phone-plus 36x36 button, map-pin-edit, compact + field button)
    const formSrc = readRepoFile('src/components/ContactFormModal.tsx');
    assert.ok(!formSrc.includes('title="نسخ الرقم"'), 'ContactFormModal must not contain Copy phone button');
    assert.ok(!formSrc.includes('data-tooltip="نسخ الرقم"'), 'ContactFormModal must not contain Copy phone button');
    assert.ok(!formSrc.includes('title="تعديل الرقم"'), 'ContactFormModal must not contain Pencil edit button in phone row');
    assert.match(formSrc, /title="إضافة رقم"/);
    assert.match(formSrc, /title="حذف الرقم"/);
    assert.match(formSrc, /name="phone-plus"/, 'ContactFormModal must render unified phone-plus Icon');
    assert.match(formSrc, /id="callPlusBtn"/, 'ContactFormModal must have id="callPlusBtn" on call-plus button');
    assert.match(formSrc, /call-plus-btn/, 'ContactFormModal must have call-plus-btn class');
    assert.match(formSrc, /h-9\s+w-9[\s\S]*?title="إضافة رقم"/, 'ContactFormModal must render 36x36px (h-9 w-9) button for Add Phone');
    assert.match(formSrc, /data-tooltip="إضافة حقل"/);
    assert.match(formSrc, /name="map-pin-edit"/);
    assert.ok(!formSrc.includes('<span>إضافة حقل</span>'), 'ContactFormModal must use compact (+) icon instead of text label');
    assert.match(formSrc, /grid grid-cols-2/);
    assert.match(formSrc, /الدولة/);
    assert.match(formSrc, /المحافظة/);
    assert.match(formSrc, /المديرية/);
    assert.match(formSrc, /العزلة \/ المنطقة/);
    assert.match(formSrc, /القرية أو الحي أو الشارع/);
    assert.ok(!formSrc.includes('الشارع (اختياري)'), 'Street field must be removed as independent field');

    // UI assertions: unified 2.5em rotating Gear button + unified outline Icon system
    const gearSrc = readRepoFile('src/components/SettingsGearButton.tsx');
    assert.match(gearSrc, /h-\[2\.5em\] w-\[2\.5em\]/);
    assert.match(gearSrc, /rounded-full/);
    assert.match(gearSrc, /bg-\[#FDFBF7\]/);
    assert.match(gearSrc, /name="settings"/);
    assert.ok(!gearSrc.includes('width="16"'), 'SettingsGearButton must use unified Icon sizing');
    assert.match(gearSrc, /group-hover:rotate-45/);
    assert.match(gearSrc, /active:scale-95/);

    const iconSrc = readRepoFile('src/components/Icon.tsx');
    const cardSrc = readRepoFile('src/components/ContactCard.tsx');
    const menuSrc = readRepoFile('src/components/ContactCardMenuModal.tsx');
    const tooltipSrc = readRepoFile('src/components/PressTooltipOverlay.tsx');
    const appSrc = readRepoFile('src/App.tsx');
    const exportSrc = readRepoFile('src/services/exportEngine.ts');

    assert.match(appSrc, /SettingsGearButton/);
    assert.ok(!appSrc.includes('MoreVertical'), 'App.tsx must replace 3-dots with Gear button');

    for (const [label, src] of [
      ['ContactCard.tsx', cardSrc],
      ['ContactCardMenuModal.tsx', menuSrc],
      ['App.tsx', appSrc],
      ['exportEngine.ts', exportSrc],
    ] as const) {
      assert.ok(!src.includes('مشاركة عبر واتساب'), `${label} must not contain WhatsApp share`);
      assert.ok(!src.includes('مشاركة واتساب'), `${label} must not contain WhatsApp share`);
      assert.ok(!src.includes('إرسال مباشرة في واتساب'), `${label} must not contain WhatsApp share`);
      assert.ok(!src.includes('wa.me/?text='), `${label} must not contain WhatsApp share URL`);
      assert.ok(!src.includes('buildWhatsAppShareUrl'), `${label} must not contain buildWhatsAppShareUrl`);
      assert.ok(!src.includes('ThreeCircleShareIcon'), `${label} must not contain ThreeCircleShareIcon`);
    }

    // 12. CardDensitySwitcher (4 view/density buttons including كلاسيكي without عرض تفصيلي), Sort inside Filter, Oval Selection Controls, Simplified Export Scopes, & 5-Icon ContactCardMenuModal
    const densitySwitcherSrc = readRepoFile('src/components/CardDensitySwitcher.tsx');
    assert.match(densitySwitcherSrc, /grid-cols-4/);
    assert.ok(!densitySwitcherSrc.includes('عرض تفصيلي'), 'CardDensitySwitcher must remove عرض تفصيلي option');
    assert.match(densitySwitcherSrc, /صغير \(مضغوط\)/);
    assert.match(densitySwitcherSrc, /متوسط \(مريح\)/);
    assert.match(densitySwitcherSrc, /كبير \(واسع\)/);
    assert.match(densitySwitcherSrc, /كلاسيكي \(قائمة\)/);
    assert.match(densitySwitcherSrc, /bg-\[#004D46\]/);

    assert.match(appSrc, /CardDensitySwitcher/);
    assert.match(appSrc, /PressTooltipOverlay/);
    assert.ok(!appSrc.includes('contacts-grid-responsive'), 'App.tsx must remove grid layout class');
    assert.ok(!appSrc.includes('isGridMode'), 'App.tsx must remove isGridMode references');
    assert.ok(!appSrc.includes("viewMode === 'compact'"), 'App.tsx must remove compact viewMode references');
    assert.match(appSrc, /\{showGeoFilter && \([\s\S]*arrow-down-up[\s\S]*filterGovernorate/);
    assert.match(appSrc, /تحديد الكل[\s\S]*إلغاء التحديد/);
    assert.match(appSrc, /currentFilter/);
    assert.match(appSrc, /applyFilter/);
    assert.match(appSrc, /showFavoritesOnly/);
    assert.match(appSrc, /عرض جهات الاتصال المفضلة/);
    assert.match(cardSrc, /card-action-icon-btn/);
    assert.match(cardSrc, /onToggleFavorite/);

    // ExportModal no longer includes district or sub_district scopes
    const exportModalSrc2 = readRepoFile('src/components/ExportModal.tsx');
    assert.ok(!exportModalSrc2.includes('حسب المديرية'), 'ExportModal must not include حسب المديرية');
    assert.ok(!exportModalSrc2.includes('حسب العزلة'), 'ExportModal must not include حسب العزلة / المنطقة');
    assert.match(exportModalSrc2, /حسب الدفعة/);
    assert.match(exportModalSrc2, /حسب المحافظة/);

    // ContactCard uses detailed viewMode (grid, compact, and avatar viewModes removed) and groups compact phone actions with right-aligned numbers
    assert.ok(!cardSrc.includes('isAvatarMode'), 'ContactCard must remove avatar view mode');
    assert.ok(!cardSrc.includes('isGridMode'), 'ContactCard must remove grid view mode');
    assert.ok(!cardSrc.includes("viewMode === 'compact'"), 'ContactCard must remove compact viewMode branch');
    assert.match(cardSrc, /isCompactMode/);
    assert.match(cardSrc, /phone-actions-group/);
    assert.match(cardSrc, /phone-row-btn/);
    assert.match(cardSrc, /flex-1 text-right truncate/);
    assert.match(cardSrc, /active:scale-\[0\.985\]/);
    assert.match(cardSrc, /onOpenMenu/);
    assert.match(cardSrc, /data-tooltip="اتصال"[\s\S]*data-tooltip="محادثة واتساب"[\s\S]*data-tooltip="نسخ الرقم"/);

    assert.match(cardSrc, /WebkitTouchCallout:\s*'none'/);
    assert.match(menuSrc, /WebkitTouchCallout:\s*'none'/);

    // Separated export columns (subDistrict, village, street never merged)
    assert.ok(!exportSrc.includes("'العزلة / الشارع'"), 'exportEngine must keep subDistrict, village, and street separate');
    assert.match(exportSrc, /'العزلة \/ المنطقة'/);
    assert.match(exportSrc, /'القرية \/ الحي'/);
    assert.match(exportSrc, /'الشارع'/);

    // ContactFormModal batch quick buttons + inline add (no pencil edit button)
    assert.match(formSrc, /title="إضافة دفعة جديدة"/);
    assert.ok(!formSrc.includes('تعديل رقم الدفعة يدوياً'), 'Batch field must remove pencil edit button');
    assert.match(formSrc, /availableBatchOptions/);

    // TrashModal multi-select, Select All, and bulk restore
    const trashSrc = readRepoFile('src/components/TrashModal.tsx');
    assert.match(trashSrc, /تحديد الكل/);
    assert.match(trashSrc, /إلغاء التحديد/);
    assert.match(trashSrc, /استعادة المحدد/);
    assert.match(trashSrc, /type="checkbox"/);


    // ContactCardMenuModal has modal-overlay, 5 equal icon-only buttons (trash, user-edit, star, history, copy), 2s edge-aligned tooltips, and NO download/share VCF button
    assert.match(menuSrc, /modal-overlay/);
    assert.match(menuSrc, /icon-actions-row/);
    assert.match(menuSrc, /flex-1/);
    assert.match(menuSrc, /text-red-600/);
    assert.match(menuSrc, /name="star"/);
    assert.match(menuSrc, /name="user-edit"/);
    assert.match(menuSrc, /name="history"/);
    assert.match(menuSrc, /2000/);
    assert.match(menuSrc, /right-0/);
    assert.match(menuSrc, /left-0/);
    assert.ok(!menuSrc.includes('تنزيل VCF'), 'ContactCardMenuModal must remove download VCF button');
    assert.match(menuSrc, /data-tooltip="اتصال"[\s\S]*data-tooltip="محادثة واتساب"[\s\S]*data-tooltip="رسالة SMS"/);
    assert.ok(!menuSrc.includes('data-tooltip="نسخ الرقم"'), 'ContactCardMenuModal phone rows must not contain copy phone icon');

    // 13. Unified APP_VERSION (1.0.0), Menu Reorganization, Footer Contacts Icon, & Unified Icon System
    const pkgSrc = readRepoFile('package.json');
    const pkgJson = JSON.parse(pkgSrc) as { version?: string };
    const appInfoSrc = readRepoFile('src/config/appInfo.ts');
    assert.match(appInfoSrc, /export const APP_VERSION/);
    assert.match(appSrc, /الإصدار \{APP_VERSION\}/);
    assert.ok(!appSrc.includes('v2.0.0'), 'App.tsx must not hardcode v2.0.0');
    assert.equal(pkgJson.version, '1.0.0', 'package.json must have version 1.0.0');

    assert.ok(appSrc.includes('AppUpdateAdminModal'), 'AppUpdateAdminModal must be wired in App.tsx');
    assert.ok(appSrc.includes('AppUpdateNoticeModal'), 'AppUpdateNoticeModal must be wired in App.tsx');
    assert.match(appSrc, /استيراد جهات الاتصال/);
    assert.ok(!appSrc.includes('<span>الاستيراد الذكي</span>'), 'Old smart import menu label must be updated');
    assert.match(appSrc, /<footer[\s\S]*data-tooltip="جهات الاتصال"[\s\S]*name="users"/);
    assert.ok(!appSrc.includes('<span>جهات الاتصال</span>'), 'Contacts option must be removed from All Menu modal');
    assert.ok(!appSrc.includes('setShowThemesModal'), 'Duplicate theme modal state must be removed');
    assert.ok(!appSrc.includes('<span>حجم الخط</span>'), 'Font Size text label must be removed from toolbar button');
    assert.match(appSrc, /name="theme-brush"/);
    assert.match(appSrc, /THEME_DEFINITIONS/);

    // 14. Card Density Icons, Separate Font Size Row, & Universal Press Tooltip
    assert.match(appSrc, /حجم البطاقات/);
    assert.match(appSrc, /حجم الخط/);
    assert.ok(!appSrc.includes('نمط عرض البطاقات'), 'Styles section must be removed from appearance modal');
    assert.ok(!appSrc.includes('عرض تفصيلي (كامل البيانات)'), 'Detailed view option must stay out of appearance modal');
    assert.match(appSrc, /title=\{opt\.label\}/);
    assert.match(appSrc, /data-tooltip=\{opt\.label\}/);
    assert.match(appSrc, /صغير \(مضغوط\)/);
    assert.match(appSrc, /متوسط \(مريح\)/);
    assert.match(appSrc, /كبير \(واسع\)/);
    assert.match(appSrc, /type="range"/);
    assert.match(appSrc, /handleFontChange/);
    assert.match(appSrc, /--selected-font/);
    assert.match(appSrc, /min=\{MIN_FONT_SIZE\}/);
    assert.match(appSrc, /max=\{MAX_FONT_SIZE\}/);
    assert.ok(!appSrc.includes('FONT_SIZE_RANGES'), 'sm/md/lg font tier UI must be removed from App.tsx');
    assert.ok(!appSrc.includes('fontTierValues'), 'fontTierValues state must be removed from App.tsx');
    assert.match(appSrc, /resetFontSizes/);
    assert.match(appSrc, /resetCardDensity/);
    assert.equal(DEFAULT_PREFS.viewMode, 'detailed');
    assert.equal(DEFAULT_PREFS.cardDensity, 'comfortable');
    assert.equal(DEFAULT_FONT_SIZE, 14);
    assert.deepEqual(FONT_SIZE_RANGES.sm, { min: 8, max: 12, default: 8, label: 'صغير' });
    assert.deepEqual(FONT_SIZE_RANGES.md, { min: 13, max: 16, default: 13, label: 'متوسط' });
    assert.deepEqual(FONT_SIZE_RANGES.lg, { min: 17, max: 18, default: 17, label: 'كبير' });
    assert.equal(getFontSizeTier(8), 'sm');
    assert.equal(getFontSizeTier(12), 'sm');
    assert.equal(getFontSizeTier(13), 'md');
    assert.equal(getFontSizeTier(16), 'md');
    assert.equal(getFontSizeTier(17), 'lg');
    assert.equal(getFontSizeTier(18), 'lg');
    assert.equal(normalizeFontSize(4), 8);
    assert.equal(normalizeFontSize(60), 18);
    assert.equal(normalizeFontSize(24), 18);
    assert.equal(normalizeFontSize(14), 14);
    assert.equal(normalizeFontSize('sm'), 8);
    assert.equal(normalizeFontSize('md'), 13);
    assert.equal(normalizeFontSize('lg'), 17);
    assert.equal(updateSearchPlaceholder(0), 'ابحث عن 0 جهات اتصال...');
    assert.equal(updateSearchPlaceholder(1), 'ابحث عن جهة اتصال واحدة...');
    assert.equal(updateSearchPlaceholder(1152), 'ابحث عن 1152 جهة اتصال...');
    assert.equal(updateSearchPlaceholder(482), 'ابحث عن 482 جهة اتصال...');
    assert.equal(updateSearchPlaceholder(670), 'ابحث عن 670 جهة اتصال...');
    assert.match(appSrc, /placeholder=\{updateSearchPlaceholder\(filteredContacts\.length\)\}/);
    assert.ok(!appSrc.includes('title="عدد النتائج"'), 'In-input search count badge must be removed');
    assert.match(appSrc, /إجمالي الدليل:/);
    assert.match(appSrc, /النتائج الظاهرة:/);
    assert.match(appSrc, /card-size-btn/);

    const cssSrc = readRepoFile('src/index.css');
    assert.ok(!cssSrc.includes('.contacts-grid-responsive'), 'Grid view CSS must be completely removed');
    assert.ok(!cssSrc.includes('data-view-mode="grid"'), 'Grid card CSS must be completely removed');
    assert.match(cssSrc, /\.contact-card-shell,\s*\.fixed\.inset-0 > div\s*\{[\s\S]*--selected-font/);
    assert.match(cssSrc, /button\.active,\s*\[role="radio"\]\[aria-checked="true"\]\s*\{[\s\S]*border-color:\s*var\(--accent\)/);
    assert.ok(!cssSrc.includes('.rounded-full svg'), '1.25rem rounded-full SVG exception must be removed');
    assert.ok(!cssSrc.includes('max-width: 70%'), '70% icon max-width constraint must be removed');
    assert.ok(!cssSrc.includes('max-height: 70%'), '70% icon max-height constraint must be removed');
    assert.ok(!cssSrc.includes('overflow: hidden'), 'overflow: hidden must be removed from buttons CSS');
    assert.match(cssSrc, /\.avatar,\s*\[data-avatar\]\s*\{[\s\S]*width:\s*2\.5em[\s\S]*height:\s*2\.5em/);
    assert.match(menuSrc, /h-\[2\.5em\] w-\[2\.5em\]/);
    assert.match(cssSrc, /\.card-size-btn\s*\{/);
    assert.match(cssSrc, /\.card-size-btn svg\s*\{/);
    assert.match(cssSrc, /\.theme-svg-icon\s*\{/);
    assert.match(cssSrc, /\.expand-on-select\s*\{/);
    assert.ok(cssSrc.includes('.bg-\\[\\#004D46\\]') && cssSrc.includes('var(--app-primary-strong)'));
    assert.ok(cssSrc.includes('.text-\\[\\#004D46\\]') && cssSrc.includes('var(--app-primary-strong)'));

    assert.match(tooltipSrc, /button, a, \[data-tooltip\], \[title\], \[aria-label\], \[role="button"\], \[role="radio"\]/);

    // 15. Contrast Toggle Removed + 2 Organized Theme Groups (فاتح، داكن)
    const themeEngineSrc = readRepoFile('src/services/themeEngine.ts');
    assert.ok(!themeEngineSrc.includes('isThemeInDarkMode'), 'isThemeInDarkMode must be removed');
    assert.ok(!themeEngineSrc.includes('darkCssVars'), 'darkCssVars must be removed');
    assert.ok(!themeEngineSrc.includes('highContrast'), 'highContrast must be removed from themeEngine');
    assert.match(appSrc, /المظهر والسمات/);
    assert.ok(!appSrc.includes('highContrast'), 'highContrast must be completely removed from App.tsx');
    assert.ok(!appSrc.includes('تباين:'), 'Contrast button must be completely removed from App.tsx');
    assert.ok(!cssSrc.includes('data-contrast="high"'), 'Contrast CSS rules must be removed from index.css');

    // 16. Quick Theme Shortcuts Bar in Bottom Bar & Unified Outline Theme Icons
    assert.match(appSrc, /showQuickThemeBar/);
    assert.match(appSrc, /أيقونات المظهر السريعة/);
    assert.ok(!appSrc.includes('ContrastThemeIcon'), 'ContrastThemeIcon must be completely removed from App.tsx');
    assert.match(appSrc, /expand-on-select/);
    assert.match(iconSrc, /getThemeIconName/);
    assert.match(iconSrc, /getThemeGroupIconName/);

    // 17. 23 Remaining Themes Across 2 Groups (فاتح: 16, داكن: 7), 9 CSS Variables + Gradients
    assert.equal(THEME_GROUPS.length, 2);
    assert.deepEqual(
      THEME_GROUPS.map((g) => g.nameAr),
      ['فاتح', 'داكن']
    );
    assert.equal(THEME_DEFINITIONS.length, 23);
    assert.equal(VALID_THEME_IDS.size, 23);
    assert.equal(getThemesByGroup('light').length, 16);
    assert.equal(getThemesByGroup('dark').length, 7);
    assert.deepEqual(
      getThemesByGroup('dark').map((t) => t.nameAr),
      ['البركاني', 'الصحراء الليلية', 'البرق', 'الملكي', 'الليلي الداكن', 'النيون', 'القمر']
    );

    for (const def of THEME_DEFINITIONS) {
      assert.ok(def.gradient.startsWith('linear-gradient('), `${def.id} must define a gradient`);
      for (const cssKey of [
        '--app-bg',
        '--app-bg-gradient',
        '--app-surface',
        '--app-elevated',
        '--app-primary',
        '--app-accent-soft',
        '--app-text',
        '--app-text-muted',
        '--app-border',
        '--app-on-accent',
      ]) {
        assert.ok(def.cssVars[cssKey], `${def.id} missing ${cssKey}`);
      }
      assert.ok(iconSrc.includes(`${def.id}:`), `Icon.tsx THEME_ICON_MAP missing ${def.id}`);
    }

    assert.equal(enforcePermanentDisplayPrefs({ theme: 'cherry_berry_red' }).theme, 'cherry_berry_red');
    assert.equal(enforcePermanentDisplayPrefs({ theme: 'dark_volcanic' }).theme, 'dark_volcanic');
    // Removed themes must safely fall back to the default light theme
    for (const removedId of [
      'cherry_sakura',
      'cherry_lilac',
      'sunset_caramel',
      'sunny',
      'sunset_wood',
      'sunset_desert_sand',
      'dark_galaxy',
      'dark_meteors',
      'dark_charcoal',
      'dark_aurora',
      'cherry_berry',
      'light_marble',
      'dark_luxury_black',
      'forest_mint',
      'forest_glass',
      'ocean_moroccan',
      'forest_snow',
      'natural',
      'sunset_andalusian',
      'dark_violet_night',
      'dark_space',
    ]) {
      assert.equal(enforcePermanentDisplayPrefs({ theme: removedId as any }).theme, 'light');
    }

    assert.match(cssSrc, /--app-elevated:/);
    assert.match(cssSrc, /--app-accent-soft:/);
    assert.match(cssSrc, /--app-on-accent:/);
    assert.match(cssSrc, /--app-bg-gradient:/);

    assert.ok(!appSrc.includes('PencilRulerIcon'), 'PencilRulerIcon must be completely removed from App.tsx');
    assert.match(appSrc, /THEME_GROUPS\.map/);
    assert.match(appSrc, /expandedQuickGroup/);
    assert.match(appSrc, /getThemeIconName/);

    // 18. Full-App 9-Color Theme Synchronization, Mandatory WhatsApp Preservation, Split Toolbar Panels, & Universal Press Tooltips
    assert.match(cardSrc, /data-whatsapp-preserved="true"/);
    assert.match(menuSrc, /data-whatsapp-preserved="true"/);

    assert.match(cssSrc, /html\[data-theme\] \.bg-white/);
    assert.match(cssSrc, /html\[data-theme\] \.bg-slate-50/);
    assert.match(cssSrc, /html\[data-theme\] \.text-slate-900/);
    assert.match(cssSrc, /html\[data-theme\] \.text-slate-500/);
    assert.match(cssSrc, /html\[data-theme\] \.border-slate-200/);
    assert.match(cssSrc, /\[data-whatsapp-preserved="true"\][\s\S]*#25D366/);

    assert.match(appSrc, /displayModalSection/);
    assert.match(appSrc, /<FontSizeStepper/);
    assert.match(appSrc, /setDisplayModalSection\('theme'\)/);
    assert.match(appSrc, /\{displayModalSection === 'font' && \(/);
    assert.match(appSrc, /\{displayModalSection === 'theme' && \(/);

    assert.match(tooltipSrc, /lastShownAtRef/);
    assert.match(tooltipSrc, /el\.tagName === 'ARTICLE'/);
    assert.match(tooltipSrc, /summary/);
    assert.match(readRepoFile('src/components/ImportModal.tsx'), /data-tooltip="إغلاق"/);

    // 19. Icon-only styles grid in Brush modal, unified Icon component (outline only), & ZERO emojis across src/
    const styleGridMatch = appSrc.match(
      /Group Sub-Styles List[\s\S]*?\{showStyleListInModal && \(([\s\S]*?)Bottom row: 9 Color palette dots/
    );
    assert.ok(styleGridMatch, 'showStyleListInModal grid must exist in App.tsx');
    assert.match(styleGridMatch![1], /data-tooltip=\{style\.nameAr\}/);
    assert.match(styleGridMatch![1], /<Icon/);
    assert.ok(
      !/>\s*\{style\.nameAr\}\s*</.test(styleGridMatch![1]),
      'Brush modal sub-style buttons must render icons only without visible style text'
    );
    assert.match(densitySwitcherSrc, /fixed z-\[100\]/);
    assert.match(appSrc, /data-tooltip=\{opt\.label\}/);

    const quickStripMatch = appSrc.match(
      /Active Group Sub-Styles Strip[\s\S]*?\{expandedQuickGroup && \(([\s\S]*?)Theme Groups Row/
    );
    assert.ok(quickStripMatch, 'expandedQuickGroup sub-styles strip must exist in App.tsx');
    assert.match(quickStripMatch![1], /data-tooltip=\{style\.nameAr\}/);
    assert.match(quickStripMatch![1], /<Icon/);
    assert.ok(
      !/>\s*\{style\.nameAr\}\s*</.test(quickStripMatch![1]),
      'Bottom quick theme bar sub-style buttons must render icons only without visible style text'
    );

    assert.match(cssSrc, /--icon-size:\s*1\.15em/);
    assert.match(cssSrc, /\.theme-svg-grid\s*\{[\s\S]*width:\s*var\(--icon-size\)/);
    assert.match(cssSrc, /\.theme-svg-cat\s*\{[\s\S]*width:\s*var\(--icon-size\)/);
    assert.match(cssSrc, /\.theme-svg-bar\s*\{[\s\S]*width:\s*var\(--icon-size\)/);
    assert.match(cssSrc, /\.theme-svg-quick\s*\{[\s\S]*width:\s*var\(--icon-size\)/);
    assert.match(styleGridMatch![1], /min-h-\[2\.5em\] min-w-\[2\.5em\]/);
    assert.match(styleGridMatch![1], /rounded-\[0\.75em\]/);
    assert.match(styleGridMatch![1], /border-\[0\.1em\]/);
    assert.ok(!styleGridMatch![1].includes('overflow-hidden'), 'Brush modal sub-styles buttons must not have overflow-hidden');
    assert.match(styleGridMatch![1], /theme-svg-quick/);
    assert.ok(!styleGridMatch![1].includes('<span'), 'Brush modal style grid buttons must not have nested double-rectangle span');
    assert.match(quickStripMatch![1], /min-h-\[2\.5em\] min-w-\[2\.5em\]/);
    assert.match(quickStripMatch![1], /rounded-\[0\.75em\]/);
    assert.match(quickStripMatch![1], /border-\[0\.1em\]/);
    assert.ok(!quickStripMatch![1].includes('overflow-hidden'), 'Quick strip buttons must not have overflow-hidden');
    assert.match(quickStripMatch![1], /theme-svg-quick/);
    assert.ok(!quickStripMatch![1].includes('<span'), 'Quick theme strip style buttons must not have nested inner border span');
    assert.match(iconSrc, /strokeWidth = 1\.75/);
    assert.match(iconSrc, /fill="none"/);
    assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(iconSrc), 'Icon.tsx must contain zero emojis');
    assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(appSrc), 'App.tsx must contain zero emojis');

    // 20. Relative Units System, Unified 2.5em Auto-Width Buttons, Compact Phone Row, & Bounded Icons
    assert.match(cssSrc, /\.btn-relative-base\s*\{[\s\S]*width:\s*auto/);
    assert.match(cssSrc, /\.btn-relative-base\s*\{[\s\S]*min-height:\s*2\.5em/);
    assert.match(cssSrc, /\.btn-relative-base\s*\{[\s\S]*min-width:\s*2\.5em/);
    assert.match(cssSrc, /\.btn-tile-relative\s*\{[\s\S]*width:\s*auto/);
    assert.match(cssSrc, /\.btn-tile-relative\s*\{[\s\S]*height:\s*2\.5em/);
    assert.match(cssSrc, /\.btn-container-wrap\s*\{[\s\S]*flex-wrap:\s*wrap/);
    assert.match(cssSrc, /\.btn-container-wrap\s*\{[\s\S]*gap:\s*0\.5em/);
    assert.match(cssSrc, /\.search-field-relative\s*\{[\s\S]*flex:\s*1/);
    assert.match(cssSrc, /svg\s*\{[\s\S]*min-width:\s*0\.85em[\s\S]*max-width:\s*1\.15em/);
    assert.match(cssSrc, /\.card-action-icon-btn svg,\s*\.phone-row-btn svg,\s*\.contact-card-shell svg\s*\{[\s\S]*width:\s*0\.85em[\s\S]*max-width:\s*1em/);
    assert.match(cssSrc, /\.phone-actions-group\s*\{[\s\S]*gap:\s*0\.25em/);
    assert.match(cssSrc, /\.phone-row-btn\s*\{[\s\S]*width:\s*1\.5em[\s\S]*height:\s*1\.5em[\s\S]*padding:\s*0/);
    assert.match(menuSrc, /phone-actions-group/);
    assert.match(menuSrc, /phone-row-btn/);
    assert.match(menuSrc, /flex-1 text-right/);
    assert.match(appSrc, /relative flex-1 min-w-0/);
    assert.match(appSrc, /min-h-\[2\.5em\] min-w-\[2\.5em\]/);

    // 21. Verify Icon Control Panel, iconSizes utilities, and legacy icon files are completely removed
    assert.ok(!fs.existsSync(path.resolve(process.cwd(), 'src/components/IconControlPanelModal.tsx')), 'IconControlPanelModal must be deleted');
    assert.ok(!fs.existsSync(path.resolve(process.cwd(), 'src/utils/iconSizes.ts')), 'iconSizes utility must be deleted');
    assert.ok(!appSrc.includes('SlidersHorizontal'), 'SlidersHorizontal trigger must be removed from App.tsx');
    assert.ok(!appSrc.includes('IconControlPanelModal'), 'IconControlPanelModal must be removed from App.tsx');
    assert.ok(!appSrc.includes('data-icon='), 'data-icon attributes must be cleaned up from App.tsx');
    assert.ok(!cardSrc.includes('data-icon='), 'data-icon attributes must be cleaned up from ContactCard.tsx');
    assert.ok(!menuSrc.includes('data-icon='), 'data-icon attributes must be cleaned up from ContactCardMenuModal.tsx');
  }

  console.log('ALL ADJUSTMENT CHECKS PASSED (customFields, geo locks, visitor mode, VCF 2.1/3.0/4.0, WhatsApp, multi-format backups, country codes, UI cards/forms, RBAC, split toolbar panels, 23 themes in 2 groups, unified outline icons, universal press tooltips)');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
