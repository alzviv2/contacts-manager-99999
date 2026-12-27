import assert from 'node:assert/strict';
import {
  COUNTRIES,
  COUNTRY_BUILT_IN_VILLAGES,
  COUNTRY_DISTRICTS,
  COUNTRY_GOVERNORATES,
  normalizeArabicGeoKey,
  normalizeCountryName,
  normalizeDistrictName,
  normalizeGovernorateName,
} from '../src/data/yemenData';
import {
  buildGeoContactCountIndex,
  buildStandardizedCountryCatalogCached,
  buildUnifiedCountryGeoCatalogCached,
  collectAllChildGeoNodes,
  collectChildGeoNodesFromIndex,
  findStoredNodeFromIndex,
  getCachedGeoContactCountIndex,
  getCachedGeoHierarchyIndex,
  getChildGeoCountFromIndex,
  partitionVillagesByContactLinksCached,
} from '../src/services/geoManagement';
import type { Contact, GeoLocationNode } from '../src/types/contact';

function buildRealisticLargeDataset(contactCount = 3000, extraVillagesPerDist = 12): {
  geoNodes: GeoLocationNode[];
  contacts: Contact[];
} {
  const geoNodes: GeoLocationNode[] = [];
  const contacts: Contact[] = [];
  const now = 1700000000000;

  const yemenGovs = COUNTRY_GOVERNORATES['اليمن'] || [];
  const yemenDistricts = COUNTRY_DISTRICTS['اليمن'] || {};

  const villageRefs: Array<{ gov: string; dist: string; sub: string; vil: string }> = [];

  for (let gi = 0; gi < yemenGovs.length; gi++) {
    const gov = yemenGovs[gi];
    const govId = `gov_${gi}`;
    geoNodes.push({
      id: govId,
      level: 'governorate',
      name: gov,
      normalizedName: normalizeArabicGeoKey(gov),
      parentId: '',
      country: 'اليمن',
      governorateName: gov,
      createdBy: 'seed',
      createdAt: now,
      updatedAt: now,
    });

    const dists = yemenDistricts[gov] || [];
    for (let di = 0; di < dists.length; di++) {
      const dist = dists[di];
      const distId = `dist_${gi}_${di}`;
      geoNodes.push({
        id: distId,
        level: 'district',
        name: dist,
        normalizedName: normalizeArabicGeoKey(dist),
        parentId: govId,
        country: 'اليمن',
        governorateName: gov,
        districtName: dist,
        createdBy: 'seed',
        createdAt: now,
        updatedAt: now,
      });

      const subName = `عزلة ${di + 1}`;
      const subId = `sub_${gi}_${di}`;
      geoNodes.push({
        id: subId,
        level: 'sub_district',
        name: subName,
        normalizedName: normalizeArabicGeoKey(subName),
        parentId: distId,
        country: 'اليمن',
        governorateName: gov,
        districtName: dist,
        subDistrictName: subName,
        createdBy: 'seed',
        createdAt: now,
        updatedAt: now,
      });

      for (let vi = 0; vi < extraVillagesPerDist; vi++) {
        const vilName = `قرية ${gi}_${di}_${vi}`;
        const vilId = `vil_${gi}_${di}_${vi}`;
        geoNodes.push({
          id: vilId,
          level: 'village',
          name: vilName,
          normalizedName: normalizeArabicGeoKey(vilName),
          parentId: subId,
          country: 'اليمن',
          governorateName: gov,
          districtName: dist,
          subDistrictName: subName,
          villageName: vilName,
          createdBy: 'seed',
          createdAt: now,
          updatedAt: now,
        });
        villageRefs.push({ gov, dist, sub: subName, vil: vilName });
      }
    }
  }

  for (let ci = 0; ci < contactCount; ci++) {
    const ref = villageRefs[ci % Math.max(1, Math.floor(villageRefs.length / 2))];
    contacts.push({
      id: `c_${ci}`,
      name: `جهة اتصال ${ci}`,
      batchNumber: ci % 2 === 0 ? '40' : '41',
      country: 'اليمن',
      governorate: ref.gov,
      district: ref.dist,
      subDistrict: ref.sub,
      village: ref.vil,
      street: '',
      block: '',
      phones: [`770${String(ci).padStart(6, '0')}`],
      normalizedPhones: [`770${String(ci).padStart(6, '0')}`],
      createdBy: 'u1',
      updatedBy: 'u1',
      createdAt: now,
      updatedAt: now,
      version: 1,
    });
  }

  return { geoNodes, contacts };
}

/**
 * Legacy O(N^2) catalog builder kept strictly inside this test to measure Before vs After speedup.
 */
function legacyBuildStandardizedCatalog(geoNodes: GeoLocationNode[], selectedCountry: 'اليمن') {
  const countryNodes = geoNodes.filter(
    (n) => (normalizeCountryName(n.country || '') || 'اليمن') === selectedCountry
  );
  const govMap = new Map<string, { key: string; name: string; node?: GeoLocationNode }>();
  for (const g of COUNTRY_GOVERNORATES[selectedCountry] || []) {
    const gk = normalizeArabicGeoKey(g);
    if (gk && !govMap.has(gk)) {
      const storedNode = countryNodes.find(
        (n) =>
          n.level === 'governorate' &&
          normalizeArabicGeoKey(normalizeGovernorateName(n.name, selectedCountry) || n.name) === gk
      );
      govMap.set(gk, { key: `gov_${selectedCountry}_${gk}`, name: g, node: storedNode });
    }
  }

  const distMap = new Map<string, { key: string; name: string; governorate: string; node?: GeoLocationNode }>();
  const officialDistrictTable = COUNTRY_DISTRICTS[selectedCountry] || {};
  for (const govEntry of govMap.values()) {
    const gk = normalizeArabicGeoKey(govEntry.name);
    for (const d of officialDistrictTable[govEntry.name] || []) {
      const dk = normalizeArabicGeoKey(d);
      const compositeKey = `${gk}|${dk}`;
      if (!dk || distMap.has(compositeKey)) continue;
      const storedDist = countryNodes.find((n) => {
        if (n.level !== 'district') return false;
        const ng = normalizeArabicGeoKey(
          normalizeGovernorateName(n.governorateName, selectedCountry) || n.governorateName
        );
        if (ng !== gk) return false;
        const nd = normalizeArabicGeoKey(
          normalizeDistrictName(n.name, selectedCountry, govEntry.name) || n.name
        );
        return nd === dk;
      });
      distMap.set(compositeKey, {
        key: `dist_${selectedCountry}_${compositeKey}`,
        name: d,
        governorate: govEntry.name,
        node: storedDist,
      });
    }
  }

  const vilMap = new Map<string, { key: string; name: string; node?: GeoLocationNode }>();
  const builtInVilByGov = COUNTRY_BUILT_IN_VILLAGES[selectedCountry] || {};
  for (const [govRaw, distObj] of Object.entries(builtInVilByGov)) {
    const canonicalGov = normalizeGovernorateName(govRaw, selectedCountry) || govRaw;
    const gk = normalizeArabicGeoKey(canonicalGov);
    if (!govMap.has(gk)) continue;
    for (const [distRaw, vNames] of Object.entries(distObj)) {
      const canonicalDist = normalizeDistrictName(distRaw, selectedCountry, canonicalGov) || distRaw;
      const dk = normalizeArabicGeoKey(canonicalDist);
      if (!distMap.has(`${gk}|${dk}`)) continue;
      for (const vName of vNames) {
        const vk = normalizeArabicGeoKey(vName);
        if (!vk) continue;
        const compositeKey = `${gk}|${dk}||${vk}`;
        if (!vilMap.has(compositeKey)) {
          const storedBuiltInVillage = countryNodes.find((n) => {
            if (n.level !== 'village') return false;
            const ng = normalizeArabicGeoKey(
              normalizeGovernorateName(n.governorateName, selectedCountry) || n.governorateName
            );
            const nd = normalizeArabicGeoKey(
              normalizeDistrictName(n.districtName || '', selectedCountry, canonicalGov) ||
                (n.districtName || '')
            );
            const ns = normalizeArabicGeoKey(n.subDistrictName || '');
            return ng === gk && nd === dk && !ns && normalizeArabicGeoKey(n.name) === vk;
          });
          vilMap.set(compositeKey, {
            key: `vil_${selectedCountry}_${compositeKey}`,
            name: vName,
            node: storedBuiltInVillage,
          });
        }
      }
    }
  }
  return { govMap, distMap, vilMap, countriesCount: COUNTRIES.length };
}

function runBenchmarksAndTests() {
  const { geoNodes, contacts } = buildRealisticLargeDataset(3000, 12);
  console.log(
    `[GeoPerf] Dataset: ${geoNodes.length} geoNodes (${geoNodes.filter((n) => n.level === 'village').length} villages) + ${contacts.length} contacts`
  );

  // 1. Catalog Benchmark: Legacy O(N^2) vs Indexed + Cached
  const tLegacyCatStart = performance.now();
  const legacyCat = legacyBuildStandardizedCatalog(geoNodes, 'اليمن');
  const legacyCatMs = performance.now() - tLegacyCatStart;

  const tFastCatColdStart = performance.now();
  const fastCatCold = buildStandardizedCountryCatalogCached(geoNodes, 'اليمن');
  const fastCatColdMs = performance.now() - tFastCatColdStart;

  const tFastCatWarmStart = performance.now();
  const fastCatWarm = buildStandardizedCountryCatalogCached(geoNodes, 'اليمن');
  const fastCatWarmMs = performance.now() - tFastCatWarmStart;

  assert.equal(fastCatCold.governorate.length, legacyCat.govMap.size);
  assert.ok(fastCatCold.district.length >= legacyCat.distMap.size);
  assert.strictEqual(fastCatCold, fastCatWarm, 'Re-open must return identical WeakMap cached catalog');

  // 2. Contact Count + Partition Benchmark (Cold vs Warm Re-Open)
  const tPartColdStart = performance.now();
  const partCold = partitionVillagesByContactLinksCached(fastCatCold.village, contacts, 'اليمن');
  const partColdMs = performance.now() - tPartColdStart;

  const tPartWarmStart = performance.now();
  const partWarm = partitionVillagesByContactLinksCached(fastCatWarm.village, contacts, 'اليمن');
  const partWarmMs = performance.now() - tPartWarmStart;

  assert.strictEqual(partCold, partWarm, 'Re-open must return identical WeakMap cached village partition');
  assert.ok(partCold.linked.length > 0 && partCold.unlinked.length > 0);
  assert.equal(partCold.linked.length + partCold.unlinked.length, fastCatCold.village.length);

  const unifiedCold = buildUnifiedCountryGeoCatalogCached(geoNodes, contacts, 'اليمن');
  const unifiedWarm = buildUnifiedCountryGeoCatalogCached(geoNodes, contacts, 'اليمن');
  assert.strictEqual(unifiedCold, unifiedWarm, 'Re-open must return identical WeakMap cached unified geo catalog');
  assert.ok(unifiedCold.village.linked.length > 0 && unifiedCold.village.unlinked.length > 0);

  // Ensure uncached index gives identical counts
  const directIdx = buildGeoContactCountIndex(contacts, 'اليمن');
  const cachedIdx = getCachedGeoContactCountIndex(contacts, 'اليمن');
  assert.equal(directIdx.gov.size, cachedIdx.gov.size);
  assert.equal(directIdx.vilExact.size, cachedIdx.vilExact.size);

  // 3. Explorer Row Resolution + Child Count Benchmark: Legacy O(N^2) vs Indexed O(1)
  const sampleVillages = geoNodes.filter((n) => n.level === 'village').slice(0, 400);

  const tLegacyExpStart = performance.now();
  let legacyChildTotal = 0;
  for (const v of sampleVillages) {
    const found = geoNodes.find(
      (n) =>
        n.level === 'village' &&
        normalizeArabicGeoKey(n.name) === normalizeArabicGeoKey(v.name) &&
        normalizeArabicGeoKey(n.governorateName) === normalizeArabicGeoKey(v.governorateName) &&
        normalizeArabicGeoKey(n.districtName || '') === normalizeArabicGeoKey(v.districtName || '') &&
        normalizeArabicGeoKey(n.subDistrictName || '') === normalizeArabicGeoKey(v.subDistrictName || '')
    );
    if (found) {
      legacyChildTotal += collectAllChildGeoNodes(found, geoNodes).length;
    }
  }
  const legacyExpMs = performance.now() - tLegacyExpStart;

  const tFastExpStart = performance.now();
  const hIndex = getCachedGeoHierarchyIndex(geoNodes);
  let fastChildTotal = 0;
  for (const v of sampleVillages) {
    const found = findStoredNodeFromIndex(hIndex, 'village', v.name, {
      country: 'اليمن',
      governorate: v.governorateName,
      district: v.districtName,
      subDistrict: v.subDistrictName,
    });
    assert.ok(found, `Must find village ${v.name}`);
    assert.equal(found.id, v.id);
    fastChildTotal += getChildGeoCountFromIndex(found, hIndex);
  }
  const fastExpMs = performance.now() - tFastExpStart;
  assert.equal(fastChildTotal, legacyChildTotal);

  // 4. Child Node Equivalence across all levels (Governorate, District, Sub-district, Village)
  const sampleGov = geoNodes.find((n) => n.level === 'governorate')!;
  const sampleDist = geoNodes.find((n) => n.level === 'district' && n.parentId === sampleGov.id)!;
  const sampleSub = geoNodes.find((n) => n.level === 'sub_district' && n.parentId === sampleDist.id)!;

  for (const node of [sampleGov, sampleDist, sampleSub]) {
    const legacyChildren = collectAllChildGeoNodes(node, geoNodes);
    const indexedChildren = collectChildGeoNodesFromIndex(node, hIndex);
    assert.equal(
      indexedChildren.length,
      legacyChildren.length,
      `Child count must match exactly for ${node.level}:${node.name}`
    );
    assert.equal(
      getChildGeoCountFromIndex(node, hIndex),
      legacyChildren.length,
      `getChildGeoCountFromIndex must match collectAllChildGeoNodes for ${node.level}:${node.name}`
    );
  }

  console.log('=== Geo Performance Benchmark Results ===');
  console.log(`Catalog Legacy (O(N^2)):        ${legacyCatMs.toFixed(2)} ms`);
  console.log(`Catalog Indexed (Cold):         ${fastCatColdMs.toFixed(2)} ms`);
  console.log(`Catalog Cached (Warm Re-open):  ${fastCatWarmMs.toFixed(3)} ms`);
  console.log(`Partition Indexed (Cold):       ${partColdMs.toFixed(2)} ms`);
  console.log(`Partition Cached (Warm Re-open):${partWarmMs.toFixed(3)} ms`);
  console.log(`Explorer 400 rows Legacy:       ${legacyExpMs.toFixed(2)} ms`);
  console.log(`Explorer 400 rows Indexed:      ${fastExpMs.toFixed(2)} ms`);
  console.log('ALL GEO PERFORMANCE BENCHMARKS & REGRESSION TESTS PASSED!');
}

runBenchmarksAndTests();
