import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildCentralChildNodeDraft,
  buildGeoContactCountIndex,
  buildUnifiedCountryGeoCatalog,
  buildUnifiedCountryGeoCatalogCached,
  evaluateGeoDeletionSafety,
  filterAndSortGeoItems,
  filterCentralCascadeNodes,
  filterLinkedVillageEntries,
  filterUnifiedGeoLevelEntries,
  filterUnlinkedVillageEntries,
  findCentralSiblingDuplicate,
  getCachedGeoHierarchyIndex,
  getDbCountriesSummary,
  getLinkedContactCountFromIndex,
  isGeoNodeNamelessOrEmpty,
  paginateGeoList,
  partitionVillagesByContactLinks,
  type GeoSelectableItem,
  type VillageCatalogCandidate,
} from '../src/services/geoManagement';
import type { Contact, GeoLocationNode, UserAccount } from '../src/types/contact';

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

function makeContact(overrides: Partial<Contact> = {}): Contact {
  return {
    id: 'c_1',
    name: 'جهة اختبار',
    batchNumber: '41',
    country: 'اليمن',
    governorate: 'إب',
    district: 'الظهار',
    subDistrict: 'عزلة أ',
    village: 'قرية 1',
    street: '',
    block: '',
    phones: ['777000111'],
    normalizedPhones: ['777000111'],
    createdBy: 'u1',
    updatedBy: 'u1',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    version: 1,
    ...overrides,
  };
}

function makeGeoNode(overrides: Partial<GeoLocationNode> = {}): GeoLocationNode {
  return {
    id: 'node_1',
    level: 'village',
    name: 'قرية 1',
    normalizedName: 'قريه 1',
    parentId: 'sub_1',
    country: 'اليمن',
    governorateName: 'إب',
    districtName: 'الظهار',
    subDistrictName: 'عزلة أ',
    createdBy: 'u1',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  };
}

function makeAdmin(role: UserAccount['role'] = 'super_admin'): UserAccount {
  return {
    uid: 'admin_1',
    email: 'admin@example.com',
    displayName: 'مدير النظام',
    role,
    active: true,
    createdBy: 'sys',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  };
}

function toSelectableItem(
  node: GeoLocationNode,
  linkedContactCount: number,
  childGeoCount: number
): GeoSelectableItem {
  return {
    selectionKey: `node:${node.id}`,
    level: node.level,
    name: node.name,
    displayName: node.name.trim() || `(بدون اسم — ${node.id})`,
    country: node.country || 'اليمن',
    governorate: node.governorateName,
    district: node.level === 'district' ? node.name : node.districtName || '',
    subDistrict: node.level === 'sub_district' ? node.name : node.subDistrictName || '',
    village: node.level === 'village' ? node.name : node.villageName || '',
    street: node.level === 'street' ? node.name : node.streetName || '',
    linkedContactCount,
    childGeoCount,
    node,
    isNamelessOrEmpty: isGeoNodeNamelessOrEmpty(node.name, node),
  };
}

async function runTests() {
  const admin = makeAdmin('admin');

  const govNode = makeGeoNode({
    id: 'gov_ibb',
    level: 'governorate',
    name: 'إب',
    normalizedName: 'اب',
    parentId: '',
    governorateName: 'إب',
    districtName: undefined,
    subDistrictName: undefined,
  });
  const distNode = makeGeoNode({
    id: 'dist_dhihar',
    level: 'district',
    name: 'الظهار',
    normalizedName: 'الظهار',
    parentId: 'gov_ibb',
    governorateName: 'إب',
    districtName: undefined,
    subDistrictName: undefined,
  });
  const subNodeWithChildren = makeGeoNode({
    id: 'sub_a',
    level: 'sub_district',
    name: 'عزلة أ',
    normalizedName: 'عزله ا',
    parentId: 'dist_dhihar',
    governorateName: 'إب',
    districtName: 'الظهار',
    subDistrictName: undefined,
  });
  const subEmptyNode = makeGeoNode({
    id: 'sub_empty',
    level: 'sub_district',
    name: 'عزلة فارغة',
    normalizedName: 'عزله فارغه',
    parentId: 'dist_dhihar',
    governorateName: 'إب',
    districtName: 'الظهار',
    subDistrictName: undefined,
  });

  const vSingle = makeGeoNode({ id: 'v_single', name: 'قرية واحدة' });
  const vMulti = makeGeoNode({ id: 'v_multi', name: 'قرية متعددة' });
  const vEmpty = makeGeoNode({ id: 'v_empty', name: 'قرية فارغة' });
  const vEmpty2 = makeGeoNode({ id: 'v_empty2', name: 'قرية فارغة 2' });
  const vNameless = makeGeoNode({ id: 'v_nameless', name: '', normalizedName: '' });

  const allNodes = [
    govNode,
    distNode,
    subNodeWithChildren,
    subEmptyNode,
    vSingle,
    vMulti,
    vEmpty,
    vEmpty2,
    vNameless,
  ];

  // Cases 1, 2, 3 + Rollup without double-counting
  let contacts: Contact[] = [
    makeContact({ id: 'c1', village: 'قرية واحدة', subDistrict: 'عزلة أ' }),
    makeContact({ id: 'c2', village: 'قرية متعددة', subDistrict: 'عزلة أ' }),
    makeContact({ id: 'c3', village: 'قرية متعددة', subDistrict: 'عزلة أ' }),
    makeContact({ id: 'c4', village: 'قرية متعددة', subDistrict: 'عزلة أ' }),
    // Contact linked only at district level (no village/sub-district)
    makeContact({ id: 'c5', village: '', subDistrict: '' }),
  ];

  const idx1 = buildGeoContactCountIndex(contacts, 'اليمن');
  assert.equal(
    getLinkedContactCountFromIndex(idx1, {
      level: 'village',
      governorate: 'إب',
      district: 'الظهار',
      subDistrict: 'عزلة أ',
      village: 'قرية واحدة',
    }),
    1,
    'Case 1: Village with 1 contact must count 1'
  );
  assert.equal(
    getLinkedContactCountFromIndex(idx1, {
      level: 'village',
      governorate: 'إب',
      district: 'الظهار',
      subDistrict: 'عزلة أ',
      village: 'قرية متعددة',
    }),
    3,
    'Case 2: Village with multiple contacts must count 3'
  );
  assert.equal(
    getLinkedContactCountFromIndex(idx1, {
      level: 'village',
      governorate: 'إب',
      district: 'الظهار',
      subDistrict: 'عزلة أ',
      village: 'قرية فارغة',
    }),
    0,
    'Case 3: Village with no contacts must count 0'
  );
  assert.equal(
    getLinkedContactCountFromIndex(idx1, {
      level: 'sub_district',
      governorate: 'إب',
      district: 'الظهار',
      subDistrict: 'عزلة أ',
    }),
    4,
    'Sub-district rolls up its descendant villages without double counting'
  );
  assert.equal(
    getLinkedContactCountFromIndex(idx1, {
      level: 'district',
      governorate: 'إب',
      district: 'الظهار',
    }),
    5,
    'District rolls up sub-district/village contacts + direct district contacts without double counting'
  );
  assert.equal(
    getLinkedContactCountFromIndex(idx1, {
      level: 'governorate',
      governorate: 'إب',
    }),
    5,
    'Governorate rolls up all descendant contacts without double counting'
  );

  // Case 4: Moving a contact from one village to another updates both counts & column placement
  contacts = contacts.map((c) =>
    c.id === 'c1' ? { ...c, village: 'قرية فارغة' } : c
  );
  const idx2 = buildGeoContactCountIndex(contacts, 'اليمن');
  const countSingleAfterMove = getLinkedContactCountFromIndex(idx2, {
    level: 'village',
    governorate: 'إب',
    district: 'الظهار',
    subDistrict: 'عزلة أ',
    village: 'قرية واحدة',
  });
  const countEmptyAfterMove = getLinkedContactCountFromIndex(idx2, {
    level: 'village',
    governorate: 'إب',
    district: 'الظهار',
    subDistrict: 'عزلة أ',
    village: 'قرية فارغة',
  });
  assert.equal(countSingleAfterMove, 0, 'Old village drops to 0 and moves to unlinked column');
  assert.equal(countEmptyAfterMove, 1, 'Destination village increases to 1 and moves to linked column');

  // Filtering & sorting test
  const sampleItems: GeoSelectableItem[] = [
    toSelectableItem(vSingle, countSingleAfterMove, 0),
    toSelectableItem(vMulti, 3, 0),
    toSelectableItem(vEmpty, countEmptyAfterMove, 0),
    toSelectableItem(vEmpty2, 0, 0),
    toSelectableItem(vNameless, 0, 0),
  ];
  assert.equal(filterAndSortGeoItems(sampleItems, 'linked').length, 2);
  assert.equal(filterAndSortGeoItems(sampleItems, 'unlinked').length, 3);
  assert.deepEqual(
    filterAndSortGeoItems(sampleItems, 'empty_or_nameless').map((i) => i.node?.id),
    ['v_nameless']
  );
  assert.equal(filterAndSortGeoItems(sampleItems, 'most_linked')[0].node?.id, 'v_multi');
  assert.equal(filterAndSortGeoItems(sampleItems, 'least_linked')[0].linkedContactCount, 0);

  // Cases 5, 6, 7: Safe bulk deletion evaluation + service-layer guards
  const mixedSelection: GeoSelectableItem[] = [
    toSelectableItem(vMulti, 3, 0), // Case 6: linked village -> BLOCKED
    toSelectableItem(vEmpty2, 0, 0), // Case 5: unlinked leaf village -> ALLOWED
    toSelectableItem(vNameless, 0, 0), // Case 5: nameless unlinked leaf -> ALLOWED
    toSelectableItem(subNodeWithChildren, 4, 5), // Case 7: parent sub-district with children -> BLOCKED
    toSelectableItem(subEmptyNode, 0, 0), // unlinked empty sub-district -> ALLOWED
  ];

  const report = evaluateGeoDeletionSafety(mixedSelection, allNodes, contacts);
  assert.equal(report.totalSelected, 5);
  assert.deepEqual(
    report.allowedItems.map((i) => i.node?.id).sort(),
    ['sub_empty', 'v_empty2', 'v_nameless']
  );
  assert.deepEqual(
    report.blockedEntries.map((b) => b.item.node?.id).sort(),
    ['sub_a', 'v_multi']
  );
  const vMultiBlocked = report.blockedEntries.find((b) => b.item.node?.id === 'v_multi')!;
  assert.ok(vMultiBlocked.reasons.some((r) => r.includes('جهات الاتصال')));
  const subBlocked = report.blockedEntries.find((b) => b.item.node?.id === 'sub_a')!;
  assert.ok(subBlocked.reasons.some((r) => r.includes('عنصر جغرافي تابع')));

  // Verify geo_backups rules prevent overwriting existing backups & require super_admin
  const rulesSrc = readRepoFile('firestore.rules');
  assert.match(rulesSrc, /match \/geo_backups\/\{backupId\}[\s\S]*?allow update:\s*if false;/);

  // Verify batch badge color matches contact card surface & Eye/Favorite icons follow --accent without fixed #f59e0b
  const cardSrc = readRepoFile('src/components/ContactCard.tsx');
  assert.match(cardSrc, /const batchBadgeClass\s*=\s*'theme-surface'/);
  assert.ok(!cardSrc.includes('#f59e0b'), 'ContactCard favorite icon must not hardcode #f59e0b');
  assert.ok(cardSrc.includes('var(--accent)'), 'ContactCard eye and star icons must use var(--accent)');
  const iconSrc = readRepoFile('src/components/Icon.tsx');
  assert.ok(iconSrc.includes('stroke="currentColor"'), 'Unified Icon component must use linear stroke="currentColor" SVGs');
  assert.ok(iconSrc.includes('fill="none"'), 'Unified Icon component must be outline-only');
  assert.ok(cardSrc.includes('<Icon') && cardSrc.includes('name="star"') && cardSrc.includes('name="user-eye"'), 'ContactCard must render star and user-eye via unified Icon');

  const cssSrc = readRepoFile('src/index.css');
  assert.match(cssSrc, /\.card-action-icon-btn[\s\S]*?color:\s*var\(--accent\)/);
  assert.doesNotMatch(cssSrc, /\.card-action-icon-btn\.is-favorite[\s\S]{0,60}#f59e0b/);

  const themeSrc = readRepoFile('src/services/themeEngine.ts');
  assert.match(themeSrc, /'--accent':\s*p\.accent/);

  // Verify Search (+) button uses unified user-plus Icon & Address (+) uses unified plus Icon
  const appSrc = readRepoFile('src/App.tsx');
  assert.match(appSrc, /aria-label=\{effectiveRole === 'user' \? 'طلب إضافة جهة اتصال' : 'إضافة جهة اتصال جديدة'\}[\s\S]{0,200}<Icon name="user-plus"/);

  const formSrc = readRepoFile('src/components/ContactFormModal.tsx');
  assert.match(formSrc, /data-tooltip="إضافة حقل"[\s\S]{0,200}<Icon name="plus"/);

  // Case 10: Unlinked Villages Stat Card + Standalone Modal + Reactive Deduplicated Calculation
  const villageCatalog: VillageCatalogCandidate[] = [
    {
      key: 'v1',
      name: 'قرية واحدة',
      country: 'اليمن',
      governorate: 'إب',
      district: 'الظهار',
      subDistrict: 'عزلة أ',
      village: 'قرية واحدة',
      node: vSingle,
    },
    {
      key: 'v2',
      name: 'قرية متعددة',
      country: 'اليمن',
      governorate: 'إب',
      district: 'الظهار',
      subDistrict: 'عزلة أ',
      village: 'قرية متعددة',
      node: vMulti,
    },
    {
      key: 'v3',
      name: 'قرية فارغة',
      country: 'اليمن',
      governorate: 'إب',
      district: 'الظهار',
      subDistrict: 'عزلة أ',
      village: 'قرية فارغة',
      node: vEmpty,
    },
    {
      // Duplicate entry must never be counted twice
      key: 'v3',
      name: 'قرية فارغة',
      country: 'اليمن',
      governorate: 'إب',
      district: 'الظهار',
      subDistrict: 'عزلة أ',
      village: 'قرية فارغة',
      node: vEmpty,
    },
    {
      key: 'v4',
      name: 'قرية فارغة 2',
      country: 'اليمن',
      governorate: 'إب',
      district: 'الظهار',
      subDistrict: 'عزلة أ',
      village: 'قرية فارغة 2',
      node: vEmpty2,
    },
  ];

  // Right now contacts has c1 linked to قرية فارغة, so unlinked are: قرية واحدة & قرية فارغة 2 (2 unique)
  const unlinkedBefore = filterUnlinkedVillageEntries(villageCatalog, contacts, 'اليمن');
  assert.deepEqual(
    unlinkedBefore.map((v) => v.name),
    ['قرية واحدة', 'قرية فارغة 2'],
    'Unlinked villages count must match actual Firestore contacts without duplicates'
  );

  // Search inside unlinked villages
  const unlinkedSearch = filterUnlinkedVillageEntries(villageCatalog, contacts, 'اليمن', 'فارغة 2');
  assert.equal(unlinkedSearch.length, 1);
  assert.equal(unlinkedSearch[0].name, 'قرية فارغة 2');

  // Linking a contact to قرية فارغة 2 immediately removes it from unlinked villages
  const contactsWithNewLink = [
    ...contacts,
    makeContact({ id: 'c_new', village: 'قرية فارغة 2', subDistrict: 'عزلة أ' }),
  ];
  const unlinkedAfterAdd = filterUnlinkedVillageEntries(villageCatalog, contactsWithNewLink, 'اليمن');
  assert.deepEqual(
    unlinkedAfterAdd.map((v) => v.name),
    ['قرية واحدة']
  );

  // Removing last link brings قرية فارغة back into unlinked villages
  const contactsAfterUnlink = contactsWithNewLink.filter((c) => c.id !== 'c1');
  const unlinkedAfterDelete = filterUnlinkedVillageEntries(
    villageCatalog,
    contactsAfterUnlink,
    'اليمن'
  );
  assert.deepEqual(
    unlinkedAfterDelete.map((v) => v.name),
    ['قرية واحدة', 'قرية فارغة']
  );

  // Case 11: Linked Villages partition, linked contact counts, search, and pagination
  const partAfterDelete = partitionVillagesByContactLinks(
    villageCatalog,
    contactsAfterUnlink,
    'اليمن'
  );
  assert.deepEqual(
    partAfterDelete.linked.map((v) => ({ name: v.name, count: v.linkedContactCount })),
    [
      { name: 'قرية متعددة', count: 3 },
      { name: 'قرية فارغة 2', count: 1 },
    ],
    'Linked villages partition must include deduplicated villages with accurate Firestore contact counts'
  );
  assert.deepEqual(
    filterLinkedVillageEntries(villageCatalog, contactsAfterUnlink, 'اليمن', 'متعددة').map(
      (v) => v.name
    ),
    ['قرية متعددة']
  );

  // Pagination test (125 items -> 3 pages at size 50)
  const manyVillages = Array.from({ length: 125 }, (_, i) => `قرية_${i + 1}`);
  const page1 = paginateGeoList(manyVillages, 1, 50);
  const page3 = paginateGeoList(manyVillages, 3, 50);
  const pageOverflow = paginateGeoList(manyVillages, 99, 50);
  assert.equal(page1.items.length, 50);
  assert.equal(page1.totalPages, 3);
  assert.equal(page3.items.length, 25);
  assert.equal(pageOverflow.page, 3);

  // Case 13: Unified Contact-Driven Extraction + Path Disambiguation + Dynamic Sync
  const mashnaDistNode = makeGeoNode({
    id: 'dist_mashna',
    level: 'district',
    name: 'المشنة',
    normalizedName: 'المشنه',
    parentId: 'gov_ibb',
    governorateName: 'إب',
    districtName: undefined,
    subDistrictName: undefined,
  });
  const subBNode = makeGeoNode({
    id: 'sub_b',
    level: 'sub_district',
    name: 'عزلة ب',
    normalizedName: 'عزله ب',
    parentId: 'dist_mashna',
    governorateName: 'إب',
    districtName: 'المشنة',
    subDistrictName: undefined,
  });
  const vNoorPathA = makeGeoNode({
    id: 'v_noor_a',
    name: 'قرية النور',
    normalizedName: 'قريه النور',
    parentId: 'sub_a',
    governorateName: 'إب',
    districtName: 'الظهار',
    subDistrictName: 'عزلة أ',
  });
  const unifiedGeoNodes: GeoLocationNode[] = [
    govNode,
    distNode,
    mashnaDistNode,
    subNodeWithChildren,
    subBNode,
    vNoorPathA,
    vEmpty,
  ];
  const unifiedContacts: Contact[] = [
    // 1. Registered village in Path A (using legacy prefix in gov & district)
    makeContact({
      id: 'uc_1',
      governorate: 'محافظة إب',
      district: 'مديرية الظهار',
      subDistrict: 'عزلة أ',
      village: 'قرية النور',
    }),
    // 2. SAME village name in Path B (unregistered in geoNodes -> extracted_unregistered, NEVER merged with Path A!)
    makeContact({
      id: 'uc_2',
      governorate: 'إب',
      district: 'المشنة',
      subDistrict: 'عزلة ب',
      village: 'قرية النور',
    }),
    // 3. Another contact in Path B
    makeContact({
      id: 'uc_3',
      governorate: 'إب',
      district: 'المشنة',
      subDistrict: 'عزلة ب',
      village: 'قرية النور',
    }),
    // 4. Unregistered village + unregistered sub_district in contacts
    makeContact({
      id: 'uc_4',
      governorate: 'إب',
      district: 'الظهار',
      subDistrict: 'عزلة حديثة',
      village: 'قرية مستخرجة قديمة',
    }),
    // 5. Contact with missing sub_district outside Amanat Al Asimah -> extracted & flagged needsReview
    makeContact({
      id: 'uc_5',
      governorate: 'إب',
      district: 'الظهار',
      subDistrict: '',
      village: 'حي غير مكتمل العزلة',
    }),
    // 6. Noise village token must be ignored
    makeContact({
      id: 'uc_6',
      governorate: 'إب',
      district: 'الظهار',
      subDistrict: 'عزلة أ',
      village: '777123456',
    }),
  ];

  const unified1 = buildUnifiedCountryGeoCatalogCached(unifiedGeoNodes, unifiedContacts, 'اليمن');
  const unified1Cached = buildUnifiedCountryGeoCatalogCached(unifiedGeoNodes, unifiedContacts, 'اليمن');
  assert.strictEqual(unified1, unified1Cached, 'Unified catalog must be WeakMap cached');

  const noorEntries = unified1.village.linked.filter((v) => v.name === 'قرية النور');
  assert.equal(noorEntries.length, 2, 'Same village name under different paths must remain 2 separate entries');
  const noorPathA = noorEntries.find((e) => e.district === 'الظهار' && e.subDistrict === 'عزلة أ')!;
  const noorPathB = noorEntries.find((e) => e.district === 'المشنة' && e.subDistrict === 'عزلة ب')!;
  assert.equal(noorPathA.linkedContactCount, 1);
  assert.equal(noorPathA.sourceStatus, 'registered');
  assert.equal(noorPathB.linkedContactCount, 2);
  assert.equal(noorPathB.sourceStatus, 'extracted_unregistered');

  const extractedVil = unified1.village.linked.find((v) => v.name === 'قرية مستخرجة قديمة');
  assert.ok(extractedVil, 'Contact-only village must be automatically extracted into linked list');
  assert.equal(extractedVil.sourceStatus, 'extracted_unregistered');
  assert.equal(extractedVil.linkedContactCount, 1);

  const extractedSub = unified1.sub_district.linked.find((s) => s.name === 'عزلة حديثة');
  assert.ok(extractedSub, 'Contact-only sub-district must be extracted without assuming it equals village name');
  assert.equal(extractedSub.sourceStatus, 'extracted_unregistered');
  assert.equal(extractedSub.linkedContactCount, 1);

  const incompleteVil = unified1.village.linked.find((v) => v.name === 'حي غير مكتمل العزلة');
  assert.ok(incompleteVil && incompleteVil.needsReview, 'Village missing subDistrict outside Amanat must be extracted and flagged needsReview');

  assert.ok(
    !unified1.village.all.some((v) => v.name === '777123456'),
    'Noise tokens like phone numbers must never be extracted as villages'
  );
  assert.ok(
    unified1.village.unlinked.some((v) => v.name === 'قرية فارغة' && v.linkedContactCount === 0),
    'Unlinked registered village must stay in unlinked partition with 0 count'
  );

  // Extraction report summary checks
  assert.equal(unified1.village.summary.extractedFromContactsCount >= 4, true);
  assert.equal(unified1.village.summary.registeredMatchedCount >= 1, true);
  assert.equal(unified1.village.summary.unregisteredExtractedCount >= 3, true);
  assert.equal(unified1.village.summary.needsReviewCount >= 1, true);

  // Search by path disambiguates identical village names cleanly
  const searchByMashna = filterUnifiedGeoLevelEntries(unified1.village.linked, 'المشنة');
  assert.equal(searchByMashna.length, 1);
  assert.equal(searchByMashna[0].district, 'المشنة');

  // Dynamic sync when deleting uc_4 moves nothing false and removes extracted unregistered village
  const contactsWithoutUc4 = unifiedContacts.filter((c) => c.id !== 'uc_4');
  const unifiedAfterDelete = buildUnifiedCountryGeoCatalog(unifiedGeoNodes, contactsWithoutUc4, 'اليمن');
  assert.ok(!unifiedAfterDelete.village.linked.some((v) => v.name === 'قرية مستخرجة قديمة'));

  // Case 12: Central Add Cascading Hierarchy & Hajjah Homonym Disambiguation
  const govHajjah = makeGeoNode({
    id: 'gov_hajjah_test',
    level: 'governorate',
    name: 'حجة',
    normalizedName: 'حجه',
    parentId: '',
    country: 'اليمن',
    governorateName: 'حجة',
    districtName: undefined,
    subDistrictName: undefined,
  });
  const distAbs = makeGeoNode({
    id: 'dist_abs_test',
    level: 'district',
    name: 'عبس',
    normalizedName: 'عبس',
    parentId: govHajjah.id,
    country: 'اليمن',
    governorateName: 'حجة',
    districtName: 'عبس',
    subDistrictName: undefined,
  });
  const govSanaa = makeGeoNode({
    id: 'gov_sanaa_test',
    level: 'governorate',
    name: 'صنعاء',
    normalizedName: 'صنعاء',
    parentId: '',
    country: 'اليمن',
    governorateName: 'صنعاء',
    districtName: undefined,
    subDistrictName: undefined,
  });

  // Adding district «حجة» under governorate «حجة» must succeed without colliding with governorate «حجة»
  const initialCentralNodes: GeoLocationNode[] = [govHajjah, distAbs, govSanaa];
  const createDistHajjah = buildCentralChildNodeDraft({
    country: 'اليمن',
    level: 'district',
    parentNode: govHajjah,
    name: 'حجة',
    creatorUid: admin.uid,
    allNodes: initialCentralNodes,
  });
  assert.ok('node' in createDistHajjah, 'District حجة must be allowed under Governorate حجة despite identical name');
  const distHajjah = createDistHajjah.node;
  assert.equal(distHajjah.level, 'district');
  assert.equal(distHajjah.parentId, govHajjah.id);
  assert.notEqual(distHajjah.id, govHajjah.id);

  // Attempting to add a duplicate district «حجة» under the same governorate «حجة» must be rejected
  const nodesAfterDistAdd = [...initialCentralNodes, distHajjah];
  const dupDistRes = buildCentralChildNodeDraft({
    country: 'اليمن',
    level: 'district',
    parentNode: govHajjah,
    name: 'حجة',
    creatorUid: admin.uid,
    allNodes: nodesAfterDistAdd,
  });
  assert.ok('error' in dupDistRes, 'Duplicate sibling district حجة under same governorate must be blocked');
  assert.equal(
    findCentralSiblingDuplicate(nodesAfterDistAdd, 'governorate' as never, '', 'حجة'),
    undefined
  );

  // Adding sub_district and village sequentially strictly via selected parent ID
  const createSubUnderDistHajjah = buildCentralChildNodeDraft({
    country: 'اليمن',
    level: 'sub_district',
    parentNode: distHajjah,
    name: 'بني قيس',
    creatorUid: admin.uid,
    allNodes: nodesAfterDistAdd,
  });
  assert.ok('node' in createSubUnderDistHajjah);
  const subUnderDistHajjah = createSubUnderDistHajjah.node;
  assert.equal(subUnderDistHajjah.parentId, distHajjah.id);

  const nodesAfterSubAdd = [...nodesAfterDistAdd, subUnderDistHajjah];
  const createVilUnderSub = buildCentralChildNodeDraft({
    country: 'اليمن',
    level: 'village',
    parentNode: subUnderDistHajjah,
    name: 'قرية الهضبة',
    creatorUid: admin.uid,
    allNodes: nodesAfterSubAdd,
  });
  assert.ok('node' in createVilUnderSub);
  const vilUnderSub = createVilUnderSub.node;
  assert.equal(vilUnderSub.parentId, subUnderDistHajjah.id);

  const finalCascadeNodes = [...nodesAfterSubAdd, vilUnderSub];
  const cascadeIdx = getCachedGeoHierarchyIndex(finalCascadeNodes);

  // Strict country summary from existing DB nodes
  const dbCountries = getDbCountriesSummary(finalCascadeNodes);
  assert.equal(dbCountries.length, 1);
  assert.equal(dbCountries[0].country, 'اليمن');
  assert.equal(dbCountries[0].govCount, 2);

  // Governorate query "حجة" returns only Governorate حجة (never District حجة)
  const govHits = filterCentralCascadeNodes({
    geoNodes: finalCascadeNodes,
    index: cascadeIdx,
    country: 'اليمن',
    level: 'governorate',
    query: 'حجة',
  });
  assert.deepEqual(
    govHits.map((n) => n.id),
    [govHajjah.id]
  );

  // Strict parent gating: child level returns [] if parent is missing
  assert.equal(
    filterCentralCascadeNodes({
      geoNodes: finalCascadeNodes,
      index: cascadeIdx,
      country: 'اليمن',
      level: 'district',
      parentNode: null,
      query: '',
    }).length,
    0
  );
  assert.equal(
    filterCentralCascadeNodes({
      geoNodes: finalCascadeNodes,
      index: cascadeIdx,
      country: 'اليمن',
      level: 'sub_district',
      parentNode: govHajjah, // wrong level parent
      query: '',
    }).length,
    0
  );

  // District query under Governorate حجة returns ONLY its districts (including District حجة, never Governorate حجة)
  const distHits = filterCentralCascadeNodes({
    geoNodes: finalCascadeNodes,
    index: cascadeIdx,
    country: 'اليمن',
    level: 'district',
    parentNode: govHajjah,
    query: 'حجة',
  });
  assert.deepEqual(
    distHits.map((n) => n.id),
    [distHajjah.id]
  );

  // Sub-district & village cascade strictly follow selected parent ID
  const subHits = filterCentralCascadeNodes({
    geoNodes: finalCascadeNodes,
    index: cascadeIdx,
    country: 'اليمن',
    level: 'sub_district',
    parentNode: distHajjah,
    query: '',
  });
  assert.deepEqual(
    subHits.map((n) => n.id),
    [subUnderDistHajjah.id]
  );
  const vilHits = filterCentralCascadeNodes({
    geoNodes: finalCascadeNodes,
    index: cascadeIdx,
    country: 'اليمن',
    level: 'village',
    parentNode: subUnderDistHajjah,
    query: '',
  });
  assert.deepEqual(
    vilHits.map((n) => n.id),
    [vilUnderSub.id]
  );

  console.log('ALL GEO MANAGEMENT & BATCH BADGE TESTS PASSED');
}

void runTests();
