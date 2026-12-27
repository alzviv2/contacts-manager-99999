import {
  COUNTRIES,
  COUNTRY_BUILT_IN_VILLAGES,
  COUNTRY_DISTRICTS,
  COUNTRY_GOVERNORATES,
  DEFAULT_COUNTRY,
  cleanAddressSegment,
  findUniqueGovernorateByDistrict,
  inferCountryFromGovernorate,
  isKnownCountryToken,
  isNoiseAddressToken,
  normalizeArabicGeoKey,
  normalizeArabicText,
  normalizeCountryName,
  normalizeDistrictName,
  normalizeGovernorateName,
} from '../data/yemenData';
import type { Contact, GeoLocationLevel, GeoLocationNode } from '../types/contact';

function fnv1aDualHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (c + i) & 0xffff;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function buildGeoNodeId(
  level: GeoLocationLevel,
  country: string,
  parentId: string,
  normalizedName: string
): string {
  const prefix =
    level === 'governorate'
      ? 'gov'
      : level === 'district'
      ? 'dist'
      : level === 'sub_district'
      ? 'sub'
      : level === 'village'
      ? 'vil'
      : level === 'street'
      ? 'str'
      : 'blk';
  const key = `${level}|${normalizeArabicText(country)}|${parentId}|${normalizeArabicText(normalizedName)}`;
  return `${prefix}_${fnv1aDualHex(key)}`;
}

export type GeoFilterSortOption =
  | 'all'
  | 'linked'
  | 'unlinked'
  | 'empty_or_nameless'
  | 'most_linked'
  | 'least_linked';

export interface GeoContactCountIndex {
  country: string;
  gov: Map<string, Set<string>>;
  dist: Map<string, Set<string>>;
  sub: Map<string, Set<string>>;
  vilExact: Map<string, Set<string>>;
  vilByDist: Map<string, Set<string>>;
  vilBySub: Map<string, Set<string>>;
  vilByGov: Map<string, Set<string>>;
  strExact: Map<string, Set<string>>;
  strByDistSub: Map<string, Set<string>>;
  strByDistVil: Map<string, Set<string>>;
  strByDist: Map<string, Set<string>>;
  strByGov: Map<string, Set<string>>;
}

export interface GeoSelectableItem {
  selectionKey: string;
  level: GeoLocationLevel;
  name: string;
  displayName: string;
  country: string;
  governorate: string;
  district: string;
  subDistrict: string;
  village: string;
  street: string;
  linkedContactCount: number;
  childGeoCount: number;
  node?: GeoLocationNode;
  isNamelessOrEmpty: boolean;
}

export interface GeoDeletionBlockedEntry {
  item: GeoSelectableItem;
  reasons: string[];
  linkedContactCount: number;
  childGeoCount: number;
}

export interface GeoDeletionSafetyReport {
  totalSelected: number;
  allowedItems: GeoSelectableItem[];
  blockedEntries: GeoDeletionBlockedEntry[];
}

function addIdToSetMap(map: Map<string, Set<string>>, key: string, contactId: string): void {
  if (!key || !contactId) return;
  let set = map.get(key);
  if (!set) {
    set = new Set<string>();
    map.set(key, set);
  }
  set.add(contactId);
}

export function resolveEffectiveCountry(rawCountry?: string, rawGovernorate?: string): string {
  return (
    normalizeCountryName(rawCountry || '') ||
    inferCountryFromGovernorate(rawGovernorate || '') ||
    DEFAULT_COUNTRY
  );
}

export function buildGeoContactCountIndex(
  contacts: Contact[],
  targetCountry: string
): GeoContactCountIndex {
  const effectiveTarget = normalizeCountryName(targetCountry) || targetCountry || DEFAULT_COUNTRY;
  const index: GeoContactCountIndex = {
    country: effectiveTarget,
    gov: new Map(),
    dist: new Map(),
    sub: new Map(),
    vilExact: new Map(),
    vilByDist: new Map(),
    vilBySub: new Map(),
    vilByGov: new Map(),
    strExact: new Map(),
    strByDistSub: new Map(),
    strByDistVil: new Map(),
    strByDist: new Map(),
    strByGov: new Map(),
  };

  for (const c of contacts) {
    if (!c.id) continue;
    const cCountry = resolveEffectiveCountry(c.country, c.governorate);
    if (cCountry !== effectiveTarget) continue;

    const govCanonical =
      normalizeGovernorateName(c.governorate, effectiveTarget) || c.governorate.trim();
    const gk = normalizeArabicGeoKey(govCanonical);
    if (!gk) continue;

    const distCanonical = c.district.trim()
      ? normalizeDistrictName(c.district, effectiveTarget, govCanonical) || c.district.trim()
      : '';
    const dk = normalizeArabicGeoKey(distCanonical);
    const sk = normalizeArabicGeoKey(c.subDistrict || '');
    const vk = normalizeArabicGeoKey(c.village || '');
    const stk = normalizeArabicGeoKey(
      govCanonical === 'أمانة العاصمة' ? c.street || '' : ''
    );

    // Roll up using unique contact IDs to prevent double counting across descendants
    addIdToSetMap(index.gov, gk, c.id);
    if (dk) {
      addIdToSetMap(index.dist, `${gk}|${dk}`, c.id);
    }
    if (dk && sk) {
      addIdToSetMap(index.sub, `${gk}|${dk}|${sk}`, c.id);
    }
    if (vk) {
      addIdToSetMap(index.vilByGov, `${gk}|${vk}`, c.id);
      if (dk) addIdToSetMap(index.vilByDist, `${gk}|${dk}|${vk}`, c.id);
      if (sk) addIdToSetMap(index.vilBySub, `${gk}|${sk}|${vk}`, c.id);
      if (dk && sk) addIdToSetMap(index.vilExact, `${gk}|${dk}|${sk}|${vk}`, c.id);
    }
    if (stk) {
      addIdToSetMap(index.strByGov, `${gk}|${stk}`, c.id);
      if (dk) addIdToSetMap(index.strByDist, `${gk}|${dk}|${stk}`, c.id);
      if (dk && sk) addIdToSetMap(index.strByDistSub, `${gk}|${dk}|${sk}|${stk}`, c.id);
      if (dk && vk) addIdToSetMap(index.strByDistVil, `${gk}|${dk}|${vk}|${stk}`, c.id);
      if (dk && sk && vk) addIdToSetMap(index.strExact, `${gk}|${dk}|${sk}|${vk}|${stk}`, c.id);
    }
  }

  return index;
}

const contactCountIndexCache = new WeakMap<Contact[], Map<string, GeoContactCountIndex>>();

export function getCachedGeoContactCountIndex(
  contacts: Contact[],
  targetCountry: string
): GeoContactCountIndex {
  const effectiveTarget = normalizeCountryName(targetCountry) || targetCountry || DEFAULT_COUNTRY;
  let countryMap = contactCountIndexCache.get(contacts);
  if (!countryMap) {
    countryMap = new Map<string, GeoContactCountIndex>();
    contactCountIndexCache.set(contacts, countryMap);
  }
  let cached = countryMap.get(effectiveTarget);
  if (!cached) {
    cached = buildGeoContactCountIndex(contacts, effectiveTarget);
    countryMap.set(effectiveTarget, cached);
  }
  return cached;
}

export interface IndexedGeoNodeEntry {
  node: GeoLocationNode;
  country: string;
  govKey: string;
  distKey: string;
  subKey: string;
  vilKey: string;
  streetKey: string;
  nameKey: string;
}

export interface GeoHierarchyFastIndex {
  nodeById: Map<string, GeoLocationNode>;
  nodesByCountry: Map<string, IndexedGeoNodeEntry[]>;
  childrenByParentId: Map<string, GeoLocationNode[]>;
  govNodesByKey: Map<string, GeoLocationNode>;
  distNodesByKey: Map<string, GeoLocationNode>;
  subNodesByKey: Map<string, GeoLocationNode>;
  vilBuiltInNodesByKey: Map<string, GeoLocationNode>;
  explorerExactMap: Map<string, GeoLocationNode>;
  explorerFallbackMap: Map<string, GeoLocationNode>;
  byGovNonGov: Map<string, GeoLocationNode[]>;
  byGovDistDesc: Map<string, GeoLocationNode[]>;
  byGovSubDesc: Map<string, GeoLocationNode[]>;
  byGovVilDesc: Map<string, GeoLocationNode[]>;
  byGovStrBlock: Map<string, GeoLocationNode[]>;
}

function pushNodeToBucket(map: Map<string, GeoLocationNode[]>, key: string, node: GeoLocationNode) {
  let list = map.get(key);
  if (!list) {
    list = [];
    map.set(key, list);
  }
  list.push(node);
}

const geoHierarchyIndexCache = new WeakMap<GeoLocationNode[], GeoHierarchyFastIndex>();

export function getCachedGeoHierarchyIndex(geoNodes: GeoLocationNode[]): GeoHierarchyFastIndex {
  const cached = geoHierarchyIndexCache.get(geoNodes);
  if (cached) return cached;

  const nodeById = new Map<string, GeoLocationNode>();
  const nodesByCountry = new Map<string, IndexedGeoNodeEntry[]>();
  const childrenByParentId = new Map<string, GeoLocationNode[]>();
  const govNodesByKey = new Map<string, GeoLocationNode>();
  const distNodesByKey = new Map<string, GeoLocationNode>();
  const subNodesByKey = new Map<string, GeoLocationNode>();
  const vilBuiltInNodesByKey = new Map<string, GeoLocationNode>();
  const explorerExactMap = new Map<string, GeoLocationNode>();
  const explorerFallbackMap = new Map<string, GeoLocationNode>();
  const byGovNonGov = new Map<string, GeoLocationNode[]>();
  const byGovDistDesc = new Map<string, GeoLocationNode[]>();
  const byGovSubDesc = new Map<string, GeoLocationNode[]>();
  const byGovVilDesc = new Map<string, GeoLocationNode[]>();
  const byGovStrBlock = new Map<string, GeoLocationNode[]>();

  for (const n of geoNodes) {
    nodeById.set(n.id, n);
    if (n.parentId) {
      pushNodeToBucket(childrenByParentId, n.parentId, n);
    }

    const country = resolveEffectiveCountry(n.country, n.governorateName || n.name);
    const rawGov = n.level === 'governorate' ? n.name : n.governorateName || '';
    const canonicalGov = normalizeGovernorateName(rawGov, country) || rawGov;
    const govKey = normalizeArabicGeoKey(canonicalGov);

    const rawDist = n.level === 'district' ? n.name : n.districtName || '';
    const canonicalDist = rawDist
      ? normalizeDistrictName(rawDist, country, canonicalGov) || rawDist
      : '';
    const distKey = normalizeArabicGeoKey(canonicalDist);
    const subKey = normalizeArabicGeoKey(
      n.level === 'sub_district' ? n.name : n.subDistrictName || ''
    );
    const vilKey = normalizeArabicGeoKey(
      n.level === 'village' ? n.name : n.villageName || ''
    );
    const streetKey = normalizeArabicGeoKey(
      n.level === 'street' ? n.name : n.streetName || ''
    );
    const nameKey = normalizeArabicGeoKey(n.name);

    const entry: IndexedGeoNodeEntry = {
      node: n,
      country,
      govKey,
      distKey,
      subKey,
      vilKey,
      streetKey,
      nameKey,
    };
    let cList = nodesByCountry.get(country);
    if (!cList) {
      cList = [];
      nodesByCountry.set(country, cList);
    }
    cList.push(entry);

    if (n.level === 'governorate' && govKey) {
      const k = `${country}|${govKey}`;
      if (!govNodesByKey.has(k)) govNodesByKey.set(k, n);
    } else if (n.level === 'district' && govKey && distKey) {
      const k = `${country}|${govKey}|${distKey}`;
      if (!distNodesByKey.has(k)) distNodesByKey.set(k, n);
    } else if (n.level === 'sub_district' && govKey && distKey && subKey) {
      const k = `${country}|${govKey}|${distKey}|${subKey}`;
      if (!subNodesByKey.has(k)) subNodesByKey.set(k, n);
    } else if (n.level === 'village' && govKey && distKey && !subKey && vilKey) {
      const k = `${country}|${govKey}|${distKey}|${vilKey}`;
      if (!vilBuiltInNodesByKey.has(k)) vilBuiltInNodesByKey.set(k, n);
    }

    // Explorer exact lookup key
    const rawGovExact = normalizeArabicGeoKey(n.governorateName || '');
    const rawDistExact = normalizeArabicGeoKey(n.districtName || '');
    const rawSubExact = normalizeArabicGeoKey(n.subDistrictName || '');
    const rawVilExact = normalizeArabicGeoKey(n.villageName || '');
    if (nameKey) {
      const expKey =
        n.level === 'governorate'
          ? `governorate|${nameKey}`
          : n.level === 'district'
          ? `district|${rawGovExact}|${nameKey}`
          : n.level === 'sub_district'
          ? `sub_district|${rawGovExact}|${rawDistExact}|${nameKey}`
          : n.level === 'village'
          ? `village|${rawGovExact}|${rawDistExact}|${rawSubExact}|${nameKey}`
          : `street|${rawGovExact}|${rawDistExact}|${rawSubExact}|${rawVilExact}|${nameKey}`;
      if (!explorerExactMap.has(expKey)) explorerExactMap.set(expKey, n);

      const canonExpKey =
        n.level === 'governorate'
          ? `governorate|${govKey}`
          : n.level === 'district'
          ? `district|${govKey}|${distKey}`
          : n.level === 'sub_district'
          ? `sub_district|${govKey}|${distKey}|${subKey}`
          : n.level === 'village'
          ? `village|${govKey}|${distKey}|${subKey}|${vilKey}`
          : `street|${govKey}|${distKey}|${subKey}|${vilKey}|${streetKey}`;
      if (!explorerFallbackMap.has(canonExpKey)) explorerFallbackMap.set(canonExpKey, n);
    }

    if (govKey) {
      if (n.level !== 'governorate') {
        pushNodeToBucket(byGovNonGov, `${country}|${govKey}`, n);
      }
      if (['sub_district', 'village', 'street', 'block'].includes(n.level) && distKey) {
        pushNodeToBucket(byGovDistDesc, `${country}|${govKey}|${distKey}`, n);
      }
      if (['village', 'street', 'block'].includes(n.level) && subKey) {
        pushNodeToBucket(byGovSubDesc, `${country}|${govKey}|${subKey}`, n);
      }
      if (['street', 'block'].includes(n.level) && vilKey) {
        pushNodeToBucket(byGovVilDesc, `${country}|${govKey}|${vilKey}`, n);
      }
      if (n.level === 'block' && streetKey) {
        pushNodeToBucket(byGovStrBlock, `${country}|${govKey}|${streetKey}`, n);
      }
    }
  }

  const index: GeoHierarchyFastIndex = {
    nodeById,
    nodesByCountry,
    childrenByParentId,
    govNodesByKey,
    distNodesByKey,
    subNodesByKey,
    vilBuiltInNodesByKey,
    explorerExactMap,
    explorerFallbackMap,
    byGovNonGov,
    byGovDistDesc,
    byGovSubDesc,
    byGovVilDesc,
    byGovStrBlock,
  };
  geoHierarchyIndexCache.set(geoNodes, index);
  return index;
}

export function findStoredNodeFromIndex(
  index: GeoHierarchyFastIndex,
  level: GeoLocationLevel,
  name: string,
  ctx: {
    country: string;
    governorate: string;
    district?: string;
    subDistrict?: string;
    village?: string;
  }
): GeoLocationNode | undefined {
  const normName = normalizeArabicGeoKey(name);
  if (!normName) return undefined;
  const normGov = normalizeArabicGeoKey(ctx.governorate);
  const normDist = normalizeArabicGeoKey(ctx.district || '');
  const normSub = normalizeArabicGeoKey(ctx.subDistrict || '');
  const normVil = normalizeArabicGeoKey(ctx.village || '');

  const exactKey =
    level === 'governorate'
      ? `governorate|${normName}`
      : level === 'district'
      ? `district|${normGov}|${normName}`
      : level === 'sub_district'
      ? `sub_district|${normGov}|${normDist}|${normName}`
      : level === 'village'
      ? `village|${normGov}|${normDist}|${normSub}|${normName}`
      : `street|${normGov}|${normDist}|${normSub}|${normVil}|${normName}`;
  const exact = index.explorerExactMap.get(exactKey);
  if (exact) return exact;

  // Canonical fallback (handles minor district/gov spelling variations)
  const canonGov = normalizeArabicGeoKey(
    normalizeGovernorateName(ctx.governorate, ctx.country) || ctx.governorate
  );
  const canonDist = ctx.district
    ? normalizeArabicGeoKey(
        normalizeDistrictName(ctx.district, ctx.country, ctx.governorate) || ctx.district
      )
    : '';
  const canonKey =
    level === 'governorate'
      ? `governorate|${canonGov || normName}`
      : level === 'district'
      ? `district|${canonGov}|${canonDist || normName}`
      : level === 'sub_district'
      ? `sub_district|${canonGov}|${canonDist}|${normName}`
      : level === 'village'
      ? `village|${canonGov}|${canonDist}|${normSub}|${normName}`
      : `street|${canonGov}|${canonDist}|${normSub}|${normVil}|${normName}`;
  const canonHit = index.explorerFallbackMap.get(canonKey);
  if (canonHit) return canonHit;

  // Sparse fallback for nodes with omitted optional parent fields
  if (level === 'village' && normSub) {
    return (
      index.explorerExactMap.get(`village|${normGov}|${normDist}||${normName}`) ||
      index.explorerExactMap.get(`village|${normGov}|||${normName}`)
    );
  }
  if (level === 'street') {
    return (
      index.explorerExactMap.get(`street|${normGov}|${normDist}||${normVil}|${normName}`) ||
      index.explorerExactMap.get(`street|${normGov}||||${normName}`)
    );
  }
  return undefined;
}

export function collectChildGeoNodesFromIndex(
  targetNode: GeoLocationNode,
  index: GeoHierarchyFastIndex
): GeoLocationNode[] {
  const resultMap = new Map<string, GeoLocationNode>();
  const directChildren = index.childrenByParentId.get(targetNode.id);
  if (directChildren && directChildren.length > 0) {
    const queue: GeoLocationNode[] = [...directChildren];
    while (queue.length > 0) {
      const ch = queue.shift()!;
      if (ch.id === targetNode.id || resultMap.has(ch.id)) continue;
      resultMap.set(ch.id, ch);
      const subChildren = index.childrenByParentId.get(ch.id);
      if (subChildren) {
        for (const sc of subChildren) {
          if (!resultMap.has(sc.id)) queue.push(sc);
        }
      }
    }
  }

  const targetCountry = resolveEffectiveCountry(
    targetNode.country,
    targetNode.governorateName || targetNode.name
  );
  const targetGovKey = normalizeArabicGeoKey(
    normalizeGovernorateName(targetNode.governorateName || targetNode.name, targetCountry) ||
      targetNode.governorateName ||
      targetNode.name
  );
  if (!targetGovKey) return Array.from(resultMap.values());

  if (targetNode.level === 'governorate') {
    for (const c of index.byGovNonGov.get(`${targetCountry}|${targetGovKey}`) || []) {
      if (c.id !== targetNode.id) resultMap.set(c.id, c);
    }
    return Array.from(resultMap.values());
  }

  const targetDistKey = normalizeArabicGeoKey(
    normalizeDistrictName(
      targetNode.level === 'district' ? targetNode.name : targetNode.districtName || '',
      targetCountry,
      targetNode.governorateName
    ) ||
      (targetNode.level === 'district' ? targetNode.name : targetNode.districtName || '')
  );

  if (targetNode.level === 'district') {
    if (targetDistKey) {
      for (const c of index.byGovDistDesc.get(`${targetCountry}|${targetGovKey}|${targetDistKey}`) || []) {
        if (c.id !== targetNode.id) resultMap.set(c.id, c);
      }
    }
    return Array.from(resultMap.values());
  }

  const targetSubKey = normalizeArabicGeoKey(
    targetNode.level === 'sub_district' ? targetNode.name : targetNode.subDistrictName || ''
  );

  if (targetNode.level === 'sub_district') {
    if (targetSubKey) {
      for (const c of index.byGovSubDesc.get(`${targetCountry}|${targetGovKey}|${targetSubKey}`) || []) {
        if (c.id === targetNode.id || resultMap.has(c.id)) continue;
        const candDistKey = normalizeArabicGeoKey(
          normalizeDistrictName(c.districtName || '', targetCountry, c.governorateName) ||
            (c.districtName || '')
        );
        if (!targetDistKey || !candDistKey || candDistKey === targetDistKey) {
          resultMap.set(c.id, c);
        }
      }
    }
    return Array.from(resultMap.values());
  }

  const targetVilKey = normalizeArabicGeoKey(
    targetNode.level === 'village' ? targetNode.name : targetNode.villageName || ''
  );

  if (targetNode.level === 'village') {
    if (targetVilKey) {
      for (const c of index.byGovVilDesc.get(`${targetCountry}|${targetGovKey}|${targetVilKey}`) || []) {
        if (c.id === targetNode.id || resultMap.has(c.id)) continue;
        const candDistKey = normalizeArabicGeoKey(
          normalizeDistrictName(c.districtName || '', targetCountry, c.governorateName) ||
            (c.districtName || '')
        );
        const candSubKey = normalizeArabicGeoKey(c.subDistrictName || '');
        if (
          (!targetDistKey || !candDistKey || candDistKey === targetDistKey) &&
          (!targetSubKey || !candSubKey || candSubKey === targetSubKey)
        ) {
          resultMap.set(c.id, c);
        }
      }
    }
    return Array.from(resultMap.values());
  }

  if (targetNode.level === 'street') {
    const targetStreetKey = normalizeArabicGeoKey(targetNode.name);
    if (targetStreetKey) {
      for (const c of index.byGovStrBlock.get(`${targetCountry}|${targetGovKey}|${targetStreetKey}`) || []) {
        if (c.id !== targetNode.id) resultMap.set(c.id, c);
      }
    }
  }

  return Array.from(resultMap.values());
}

export function getChildGeoCountFromIndex(
  targetNode: GeoLocationNode | undefined,
  index: GeoHierarchyFastIndex
): number {
  if (!targetNode) return 0;
  // Ultra-fast O(1) short-circuit for the common case where no direct children and no bucket exist
  const direct = index.childrenByParentId.get(targetNode.id);
  if (!direct || direct.length === 0) {
    const targetCountry = resolveEffectiveCountry(
      targetNode.country,
      targetNode.governorateName || targetNode.name
    );
    const targetGovKey = normalizeArabicGeoKey(
      normalizeGovernorateName(targetNode.governorateName || targetNode.name, targetCountry) ||
        targetNode.governorateName ||
        targetNode.name
    );
    if (targetNode.level === 'village') {
      const vilKey = normalizeArabicGeoKey(targetNode.name);
      if (!vilKey || !index.byGovVilDesc.has(`${targetCountry}|${targetGovKey}|${vilKey}`)) {
        return 0;
      }
    } else if (targetNode.level === 'street') {
      const strKey = normalizeArabicGeoKey(targetNode.name);
      if (!strKey || !index.byGovStrBlock.has(`${targetCountry}|${targetGovKey}|${strKey}`)) {
        return 0;
      }
    }
  }
  return collectChildGeoNodesFromIndex(targetNode, index).length;
}

export function getLinkedContactCountFromIndex(
  index: GeoContactCountIndex,
  params: {
    level: GeoLocationLevel;
    governorate: string;
    district?: string;
    subDistrict?: string;
    village?: string;
    street?: string;
  }
): number {
  const govCanonical =
    normalizeGovernorateName(params.governorate, index.country) || params.governorate.trim();
  const gk = normalizeArabicGeoKey(govCanonical);
  if (!gk) return 0;

  const distCanonical = (params.district || '').trim()
    ? normalizeDistrictName(params.district || '', index.country, govCanonical) ||
      (params.district || '').trim()
    : '';
  const dk = normalizeArabicGeoKey(distCanonical);
  const sk = normalizeArabicGeoKey(params.subDistrict || '');
  const vk = normalizeArabicGeoKey(params.village || '');
  const stk = normalizeArabicGeoKey(params.street || '');

  if (params.level === 'governorate') {
    return index.gov.get(gk)?.size || 0;
  }
  if (params.level === 'district') {
    return dk ? index.dist.get(`${gk}|${dk}`)?.size || 0 : 0;
  }
  if (params.level === 'sub_district') {
    return dk && sk ? index.sub.get(`${gk}|${dk}|${sk}`)?.size || 0 : 0;
  }
  if (params.level === 'village') {
    if (!vk) return 0;
    if (dk && sk) return index.vilExact.get(`${gk}|${dk}|${sk}|${vk}`)?.size || 0;
    if (dk) return index.vilByDist.get(`${gk}|${dk}|${vk}`)?.size || 0;
    if (sk) return index.vilBySub.get(`${gk}|${sk}|${vk}`)?.size || 0;
    return index.vilByGov.get(`${gk}|${vk}`)?.size || 0;
  }
  if (params.level === 'street') {
    if (!stk) return 0;
    if (dk && sk && vk) return index.strExact.get(`${gk}|${dk}|${sk}|${vk}|${stk}`)?.size || 0;
    if (dk && sk) return index.strByDistSub.get(`${gk}|${dk}|${sk}|${stk}`)?.size || 0;
    if (dk && vk) return index.strByDistVil.get(`${gk}|${dk}|${vk}|${stk}`)?.size || 0;
    if (dk) return index.strByDist.get(`${gk}|${dk}|${stk}`)?.size || 0;
    return index.strByGov.get(`${gk}|${stk}`)?.size || 0;
  }
  return 0;
}

export function contactMatchesGeoNodeNormalized(
  contact: Contact,
  node: GeoLocationNode
): boolean {
  const nodeCountry = resolveEffectiveCountry(node.country, node.governorateName || node.name);
  const contactCountry = resolveEffectiveCountry(contact.country, contact.governorate);
  if (nodeCountry !== contactCountry) return false;

  const normGov = (val?: string) => {
    const clean = (val || '').trim();
    if (!clean) return '';
    return normalizeArabicGeoKey(normalizeGovernorateName(clean, nodeCountry) || clean);
  };
  const normDist = (val?: string, govContext?: string) => {
    const clean = (val || '').trim();
    if (!clean) return '';
    return normalizeArabicGeoKey(
      normalizeDistrictName(clean, nodeCountry, govContext || '') || clean
    );
  };

  const nodeGovRaw = node.level === 'governorate' ? node.name : node.governorateName;
  const nodeGovKey = normGov(nodeGovRaw);
  const contactGovKey = normGov(contact.governorate);
  if (!nodeGovKey || contactGovKey !== nodeGovKey) return false;

  if (node.level === 'governorate') return true;

  const nodeDistRaw = node.level === 'district' ? node.name : node.districtName;
  if (node.level === 'district') {
    const ndk = normDist(nodeDistRaw, nodeGovRaw);
    const cdk = normDist(contact.district, nodeGovRaw);
    return Boolean(ndk) && cdk === ndk;
  }
  if (node.districtName) {
    const ndk = normDist(node.districtName, nodeGovRaw);
    const cdk = normDist(contact.district, nodeGovRaw);
    if (ndk && cdk !== ndk) return false;
  }

  if (node.level === 'sub_district') {
    const nsk = normalizeArabicGeoKey(node.name);
    const csk = normalizeArabicGeoKey(contact.subDistrict || '');
    return Boolean(nsk) && csk === nsk;
  }
  if (node.subDistrictName) {
    const nsk = normalizeArabicGeoKey(node.subDistrictName);
    const csk = normalizeArabicGeoKey(contact.subDistrict || '');
    if (nsk && csk !== nsk) return false;
  }

  if (node.level === 'village') {
    const nvk = normalizeArabicGeoKey(node.name);
    const cvk = normalizeArabicGeoKey(contact.village || '');
    return Boolean(nvk) && cvk === nvk;
  }
  if (node.villageName) {
    const nvk = normalizeArabicGeoKey(node.villageName);
    const cvk = normalizeArabicGeoKey(contact.village || '');
    if (nvk && cvk !== nvk) return false;
  }

  if (node.level === 'street') {
    const nstk = normalizeArabicGeoKey(node.name);
    const cstk = normalizeArabicGeoKey(contact.street || '');
    return Boolean(nstk) && cstk === nstk;
  }
  if (node.streetName) {
    const nstk = normalizeArabicGeoKey(node.streetName);
    const cstk = normalizeArabicGeoKey(contact.street || '');
    if (nstk && cstk !== nstk) return false;
  }

  if (node.level === 'block') {
    const nbk = normalizeArabicGeoKey(node.name);
    const cbk = normalizeArabicGeoKey(contact.block || '');
    return Boolean(nbk) && cbk === nbk;
  }

  return false;
}

export function collectAllChildGeoNodes(
  targetNode: GeoLocationNode,
  allGeoNodes: GeoLocationNode[]
): GeoLocationNode[] {
  const byParent = new Map<string, GeoLocationNode[]>();
  for (const n of allGeoNodes) {
    if (!n.parentId) continue;
    const arr = byParent.get(n.parentId) || [];
    arr.push(n);
    byParent.set(n.parentId, arr);
  }

  const resultMap = new Map<string, GeoLocationNode>();
  const queue: string[] = [targetNode.id];
  const visited = new Set<string>([targetNode.id]);

  while (queue.length > 0) {
    const pid = queue.shift()!;
    const children = byParent.get(pid) || [];
    for (const ch of children) {
      if (visited.has(ch.id)) continue;
      visited.add(ch.id);
      resultMap.set(ch.id, ch);
      queue.push(ch.id);
    }
  }

  // Also detect hierarchical descendants that may lack a matching parentId
  const targetCountry = resolveEffectiveCountry(
    targetNode.country,
    targetNode.governorateName || targetNode.name
  );
  const targetGovKey = normalizeArabicGeoKey(
    normalizeGovernorateName(targetNode.governorateName || targetNode.name, targetCountry) ||
      targetNode.governorateName ||
      targetNode.name
  );
  const targetDistKey = normalizeArabicGeoKey(
    normalizeDistrictName(
      targetNode.level === 'district' ? targetNode.name : targetNode.districtName || '',
      targetCountry,
      targetNode.governorateName
    ) ||
      (targetNode.level === 'district' ? targetNode.name : targetNode.districtName || '')
  );
  const targetSubKey = normalizeArabicGeoKey(
    targetNode.level === 'sub_district' ? targetNode.name : targetNode.subDistrictName || ''
  );
  const targetVilKey = normalizeArabicGeoKey(
    targetNode.level === 'village' ? targetNode.name : targetNode.villageName || ''
  );
  const targetStreetKey = normalizeArabicGeoKey(
    targetNode.level === 'street' ? targetNode.name : targetNode.streetName || ''
  );

  for (const candidate of allGeoNodes) {
    if (candidate.id === targetNode.id || resultMap.has(candidate.id)) continue;
    const candCountry = resolveEffectiveCountry(
      candidate.country,
      candidate.governorateName || candidate.name
    );
    if (candCountry !== targetCountry) continue;

    const candGovKey = normalizeArabicGeoKey(
      normalizeGovernorateName(candidate.governorateName || candidate.name, candCountry) ||
        candidate.governorateName ||
        candidate.name
    );
    if (!targetGovKey || candGovKey !== targetGovKey) continue;

    const candDistKey = normalizeArabicGeoKey(
      normalizeDistrictName(
        candidate.level === 'district' ? candidate.name : candidate.districtName || '',
        candCountry,
        candidate.governorateName
      ) ||
        (candidate.level === 'district' ? candidate.name : candidate.districtName || '')
    );
    const candSubKey = normalizeArabicGeoKey(
      candidate.level === 'sub_district' ? candidate.name : candidate.subDistrictName || ''
    );
    const candVilKey = normalizeArabicGeoKey(
      candidate.level === 'village' ? candidate.name : candidate.villageName || ''
    );
    const candStreetKey = normalizeArabicGeoKey(
      candidate.level === 'street' ? candidate.name : candidate.streetName || ''
    );

    if (targetNode.level === 'governorate' && candidate.level !== 'governorate') {
      resultMap.set(candidate.id, candidate);
    } else if (
      targetNode.level === 'district' &&
      ['sub_district', 'village', 'street', 'block'].includes(candidate.level) &&
      targetDistKey &&
      candDistKey === targetDistKey
    ) {
      resultMap.set(candidate.id, candidate);
    } else if (
      targetNode.level === 'sub_district' &&
      ['village', 'street', 'block'].includes(candidate.level) &&
      targetSubKey &&
      candSubKey === targetSubKey &&
      (!targetDistKey || !candDistKey || candDistKey === targetDistKey)
    ) {
      resultMap.set(candidate.id, candidate);
    } else if (
      targetNode.level === 'village' &&
      ['street', 'block'].includes(candidate.level) &&
      targetVilKey &&
      candVilKey === targetVilKey &&
      (!targetDistKey || !candDistKey || candDistKey === targetDistKey) &&
      (!targetSubKey || !candSubKey || candSubKey === targetSubKey)
    ) {
      resultMap.set(candidate.id, candidate);
    } else if (
      targetNode.level === 'street' &&
      candidate.level === 'block' &&
      targetStreetKey &&
      candStreetKey === targetStreetKey
    ) {
      resultMap.set(candidate.id, candidate);
    }
  }

  return Array.from(resultMap.values());
}

export function isGeoNodeNamelessOrEmpty(
  name: string,
  node?: GeoLocationNode
): boolean {
  const cleanName = name.trim();
  if (!cleanName || isNoiseAddressToken(cleanName)) return true;
  if (!node) return false;
  if (!node.name.trim() || isNoiseAddressToken(node.name)) return true;
  if (!node.normalizedName.trim()) return true;
  if (node.level !== 'governorate' && !node.governorateName.trim()) return true;
  if (
    ['sub_district', 'village'].includes(node.level) &&
    !(node.districtName || '').trim()
  ) {
    return true;
  }
  return false;
}

export function filterAndSortGeoItems(
  items: GeoSelectableItem[],
  filterSort: GeoFilterSortOption
): GeoSelectableItem[] {
  let result: GeoSelectableItem[];
  switch (filterSort) {
    case 'linked':
      result = items.filter((item) => item.linkedContactCount > 0);
      return [...result].sort((a, b) => a.displayName.localeCompare(b.displayName, 'ar'));
    case 'unlinked':
      result = items.filter((item) => item.linkedContactCount === 0);
      return [...result].sort((a, b) => a.displayName.localeCompare(b.displayName, 'ar'));
    case 'empty_or_nameless':
      result = items.filter((item) => item.isNamelessOrEmpty);
      return [...result].sort((a, b) => a.displayName.localeCompare(b.displayName, 'ar'));
    case 'most_linked':
      return [...items].sort((a, b) => {
        if (b.linkedContactCount !== a.linkedContactCount) {
          return b.linkedContactCount - a.linkedContactCount;
        }
        return a.displayName.localeCompare(b.displayName, 'ar');
      });
    case 'least_linked':
      return [...items].sort((a, b) => {
        if (a.linkedContactCount !== b.linkedContactCount) {
          return a.linkedContactCount - b.linkedContactCount;
        }
        return a.displayName.localeCompare(b.displayName, 'ar');
      });
    case 'all':
    default:
      return [...items].sort((a, b) => a.displayName.localeCompare(b.displayName, 'ar'));
  }
}

export function evaluateGeoDeletionSafety(
  selectedItems: GeoSelectableItem[],
  allGeoNodes: GeoLocationNode[],
  contacts: Contact[]
): GeoDeletionSafetyReport {
  const hierarchyIndex = getCachedGeoHierarchyIndex(allGeoNodes);
  const nodeById = hierarchyIndex.nodeById;
  const contactsByCountryCache = new Map<string, GeoContactCountIndex>();
  const allowedItems: GeoSelectableItem[] = [];
  const blockedEntries: GeoDeletionBlockedEntry[] = [];

  for (const item of selectedItems) {
    const reasons: string[] = [];
    const liveNode = item.node ? nodeById.get(item.node.id) : undefined;

    if (!liveNode) {
      reasons.push('عنصر مرجعي ثابت أو غير مخزن كسجل مستقل في قاعدة المواقع');
    }

    let linkedCount = item.linkedContactCount;
    let childCount = item.childGeoCount;

    if (liveNode) {
      const nodeCountry = resolveEffectiveCountry(liveNode.country, liveNode.governorateName);
      let cIdx = contactsByCountryCache.get(nodeCountry);
      if (!cIdx) {
        cIdx = getCachedGeoContactCountIndex(contacts, nodeCountry);
        contactsByCountryCache.set(nodeCountry, cIdx);
      }
      const indexedLinked = getLinkedContactCountFromIndex(cIdx, {
        level: liveNode.level,
        governorate: liveNode.governorateName,
        district: liveNode.level === 'district' ? liveNode.name : liveNode.districtName,
        subDistrict: liveNode.level === 'sub_district' ? liveNode.name : liveNode.subDistrictName,
        village: liveNode.level === 'village' ? liveNode.name : liveNode.villageName,
        street: liveNode.level === 'street' ? liveNode.name : liveNode.streetName,
      });
      // Only run detailed scan if index indicates potential links or non-zero linked count
      if (indexedLinked > 0 || linkedCount > 0) {
        const matchedContacts = contacts.filter((c) =>
          contactMatchesGeoNodeNormalized(c, liveNode)
        );
        linkedCount = Math.max(linkedCount, indexedLinked, matchedContacts.length);
      } else if (liveNode.level === 'village') {
        const govCanon =
          normalizeGovernorateName(liveNode.governorateName, nodeCountry) || liveNode.governorateName;
        const govKey = normalizeArabicGeoKey(govCanon);
        const vilKey = normalizeArabicGeoKey(liveNode.name);
        if (govKey && vilKey && cIdx.vilByGov.has(`${govKey}|${vilKey}`)) {
          const matchedContacts = contacts.filter((c) =>
            contactMatchesGeoNodeNormalized(c, liveNode)
          );
          linkedCount = Math.max(linkedCount, matchedContacts.length);
        }
      }
      childCount = getChildGeoCountFromIndex(liveNode, hierarchyIndex);
    }

    if (linkedCount > 0) {
      reasons.push(`مرتبط بعدد (${linkedCount}) من جهات الاتصال`);
    }

    if (childCount > 0) {
      reasons.push(`عنصر أب يحتوي على (${childCount}) عنصر جغرافي تابع`);
    }

    if (reasons.length === 0) {
      allowedItems.push({
        ...item,
        node: liveNode,
        linkedContactCount: 0,
        childGeoCount: 0,
      });
    } else {
      blockedEntries.push({
        item,
        reasons,
        linkedContactCount: linkedCount,
        childGeoCount: childCount,
      });
    }
  }

  return {
    totalSelected: selectedItems.length,
    allowedItems,
    blockedEntries,
  };
}

export interface VillageCatalogCandidate {
  key: string;
  name: string;
  country: string;
  governorate: string;
  district: string;
  subDistrict: string;
  village: string;
  node?: GeoLocationNode;
}

export function partitionVillagesByContactLinks<T extends VillageCatalogCandidate>(
  villageEntries: T[],
  contacts: Contact[],
  targetCountry: string
): {
  linked: Array<T & { linkedContactCount: number }>;
  unlinked: T[];
} {
  const index = getCachedGeoContactCountIndex(contacts, targetCountry);
  const seenKeys = new Set<string>();
  const seenNodeIds = new Set<string>();
  const linked: Array<T & { linkedContactCount: number }> = [];
  const unlinked: T[] = [];

  for (const entry of villageEntries) {
    if (seenKeys.has(entry.key)) continue;
    if (entry.node?.id && seenNodeIds.has(entry.node.id)) continue;

    seenKeys.add(entry.key);
    if (entry.node?.id) seenNodeIds.add(entry.node.id);

    const linkedCount = getLinkedContactCountFromIndex(index, {
      level: 'village',
      governorate: entry.governorate,
      district: entry.district,
      subDistrict: entry.subDistrict,
      village: entry.village,
    });

    if (linkedCount > 0) {
      linked.push({ ...entry, linkedContactCount: linkedCount });
    } else {
      unlinked.push(entry);
    }
  }

  return { linked, unlinked };
}

export function filterLinkedVillageEntries<T extends VillageCatalogCandidate>(
  villageEntries: T[],
  contacts: Contact[],
  targetCountry: string,
  searchQuery = ''
): Array<T & { linkedContactCount: number }> {
  const { linked } = partitionVillagesByContactLinks(villageEntries, contacts, targetCountry);
  const q = normalizeArabicGeoKey(searchQuery);
  if (!q) return linked;
  return linked.filter(
    (entry) =>
      normalizeArabicGeoKey(entry.name).includes(q) ||
      normalizeArabicGeoKey(entry.governorate).includes(q) ||
      normalizeArabicGeoKey(entry.district).includes(q) ||
      normalizeArabicGeoKey(entry.subDistrict).includes(q)
  );
}

export function filterUnlinkedVillageEntries<T extends VillageCatalogCandidate>(
  villageEntries: T[],
  contacts: Contact[],
  targetCountry: string,
  searchQuery = ''
): T[] {
  const { unlinked } = partitionVillagesByContactLinks(villageEntries, contacts, targetCountry);
  const q = normalizeArabicGeoKey(searchQuery);
  if (!q) return unlinked;
  return unlinked.filter(
    (entry) =>
      normalizeArabicGeoKey(entry.name).includes(q) ||
      normalizeArabicGeoKey(entry.governorate).includes(q) ||
      normalizeArabicGeoKey(entry.district).includes(q) ||
      normalizeArabicGeoKey(entry.subDistrict).includes(q)
  );
}

export interface PaginatedGeoResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalPages: number;
  totalCount: number;
  startIndex: number;
  endIndex: number;
}

export function paginateGeoList<T>(
  allItems: T[],
  requestedPage: number,
  pageSize = 50
): PaginatedGeoResult<T> {
  const safeSize = Math.max(1, Math.floor(pageSize));
  const totalCount = allItems.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / safeSize));
  const page = Math.min(totalPages, Math.max(1, Math.floor(requestedPage) || 1));
  const startIndex = (page - 1) * safeSize;
  const endIndex = Math.min(totalCount, startIndex + safeSize);
  return {
    items: allItems.slice(startIndex, endIndex),
    page,
    pageSize: safeSize,
    totalPages,
    totalCount,
    startIndex,
    endIndex,
  };
}

export type SupportedCountryOption = 'اليمن' | 'فلسطين' | 'جيبوتي';
export type GeoStatCardKey = 'country' | 'governorate' | 'district' | 'sub_district' | 'village' | 'street';

export interface StandardizedGeoCatalogEntry {
  key: string;
  name: string;
  country: SupportedCountryOption;
  governorate: string;
  district: string;
  subDistrict: string;
  village: string;
  level: GeoStatCardKey;
  node?: GeoLocationNode;
}

export interface StandardizedCountryCatalog {
  country: StandardizedGeoCatalogEntry[];
  governorate: StandardizedGeoCatalogEntry[];
  district: StandardizedGeoCatalogEntry[];
  sub_district: StandardizedGeoCatalogEntry[];
  village: StandardizedGeoCatalogEntry[];
  street: StandardizedGeoCatalogEntry[];
}

const standardizedCatalogCache = new WeakMap<
  GeoLocationNode[],
  Map<SupportedCountryOption, StandardizedCountryCatalog>
>();

const COUNTRY_ITEMS_STATIC: StandardizedGeoCatalogEntry[] = (
  COUNTRIES as readonly SupportedCountryOption[]
).map((cName) => ({
  key: `country_${cName}`,
  name: cName,
  country: cName,
  governorate: '',
  district: '',
  subDistrict: '',
  village: '',
  level: 'country',
}));

export function buildStandardizedCountryCatalogCached(
  geoNodes: GeoLocationNode[],
  selectedCountry: SupportedCountryOption
): StandardizedCountryCatalog {
  let byCountry = standardizedCatalogCache.get(geoNodes);
  if (byCountry) {
    const hit = byCountry.get(selectedCountry);
    if (hit) return hit;
  } else {
    byCountry = new Map<SupportedCountryOption, StandardizedCountryCatalog>();
    standardizedCatalogCache.set(geoNodes, byCountry);
  }

  const hierarchyIndex = getCachedGeoHierarchyIndex(geoNodes);
  const indexedCountryEntries = hierarchyIndex.nodesByCountry.get(selectedCountry) || [];

  // 1. Governorates (strictly official count for each country, O(1) stored node lookup)
  const govMap = new Map<string, StandardizedGeoCatalogEntry>();
  const officialGovs = COUNTRY_GOVERNORATES[selectedCountry] || [];
  for (const g of officialGovs) {
    const gk = normalizeArabicGeoKey(g);
    if (gk && !govMap.has(gk)) {
      govMap.set(gk, {
        key: `gov_${selectedCountry}_${gk}`,
        name: g,
        country: selectedCountry,
        governorate: g,
        district: '',
        subDistrict: '',
        village: '',
        level: 'governorate',
        node: hierarchyIndex.govNodesByKey.get(`${selectedCountry}|${gk}`),
      });
    }
  }
  for (const item of indexedCountryEntries) {
    const n = item.node;
    if (n.level !== 'governorate') continue;
    const rawGov = n.name.trim();
    const gk = normalizeArabicGeoKey(rawGov);
    if (!gk || Boolean(isKnownCountryToken(rawGov))) continue;
    const existing = govMap.get(gk);
    if (!existing) {
      govMap.set(gk, {
        key: `gov_${selectedCountry}_${gk}`,
        name: rawGov,
        country: selectedCountry,
        governorate: rawGov,
        district: '',
        subDistrict: '',
        village: '',
        level: 'governorate',
        node: n,
      });
    } else if (!existing.node) {
      existing.node = n;
    }
  }

  // 2. Districts (official + valid non-orphan stored districts under valid governorates)
  const distMap = new Map<string, StandardizedGeoCatalogEntry>();
  const officialDistrictTable = COUNTRY_DISTRICTS[selectedCountry] || {};
  for (const govEntry of govMap.values()) {
    const gk = normalizeArabicGeoKey(govEntry.governorate);
    const builtInDists = officialDistrictTable[govEntry.governorate] || [];
    for (const d of builtInDists) {
      const dk = normalizeArabicGeoKey(d);
      const compositeKey = `${gk}|${dk}`;
      if (!dk || distMap.has(compositeKey)) continue;
      distMap.set(compositeKey, {
        key: `dist_${selectedCountry}_${compositeKey}`,
        name: d,
        country: selectedCountry,
        governorate: govEntry.governorate,
        district: d,
        subDistrict: '',
        village: '',
        level: 'district',
        node: hierarchyIndex.distNodesByKey.get(`${selectedCountry}|${gk}|${dk}`),
      });
    }
  }
  for (const item of indexedCountryEntries) {
    const n = item.node;
    if (n.level !== 'district') continue;
    const govEntry = govMap.get(item.govKey);
    if (!govEntry) continue;
    const canonicalDist =
      normalizeDistrictName(n.name, selectedCountry, govEntry.governorate) || n.name.trim();
    const dk = item.distKey;
    if (!dk || Boolean(isKnownCountryToken(canonicalDist))) continue;
    const compositeKey = `${item.govKey}|${dk}`;
    if (!distMap.has(compositeKey)) {
      distMap.set(compositeKey, {
        key: `dist_${selectedCountry}_${compositeKey}`,
        name: canonicalDist,
        country: selectedCountry,
        governorate: govEntry.governorate,
        district: canonicalDist,
        subDistrict: '',
        village: '',
        level: 'district',
        node: n,
      });
    }
  }

  // 3. Sub-districts (strictly non-orphan under valid districts)
  const subMap = new Map<string, StandardizedGeoCatalogEntry>();
  for (const item of indexedCountryEntries) {
    const n = item.node;
    if (n.level !== 'sub_district') continue;
    const govEntry = govMap.get(item.govKey);
    if (!govEntry) continue;
    const distEntry = distMap.get(`${item.govKey}|${item.distKey}`);
    if (!distEntry) continue;
    const sk = item.nameKey;
    if (!sk) continue;
    const compositeKey = `${item.govKey}|${item.distKey}|${sk}`;
    if (!subMap.has(compositeKey)) {
      subMap.set(compositeKey, {
        key: `sub_${selectedCountry}_${compositeKey}`,
        name: n.name.trim(),
        country: selectedCountry,
        governorate: govEntry.governorate,
        district: distEntry.district,
        subDistrict: n.name.trim(),
        village: '',
        level: 'sub_district',
        node: n,
      });
    }
  }

  // 4. Villages / Neighborhoods (built-in for selected country + non-orphan stored villages, O(1) lookup)
  const vilMap = new Map<string, StandardizedGeoCatalogEntry>();
  const builtInVilByGov = COUNTRY_BUILT_IN_VILLAGES[selectedCountry] || {};
  for (const [govRaw, distObj] of Object.entries(builtInVilByGov)) {
    const canonicalGov = normalizeGovernorateName(govRaw, selectedCountry) || govRaw;
    const gk = normalizeArabicGeoKey(canonicalGov);
    const govEntry = govMap.get(gk);
    if (!govEntry) continue;
    for (const [distRaw, vNames] of Object.entries(distObj)) {
      const canonicalDist =
        normalizeDistrictName(distRaw, selectedCountry, govEntry.governorate) || distRaw;
      const dk = normalizeArabicGeoKey(canonicalDist);
      const distEntry = distMap.get(`${gk}|${dk}`);
      if (!distEntry) continue;
      for (const vName of vNames) {
        const vk = normalizeArabicGeoKey(vName);
        if (!vk) continue;
        const compositeKey = `${gk}|${dk}||${vk}`;
        if (!vilMap.has(compositeKey)) {
          vilMap.set(compositeKey, {
            key: `vil_${selectedCountry}_${compositeKey}`,
            name: vName,
            country: selectedCountry,
            governorate: govEntry.governorate,
            district: distEntry.district,
            subDistrict: '',
            village: vName,
            level: 'village',
            node: hierarchyIndex.vilBuiltInNodesByKey.get(`${selectedCountry}|${gk}|${dk}|${vk}`),
          });
        }
      }
    }
  }
  for (const item of indexedCountryEntries) {
    const n = item.node;
    if (n.level !== 'village') continue;
    const govEntry = govMap.get(item.govKey);
    if (!govEntry) continue;
    const distEntry = distMap.get(`${item.govKey}|${item.distKey}`);
    if (!distEntry) continue;
    const rawSub = (n.subDistrictName || '').trim();
    const sk = item.subKey;
    const matchedSub = sk ? subMap.get(`${item.govKey}|${item.distKey}|${sk}`) : undefined;
    if (rawSub && !matchedSub) continue;
    const vk = item.nameKey;
    if (!vk) continue;
    const compositeKey = `${item.govKey}|${item.distKey}|${matchedSub ? sk : ''}|${vk}`;
    if (!vilMap.has(compositeKey)) {
      vilMap.set(compositeKey, {
        key: `vil_${selectedCountry}_${compositeKey}`,
        name: n.name.trim(),
        country: selectedCountry,
        governorate: govEntry.governorate,
        district: distEntry.district,
        subDistrict: matchedSub ? matchedSub.subDistrict : '',
        village: n.name.trim(),
        level: 'village',
        node: n,
      });
    }
  }

  // 5. Streets (Amanat Al Asimah only when Yemen is selected)
  const streetMap = new Map<string, StandardizedGeoCatalogEntry>();
  if (selectedCountry === 'اليمن') {
    const amanatKey = normalizeArabicGeoKey('أمانة العاصمة');
    for (const item of indexedCountryEntries) {
      const n = item.node;
      if (n.level !== 'street') continue;
      if (item.govKey !== amanatKey) continue;
      const canonicalDist = (n.districtName || '').trim()
        ? normalizeDistrictName(n.districtName || '', 'اليمن', 'أمانة العاصمة') ||
          (n.districtName || '').trim()
        : '';
      const dk = item.distKey;
      if (canonicalDist && !distMap.has(`${amanatKey}|${dk}`)) continue;
      const stk = item.nameKey;
      if (!stk) continue;
      const compositeKey = `${amanatKey}|${dk}|${item.subKey}|${item.vilKey}|${stk}`;
      if (!streetMap.has(compositeKey)) {
        streetMap.set(compositeKey, {
          key: `str_${selectedCountry}_${compositeKey}`,
          name: n.name.trim(),
          country: 'اليمن',
          governorate: 'أمانة العاصمة',
          district: canonicalDist,
          subDistrict: (n.subDistrictName || '').trim(),
          village: (n.villageName || '').trim(),
          level: 'street',
          node: n,
        });
      }
    }
  }

  const result: StandardizedCountryCatalog = {
    country: COUNTRY_ITEMS_STATIC,
    governorate: Array.from(govMap.values()),
    district: Array.from(distMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'ar')),
    sub_district: Array.from(subMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'ar')),
    village: Array.from(vilMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'ar')),
    street: Array.from(streetMap.values()).sort((a, b) => a.name.localeCompare(b.name, 'ar')),
  };

  byCountry.set(selectedCountry, result);
  return result;
}

const villagePartitionCache = new WeakMap<
  object,
  WeakMap<Contact[], Map<string, { linked: Array<VillageCatalogCandidate & { linkedContactCount: number }>; unlinked: VillageCatalogCandidate[] }>>
>();

export function partitionVillagesByContactLinksCached<T extends VillageCatalogCandidate>(
  villageEntries: T[],
  contacts: Contact[],
  targetCountry: string
): {
  linked: Array<T & { linkedContactCount: number }>;
  unlinked: T[];
} {
  let byContacts = villagePartitionCache.get(villageEntries);
  if (!byContacts) {
    byContacts = new WeakMap();
    villagePartitionCache.set(villageEntries, byContacts);
  }
  let byCountry = byContacts.get(contacts);
  if (!byCountry) {
    byCountry = new Map();
    byContacts.set(contacts, byCountry);
  }
  const cached = byCountry.get(targetCountry);
  if (cached) {
    return cached as {
      linked: Array<T & { linkedContactCount: number }>;
      unlinked: T[];
    };
  }
  const computed = partitionVillagesByContactLinks(villageEntries, contacts, targetCountry);
  byCountry.set(targetCountry, computed);
  return computed;
}

// --- Contact-Driven Automatic Extraction & Unified Geographic Catalog ---

export type GeoPopupLevelKey = 'district' | 'sub_district' | 'village';
export type GeoEntrySourceStatus = 'registered' | 'builtin' | 'extracted_unregistered';

export interface UnifiedGeoCatalogEntry extends StandardizedGeoCatalogEntry {
  level: GeoPopupLevelKey;
  sourceStatus: GeoEntrySourceStatus;
  foundInContacts: boolean;
  linkedContactCount: number;
  needsReview: boolean;
  reviewReason?: string;
  compositeKey: string;
}

export interface GeoLevelExtractionSummary {
  level: GeoPopupLevelKey;
  totalEntries: number;
  linkedEntriesCount: number;
  unlinkedEntriesCount: number;
  extractedFromContactsCount: number;
  registeredMatchedCount: number;
  unregisteredExtractedCount: number;
  needsReviewCount: number;
}

export interface UnifiedGeoLevelPartition {
  all: UnifiedGeoCatalogEntry[];
  linked: UnifiedGeoCatalogEntry[];
  unlinked: UnifiedGeoCatalogEntry[];
  summary: GeoLevelExtractionSummary;
}

export interface UnifiedCountryGeoCatalog {
  country: SupportedCountryOption;
  district: UnifiedGeoLevelPartition;
  sub_district: UnifiedGeoLevelPartition;
  village: UnifiedGeoLevelPartition;
}

function cleanGeoSegmentForExtraction(raw?: string): string {
  const cleaned = cleanAddressSegment(raw || '');
  if (!cleaned || isNoiseAddressToken(cleaned) || Boolean(isKnownCountryToken(cleaned))) return '';
  return cleaned;
}

function cleanGovLabelForExtraction(raw?: string): string {
  const cleaned = cleanGeoSegmentForExtraction(raw);
  if (!cleaned) return '';
  return cleaned.replace(/^(?:محافظة|محافظه)\s+/, '').trim();
}

function cleanDistLabelForExtraction(raw?: string): string {
  const cleaned = cleanGeoSegmentForExtraction(raw);
  if (!cleaned) return '';
  return cleaned.replace(/^(?:مديرية|مديريه)\s+/, '').trim();
}

function isOfficialDistrictInCountry(
  country: SupportedCountryOption,
  governorate: string,
  distKey: string
): boolean {
  if (!distKey) return false;
  const table = COUNTRY_DISTRICTS[country] || {};
  const list = table[governorate] || [];
  return list.some((d) => normalizeArabicGeoKey(d) === distKey);
}

const unifiedCatalogCache = new WeakMap<
  GeoLocationNode[],
  WeakMap<Contact[], Map<SupportedCountryOption, UnifiedCountryGeoCatalog>>
>();

export function buildUnifiedCountryGeoCatalog(
  geoNodes: GeoLocationNode[],
  contacts: Contact[],
  selectedCountry: SupportedCountryOption
): UnifiedCountryGeoCatalog {
  const baseCatalog = buildStandardizedCountryCatalogCached(geoNodes, selectedCountry);
  const hierarchyIndex = getCachedGeoHierarchyIndex(geoNodes);
  const indexedCountryEntries = hierarchyIndex.nodesByCountry.get(selectedCountry) || [];

  const officialGovs = COUNTRY_GOVERNORATES[selectedCountry] || [];
  const officialGovKeys = new Set(officialGovs.map((g) => normalizeArabicGeoKey(g)));
  const amanatKey = normalizeArabicGeoKey('أمانة العاصمة');

  interface MutableEntry {
    key: string;
    compositeKey: string;
    name: string;
    country: SupportedCountryOption;
    governorate: string;
    district: string;
    subDistrict: string;
    village: string;
    level: GeoPopupLevelKey;
    node?: GeoLocationNode;
    sourceStatus: GeoEntrySourceStatus;
    contactIds: Set<string>;
    needsReview: boolean;
    reviewReason?: string;
  }

  const distEntries = new Map<string, MutableEntry>();
  const subEntries = new Map<string, MutableEntry>();
  const vilEntries = new Map<string, MutableEntry>();

  const registerBaseEntry = (
    map: Map<string, MutableEntry>,
    level: GeoPopupLevelKey,
    compositeKey: string,
    entry: StandardizedGeoCatalogEntry
  ) => {
    if (!compositeKey || map.has(compositeKey)) return;
    const sourceStatus: GeoEntrySourceStatus = entry.node ? 'registered' : 'builtin';
    map.set(compositeKey, {
      key: entry.key,
      compositeKey,
      name: entry.name,
      country: selectedCountry,
      governorate: entry.governorate,
      district: entry.district,
      subDistrict: entry.subDistrict,
      village: entry.village,
      level,
      node: entry.node,
      sourceStatus,
      contactIds: new Set<string>(),
      needsReview: false,
    });
  };

  // 1. Seed with standardized official/built-in + valid stored nodes
  for (const d of baseCatalog.district) {
    const gk = normalizeArabicGeoKey(d.governorate);
    const dk = normalizeArabicGeoKey(d.district);
    registerBaseEntry(distEntries, 'district', `${gk}|${dk}`, d);
  }
  for (const s of baseCatalog.sub_district) {
    const gk = normalizeArabicGeoKey(s.governorate);
    const dk = normalizeArabicGeoKey(s.district);
    const sk = normalizeArabicGeoKey(s.subDistrict);
    registerBaseEntry(subEntries, 'sub_district', `${gk}|${dk}|${sk}`, s);
  }
  for (const v of baseCatalog.village) {
    const gk = normalizeArabicGeoKey(v.governorate);
    const dk = normalizeArabicGeoKey(v.district);
    const sk = normalizeArabicGeoKey(v.subDistrict);
    const vk = normalizeArabicGeoKey(v.village);
    registerBaseEntry(vilEntries, 'village', `${gk}|${dk}|${sk}|${vk}`, v);
  }

  // Ensure any stored non-noise geoNodes (including villages whose sub_district wasn't separately seeded) are not hidden
  for (const item of indexedCountryEntries) {
    const n = item.node;
    if (n.level !== 'district' && n.level !== 'sub_district' && n.level !== 'village') continue;
    const cleanName = cleanGeoSegmentForExtraction(n.name);
    if (!cleanName) continue;
    const rawGov = n.governorateName || '';
    const canonGov = normalizeGovernorateName(rawGov, selectedCountry) || cleanGovLabelForExtraction(rawGov);
    const gk = normalizeArabicGeoKey(canonGov);
    if (!gk) continue;

    if (n.level === 'district') {
      const canonDist = normalizeDistrictName(cleanName, selectedCountry, canonGov) || cleanDistLabelForExtraction(cleanName);
      const dk = normalizeArabicGeoKey(canonDist);
      if (!dk) continue;
      const ck = `${gk}|${dk}`;
      if (!distEntries.has(ck)) {
        distEntries.set(ck, {
          key: `dist_${selectedCountry}_${ck}`,
          compositeKey: ck,
          name: canonDist,
          country: selectedCountry,
          governorate: canonGov,
          district: canonDist,
          subDistrict: '',
          village: '',
          level: 'district',
          node: n,
          sourceStatus: 'registered',
          contactIds: new Set<string>(),
          needsReview: !officialGovKeys.has(gk),
          reviewReason: !officialGovKeys.has(gk) ? 'محافظة غير مدرجة في الدليل الرسمي' : undefined,
        });
      }
    } else if (n.level === 'sub_district') {
      const rawDist = cleanDistLabelForExtraction(n.districtName || '');
      const canonDist = rawDist ? normalizeDistrictName(rawDist, selectedCountry, canonGov) || rawDist : '';
      const dk = normalizeArabicGeoKey(canonDist);
      const sk = normalizeArabicGeoKey(cleanName);
      if (!sk) continue;
      const ck = `${gk}|${dk}|${sk}`;
      if (!subEntries.has(ck)) {
        subEntries.set(ck, {
          key: `sub_${selectedCountry}_${ck}`,
          compositeKey: ck,
          name: cleanName,
          country: selectedCountry,
          governorate: canonGov,
          district: canonDist,
          subDistrict: cleanName,
          village: '',
          level: 'sub_district',
          node: n,
          sourceStatus: 'registered',
          contactIds: new Set<string>(),
          needsReview: !dk,
          reviewReason: !dk ? 'ينقصها ربط المديرية' : undefined,
        });
      }
    } else {
      const rawDist = cleanDistLabelForExtraction(n.districtName || '');
      const canonDist = rawDist ? normalizeDistrictName(rawDist, selectedCountry, canonGov) || rawDist : '';
      const dk = normalizeArabicGeoKey(canonDist);
      const subName = cleanGeoSegmentForExtraction(n.subDistrictName || '');
      const sk = normalizeArabicGeoKey(subName);
      const vk = normalizeArabicGeoKey(cleanName);
      if (!vk) continue;
      const ck = `${gk}|${dk}|${sk}|${vk}`;
      if (!vilEntries.has(ck)) {
        vilEntries.set(ck, {
          key: `vil_${selectedCountry}_${ck}`,
          compositeKey: ck,
          name: cleanName,
          country: selectedCountry,
          governorate: canonGov,
          district: canonDist,
          subDistrict: subName,
          village: cleanName,
          level: 'village',
          node: n,
          sourceStatus: 'registered',
          contactIds: new Set<string>(),
          needsReview: !dk || (gk !== amanatKey && !sk),
          reviewReason: !dk
            ? 'ينقصها تحديد المديرية'
            : gk !== amanatKey && !sk
            ? 'ينقصها تحديد العزلة / المنطقة'
            : undefined,
        });
      }
    }
  }

  // 2. Single O(C) pass over loaded Firestore contacts to extract real locations & link counts
  // Strictly preserves full path (gk|dk|sk|vk) so identical names across different regions never merge.
  for (const c of contacts) {
    if (!c.id) continue;
    const cCountry = resolveEffectiveCountry(c.country, c.governorate);
    if (cCountry !== selectedCountry) continue;

    let rawGov = cleanGovLabelForExtraction(c.governorate);
    const rawDistClean = cleanDistLabelForExtraction(c.district);

    if (!rawGov && rawDistClean) {
      const inferred = findUniqueGovernorateByDistrict(rawDistClean, [], geoNodes, selectedCountry);
      if (inferred?.governorate) {
        rawGov = inferred.governorate;
      }
    }
    if (!rawGov) continue;

    const canonGov = normalizeGovernorateName(rawGov, selectedCountry) || rawGov;
    const gk = normalizeArabicGeoKey(canonGov);
    if (!gk) continue;

    const canonDist = rawDistClean
      ? normalizeDistrictName(rawDistClean, selectedCountry, canonGov) || rawDistClean
      : '';
    const dk = normalizeArabicGeoKey(canonDist);
    const subClean = cleanGeoSegmentForExtraction(c.subDistrict);
    const sk = normalizeArabicGeoKey(subClean);
    const vilClean = cleanGeoSegmentForExtraction(c.village);
    const vk = normalizeArabicGeoKey(vilClean);

    // Track district from contact (roll up contact to its district path)
    if (dk && canonDist) {
      const distCk = `${gk}|${dk}`;
      let distEntry = distEntries.get(distCk);
      if (!distEntry) {
        const storedDist = hierarchyIndex.distNodesByKey.get(`${selectedCountry}|${gk}|${dk}`);
        const needsReview = !officialGovKeys.has(gk) || !isOfficialDistrictInCountry(selectedCountry, canonGov, dk);
        distEntry = {
          key: `dist_${selectedCountry}_${distCk}`,
          compositeKey: distCk,
          name: canonDist,
          country: selectedCountry,
          governorate: canonGov,
          district: canonDist,
          subDistrict: '',
          village: '',
          level: 'district',
          node: storedDist,
          sourceStatus: storedDist ? 'registered' : 'extracted_unregistered',
          contactIds: new Set<string>(),
          needsReview,
          reviewReason: needsReview ? 'مديرية مستخرجة من جهات الاتصال وغير مدرجة في الدليل الرسمي' : undefined,
        };
        distEntries.set(distCk, distEntry);
      }
      distEntry.contactIds.add(c.id);
    }

    // Track sub_district strictly from c.subDistrict (never inferred from village or district)
    if (sk && subClean) {
      const subCk = `${gk}|${dk}|${sk}`;
      let subEntry = subEntries.get(subCk);
      if (!subEntry) {
        const storedSub = dk
          ? hierarchyIndex.subNodesByKey.get(`${selectedCountry}|${gk}|${dk}|${sk}`)
          : undefined;
        const missingDist = !dk;
        subEntry = {
          key: `sub_${selectedCountry}_${subCk}`,
          compositeKey: subCk,
          name: subClean,
          country: selectedCountry,
          governorate: canonGov,
          district: canonDist,
          subDistrict: subClean,
          village: '',
          level: 'sub_district',
          node: storedSub,
          sourceStatus: storedSub ? 'registered' : 'extracted_unregistered',
          contactIds: new Set<string>(),
          needsReview: missingDist || !officialGovKeys.has(gk),
          reviewReason: missingDist
            ? 'ينقصها اسم المديرية في سجل جهة الاتصال'
            : !officialGovKeys.has(gk)
            ? 'محافظة غير مطابقة للدليل الرسمي'
            : undefined,
        };
        subEntries.set(subCk, subEntry);
      }
      subEntry.contactIds.add(c.id);
    }

    // Track village strictly from c.village with full exact composite path (gk|dk|sk|vk)
    if (vk && vilClean) {
      const vilCk = `${gk}|${dk}|${sk}|${vk}`;
      let vilEntry = vilEntries.get(vilCk);
      if (!vilEntry) {
        const storedVil =
          dk && !sk
            ? hierarchyIndex.vilBuiltInNodesByKey.get(`${selectedCountry}|${gk}|${dk}|${vk}`)
            : findStoredNodeFromIndex(hierarchyIndex, 'village', vilClean, {
                country: selectedCountry,
                governorate: canonGov,
                district: canonDist,
                subDistrict: subClean,
              });
        // Ensure we only match a stored node when its path actually aligns (same distKey and subKey)
        const alignedStoredVil =
          storedVil &&
          normalizeArabicGeoKey(
            normalizeDistrictName(storedVil.districtName || '', selectedCountry, canonGov) ||
              storedVil.districtName ||
              ''
          ) === dk &&
          normalizeArabicGeoKey(storedVil.subDistrictName || '') === sk
            ? storedVil
            : undefined;

        const missingDist = !dk;
        const missingSub = gk !== amanatKey && !sk;
        const needsReview = missingDist || missingSub || !officialGovKeys.has(gk);
        const reviewReason = missingDist
          ? 'ينقصها اسم المديرية في سجل جهة الاتصال'
          : missingSub
          ? 'ينقصها اسم العزلة / المنطقة في سجل جهة الاتصال'
          : !officialGovKeys.has(gk)
          ? 'محافظة غير مطابقة للدليل الرسمي'
          : undefined;

        vilEntry = {
          key: `vil_${selectedCountry}_${vilCk}`,
          compositeKey: vilCk,
          name: vilClean,
          country: selectedCountry,
          governorate: canonGov,
          district: canonDist,
          subDistrict: subClean,
          village: vilClean,
          level: 'village',
          node: alignedStoredVil,
          sourceStatus: alignedStoredVil ? 'registered' : 'extracted_unregistered',
          contactIds: new Set<string>(),
          needsReview,
          reviewReason,
        };
        vilEntries.set(vilCk, vilEntry);
      }
      vilEntry.contactIds.add(c.id);
    }
  }

  const finalizeLevel = (
    level: GeoPopupLevelKey,
    map: Map<string, MutableEntry>
  ): UnifiedGeoLevelPartition => {
    const all: UnifiedGeoCatalogEntry[] = [];
    const linked: UnifiedGeoCatalogEntry[] = [];
    const unlinked: UnifiedGeoCatalogEntry[] = [];

    let extractedFromContactsCount = 0;
    let registeredMatchedCount = 0;
    let unregisteredExtractedCount = 0;
    let needsReviewCount = 0;

    for (const raw of map.values()) {
      const linkedContactCount = raw.contactIds.size;
      const foundInContacts = linkedContactCount > 0;
      const entry: UnifiedGeoCatalogEntry = {
        key: raw.key,
        compositeKey: raw.compositeKey,
        name: raw.name,
        country: raw.country,
        governorate: raw.governorate,
        district: raw.district,
        subDistrict: raw.subDistrict,
        village: raw.village,
        level,
        node: raw.node,
        sourceStatus: raw.sourceStatus,
        foundInContacts,
        linkedContactCount,
        needsReview: raw.needsReview,
        reviewReason: raw.reviewReason,
      };
      all.push(entry);

      if (foundInContacts) {
        linked.push(entry);
        extractedFromContactsCount++;
        if (entry.sourceStatus === 'extracted_unregistered') {
          unregisteredExtractedCount++;
        } else {
          registeredMatchedCount++;
        }
        if (entry.needsReview) {
          needsReviewCount++;
        }
      } else {
        unlinked.push(entry);
      }
    }

    const sortByName = (a: UnifiedGeoCatalogEntry, b: UnifiedGeoCatalogEntry) => {
      const nameCmp = a.name.localeCompare(b.name, 'ar');
      if (nameCmp !== 0) return nameCmp;
      const govCmp = a.governorate.localeCompare(b.governorate, 'ar');
      if (govCmp !== 0) return govCmp;
      const distCmp = a.district.localeCompare(b.district, 'ar');
      if (distCmp !== 0) return distCmp;
      return a.subDistrict.localeCompare(b.subDistrict, 'ar');
    };

    all.sort(sortByName);
    linked.sort((a, b) => {
      if (b.linkedContactCount !== a.linkedContactCount) {
        return b.linkedContactCount - a.linkedContactCount;
      }
      return sortByName(a, b);
    });
    unlinked.sort(sortByName);

    return {
      all,
      linked,
      unlinked,
      summary: {
        level,
        totalEntries: all.length,
        linkedEntriesCount: linked.length,
        unlinkedEntriesCount: unlinked.length,
        extractedFromContactsCount,
        registeredMatchedCount,
        unregisteredExtractedCount,
        needsReviewCount,
      },
    };
  };

  return {
    country: selectedCountry,
    district: finalizeLevel('district', distEntries),
    sub_district: finalizeLevel('sub_district', subEntries),
    village: finalizeLevel('village', vilEntries),
  };
}

export function buildUnifiedCountryGeoCatalogCached(
  geoNodes: GeoLocationNode[],
  contacts: Contact[],
  selectedCountry: SupportedCountryOption
): UnifiedCountryGeoCatalog {
  let byContacts = unifiedCatalogCache.get(geoNodes);
  if (!byContacts) {
    byContacts = new WeakMap();
    unifiedCatalogCache.set(geoNodes, byContacts);
  }
  let byCountry = byContacts.get(contacts);
  if (!byCountry) {
    byCountry = new Map();
    byContacts.set(contacts, byCountry);
  }
  const cached = byCountry.get(selectedCountry);
  if (cached) return cached;

  const computed = buildUnifiedCountryGeoCatalog(geoNodes, contacts, selectedCountry);
  byCountry.set(selectedCountry, computed);
  return computed;
}

export function filterUnifiedGeoLevelEntries(
  entries: UnifiedGeoCatalogEntry[],
  searchQuery = ''
): UnifiedGeoCatalogEntry[] {
  const q = normalizeArabicGeoKey(searchQuery);
  if (!q) return entries;
  return entries.filter(
    (entry) =>
      normalizeArabicGeoKey(entry.name).includes(q) ||
      normalizeArabicGeoKey(entry.governorate).includes(q) ||
      normalizeArabicGeoKey(entry.district).includes(q) ||
      normalizeArabicGeoKey(entry.subDistrict).includes(q) ||
      normalizeArabicGeoKey(entry.village).includes(q)
  );
}

/**
 * Approved official administrative reference counts for Yemen:
 * - Governorates: 22
 * - Districts: 333
 * Used strictly for verification & duplicate detection without auto-deleting or merging records.
 */
export const APPROVED_YEMEN_GOVERNORATE_COUNT = 22;
export const APPROVED_YEMEN_DISTRICT_COUNT = 333;

export interface GeoOtherCountryEntry {
  id: string;
  level: GeoLocationLevel;
  name: string;
  storedCountry: string;
  detectedCountry: string;
  linkedContactCount: number;
}

export interface GeoMissingParentLink {
  id: string;
  level: GeoLocationLevel;
  name: string;
  governorateName: string;
  parentId: string;
  reason: string;
}

export interface GeoAliasMatchItem {
  governorate: string;
  originalName: string;
  canonicalName: string;
  nodeIds: string[];
  linkedContactCount: number;
}

export interface GeoDistrictReviewItem {
  governorate: string;
  name: string;
  nodeIds: string[];
  linkedContactCount: number;
  parentId: string;
  status: 'hierarchy_mismatch' | 'needs_review';
  suggestedGovernorate?: string;
  note: string;
}

export interface GeoMissingDistrictClassified {
  governorate: string;
  name: string;
  status: 'present_under_alias' | 'truly_absent';
  existingNodeId?: string;
  existingName?: string;
}

export type GeoMatchTableCategory =
  | 'alias_match'
  | 'other_country'
  | 'hierarchy_mismatch'
  | 'duplicate'
  | 'needs_review'
  | 'truly_absent';

export interface GeoMatchingTableRow {
  originalId: string;
  originalName: string;
  canonicalName: string;
  country: string;
  governorate: string;
  level: GeoLocationLevel;
  category: GeoMatchTableCategory;
  linkedContactCount: number;
  recommendedAction: string;
}

export interface GeoDuplicateLevelGroup {
  level: GeoLocationLevel;
  country: string;
  governorate: string;
  name: string;
  count: number;
  nodeIds: string[];
}

export interface GeoReferenceDiffReport {
  approvedGovernorateCount: number;
  actualStoredGovernorateCount: number;
  missingGovernorates: string[];
  extraGovernorates: Array<{ name: string; nodeIds: string[] }>;
  duplicateGovernorates: Array<{ name: string; count: number; nodeIds: string[] }>;
  approvedDistrictCount: number;
  actualStoredDistrictCount: number;
  missingDistricts: Array<{ governorate: string; name: string }>;
  extraDistricts: Array<{ governorate: string; name: string; nodeIds: string[] }>;
  duplicateDistricts: Array<{ governorate: string; name: string; count: number; nodeIds: string[] }>;
  hasDifferences: boolean;
  // Enhanced read-only diagnostics
  totalContacts: number;
  levelCounts: Record<GeoLocationLevel, number>;
  linkedCount: number;
  unlinkedCount: number;
  matchedGovernorateCount: number;
  matchedDistrictCount: number;
  needsReviewCount: number;
  otherCountryEntries: GeoOtherCountryEntry[];
  matchedAliasGovernorates: GeoAliasMatchItem[];
  matchedAliasDistricts: GeoAliasMatchItem[];
  unmatchedDistrictsReview: GeoDistrictReviewItem[];
  missingDistrictsClassified: GeoMissingDistrictClassified[];
  missingParentLinks: GeoMissingParentLink[];
  duplicateGroupsAllLevels: GeoDuplicateLevelGroup[];
  matchingTable: GeoMatchingTableRow[];
}

const UNAMBIGUOUS_PALESTINE_GOV_KEYS = new Set([
  'القدس',
  'مدينه القدس',
  'القدس الشريف',
  'محافظه القدس',
  'رام الله',
  'رام الله والبيره',
  'محافظه رام الله',
  'محافظه رام الله والبيره',
  'البيره',
  'الخليل',
  'مدينه الخليل',
  'محافظه الخليل',
]);

const UNAMBIGUOUS_DJIBOUTI_GOV_KEYS = new Set([
  'مدينه جيبوتي',
  'جيبوتي',
  'جيبوتي العاصمه',
]);

function detectIndependentCountryForNode(node: GeoLocationNode): 'فلسطين' | 'جيبوتي' | '' {
  const rawCountry = normalizeCountryName(node.country || '');
  if (rawCountry === 'فلسطين' || rawCountry === 'جيبوتي') return rawCountry;
  const rawNameKey = normalizeArabicGeoKey(node.name || '').replace(/^(?:محافظه|منطقه|دوله|جمهوريه)\s+/, '').trim();
  const rawGovKey = normalizeArabicGeoKey(node.governorateName || '').replace(/^(?:محافظه|منطقه|دوله|جمهوريه)\s+/, '').trim();
  if (rawNameKey === 'فلسطين' || rawGovKey === 'فلسطين') return 'فلسطين';
  if (rawNameKey === 'جيبوتي' || rawGovKey === 'جيبوتي') return 'جيبوتي';
  if (UNAMBIGUOUS_PALESTINE_GOV_KEYS.has(rawNameKey) || UNAMBIGUOUS_PALESTINE_GOV_KEYS.has(rawGovKey)) {
    return 'فلسطين';
  }
  if (UNAMBIGUOUS_DJIBOUTI_GOV_KEYS.has(rawNameKey) || UNAMBIGUOUS_DJIBOUTI_GOV_KEYS.has(rawGovKey)) {
    return 'جيبوتي';
  }
  return '';
}

const EXPECTED_PARENT_LEVELS: Record<GeoLocationLevel, GeoLocationLevel[]> = {
  governorate: [],
  district: ['governorate'],
  sub_district: ['district'],
  village: ['sub_district', 'district', 'governorate'],
  street: ['village', 'sub_district', 'district', 'governorate'],
  block: ['street', 'village', 'sub_district', 'district', 'governorate'],
};

export function buildYemenReferenceAuditReport(
  geoNodes: GeoLocationNode[],
  contacts: Contact[] = []
): GeoReferenceDiffReport {
  const officialGovList = COUNTRY_GOVERNORATES['اليمن'] || [];
  const officialDistMap = COUNTRY_DISTRICTS['اليمن'] || {};

  const officialGovByKey = new Map<string, string>();
  for (const g of officialGovList) {
    officialGovByKey.set(normalizeArabicGeoKey(g), g);
  }

  const officialDistByKey = new Map<string, { governorate: string; name: string }>();
  for (const [govName, dists] of Object.entries(officialDistMap)) {
    const gk = normalizeArabicGeoKey(govName);
    for (const d of dists) {
      const dk = normalizeArabicGeoKey(d);
      officialDistByKey.set(`${gk}|${dk}`, { governorate: govName, name: d });
    }
  }

  // Contact count indices across all 3 allowed countries (zero double counting)
  const indexByCountry = new Map<string, GeoContactCountIndex>();
  if (contacts.length > 0) {
    for (const c of COUNTRIES) {
      indexByCountry.set(c, buildGeoContactCountIndex(contacts, c));
    }
  }
  const countLinksForNode = (n: GeoLocationNode): number => {
    const country = detectIndependentCountryForNode(n) || resolveEffectiveCountry(n.country, n.governorateName);
    const idx = indexByCountry.get(country);
    if (!idx) return 0;
    const gov = n.governorateName || (n.level === 'governorate' ? n.name : '');
    const dist = n.level === 'district' ? n.name : n.districtName || '';
    const sub = n.level === 'sub_district' ? n.name : n.subDistrictName || '';
    const vil = n.level === 'village' ? n.name : n.villageName || '';
    const st = n.level === 'street' ? n.name : n.streetName || '';
    return getLinkedContactCountFromIndex(idx, {
      level: n.level,
      governorate: gov,
      district: dist,
      subDistrict: sub,
      village: vil,
      street: st,
    });
  };

  // Global counts across all levels + linked/unlinked + broken parent links + duplicates
  const nodeById = new Map<string, GeoLocationNode>();
  const levelCounts: Record<GeoLocationLevel, number> = {
    governorate: 0,
    district: 0,
    sub_district: 0,
    village: 0,
    street: 0,
    block: 0,
  };
  let linkedCount = 0;
  let unlinkedCount = 0;
  const missingParentLinks: GeoMissingParentLink[] = [];
  const dupKeyMap = new Map<string, GeoDuplicateLevelGroup>();
  const otherCountryEntries: GeoOtherCountryEntry[] = [];
  const yemenNodes: GeoLocationNode[] = [];
  const matchingTable: GeoMatchingTableRow[] = [];

  for (const n of geoNodes) {
    nodeById.set(n.id, n);
  }

  for (const n of geoNodes) {
    levelCounts[n.level] = (levelCounts[n.level] || 0) + 1;
    const links = countLinksForNode(n);
    if (links > 0) linkedCount++;
    else unlinkedCount++;

    // Detect broken or inconsistent parent links (read-only check)
    if (n.level !== 'governorate') {
      const pid = (n.parentId || '').trim();
      if (!pid) {
        missingParentLinks.push({
          id: n.id,
          level: n.level,
          name: n.name,
          governorateName: n.governorateName,
          parentId: '',
          reason: 'معرّف الأب (parentId) فارغ',
        });
      } else {
        const parentNode = nodeById.get(pid);
        if (!parentNode) {
          missingParentLinks.push({
            id: n.id,
            level: n.level,
            name: n.name,
            governorateName: n.governorateName,
            parentId: pid,
            reason: 'العنصر الأب غير موجود في السجلات المحمّلة',
          });
        } else if (!EXPECTED_PARENT_LEVELS[n.level].includes(parentNode.level)) {
          missingParentLinks.push({
            id: n.id,
            level: n.level,
            name: n.name,
            governorateName: n.governorateName,
            parentId: pid,
            reason: `مستوى الأب غير متوافق (${parentNode.level})`,
          });
        }
      }
    }

    const indepCountry = detectIndependentCountryForNode(n);
    const effectiveCountry = indepCountry || resolveEffectiveCountry(n.country, n.governorateName);
    const dupKey = `${effectiveCountry}|${n.level}|${n.parentId || ''}|${normalizeArabicGeoKey(n.name)}`;
    const existingDup = dupKeyMap.get(dupKey);
    if (existingDup) {
      existingDup.count++;
      existingDup.nodeIds.push(n.id);
    } else {
      dupKeyMap.set(dupKey, {
        level: n.level,
        country: effectiveCountry,
        governorate: n.governorateName || '',
        name: n.name,
        count: 1,
        nodeIds: [n.id],
      });
    }

    if (indepCountry) {
      otherCountryEntries.push({
        id: n.id,
        level: n.level,
        name: n.name,
        storedCountry: (n.country || '').trim() || 'غير محدد',
        detectedCountry: indepCountry,
        linkedContactCount: links,
      });
      if (n.level === 'governorate' || n.level === 'district') {
        matchingTable.push({
          originalId: n.id,
          originalName: n.name,
          canonicalName: n.name,
          country: indepCountry,
          governorate: n.governorateName,
          level: n.level,
          category: 'other_country',
          linkedContactCount: links,
          recommendedAction: `إبقاء مستقل ضمن ${indepCountry} (لا يُدمج مع اليمن)`,
        });
      }
      continue;
    }

    if (effectiveCountry === 'اليمن') {
      yemenNodes.push(n);
    }
  }

  const duplicateGroupsAllLevels = Array.from(dupKeyMap.values()).filter((g) => g.count > 1);

  // Governorates stored under Yemen (strictly excluding independent Palestine/Djibouti/Jerusalem nodes)
  const storedGovGroups = new Map<
    string,
    { name: string; ids: string[]; linked: number; isAlias: boolean; rawNames: string[] }
  >();
  const matchedAliasGovernorates: GeoAliasMatchItem[] = [];

  for (const n of yemenNodes) {
    if (n.level !== 'governorate') continue;
    const raw = (n.name || n.governorateName || '').trim();
    const rawKey = normalizeArabicGeoKey(raw);
    if (!rawKey) continue;
    const canonicalFromAlias = officialGovByKey.has(rawKey)
      ? officialGovByKey.get(rawKey)!
      : normalizeGovernorateName(raw, 'اليمن');
    const canonicalKey = normalizeArabicGeoKey(canonicalFromAlias || raw);
    const isExactOfficial = officialGovByKey.has(rawKey);
    const isAliasOfficial = !isExactOfficial && officialGovByKey.has(canonicalKey);
    const matchKey = isAliasOfficial ? canonicalKey : rawKey;
    const links = countLinksForNode(n);

    const existing = storedGovGroups.get(matchKey);
    if (existing) {
      existing.ids.push(n.id);
      existing.linked += links;
      if (!existing.rawNames.includes(raw)) existing.rawNames.push(raw);
      if (isAliasOfficial) existing.isAlias = true;
    } else {
      storedGovGroups.set(matchKey, {
        name: isAliasOfficial ? canonicalFromAlias : raw,
        ids: [n.id],
        linked: links,
        isAlias: isAliasOfficial,
        rawNames: [raw],
      });
    }

    if (isAliasOfficial) {
      matchedAliasGovernorates.push({
        governorate: canonicalFromAlias,
        originalName: raw,
        canonicalName: canonicalFromAlias,
        nodeIds: [n.id],
        linkedContactCount: links,
      });
      matchingTable.push({
        originalId: n.id,
        originalName: raw,
        canonicalName: canonicalFromAlias,
        country: 'اليمن',
        governorate: canonicalFromAlias,
        level: 'governorate',
        category: 'alias_match',
        linkedContactCount: links,
        recommendedAction: 'اختلاف كتابة فقط — الاحتفاظ بالمعرّف الأصلي والربط المرجعي',
      });
    }
  }

  const missingGovernorates: string[] = [];
  for (const [gk, govName] of officialGovByKey.entries()) {
    if (!storedGovGroups.has(gk)) missingGovernorates.push(govName);
  }

  const extraGovernorates: Array<{ name: string; nodeIds: string[] }> = [];
  const duplicateGovernorates: Array<{ name: string; count: number; nodeIds: string[] }> = [];
  for (const [gk, group] of storedGovGroups.entries()) {
    if (!officialGovByKey.has(gk)) {
      extraGovernorates.push({ name: group.name, nodeIds: group.ids });
      const firstId = group.ids[0] || '';
      matchingTable.push({
        originalId: firstId,
        originalName: group.rawNames.join(' / '),
        canonicalName: 'غير مطابقة',
        country: 'اليمن',
        governorate: group.name,
        level: 'governorate',
        category: 'needs_review',
        linkedContactCount: group.linked,
        recommendedAction: 'مراجعة يدوية قبل أي تعديل أو حذف',
      });
    }
    if (group.ids.length > 1) {
      duplicateGovernorates.push({
        name: officialGovByKey.get(gk) || group.name,
        count: group.ids.length,
        nodeIds: group.ids,
      });
    }
  }

  // Districts stored under Yemen (distinguishing exact match, alias match, wrong governorate, and truly absent)
  const storedDistGroups = new Map<
    string,
    {
      governorate: string;
      name: string;
      ids: string[];
      linked: number;
      parentId: string;
      rawNames: string[];
      isAlias: boolean;
    }
  >();
  const matchedAliasDistricts: GeoAliasMatchItem[] = [];
  const aliasCoverageByOfficialKey = new Map<string, { id: string; name: string }>();

  for (const n of yemenNodes) {
    if (n.level !== 'district') continue;
    const rawGov = (n.governorateName || '').trim();
    const rawDist = (n.name || n.districtName || '').trim();
    const rawGovKey = normalizeArabicGeoKey(rawGov);
    const rawDistKey = normalizeArabicGeoKey(rawDist);
    if (!rawGovKey || !rawDistKey) continue;

    const canonicalGov = officialGovByKey.has(rawGovKey)
      ? officialGovByKey.get(rawGovKey)!
      : normalizeGovernorateName(rawGov, 'اليمن') || rawGov;
    const canonicalGovKey = normalizeArabicGeoKey(canonicalGov);
    const exactKey = `${rawGovKey}|${rawDistKey}`;
    const isExactOfficial = officialDistByKey.has(exactKey);

    const normalizedDist = isExactOfficial
      ? officialDistByKey.get(exactKey)!.name
      : normalizeDistrictName(rawDist, 'اليمن', canonicalGov);
    const canonicalDistKey = normalizeArabicGeoKey(normalizedDist || rawDist);
    const canonicalKey = `${canonicalGovKey}|${canonicalDistKey}`;
    const isAliasOfficial = !isExactOfficial && officialDistByKey.has(canonicalKey);
    const matchKey = isAliasOfficial ? canonicalKey : exactKey;
    const links = countLinksForNode(n);

    if (isAliasOfficial) {
      const ref = officialDistByKey.get(canonicalKey)!;
      aliasCoverageByOfficialKey.set(canonicalKey, { id: n.id, name: rawDist });
      matchedAliasDistricts.push({
        governorate: ref.governorate,
        originalName: rawDist,
        canonicalName: ref.name,
        nodeIds: [n.id],
        linkedContactCount: links,
      });
      matchingTable.push({
        originalId: n.id,
        originalName: `${rawGov} ← ${rawDist}`,
        canonicalName: `${ref.governorate} ← ${ref.name}`,
        country: 'اليمن',
        governorate: ref.governorate,
        level: 'district',
        category: 'alias_match',
        linkedContactCount: links,
        recommendedAction: 'اسم بديل / اختلاف كتابة — الإبقاء على المعرّف الأصلي',
      });
    }

    const existing = storedDistGroups.get(matchKey);
    if (existing) {
      existing.ids.push(n.id);
      existing.linked += links;
      if (!existing.rawNames.includes(rawDist)) existing.rawNames.push(rawDist);
      if (isAliasOfficial) existing.isAlias = true;
    } else {
      storedDistGroups.set(matchKey, {
        governorate: isAliasOfficial ? canonicalGov : rawGov,
        name: isAliasOfficial ? officialDistByKey.get(canonicalKey)!.name : rawDist,
        ids: [n.id],
        linked: links,
        parentId: n.parentId || '',
        rawNames: [rawDist],
        isAlias: isAliasOfficial,
      });
    }
  }

  const missingDistricts: Array<{ governorate: string; name: string }> = [];
  const missingDistrictsClassified: GeoMissingDistrictClassified[] = [];
  for (const [key, entry] of officialDistByKey.entries()) {
    const aliasHit = aliasCoverageByOfficialKey.get(key);
    if (aliasHit) {
      missingDistrictsClassified.push({
        governorate: entry.governorate,
        name: entry.name,
        status: 'present_under_alias',
        existingNodeId: aliasHit.id,
        existingName: aliasHit.name,
      });
      continue;
    }
    if (!storedDistGroups.has(key)) {
      missingDistricts.push(entry);
      missingDistrictsClassified.push({
        governorate: entry.governorate,
        name: entry.name,
        status: 'truly_absent',
      });
      matchingTable.push({
        originalId: 'غير مسجلة',
        originalName: '—',
        canonicalName: `${entry.governorate} ← ${entry.name}`,
        country: 'اليمن',
        governorate: entry.governorate,
        level: 'district',
        category: 'truly_absent',
        linkedContactCount: 0,
        recommendedAction: 'إضافة مرجعية مقترحة فقط بعد الموافقة وأخذ نسخة احتياطية',
      });
    }
  }

  const extraDistricts: Array<{ governorate: string; name: string; nodeIds: string[] }> = [];
  const unmatchedDistrictsReview: GeoDistrictReviewItem[] = [];
  const duplicateDistricts: Array<{
    governorate: string;
    name: string;
    count: number;
    nodeIds: string[];
  }> = [];

  for (const [key, group] of storedDistGroups.entries()) {
    if (!officialDistByKey.has(key)) {
      extraDistricts.push({
        governorate: group.governorate,
        name: group.name,
        nodeIds: group.ids,
      });

      const otherGovHit = findUniqueGovernorateByDistrict(group.name, [], [], 'اليمن');
      const otherGov = otherGovHit?.governorate || '';
      const isHierarchyMismatch =
        Boolean(otherGov) &&
        normalizeArabicGeoKey(otherGov) !== normalizeArabicGeoKey(group.governorate);

      const reviewItem: GeoDistrictReviewItem = isHierarchyMismatch
        ? {
            governorate: group.governorate,
            name: group.name,
            nodeIds: group.ids,
            linkedContactCount: group.linked,
            parentId: group.parentId,
            status: 'hierarchy_mismatch',
            suggestedGovernorate: otherGov,
            note: `المديرية معروفة رسمياً تحت محافظة «${otherGov}» وليس «${group.governorate}»`,
          }
        : {
            governorate: group.governorate,
            name: group.name,
            nodeIds: group.ids,
            linkedContactCount: group.linked,
            parentId: group.parentId,
            status: 'needs_review',
            note: 'قد تكون منطقة فرعية أو اسماً محلياً قديماً — لا تُحذف تلقائياً',
          };
      unmatchedDistrictsReview.push(reviewItem);
      matchingTable.push({
        originalId: group.ids[0] || '',
        originalName: `${group.governorate} ← ${group.rawNames.join(' / ')}`,
        canonicalName: isHierarchyMismatch ? `${otherGov} ← ${group.name}` : 'تحتاج مراجعة يدوية',
        country: 'اليمن',
        governorate: group.governorate,
        level: 'district',
        category: isHierarchyMismatch ? 'hierarchy_mismatch' : 'needs_review',
        linkedContactCount: group.linked,
        recommendedAction: isHierarchyMismatch
          ? `مراجعة ربطها بمحافظة ${otherGov} مع الحفاظ على الجهات المرتبطة`
          : 'الإبقاء كما هي وعرضها للمراجعة اليدوية',
      });
    }
    if (group.ids.length > 1) {
      const ref = officialDistByKey.get(key);
      duplicateDistricts.push({
        governorate: ref?.governorate || group.governorate,
        name: ref?.name || group.name,
        count: group.ids.length,
        nodeIds: group.ids,
      });
      matchingTable.push({
        originalId: group.ids.join('، '),
        originalName: `${group.governorate} ← ${group.name}`,
        canonicalName: `${ref?.governorate || group.governorate} ← ${ref?.name || group.name}`,
        country: 'اليمن',
        governorate: ref?.governorate || group.governorate,
        level: 'district',
        category: 'duplicate',
        linkedContactCount: group.linked,
        recommendedAction: `مراجعة التكرار (${group.ids.length} معرّفات) دون دمج أو حذف تلقائي`,
      });
    }
  }

  const actualStoredGovernorateCount = yemenNodes.filter((n) => n.level === 'governorate').length;
  const actualStoredDistrictCount = yemenNodes.filter((n) => n.level === 'district').length;

  let matchedGovernorateCount = 0;
  for (const gk of officialGovByKey.keys()) {
    if (storedGovGroups.has(gk)) matchedGovernorateCount++;
  }
  let matchedDistrictCount = 0;
  for (const dk of officialDistByKey.keys()) {
    if (storedDistGroups.has(dk) || aliasCoverageByOfficialKey.has(dk)) matchedDistrictCount++;
  }

  const needsReviewCount =
    extraGovernorates.length +
    unmatchedDistrictsReview.length +
    duplicateGovernorates.length +
    duplicateDistricts.length +
    missingParentLinks.length;

  const hasDifferences =
    missingGovernorates.length > 0 ||
    extraGovernorates.length > 0 ||
    duplicateGovernorates.length > 0 ||
    missingDistricts.length > 0 ||
    extraDistricts.length > 0 ||
    duplicateDistricts.length > 0 ||
    missingParentLinks.length > 0 ||
    matchedAliasGovernorates.length > 0 ||
    matchedAliasDistricts.length > 0 ||
    actualStoredGovernorateCount !== APPROVED_YEMEN_GOVERNORATE_COUNT ||
    actualStoredDistrictCount !== APPROVED_YEMEN_DISTRICT_COUNT;

  return {
    approvedGovernorateCount: APPROVED_YEMEN_GOVERNORATE_COUNT,
    actualStoredGovernorateCount,
    missingGovernorates,
    extraGovernorates,
    duplicateGovernorates,
    approvedDistrictCount: APPROVED_YEMEN_DISTRICT_COUNT,
    actualStoredDistrictCount,
    missingDistricts,
    extraDistricts,
    duplicateDistricts,
    hasDifferences,
    totalContacts: contacts.length,
    levelCounts,
    linkedCount,
    unlinkedCount,
    matchedGovernorateCount,
    matchedDistrictCount,
    needsReviewCount,
    otherCountryEntries,
    matchedAliasGovernorates,
    matchedAliasDistricts,
    unmatchedDistrictsReview,
    missingDistrictsClassified,
    missingParentLinks,
    duplicateGroupsAllLevels,
    matchingTable,
  };
}

export type CentralCascadeAddLevel = 'district' | 'sub_district' | 'village';

export interface DbCountrySummary {
  country: string;
  totalCount: number;
  govCount: number;
}

export function getDbCountriesSummary(geoNodes: GeoLocationNode[]): DbCountrySummary[] {
  const countsMap = new Map<string, { totalCount: number; govCount: number }>();
  for (const node of geoNodes) {
    const c = resolveEffectiveCountry(node.country, node.governorateName || node.name);
    const prev = countsMap.get(c) || { totalCount: 0, govCount: 0 };
    prev.totalCount += 1;
    if (node.level === 'governorate') prev.govCount += 1;
    countsMap.set(c, prev);
  }

  if (countsMap.size === 0) {
    return (COUNTRIES as readonly string[]).map((country) => ({
      country,
      totalCount: 0,
      govCount: 0,
    }));
  }

  const orderBias = new Map<string, number>((COUNTRIES as readonly string[]).map((c, idx) => [c, idx]));
  return Array.from(countsMap.entries())
    .map(([country, stats]) => ({
      country,
      totalCount: stats.totalCount,
      govCount: stats.govCount,
    }))
    .sort((a, b) => {
      const ia = orderBias.has(a.country) ? orderBias.get(a.country)! : 99;
      const ib = orderBias.has(b.country) ? orderBias.get(b.country)! : 99;
      if (ia !== ib) return ia - ib;
      return a.country.localeCompare(b.country, 'ar');
    });
}

export function filterCentralCascadeNodes(params: {
  geoNodes: GeoLocationNode[];
  index: GeoHierarchyFastIndex;
  country: string;
  level: 'governorate' | CentralCascadeAddLevel;
  parentNode?: GeoLocationNode | null;
  query: string;
}): GeoLocationNode[] {
  const targetCountry = normalizeCountryName(params.country) || params.country.trim();
  if (!targetCountry) return [];

  let candidates: GeoLocationNode[] = [];

  if (params.level === 'governorate') {
    candidates = params.geoNodes.filter(
      (n) =>
        n.level === 'governorate' &&
        resolveEffectiveCountry(n.country, n.governorateName || n.name) === targetCountry
    );
  } else if (params.level === 'district') {
    const parent = params.parentNode;
    if (!parent || parent.level !== 'governorate') return [];
    const byId = (params.index.childrenByParentId.get(parent.id) || []).filter(
      (c) => c.level === 'district'
    );
    const seenIds = new Set(byId.map((c) => c.id));
    const parentGovNorm = normalizeArabicGeoKey(
      normalizeGovernorateName(parent.governorateName || parent.name, targetCountry) ||
        parent.governorateName ||
        parent.name
    );
    candidates = [...byId];
    for (const n of params.geoNodes) {
      if (n.level !== 'district' || seenIds.has(n.id) || n.parentId) continue;
      if (resolveEffectiveCountry(n.country, n.governorateName || n.name) !== targetCountry) continue;
      const candGovNorm = normalizeArabicGeoKey(
        normalizeGovernorateName(n.governorateName || '', targetCountry) || n.governorateName || ''
      );
      if (candGovNorm && candGovNorm === parentGovNorm) {
        seenIds.add(n.id);
        candidates.push(n);
      }
    }
  } else if (params.level === 'sub_district') {
    const parent = params.parentNode;
    if (!parent || parent.level !== 'district') return [];
    const byId = (params.index.childrenByParentId.get(parent.id) || []).filter(
      (c) => c.level === 'sub_district'
    );
    const seenIds = new Set(byId.map((c) => c.id));
    const parentGovNorm = normalizeArabicGeoKey(
      normalizeGovernorateName(parent.governorateName || '', targetCountry) || parent.governorateName || ''
    );
    const parentDistNorm = normalizeArabicGeoKey(
      normalizeDistrictName(parent.name, targetCountry, parent.governorateName) || parent.name
    );
    candidates = [...byId];
    for (const n of params.geoNodes) {
      if (n.level !== 'sub_district' || seenIds.has(n.id) || n.parentId) continue;
      if (resolveEffectiveCountry(n.country, n.governorateName || n.name) !== targetCountry) continue;
      const candGovNorm = normalizeArabicGeoKey(
        normalizeGovernorateName(n.governorateName || '', targetCountry) || n.governorateName || ''
      );
      const candDistNorm = normalizeArabicGeoKey(
        normalizeDistrictName(n.districtName || '', targetCountry, n.governorateName) || n.districtName || ''
      );
      if (candGovNorm === parentGovNorm && candDistNorm === parentDistNorm) {
        seenIds.add(n.id);
        candidates.push(n);
      }
    }
  } else if (params.level === 'village') {
    const parent = params.parentNode;
    if (!parent || parent.level !== 'sub_district') return [];
    const byId = (params.index.childrenByParentId.get(parent.id) || []).filter(
      (c) => c.level === 'village'
    );
    const seenIds = new Set(byId.map((c) => c.id));
    const parentGovNorm = normalizeArabicGeoKey(
      normalizeGovernorateName(parent.governorateName || '', targetCountry) || parent.governorateName || ''
    );
    const parentDistNorm = normalizeArabicGeoKey(
      normalizeDistrictName(parent.districtName || '', targetCountry, parent.governorateName) ||
        parent.districtName ||
        ''
    );
    const parentSubNorm = normalizeArabicGeoKey(parent.name);
    candidates = [...byId];
    for (const n of params.geoNodes) {
      if (n.level !== 'village' || seenIds.has(n.id) || n.parentId) continue;
      if (resolveEffectiveCountry(n.country, n.governorateName || n.name) !== targetCountry) continue;
      const candGovNorm = normalizeArabicGeoKey(
        normalizeGovernorateName(n.governorateName || '', targetCountry) || n.governorateName || ''
      );
      const candDistNorm = normalizeArabicGeoKey(
        normalizeDistrictName(n.districtName || '', targetCountry, n.governorateName) || n.districtName || ''
      );
      const candSubNorm = normalizeArabicGeoKey(n.subDistrictName || '');
      if (
        candGovNorm === parentGovNorm &&
        candDistNorm === parentDistNorm &&
        candSubNorm === parentSubNorm
      ) {
        seenIds.add(n.id);
        candidates.push(n);
      }
    }
  }

  const rawTrim = params.query.trim();
  const qNorm = normalizeArabicGeoKey(rawTrim);
  const qRawLower = rawTrim.toLowerCase();

  const filtered = qNorm
    ? candidates.filter(
        (n) =>
          normalizeArabicGeoKey(n.name).includes(qNorm) ||
          n.id.toLowerCase().includes(qRawLower)
      )
    : [...candidates];

  filtered.sort((a, b) => {
    if (qNorm) {
      const na = normalizeArabicGeoKey(a.name);
      const nb = normalizeArabicGeoKey(b.name);
      const aExact = na === qNorm ? 0 : na.startsWith(qNorm) ? 1 : 2;
      const bExact = nb === qNorm ? 0 : nb.startsWith(qNorm) ? 1 : 2;
      if (aExact !== bExact) return aExact - bExact;
    }
    return a.name.localeCompare(b.name, 'ar');
  });

  return filtered;
}

export function findCentralSiblingDuplicate(
  geoNodes: GeoLocationNode[],
  level: CentralCascadeAddLevel,
  parentId: string,
  candidateName: string
): GeoLocationNode | undefined {
  const targetNorm = normalizeArabicGeoKey(candidateName);
  if (!targetNorm || !parentId) return undefined;
  return geoNodes.find(
    (n) =>
      n.level === level &&
      n.parentId === parentId &&
      normalizeArabicGeoKey(n.name) === targetNorm
  );
}

export function buildCentralChildNodeDraft(params: {
  country: string;
  level: CentralCascadeAddLevel;
  parentNode: GeoLocationNode;
  name: string;
  creatorUid: string;
  allNodes: GeoLocationNode[];
}): { node: GeoLocationNode } | { error: string } {
  const expectedParentLevelMap: Record<CentralCascadeAddLevel, GeoLocationLevel> = {
    district: 'governorate',
    sub_district: 'district',
    village: 'sub_district',
  };
  if (params.parentNode.level !== expectedParentLevelMap[params.level]) {
    return { error: 'المستوى الأب المحدد لا يتوافق مع مستوى السجل المراد إضافته.' };
  }

  const cleanName = params.name.trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!cleanName) {
    return { error: 'يرجى إدخال اسم السجل الجديد قبل الحفظ.' };
  }

  const targetNorm = normalizeArabicGeoKey(cleanName).slice(0, 120);
  if (!targetNorm) {
    return { error: 'الاسم المدخل غير صالح.' };
  }

  const duplicate = findCentralSiblingDuplicate(
    params.allNodes,
    params.level,
    params.parentNode.id,
    cleanName
  );
  if (duplicate) {
    return {
      error: `يوجد سجل مطابق بالفعل تحت «${params.parentNode.name}» (${duplicate.name} · ID: ${duplicate.id}).`,
    };
  }

  const now = Date.now();
  const country = normalizeCountryName(params.country) || params.country.trim() || DEFAULT_COUNTRY;
  const govName =
    params.parentNode.level === 'governorate'
      ? params.parentNode.name
      : params.parentNode.governorateName || '';
  const distName =
    params.level === 'district'
      ? cleanName
      : params.parentNode.level === 'district'
      ? params.parentNode.name
      : params.parentNode.districtName || '';
  const subName =
    params.level === 'sub_district'
      ? cleanName
      : params.parentNode.level === 'sub_district'
      ? params.parentNode.name
      : params.parentNode.subDistrictName || '';
  const vilName = params.level === 'village' ? cleanName : '';

  const nodeId = buildGeoNodeId(params.level, country, params.parentNode.id, targetNorm);
  if (params.allNodes.some((n) => n.id === nodeId)) {
    return { error: `المعرّف الناتج موجود مسبقاً تحت نفس الأب (${nodeId}).` };
  }

  const node: GeoLocationNode = {
    id: nodeId,
    level: params.level,
    name: cleanName,
    normalizedName: targetNorm,
    parentId: params.parentNode.id,
    country: country.slice(0, 100),
    governorateName: govName.slice(0, 100),
    ...(distName ? { districtName: distName.slice(0, 120) } : {}),
    ...(subName ? { subDistrictName: subName.slice(0, 120) } : {}),
    ...(vilName ? { villageName: vilName.slice(0, 120) } : {}),
    createdBy: params.creatorUid,
    createdAt: now,
    updatedAt: now,
  };

  return { node };
}
