import React, { useMemo, useRef, useState } from 'react';
import { analyzeContactInternalDuplicates } from '../services/addressDeduplication';
import { Icon } from './Icon';
import { EditLocationAltIcon } from './LocationIcons';
import {
  getDistrictsForLocation,
  getGovernoratesForCountry,
  getStreetsForLocation,
  getSubDistrictsForLocation,
  getVillagesForLocation,
  isDistrictValidForLocation,
  isSubDistrictValidForLocation,
  isVillageValidForLocation,
  normalizeArabicText,
  normalizeGovernorateName,
} from '../data/yemenData';
import { normalizeBatchNumber } from '../services/smartSearch';
import type {
  Contact,
  ContactCustomField,
  DistrictEntry,
  GeoLocationNode,
  UserRole,
} from '../types/contact';

interface ContactFormModalProps {
  initialContact: Contact | null;
  userRole?: UserRole;
  forceRequestMode?: boolean;
  customDistricts: DistrictEntry[];
  geoNodes?: GeoLocationNode[];
  contacts?: Contact[];
  onAddDistrict: (
    governorate: string,
    name: string,
    existingId?: string,
    country?: string,
    entryType?: 'district' | 'governorate'
  ) => Promise<void>;
  onSaveGeoHierarchy?: (loc: {
    country: string;
    governorate: string;
    district: string;
    subDistrict: string;
    village: string;
    street?: string;
    block?: string;
  }) => Promise<void>;
  onSave: (data: {
    name: string;
    batchNumber: string;
    country: string;
    governorate: string;
    district: string;
    subDistrict: string;
    village: string;
    street: string;
    block: string;
    phones: string[];
    customFields: ContactCustomField[];
  }) => Promise<void>;
  onCopiedToast?: (msg: string) => void;
  onClose: () => void;
}

const AMANAT_CAPITAL_NORM = normalizeArabicText('أمانة العاصمة');

function isAmanatCapitalGov(rawGov: string, rawCountry: string): boolean {
  const clean = rawGov.trim();
  if (!clean) return false;
  const canonical = normalizeGovernorateName(clean, rawCountry) || clean;
  return (
    normalizeArabicText(canonical) === AMANAT_CAPITAL_NORM ||
    normalizeArabicText(clean) === AMANAT_CAPITAL_NORM
  );
}

export const ContactFormModal: React.FC<ContactFormModalProps> = ({
  initialContact,
  userRole = 'user',
  forceRequestMode = false,
  customDistricts,
  geoNodes = [],
  contacts = [],
  onAddDistrict,
  onSaveGeoHierarchy,
  onSave,
  onClose,
}) => {
  const isEditMode = Boolean(initialContact);
  const isRegularUser = userRole === 'user';
  const isRequestMode = isRegularUser || forceRequestMode;

  // 1. Name (only required field)
  const [name, setName] = useState(initialContact?.name ?? '');

  // 2. Phones: Add starts completely empty (header + icon only); Edit loads all existing numbers
  const [phones, setPhones] = useState<string[]>(() =>
    initialContact?.phones && initialContact.phones.length > 0
      ? [...initialContact.phones]
      : []
  );
  const phoneInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  // 3. Address: Add starts collapsed (header + icon only); Edit starts open with all existing data
  const [isAddressOpen, setIsAddressOpen] = useState<boolean>(isEditMode);

  const country = initialContact?.country ?? '';

  const [governorate, setGovernorate] = useState(initialContact?.governorate ?? '');
  const [govSearchActive, setGovSearchActive] = useState(false);
  const [showGovSuggestions, setShowGovSuggestions] = useState(false);

  const [district, setDistrict] = useState(initialContact?.district ?? '');
  const [distSearchActive, setDistSearchActive] = useState(false);
  const [showDistrictSuggestions, setShowDistrictSuggestions] = useState(false);

  const [subDistrict, setSubDistrict] = useState(initialContact?.subDistrict ?? '');
  const [subSearchActive, setSubSearchActive] = useState(false);
  const [showSubSuggestions, setShowSubSuggestions] = useState(false);

  const [street, setStreet] = useState(initialContact?.street ?? '');
  const [streetSearchActive, setStreetSearchActive] = useState(false);
  const [showStreetSuggestions, setShowStreetSuggestions] = useState(false);

  const [village, setVillage] = useState(initialContact?.village ?? '');
  const [villageSearchActive, setVillageSearchActive] = useState(false);
  const [showVillageSuggestions, setShowVillageSuggestions] = useState(false);

  // Custom address fields
  const [customFields, setCustomFields] = useState<ContactCustomField[]>(() =>
    initialContact?.customFields
      ? initialContact.customFields.map((f) => ({ label: f.label, value: f.value }))
      : []
  );
  const [showCustomFieldCreator, setShowCustomFieldCreator] = useState(false);
  const [newCustomFieldLabel, setNewCustomFieldLabel] = useState('');
  const [newCustomFieldValue, setNewCustomFieldValue] = useState('');
  const [customFieldError, setCustomFieldError] = useState('');

  // Custom district inline correction
  const [editingDistrictName, setEditingDistrictName] = useState<string | null>(null);
  const [districtCorrectionText, setDistrictCorrectionText] = useState('');

  // 4. Batch Number: 41 | 40 | (any extra/existing) | بدون | +
  const [batchNumber, setBatchNumber] = useState(initialContact?.batchNumber ?? '');
  const [batchMode, setBatchMode] = useState<'buttons' | 'add'>('buttons');
  const [batchDraft, setBatchDraft] = useState('');
  const [customAddedBatches, setCustomAddedBatches] = useState<string[]>([]);

  const [errorMsg, setErrorMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const submittingRef = useRef(false);
  const [showInternalDupAlert, setShowInternalDupAlert] = useState(false);
  const [ignoredDupSignature, setIgnoredDupSignature] = useState<string | null>(null);

  const internalDupResult = useMemo(
    () =>
      analyzeContactInternalDuplicates({
        governorate,
        district,
        subDistrict,
        street,
        village,
        phones,
        customFields,
        social: initialContact?.social,
      }),
    [
      governorate,
      district,
      subDistrict,
      street,
      village,
      phones,
      customFields,
      initialContact?.social,
    ]
  );

  const showStreetInsteadOfSub = useMemo(
    () => isAmanatCapitalGov(governorate, country),
    [governorate, country]
  );

  // Batch options keep exact leading order: 41 | 40 | (any existing custom batches) | بدون | +
  const availableBatchOptions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const pushUnique = (raw: string) => {
      const clean = normalizeBatchNumber(raw);
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      list.push(clean);
    };
    pushUnique('41');
    pushUnique('40');
    for (const b of customAddedBatches) {
      pushUnique(b);
    }
    if (batchNumber.trim()) {
      pushUnique(batchNumber);
    }
    return list;
  }, [customAddedBatches, batchNumber]);

  const normalizedSelectedBatch = normalizeBatchNumber(batchNumber);

  const handleConfirmBatchDraft = () => {
    const norm = normalizeBatchNumber(batchDraft);
    if (!norm) {
      setErrorMsg('يرجى إدخال رقم الدفعة.');
      return;
    }
    if (availableBatchOptions.includes(norm)) {
      setErrorMsg(`رقم الدفعة «${norm}» موجود مسبقاً وتم تحديده.`);
      setBatchNumber(norm);
      setBatchMode('buttons');
      setBatchDraft('');
      return;
    }
    setErrorMsg('');
    setCustomAddedBatches((prev) => [...prev, norm]);
    setBatchNumber(norm);
    setBatchMode('buttons');
    setBatchDraft('');
  };

  // Governorate suggestions
  const availableGovernorates = useMemo(
    () => getGovernoratesForCountry(country, customDistricts, contacts, geoNodes),
    [country, customDistricts, contacts, geoNodes]
  );

  const filteredGovSuggestions = useMemo(() => {
    if (!govSearchActive) return availableGovernorates;
    const q = normalizeArabicText(governorate);
    if (!q) return availableGovernorates;
    return availableGovernorates.filter((g) => normalizeArabicText(g).includes(q));
  }, [availableGovernorates, governorate, govSearchActive]);

  const isGovernorateNew = useMemo(() => {
    const trimmed = governorate.trim();
    if (!trimmed || isRequestMode) return false;
    return !availableGovernorates.some(
      (g) => normalizeArabicText(g) === normalizeArabicText(trimmed)
    );
  }, [governorate, availableGovernorates, isRequestMode]);

  // District suggestions
  const availableDistricts = useMemo(
    () => getDistrictsForLocation(country, governorate, customDistricts, contacts, geoNodes),
    [country, governorate, customDistricts, contacts, geoNodes]
  );

  const filteredDistrictSuggestions = useMemo(() => {
    if (!distSearchActive) return availableDistricts;
    const q = normalizeArabicText(district);
    if (!q) return availableDistricts;
    return availableDistricts.filter((d) => normalizeArabicText(d).includes(q));
  }, [availableDistricts, district, distSearchActive]);

  const isDistrictCustomOrNew = useMemo(() => {
    const trimmed = district.trim();
    if (!trimmed || !governorate.trim() || isRequestMode) return false;
    return !availableDistricts.some(
      (d) => normalizeArabicText(d) === normalizeArabicText(trimmed)
    );
  }, [district, governorate, availableDistricts, isRequestMode]);

  // Sub-district suggestions
  const availableSubDistricts = useMemo(
    () => getSubDistrictsForLocation(country, governorate, district, contacts, geoNodes),
    [country, governorate, district, contacts, geoNodes]
  );

  const filteredSubSuggestions = useMemo(() => {
    if (!subSearchActive) return availableSubDistricts;
    const q = normalizeArabicText(subDistrict);
    if (!q) return availableSubDistricts;
    return availableSubDistricts.filter((s) => normalizeArabicText(s).includes(q));
  }, [availableSubDistricts, subDistrict, subSearchActive]);

  const isSubDistrictNew = useMemo(() => {
    const trimmed = subDistrict.trim();
    if (!trimmed || !governorate.trim() || !district.trim() || isRequestMode) return false;
    return !availableSubDistricts.some(
      (s) => normalizeArabicText(s) === normalizeArabicText(trimmed)
    );
  }, [subDistrict, governorate, district, availableSubDistricts, isRequestMode]);

  // Street suggestions (used when Amanat Al-Asimah is selected)
  const availableStreets = useMemo(
    () =>
      getStreetsForLocation(
        country,
        governorate,
        district,
        subDistrict,
        village,
        contacts,
        geoNodes
      ),
    [country, governorate, district, subDistrict, village, contacts, geoNodes]
  );

  const filteredStreetSuggestions = useMemo(() => {
    if (!streetSearchActive) return availableStreets;
    const q = normalizeArabicText(street);
    if (!q) return availableStreets;
    return availableStreets.filter((s) => normalizeArabicText(s).includes(q));
  }, [availableStreets, street, streetSearchActive]);

  // Village suggestions
  const availableVillages = useMemo(
    () => getVillagesForLocation(country, governorate, district, subDistrict, contacts, geoNodes),
    [country, governorate, district, subDistrict, contacts, geoNodes]
  );

  const filteredVillageSuggestions = useMemo(() => {
    if (!villageSearchActive) return availableVillages;
    const q = normalizeArabicText(village);
    if (!q) return availableVillages;
    return availableVillages.filter((v) => normalizeArabicText(v).includes(q));
  }, [availableVillages, village, villageSearchActive]);

  const isVillageNew = useMemo(() => {
    const trimmed = village.trim();
    if (
      !trimmed ||
      !governorate.trim() ||
      (!district.trim() && !subDistrict.trim()) ||
      isRequestMode
    ) {
      return false;
    }
    return !availableVillages.some(
      (v) => normalizeArabicText(v) === normalizeArabicText(trimmed)
    );
  }, [village, governorate, district, subDistrict, availableVillages, isRequestMode]);

  const handleGovernorateSelectOrChange = (newGov: string, fromSelection = false) => {
    setGovernorate(newGov);
    if (fromSelection) {
      setGovSearchActive(false);
      setShowGovSuggestions(false);
    } else {
      setGovSearchActive(true);
    }
    if (!isDistrictValidForLocation(country, newGov, district, customDistricts, contacts, geoNodes)) {
      setDistrict('');
      setSubDistrict('');
      setVillage('');
      setStreet('');
    } else if (
      !isSubDistrictValidForLocation(country, newGov, district, subDistrict, contacts, geoNodes)
    ) {
      setSubDistrict('');
      setVillage('');
      setStreet('');
    } else if (
      !isVillageValidForLocation(country, newGov, district, subDistrict, village, contacts, geoNodes)
    ) {
      setVillage('');
      setStreet('');
    }
  };

  const handleDistrictSelectOrChange = (newDist: string, fromSelection = false) => {
    setDistrict(newDist);
    if (fromSelection) {
      setDistSearchActive(false);
      setShowDistrictSuggestions(false);
    } else {
      setDistSearchActive(true);
    }
    if (
      !isSubDistrictValidForLocation(country, governorate, newDist, subDistrict, contacts, geoNodes)
    ) {
      setSubDistrict('');
      setVillage('');
      setStreet('');
    } else if (
      !isVillageValidForLocation(
        country,
        governorate,
        newDist,
        subDistrict,
        village,
        contacts,
        geoNodes
      )
    ) {
      setVillage('');
      setStreet('');
    }
  };

  const handleSubDistrictSelectOrChange = (newSub: string, fromSelection = false) => {
    setSubDistrict(newSub);
    if (fromSelection) {
      setSubSearchActive(false);
      setShowSubSuggestions(false);
    } else {
      setSubSearchActive(true);
    }
    if (
      !isVillageValidForLocation(country, governorate, district, newSub, village, contacts, geoNodes)
    ) {
      setVillage('');
      setStreet('');
    }
  };

  const inferCountryForGeoNode = () => '';

  const handleSaveNewGovernorate = async () => {
    const cleanGov = governorate.trim();
    if (!cleanGov || isRequestMode) return;
    const geoCountry = inferCountryForGeoNode();
    await onAddDistrict(cleanGov, cleanGov, undefined, geoCountry, 'governorate');
    if (onSaveGeoHierarchy) {
      await onSaveGeoHierarchy({
        country: geoCountry,
        governorate: cleanGov,
        district: '',
        subDistrict: '',
        village: '',
      });
    }
    setShowGovSuggestions(false);
    setGovSearchActive(false);
  };

  const handleSaveNewDistrict = async () => {
    const clean = district.trim();
    const cleanGov = governorate.trim();
    if (!clean || !cleanGov || isRequestMode) return;
    const geoCountry = inferCountryForGeoNode();
    await onAddDistrict(cleanGov, clean, undefined, geoCountry, 'district');
    if (onSaveGeoHierarchy) {
      await onSaveGeoHierarchy({
        country: geoCountry,
        governorate: cleanGov,
        district: clean,
        subDistrict: '',
        village: '',
      });
    }
    setShowDistrictSuggestions(false);
    setDistSearchActive(false);
  };

  const handleSaveNewSubDistrict = async () => {
    if (
      isRequestMode ||
      !onSaveGeoHierarchy ||
      !governorate.trim() ||
      !district.trim() ||
      !subDistrict.trim()
    ) {
      return;
    }
    await onSaveGeoHierarchy({
      country: inferCountryForGeoNode(),
      governorate: governorate.trim(),
      district: district.trim(),
      subDistrict: subDistrict.trim(),
      village: '',
    });
    setShowSubSuggestions(false);
    setSubSearchActive(false);
  };

  const handleSaveNewVillage = async () => {
    if (
      isRequestMode ||
      !onSaveGeoHierarchy ||
      !governorate.trim() ||
      (!district.trim() && !subDistrict.trim()) ||
      !village.trim()
    ) {
      return;
    }
    await onSaveGeoHierarchy({
      country: inferCountryForGeoNode(),
      governorate: governorate.trim(),
      district: district.trim(),
      subDistrict: subDistrict.trim(),
      village: village.trim(),
    });
    setShowVillageSuggestions(false);
    setVillageSearchActive(false);
  };

  const handleAddPhoneField = () => {
    const nextIdx = phones.length;
    setPhones((prev) => [...prev, '']);
    requestAnimationFrame(() => {
      phoneInputRefs.current[nextIdx]?.focus();
    });
  };

  const handleUpdatePhone = (idx: number, val: string) => {
    setPhones((prev) => prev.map((p, i) => (i === idx ? val : p)));
  };

  const handleDeletePhone = (idx: number) => {
    setPhones((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleToggleCustomFieldCreator = () => {
    setCustomFieldError('');
    setNewCustomFieldLabel('');
    setNewCustomFieldValue('');
    setShowCustomFieldCreator((v) => !v);
  };

  const handleConfirmAddCustomField = () => {
    const cleanLabel = newCustomFieldLabel.trim().slice(0, 120);
    const cleanValue = newCustomFieldValue.trim().slice(0, 500);
    if (!cleanLabel) {
      setCustomFieldError('يرجى إدخال قيمة الحقل.');
      return;
    }
    const normLabel = normalizeArabicText(cleanLabel) || cleanLabel.toLowerCase();
    const isDuplicate = customFields.some(
      (row) => (normalizeArabicText(row.label.trim()) || row.label.trim().toLowerCase()) === normLabel
    );
    if (isDuplicate) {
      setCustomFieldError(`الحقل «${cleanLabel}» موجود مسبقاً؛ يرجى استخدام اسم مختلف.`);
      return;
    }
    setCustomFieldError('');
    setCustomFields((prev) => [...prev, { label: cleanLabel, value: cleanValue }]);
    setNewCustomFieldLabel('');
    setNewCustomFieldValue('');
    setShowCustomFieldCreator(false);
  };

  const handleCorrectCustomDistrict = async () => {
    if (!editingDistrictName || !districtCorrectionText.trim() || isRequestMode) return;
    const match = customDistricts.find(
      (d) => d.governorate === governorate && d.name === editingDistrictName
    );
    await onAddDistrict(
      governorate,
      districtCorrectionText.trim(),
      match?.id,
      inferCountryForGeoNode(),
      'district'
    );
    setDistrict(districtCorrectionText.trim());
    setEditingDistrictName(null);
    setDistrictCorrectionText('');
  };

  const performSave = async (
    finalPhones: string[],
    cleanedCustomFields: ContactCustomField[],
    resolvedBatchNumber: string
  ) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        batchNumber: resolvedBatchNumber,
        country: isEditMode ? (initialContact?.country ?? '') : '',
        governorate: governorate.trim(),
        district: district.trim(),
        subDistrict: subDistrict.trim(),
        village: village.trim(),
        street: street.trim(),
        block: '',
        phones: finalPhones,
        customFields: cleanedCustomFields,
      });
      if (!isRequestMode && onSaveGeoHierarchy && governorate.trim()) {
        void onSaveGeoHierarchy({
          country: inferCountryForGeoNode(),
          governorate: governorate.trim(),
          district: district.trim(),
          subDistrict: subDistrict.trim(),
          village: village.trim(),
          street: street.trim(),
          block: '',
        });
      }
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ البيانات');
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  };

  const validateAndBuildDraft = () => {
    if (!name.trim()) {
      setErrorMsg('يرجى إدخال الاسم.');
      return null;
    }

    const finalPhones = phones.map((p) => p.trim()).filter(Boolean);

    const cleanedCustomFields: ContactCustomField[] = [];
    const seenCustomLabels = new Set<string>();
    for (const row of customFields) {
      const cleanLabel = row.label.trim().slice(0, 120);
      const cleanValue = row.value.trim().slice(0, 500);
      if (!cleanLabel) {
        setErrorMsg('يرجى إدخال اسم الحقل الإضافي أو حذفه.');
        return null;
      }
      const normLabel = normalizeArabicText(cleanLabel) || cleanLabel.toLowerCase();
      if (seenCustomLabels.has(normLabel)) {
        setErrorMsg(`اسم الحقل «${cleanLabel}» مكرر؛ يرجى استخدام أسماء حقول مميزة.`);
        return null;
      }
      seenCustomLabels.add(normLabel);
      cleanedCustomFields.push({ label: cleanLabel, value: cleanValue });
    }

    const resolvedBatchNumber =
      batchMode === 'add' && normalizeBatchNumber(batchDraft)
        ? normalizeBatchNumber(batchDraft)
        : batchNumber.trim();

    return { finalPhones, cleanedCustomFields, resolvedBatchNumber };
  };

  const handleRemoveInternalDuplicates = () => {
    if (internalDupResult.duplicatePhoneIndices.length > 0) {
      setPhones(internalDupResult.dedupedPhones);
    }
    if (internalDupResult.duplicateEmailFieldIndices.length > 0) {
      const dupIdxSet = new Set(internalDupResult.duplicateEmailFieldIndices);
      setCustomFields((prev) => prev.filter((_, idx) => !dupIdxSet.has(idx)));
    }
    if (internalDupResult.addressCandidate) {
      const next = internalDupResult.addressCandidate.proposedFields;
      setGovernorate(next.governorate);
      setDistrict(next.district);
      setSubDistrict(next.subDistrict);
      setStreet(next.street);
      setVillage(next.village);
    }
    setShowInternalDupAlert(false);
    setIgnoredDupSignature(null);
  };

  const handleIgnoreInternalDuplicates = async () => {
    setIgnoredDupSignature(internalDupResult.signature);
    setShowInternalDupAlert(false);
    const built = validateAndBuildDraft();
    if (!built) return;
    await performSave(built.finalPhones, built.cleanedCustomFields, built.resolvedBatchNumber);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const built = validateAndBuildDraft();
    if (!built) return;

    if (
      internalDupResult.hasDuplicates &&
      ignoredDupSignature !== internalDupResult.signature
    ) {
      setShowInternalDupAlert(true);
      if (internalDupResult.addressCandidate) {
        setIsAddressOpen(true);
      }
      return;
    }

    await performSave(built.finalPhones, built.cleanedCustomFields, built.resolvedBatchNumber);
  };

  const uniformFieldInputClass =
    'h-10 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-transparent pl-8 pr-3 text-sm focus:border-[#004D46] focus:outline-none';
  const uniformChevronClass =
    'absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 pt-2 sm:pt-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-4"
      dir="rtl"
    >
      <div
        data-anchor-max-width="580"
        className="h-auto w-[90vw] max-w-full mx-auto rounded-2xl border theme-surface shadow-xl flex flex-col max-h-[calc(100dvh-1.5rem-env(safe-area-inset-bottom))] sm:max-h-[90dvh] overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-6 border-b border-slate-200 dark:border-slate-700 px-5 sm:px-6 py-3.5 shrink-0">
          <h2 className="text-lg font-bold whitespace-nowrap">
            {isEditMode
              ? isRequestMode
                ? 'طلب تعديل جهة اتصال'
                : 'تعديل جهة اتصال'
              : isRequestMode
              ? 'إرسال طلب إضافة جهة اتصال'
              : 'إضافة جهة اتصال جديدة'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            data-tooltip="إغلاق"
            aria-label="إغلاق"
          >
            <Icon name="x" size={20} className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body (auto-fits content height when short, scrolls vertically when exceeding available viewport height) */}
        <form
          id="contact-form-modal-form"
          onSubmit={handleSubmit}
          noValidate
          className="p-4 sm:p-6 space-y-5 min-h-0 shrink overflow-y-auto overscroll-contain"
        >
          {isRequestMode && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
              {forceRequestMode ? (
                <>
                  عند الضغط على <strong>حفظ</strong> لن تتغير جهة الاتصال مباشرة، بل سيتم إرسال التعديلات كـ <strong>طلب تعديل</strong> إلى المشرف للمراجعة والاعتماد.
                </>
              ) : (
                <>
                  صلاحية الحساب الحالي هي <strong>مستخدم عادي</strong>: سيتم إرسال التغييرات كطلب مراجعة للمشرف لاعتمادها قبل تحديث الدليل العام.
                </>
              )}
            </div>
          )}

          {errorMsg && (
            <div className="rounded-lg border border-red-200 bg-red-50 dark:bg-red-950/30 dark:border-red-800 px-4 py-3 text-sm text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {showInternalDupAlert && internalDupResult.hasDuplicates && (
            <div
              role="alertdialog"
              aria-label="تنبيه تكرار داخل البطاقة"
              className="rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 space-y-2.5 text-xs sm:text-sm"
            >
              <div className="flex items-start gap-2 font-bold text-amber-900 dark:text-amber-200">
                <Icon name="alert-triangle" size={20} className="text-amber-600 shrink-0 mt-0.5" />
                <span>تم اكتشاف بيانات مكررة داخل هذه البطاقة:</span>
              </div>
              <ul className="list-disc pr-5 space-y-1 text-xs text-amber-900 dark:text-amber-200">
                {internalDupResult.duplicateSummaryLines.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleRemoveInternalDuplicates}
                  className="rounded-lg bg-[#004D46] px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                >
                  حذف المكرر
                </button>
                <button
                  type="button"
                  onClick={() => void handleIgnoreInternalDuplicates()}
                  className="rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 px-3.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-amber-100/60"
                >
                  تجاهل
                </button>
              </div>
            </div>
          )}

          {/* 1. Name */}
          <div>
            <label htmlFor="contact-name-input" className="block text-sm font-semibold mb-1.5">
              الاسم <span className="text-red-600">*</span>
            </label>
            <input
              id="contact-name-input"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (errorMsg) setErrorMsg('');
              }}
              maxLength={200}
              required
              placeholder="الاسم الكامل"
              className="h-10 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-transparent px-3 text-sm focus:border-[#004D46] focus:outline-none"
            />
          </div>

          {/* 2. Phone Number (Header + <Icon name="phone-plus" />; no handset, no trash, × only per row) */}
          <div className="border-t border-slate-200/70 dark:border-slate-700 pt-4">
            <div className={`flex items-center justify-between ${phones.length > 0 ? 'mb-3' : ''}`}>
              <h3 className="text-sm font-semibold">رقم الهاتف</h3>
              <button
                type="button"
                id="callPlusBtn"
                onClick={handleAddPhoneField}
                className="call-plus-btn inline-flex h-9 w-9 items-center justify-center rounded-xl bg-slate-50/70 dark:bg-slate-800/40 text-[#004D46] dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/30 active:scale-90 transition-all"
                title="إضافة رقم"
                data-tooltip="إضافة رقم"
                aria-label="إضافة رقم"
              >
                <Icon name="phone-plus" size={22} className="h-[22px] w-[22px] shrink-0" />
              </button>
            </div>

            {phones.length > 0 && (
              <div className="space-y-2.5">
                {phones.map((phone, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      ref={(el) => {
                        phoneInputRefs.current[idx] = el;
                      }}
                      type="tel"
                      dir="ltr"
                      value={phone}
                      onChange={(e) => handleUpdatePhone(idx, e.target.value)}
                      maxLength={40}
                      placeholder="أدخل رقم الهاتف"
                      className="h-10 min-w-0 flex-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-transparent px-3 text-sm font-mono-tabular text-right focus:border-[#004D46] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleDeletePhone(idx)}
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:bg-red-50 hover:text-red-600 hover:border-red-200 dark:hover:bg-red-950/30 active:scale-90 transition-all"
                      title="حذف الرقم"
                      data-tooltip="حذف الرقم"
                      aria-label={`حذف الرقم ${idx + 1}`}
                    >
                      <Icon name="x" size={20} className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 3. Hierarchical Address Section (Header + outline pin icon OUTSIDE box; box wraps expanded fields only) */}
          <div className="border-t border-slate-200/70 dark:border-slate-700 pt-4">
            <div className={`flex items-center justify-between gap-2 ${isAddressOpen ? 'mb-3' : ''}`}>
              <h3 className="text-sm font-semibold">العنوان</h3>
              <button
                type="button"
                onClick={() => setIsAddressOpen((v) => !v)}
                aria-label="إضافة عنوان"
                aria-expanded={isAddressOpen}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-50/70 dark:bg-slate-800/40 text-[#004D46] dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/30 active:scale-95 transition-all"
                title="إضافة حقل"
                data-tooltip="إضافة حقل"
              >
                <Icon name="plus" size={24} className="h-6 w-6" />
              </button>
            </div>

            {isAddressOpen && (
              <div className="space-y-4 rounded-xl border border-slate-200/80 dark:border-slate-700 p-3 sm:p-4">
                <div className="grid grid-cols-2 gap-2.5 sm:gap-4 sm:[&>div]:min-w-[11.5rem]">
                    {/* Row 1 Col 1: Governorate */}
                    <div className="relative min-w-0">
                      <label className="block text-xs font-medium theme-muted-text mb-1.5">
                        المحافظة
                      </label>
                      <div className="flex gap-1.5 min-w-0">
                        <div className="relative flex-1 min-w-0">
                          <input
                            type="text"
                            value={governorate}
                            onFocus={() => setGovSearchActive(false)}
                            onBlur={() => setTimeout(() => setShowGovSuggestions(false), 180)}
                            onChange={(e) => {
                              const val = e.target.value;
                              handleGovernorateSelectOrChange(val, false);
                              setShowGovSuggestions(Boolean(val.trim()));
                            }}
                            maxLength={100}
                            placeholder="اختر المحافظة"
                            className={uniformFieldInputClass}
                          />
                          {availableGovernorates.length > 0 && (
                            <button
                              type="button"
                              tabIndex={-1}
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setGovSearchActive(false);
                                setShowGovSuggestions((v) => !v);
                              }}
                              className={uniformChevronClass}
                              aria-label="عرض قائمة المحافظات"
                            >
                              <Icon name="chevron-down" size={20} className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                        {isGovernorateNew && (
                          <button
                            type="button"
                            onClick={handleSaveNewGovernorate}
                            className="h-10 rounded-lg border border-[#004D46] px-2 text-xs font-medium text-[#004D46] hover:bg-teal-50 whitespace-nowrap shrink-0"
                          >
                            حفظ
                          </button>
                        )}
                      </div>

                      {showGovSuggestions && filteredGovSuggestions.length > 0 && (
                        <div className="geo-suggest-list absolute mt-1 w-full rounded-lg border theme-surface shadow-lg">
                          {filteredGovSuggestions.map((gName) => (
                            <div
                              key={gName}
                              className="px-3 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                handleGovernorateSelectOrChange(gName, true);
                              }}
                            >
                              {gName}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Row 2 Col 1: District */}
                    <div className="relative min-w-0">
                      <label className="block text-xs font-medium theme-muted-text mb-1.5">
                        المديرية
                      </label>
                      <div className="flex gap-1.5 min-w-0">
                        <div className="relative flex-1 min-w-0">
                          <input
                            type="text"
                            value={district}
                            onFocus={() => setDistSearchActive(false)}
                            onBlur={() => setTimeout(() => setShowDistrictSuggestions(false), 180)}
                            onChange={(e) => {
                              const val = e.target.value;
                              handleDistrictSelectOrChange(val, false);
                              setShowDistrictSuggestions(Boolean(val.trim()));
                            }}
                            maxLength={120}
                            placeholder={availableDistricts.length > 0 ? 'اختر المديرية' : 'المديرية'}
                            className={uniformFieldInputClass}
                          />
                          {availableDistricts.length > 0 && (
                            <button
                              type="button"
                              tabIndex={-1}
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setDistSearchActive(false);
                                setShowDistrictSuggestions((v) => !v);
                              }}
                              className={uniformChevronClass}
                              aria-label="عرض قائمة المديريات"
                            >
                              <Icon name="chevron-down" size={20} className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                        {isDistrictCustomOrNew && (
                          <button
                            type="button"
                            onClick={handleSaveNewDistrict}
                            className="h-10 rounded-lg border border-[#004D46] px-2 text-xs font-medium text-[#004D46] hover:bg-teal-50 whitespace-nowrap shrink-0"
                          >
                            حفظ
                          </button>
                        )}
                      </div>

                      {showDistrictSuggestions && filteredDistrictSuggestions.length > 0 && (
                        <div className="geo-suggest-list absolute mt-1 w-full rounded-lg border theme-surface shadow-lg">
                          {filteredDistrictSuggestions.map((dName) => {
                            const isCustom =
                              !isRequestMode &&
                              customDistricts.some(
                                (cd) =>
                                  cd.entryType !== 'governorate' &&
                                  cd.governorate === governorate &&
                                  cd.name === dName
                              );
                            return (
                              <div
                                key={dName}
                                className="flex items-center justify-between px-3 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  handleDistrictSelectOrChange(dName, true);
                                }}
                              >
                                <span>{dName}</span>
                                {isCustom && (
                                  <button
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      setEditingDistrictName(dName);
                                      setDistrictCorrectionText(dName);
                                    }}
                                    className="p-1 text-[#004D46] hover:opacity-80"
                                  >
                                    <EditLocationAltIcon className="h-4 w-4 shrink-0" />
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {editingDistrictName && (
                        <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-slate-200 p-2">
                          <input
                            type="text"
                            value={districtCorrectionText}
                            onChange={(e) => setDistrictCorrectionText(e.target.value)}
                            className="flex-1 min-w-0 rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                          <button
                            type="button"
                            onClick={handleCorrectCustomDistrict}
                            className="rounded bg-[#004D46] px-2 py-1 text-xs text-white"
                          >
                            تصحيح
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingDistrictName(null)}
                            className="rounded border border-slate-300 px-2 py-1 text-xs"
                          >
                            إلغاء
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Row 2 Col 2: Sub-district/Area OR Street when Amanat Al-Asimah is chosen */}
                    {showStreetInsteadOfSub ? (
                      <div className="relative min-w-0">
                        <label className="block text-xs font-medium theme-muted-text mb-1.5">
                          الشارع
                        </label>
                        <div className="relative">
                          <input
                            type="text"
                            value={street}
                            onFocus={() => setStreetSearchActive(false)}
                            onBlur={() => setTimeout(() => setShowStreetSuggestions(false), 180)}
                            onChange={(e) => {
                              const val = e.target.value;
                              setStreet(val);
                              setStreetSearchActive(Boolean(val.trim()));
                              setShowStreetSuggestions(Boolean(val.trim()));
                            }}
                            maxLength={240}
                            placeholder="الشارع"
                            className={uniformFieldInputClass}
                          />
                          {availableStreets.length > 0 && (
                            <button
                              type="button"
                              tabIndex={-1}
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setStreetSearchActive(false);
                                setShowStreetSuggestions((v) => !v);
                              }}
                              className={uniformChevronClass}
                              aria-label="عرض قائمة الشوارع"
                            >
                              <Icon name="chevron-down" size={20} className="h-4 w-4" />
                            </button>
                          )}
                        </div>

                        {showStreetSuggestions && filteredStreetSuggestions.length > 0 && (
                          <div className="geo-suggest-list absolute mt-1 w-full rounded-lg border theme-surface shadow-lg">
                            {filteredStreetSuggestions.map((stName) => (
                              <div
                                key={stName}
                                className="px-3 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  setStreet(stName);
                                  setStreetSearchActive(false);
                                  setShowStreetSuggestions(false);
                                }}
                              >
                                {stName}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="relative min-w-0">
                        <label className="block text-xs font-medium theme-muted-text mb-1.5">
                          العزلة / المنطقة
                        </label>
                        <div className="flex gap-1.5 min-w-0">
                          <div className="relative flex-1 min-w-0">
                            <input
                              type="text"
                              value={subDistrict}
                              onFocus={() => setSubSearchActive(false)}
                              onBlur={() => setTimeout(() => setShowSubSuggestions(false), 180)}
                              onChange={(e) => {
                                const val = e.target.value;
                                handleSubDistrictSelectOrChange(val, false);
                                setShowSubSuggestions(Boolean(val.trim()));
                              }}
                              maxLength={120}
                              placeholder="العزلة / المنطقة"
                              className={uniformFieldInputClass}
                            />
                            {availableSubDistricts.length > 0 && (
                              <button
                                type="button"
                                tabIndex={-1}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  setSubSearchActive(false);
                                  setShowSubSuggestions((v) => !v);
                                }}
                                className={uniformChevronClass}
                                aria-label="عرض قائمة العزل والمناطق"
                              >
                                <Icon name="chevron-down" size={20} className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                          {isSubDistrictNew && onSaveGeoHierarchy && (
                            <button
                              type="button"
                              onClick={handleSaveNewSubDistrict}
                              className="h-10 rounded-lg border border-[#004D46] px-2 text-xs font-medium text-[#004D46] hover:bg-teal-50 whitespace-nowrap shrink-0"
                            >
                              حفظ
                            </button>
                          )}
                        </div>

                        {showSubSuggestions && filteredSubSuggestions.length > 0 && (
                          <div className="geo-suggest-list absolute mt-1 w-full rounded-lg border theme-surface shadow-lg">
                            {filteredSubSuggestions.map((sName) => (
                              <div
                                key={sName}
                                className="px-3 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  handleSubDistrictSelectOrChange(sName, true);
                                }}
                              >
                                {sName}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Row 3 Col 1: Village / Neighborhood */}
                    <div className="relative min-w-0">
                      <label className="block text-xs font-medium theme-muted-text mb-1.5">
                        القرية أو الحي أو الشارع
                      </label>
                      <div className="flex gap-1.5 min-w-0">
                        <div className="relative flex-1 min-w-0">
                          <input
                            type="text"
                            value={village}
                            onFocus={() => setVillageSearchActive(false)}
                            onBlur={() => setTimeout(() => setShowVillageSuggestions(false), 180)}
                            onChange={(e) => {
                              const val = e.target.value;
                              setVillage(val);
                              setVillageSearchActive(Boolean(val.trim()));
                              setShowVillageSuggestions(Boolean(val.trim()));
                            }}
                            maxLength={120}
                            placeholder="القرية/الحي"
                            className={uniformFieldInputClass}
                          />
                          {availableVillages.length > 0 && (
                            <button
                              type="button"
                              tabIndex={-1}
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setVillageSearchActive(false);
                                setShowVillageSuggestions((v) => !v);
                              }}
                              className={uniformChevronClass}
                              aria-label="عرض قائمة القرى والأحياء"
                            >
                              <Icon name="chevron-down" size={20} className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                        {isVillageNew && onSaveGeoHierarchy && (
                          <button
                            type="button"
                            onClick={handleSaveNewVillage}
                            className="h-10 rounded-lg border border-[#004D46] px-2 text-xs font-medium text-[#004D46] hover:bg-teal-50 whitespace-nowrap shrink-0"
                          >
                            حفظ
                          </button>
                        )}
                      </div>

                      {showVillageSuggestions && filteredVillageSuggestions.length > 0 && (
                        <div className="geo-suggest-list absolute mt-1 w-full rounded-lg border theme-surface shadow-lg">
                          {filteredVillageSuggestions.map((vName) => (
                            <div
                              key={vName}
                              className="px-3 py-2 text-sm hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setVillage(vName);
                                setVillageSearchActive(false);
                                setShowVillageSuggestions(false);
                              }}
                            >
                              {vName}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Row 3 Col 2: "عنوان جديد +" button + × close button when creator form is open */}
                    <div className="min-w-0 flex flex-col justify-end">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleToggleCustomFieldCreator}
                          className="h-10 flex-1 min-w-0 inline-flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#004D46]/60 bg-teal-50/40 dark:bg-teal-950/20 px-3 text-xs sm:text-sm font-semibold text-[#004D46] dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 active:scale-[0.98] transition-all whitespace-nowrap"
                        >
                          <span>عنوان جديد</span>
                          <Icon name="plus" size={20} className="h-4 w-4 shrink-0" />
                        </button>
                        {showCustomFieldCreator && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowCustomFieldCreator(false);
                              setCustomFieldError('');
                              setNewCustomFieldLabel('');
                              setNewCustomFieldValue('');
                            }}
                            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-90 transition-all"
                            title="إغلاق"
                            aria-label="إغلاق نموذج الحقل الجديد"
                          >
                            <Icon name="x" size={20} className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Mini Custom Field Creator Form */}
                  {showCustomFieldCreator && (
                    <div className="rounded-xl border border-teal-200 dark:border-teal-800/70 bg-teal-50/30 dark:bg-teal-950/20 p-3 space-y-2.5">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="min-w-0">
                          <input
                            id="new-custom-field-label"
                            type="text"
                            value={newCustomFieldLabel}
                            onChange={(e) => {
                              setNewCustomFieldLabel(e.target.value);
                              if (customFieldError) setCustomFieldError('');
                            }}
                            maxLength={120}
                            placeholder="قيمة الحقل"
                            aria-label="قيمة الحقل"
                            className="h-10 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 text-sm focus:border-[#004D46] focus:outline-none"
                          />
                        </div>
                        <div className="min-w-0">
                          <input
                            id="new-custom-field-value"
                            type="text"
                            value={newCustomFieldValue}
                            onChange={(e) => setNewCustomFieldValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleConfirmAddCustomField();
                              }
                            }}
                            maxLength={500}
                            placeholder="معلومات العنوان"
                            aria-label="معلومات العنوان"
                            className="h-10 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 text-sm focus:border-[#004D46] focus:outline-none"
                          />
                        </div>
                      </div>
                      {customFieldError && (
                        <div className="text-xs text-red-600 dark:text-red-400 font-medium">
                          {customFieldError}
                        </div>
                      )}
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={handleConfirmAddCustomField}
                          className="h-9 rounded-lg bg-[#004D46] px-4 text-xs sm:text-sm font-semibold text-white hover:opacity-90 active:scale-95 transition-all"
                        >
                          إضافة
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Added / Existing Custom Address Fields */}
                  {customFields.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-200/70 dark:border-slate-700">
                      {customFields.map((field, idx) => (
                        <div key={idx} className="min-w-0">
                          <label className="block text-xs font-medium theme-muted-text mb-1.5">
                            {field.label}
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={field.value}
                              onChange={(e) => {
                                const val = e.target.value;
                                setCustomFields((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, value: val } : row))
                                );
                              }}
                              maxLength={500}
                              className="h-10 min-w-0 flex-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-transparent px-3 text-sm focus:border-[#004D46] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setCustomFields((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:bg-red-50 hover:text-red-600 hover:border-red-200 dark:hover:bg-red-950/30 active:scale-90 transition-all"
                              title={`حذف ${field.label}`}
                              aria-label={`حذف ${field.label}`}
                            >
                              <Icon name="x" size={20} className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
          </div>

          {/* 4. Batch Number: Unified 4-segment flush rounded Segmented Control with thin vertical dividers */}
          <div className="border-t border-slate-200/70 dark:border-slate-700 pt-4">
            <label className="block text-sm font-semibold mb-2">رقم الدفعة</label>
            {batchMode === 'buttons' ? (
              <div
                role="group"
                aria-label="رقم الدفعة"
                className="h-11 w-full rounded-full border border-slate-300 dark:border-slate-600 theme-surface overflow-hidden"
              >
                <div className="flex h-full w-full items-stretch overflow-x-auto no-scrollbar">
                  {availableBatchOptions.map((b) => {
                    const isSelected = normalizedSelectedBatch === b;
                    return (
                      <button
                        key={b}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => {
                          setErrorMsg('');
                          setBatchNumber(b);
                        }}
                        className={`flex-1 basis-1/4 shrink-0 min-w-[4rem] h-full inline-flex items-center justify-center whitespace-nowrap border-s border-slate-300 dark:border-slate-600 first:border-s-0 px-2 text-sm font-semibold font-mono-tabular transition-colors active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#004D46]/40 ${
                          isSelected
                            ? 'bg-[#004D46] text-white'
                            : 'bg-transparent hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {b}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    aria-pressed={!normalizedSelectedBatch}
                    onClick={() => {
                      setErrorMsg('');
                      setBatchNumber('');
                    }}
                    className={`flex-1 basis-1/4 shrink-0 min-w-[4rem] h-full inline-flex items-center justify-center whitespace-nowrap border-s border-slate-300 dark:border-slate-600 px-2 text-sm font-semibold transition-colors active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#004D46]/40 ${
                      !normalizedSelectedBatch
                        ? 'bg-[#004D46] text-white'
                        : 'bg-transparent hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    بدون
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg('');
                      setBatchDraft('');
                      setBatchMode('add');
                    }}
                    title="إضافة دفعة جديدة"
                    aria-label="إضافة دفعة جديدة"
                    className="flex-1 basis-1/4 shrink-0 min-w-[4rem] h-full inline-flex items-center justify-center whitespace-nowrap border-s border-slate-300 dark:border-slate-600 px-2 text-[#004D46] hover:bg-teal-50 dark:hover:bg-teal-950/30 transition-colors active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#004D46]/40"
                  >
                    <Icon name="plus" size={20} className="h-4 w-4 shrink-0" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex h-11 w-full items-center gap-1.5 rounded-full border border-[#004D46] theme-surface px-2.5 overflow-hidden">
                <input
                  type="text"
                  value={batchDraft}
                  onChange={(e) => setBatchDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleConfirmBatchDraft();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setBatchMode('buttons');
                      setBatchDraft('');
                    }
                  }}
                  maxLength={64}
                  autoFocus
                  placeholder="رقم الدفعة الجديدة"
                  className="min-w-0 flex-1 bg-transparent px-2 text-sm font-mono-tabular focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleConfirmBatchDraft}
                  title="تأكيد رقم الدفعة"
                  aria-label="تأكيد رقم الدفعة"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#004D46] text-white hover:opacity-90"
                >
                  <Icon name="check" size={20} className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBatchMode('buttons');
                    setBatchDraft('');
                  }}
                  title="إلغاء"
                  aria-label="إلغاء"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-200 dark:border-slate-600 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Icon name="x" size={20} className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </form>

        {/* 5. Sticky Control Buttons Footer (always visible above Android bottom bar) */}
        <div className="shrink-0 flex items-center justify-end gap-3 border-t border-slate-200 dark:border-slate-700 theme-surface px-5 sm:px-6 pt-3.5 pb-[max(0.9rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-lg border border-slate-300 dark:border-slate-600 px-5 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            إلغاء
          </button>
          <button
            type="submit"
            form="contact-form-modal-form"
            disabled={saving}
            className="h-10 rounded-lg bg-[#004D46] px-6 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60 transition-opacity"
          >
            {saving
              ? forceRequestMode
                ? 'جارٍ الإرسال...'
                : 'جارٍ الحفظ...'
              : forceRequestMode
              ? 'حفظ'
              : isRegularUser
              ? isEditMode
                ? 'إرسال طلب التعديل'
                : 'إرسال طلب الإضافة'
              : 'حفظ'}
          </button>
        </div>
      </div>
    </div>
  );
};
