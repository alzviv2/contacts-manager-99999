import React, { useMemo, useState } from 'react';
import { Icon } from './Icon';
import { SettingsBackButton } from './SettingsBackButton';
import {
  getDisplayCountryName,
  getDistrictsForLocation,
  getGovernoratesForCountry,
  getSubDistrictsForLocation,
  getVillagesForLocation,
  isDistrictValidForLocation,
  isSubDistrictValidForLocation,
  isVillageValidForLocation,
  normalizeArabicText,
  normalizeCountryName,
  normalizeGovernorateName,
} from '../data/yemenData';
import {
  MAX_IMPORT_FILE_SIZE_BYTES,
  buildSmartImportPlan,
  computeMergedContactFields,
  decodeTextBuffer,
  detectVcfMetadata,
  parseImportFile,
  parseSelectedWorksheets,
  readExcelWorksheets,
  recalculatePlanSummary,
  type ConfirmedGeoField,
  type ImportMode,
  type ImportPlanItem,
  type ImportPlanSummary,
  type ImportRowAction,
  type ImportUpdateStrategy,
  type InvalidImportRowReason,
  type ParsedImportRecord,
  type ParsedWorksheet,
  type VcfDetectedMetadata,
  type WorksheetConfig,
} from '../services/importEngine';
import {
  commitSmartImportBatch,
  fetchAllContactsFromFirestore,
  type ImportCommitReport,
} from '../services/firestoreService';
import type { Contact, GeoLocationNode, UserAccount } from '../types/contact';

function formatFourPartAddress(loc: {
  country?: string;
  governorate?: string;
  district?: string;
  subDistrict?: string;
  village?: string;
  street?: string;
}): string {
  return [
    getDisplayCountryName(loc.country, loc.governorate),
    loc.governorate,
    loc.district,
    loc.subDistrict,
    loc.village,
    loc.street,
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .filter((v, idx, arr) => idx === 0 || v !== arr[idx - 1])
    .join(' / ');
}

const IMPORT_FORMAT_LABELS = ['إكسل', 'جداول نصية', 'بطاقات اتصال'] as const;

interface ImportModalProps {
  account: UserAccount;
  existingContacts: Contact[];
  geoNodes?: GeoLocationNode[];
  onImportedContacts?: (saved: Contact[]) => void;
  onClose: () => void;
  onBack?: () => void;
}

export const ImportModal: React.FC<ImportModalProps> = ({
  account,
  existingContacts,
  geoNodes = [],
  onImportedContacts,
  onClose,
  onBack,
}) => {
  const [importMode, setImportMode] = useState<ImportMode>('bulk');
  const [batchNumber, setBatchNumber] = useState('');
  const [strategy, setStrategy] = useState<ImportUpdateStrategy>('merge');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  // Multi-worksheet Excel state
  const [worksheets, setWorksheets] = useState<ParsedWorksheet[]>([]);
  const [sheetConfigs, setSheetConfigs] = useState<WorksheetConfig[]>([]);
  const [activeSheetTab, setActiveSheetTab] = useState<string>('ALL');

  // Authoritative Firestore snapshot used for duplicate check
  const [firestoreContacts, setFirestoreContacts] = useState<Contact[]>(existingContacts);
  const [parsedRecords, setParsedRecords] = useState<ParsedImportRecord[] | null>(null);
  const [items, setItems] = useState<ImportPlanItem[]>([]);
  const [inFileDupes, setInFileDupes] = useState(0);
  const [invalidRows, setInvalidRows] = useState<InvalidImportRowReason[]>([]);
  const [loadingParse, setLoadingParse] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [filterView, setFilterView] = useState<'all' | ImportRowAction>('all');
  const [preSkipActions, setPreSkipActions] = useState<Record<number, ImportRowAction>>({});
  const [errorMsg, setErrorMsg] = useState('');
  const [firestoreWarning, setFirestoreWarning] = useState('');
  const [vcfInfo, setVcfInfo] = useState<VcfDetectedMetadata | null>(null);
  const [importReport, setImportReport] = useState<ImportCommitReport | null>(null);

  const summary: ImportPlanSummary | null = useMemo(() => {
    if (!parsedRecords) return null;
    return recalculatePlanSummary(items, undefined, inFileDupes);
  }, [parsedRecords, items, inFileDupes]);

  const rebuildPlanFromWorksheets = (
    wsList: ParsedWorksheet[],
    cfgList: WorksheetConfig[],
    liveContacts: Contact[],
    modeToUse: ImportMode,
    globalBatch: string,
    stratToUse: ImportUpdateStrategy
  ) => {
    const selectedSheets = cfgList.filter((c) => c.selected);
    if (selectedSheets.length === 0) {
      setParsedRecords([]);
      setItems([]);
      setInFileDupes(0);
      setInvalidRows([]);
      return;
    }

    const collectedInvalid: InvalidImportRowReason[] = [];
    const parsed = parseSelectedWorksheets(
      wsList,
      cfgList,
      modeToUse,
      globalBatch,
      'raw',
      collectedInvalid
    );
    setInvalidRows(collectedInvalid);

    if (parsed.length === 0) {
      setParsedRecords([]);
      setItems([]);
      setInFileDupes(0);
      return;
    }

    const plan = buildSmartImportPlan(parsed, liveContacts, stratToUse);
    setParsedRecords(parsed);
    setItems(plan.items);
    setInFileDupes(plan.inFileDuplicateCount);
  };

  const reparseNonExcelWithCachedContacts = async (
    file: File,
    liveContacts: Contact[],
    modeToUse: ImportMode,
    batchToUse: string,
    stratToUse: ImportUpdateStrategy
  ) => {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext === 'vcf' || ext === 'vcard') {
      const buf = await file.arrayBuffer();
      setVcfInfo(detectVcfMetadata(decodeTextBuffer(buf)));
    } else {
      setVcfInfo(null);
    }

    const collectedInvalid: InvalidImportRowReason[] = [];
    const parsed = await parseImportFile(
      file,
      modeToUse,
      batchToUse.trim(),
      'raw',
      collectedInvalid
    );
    setInvalidRows(collectedInvalid);
    if (parsed.length === 0) {
      setErrorMsg(
        'الملف المرفق لا يحتوي على بيانات جهات اتصال صالحة (تأكد من وجود حقول جهات الاتصال مثل الاسم ورقم الهاتف).'
      );
      setParsedRecords(null);
      setItems([]);
      setInFileDupes(0);
      return;
    }
    const plan = buildSmartImportPlan(parsed, liveContacts, stratToUse);
    setParsedRecords(parsed);
    setItems(plan.items);
    setInFileDupes(plan.inFileDuplicateCount);
  };

  const handleAnalyzeFile = async (
    file: File,
    modeToUse = importMode,
    stratToUse = strategy
  ) => {
    setErrorMsg('');
    setFirestoreWarning('');
    setImportReport(null);
    setActiveSheetTab('ALL');
    setFilterView('all');
    setPreSkipActions({});
    setInvalidRows([]);

    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!['xlsx', 'csv', 'vcf', 'vcard'].includes(ext)) {
      setErrorMsg('صيغة الملف غير مدعومة؛ الصيغ المعتمدة للاستيراد هي: إكسل وجداول نصية وبطاقات اتصال فقط.');
      setSelectedFile(null);
      setWorksheets([]);
      setSheetConfigs([]);
      setParsedRecords(null);
      setItems([]);
      return;
    }

    if (file.size > MAX_IMPORT_FILE_SIZE_BYTES) {
      const maxMb = Math.round(MAX_IMPORT_FILE_SIZE_BYTES / (1024 * 1024));
      setErrorMsg(`حجم الملف يتجاوز الحد الأقصى المسموح به للاستيراد (${maxMb} ميجابايت).`);
      return;
    }

    const isExcel = ext === 'xlsx';

    if (!isExcel && modeToUse === 'batch' && !batchNumber.trim()) {
      setErrorMsg('يرجى إدخال رقم الدفعة عند اختيار الاستيراد حسب الدفعة.');
      return;
    }

    setLoadingParse(true);
    try {
      // Check all current records in Firestore before building the import plan
      let liveContacts = existingContacts;
      if (navigator.onLine) {
        try {
          liveContacts = await fetchAllContactsFromFirestore();
          setFirestoreContacts(liveContacts);
        } catch (fsErr) {
          setFirestoreContacts(existingContacts);
          setFirestoreWarning(
            `تنبيه: تعذر جلب القائمة المباشرة من السحابة (${fsErr instanceof Error ? fsErr.message : 'خطأ اتصال'}) — تم الفحص مقابل ${existingContacts.length} سجل محلي.`
          );
        }
      }

      if (isExcel) {
        setVcfInfo(null);
        const extracted = await readExcelWorksheets(file);
        if (extracted.length === 0) {
          setErrorMsg('لم يتم العثور على أي صفحات عمل في ملف إكسل.');
          setWorksheets([]);
          setSheetConfigs([]);
          setParsedRecords(null);
          setItems([]);
          return;
        }

        const initialConfigs: WorksheetConfig[] = extracted.map((ws) => ({
          sheetName: ws.sheetName,
          selected: ws.detectedRecordCount > 0,
          batchSource: modeToUse === 'batch' ? 'sheet_override' : 'records',
          sheetBatchNumber: batchNumber.trim(),
        }));
        setWorksheets(extracted);
        setSheetConfigs(initialConfigs);

        if (extracted.every((ws) => ws.detectedRecordCount === 0)) {
          setErrorMsg(
            'الملف المرفق لا يحتوي على بيانات جهات اتصال صالحة (تأكد من وجود عمود الاسم وأرقام الهواتف أو الدفعة أو العنوان).'
          );
        }

        rebuildPlanFromWorksheets(
          extracted,
          initialConfigs,
          liveContacts,
          modeToUse,
          batchNumber.trim(),
          stratToUse
        );
      } else {
        setWorksheets([]);
        setSheetConfigs([]);
        await reparseNonExcelWithCachedContacts(
          file,
          liveContacts,
          modeToUse,
          batchNumber,
          stratToUse
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر قراءة الملف المختار.');
    } finally {
      setLoadingParse(false);
    }
  };

  const handleUpdateSheetConfig = (
    sheetName: string,
    updater: (cfg: WorksheetConfig) => WorksheetConfig
  ) => {
    const nextConfigs = sheetConfigs.map((cfg) =>
      cfg.sheetName === sheetName ? updater(cfg) : cfg
    );
    setSheetConfigs(nextConfigs);
    if (
      activeSheetTab !== 'ALL' &&
      !nextConfigs.some((c) => c.sheetName === activeSheetTab && c.selected)
    ) {
      setActiveSheetTab('ALL');
    }
    rebuildPlanFromWorksheets(
      worksheets,
      nextConfigs,
      firestoreContacts,
      importMode,
      batchNumber.trim(),
      strategy
    );
  };

  const handleSelectAllSheets = (selected: boolean) => {
    const nextConfigs = sheetConfigs.map((cfg) => ({
      ...cfg,
      selected: selected ? true : false,
    }));
    setSheetConfigs(nextConfigs);
    if (!selected) setActiveSheetTab('ALL');
    rebuildPlanFromWorksheets(
      worksheets,
      nextConfigs,
      firestoreContacts,
      importMode,
      batchNumber.trim(),
      strategy
    );
  };

  const handleStrategyChange = (nextStrategy: ImportUpdateStrategy) => {
    setStrategy(nextStrategy);
    if (parsedRecords && parsedRecords.length > 0) {
      const plan = buildSmartImportPlan(parsedRecords, firestoreContacts, nextStrategy);
      setItems(plan.items);
      setInFileDupes(plan.inFileDuplicateCount);
    }
  };

  const handleGlobalModeOrBatchChange = (nextMode: ImportMode, nextBatch: string) => {
    setImportMode(nextMode);
    setBatchNumber(nextBatch);
    if (worksheets.length > 0) {
      const syncedConfigs: WorksheetConfig[] = sheetConfigs.map((cfg) => ({
        ...cfg,
        batchSource: nextMode === 'batch' ? 'sheet_override' : 'records',
        sheetBatchNumber:
          nextMode === 'batch' && !cfg.sheetBatchNumber.trim()
            ? nextBatch.trim()
            : cfg.sheetBatchNumber,
      }));
      setSheetConfigs(syncedConfigs);
      rebuildPlanFromWorksheets(
        worksheets,
        syncedConfigs,
        firestoreContacts,
        nextMode,
        nextBatch.trim(),
        strategy
      );
    } else if (selectedFile && parsedRecords && !(nextMode === 'batch' && !nextBatch.trim())) {
      void reparseNonExcelWithCachedContacts(
        selectedFile,
        firestoreContacts,
        nextMode,
        nextBatch,
        strategy
      );
    }
  };

  const updateItemRow = (idx: number, updater: (item: ImportPlanItem) => ImportPlanItem) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? updater(it) : it)));
  };

  const handleSelectCandidate = (itemIndex: number, contactId: string) => {
    updateItemRow(itemIndex, (item) => {
      if (contactId === '__NEW__') {
        const merged = computeMergedContactFields(null, item.record, strategy);
        return {
          ...item,
          matchedContact: null,
          action: 'create',
          reason: 'إنشاء سجل جديد بناءً على المراجعة اليدوية',
          mergedPreview: {
            name: merged.name,
            batchNumber: merged.batchNumber,
            country: merged.country,
            governorate: merged.governorate,
            district: merged.district,
            subDistrict: merged.subDistrict,
            village: merged.village,
            street: merged.street,
            block: '',
            phones: merged.phones,
            addedPhonesCount: merged.addedPhonesCount,
            ...(merged.social ? { social: merged.social } : {}),
            customFields: merged.customFields,
          },
        };
      }
      if (contactId === '__SKIP__') {
        return { ...item, action: 'skip', reason: 'تم التخطي يدوياً' };
      }
      const chosen = item.candidates.find((c) => c.contact.id === contactId)?.contact || null;
      if (!chosen) return item;
      const merged = computeMergedContactFields(chosen, item.record, strategy);
      return {
        ...item,
        matchedContact: chosen,
        action: merged.hasAnyChange ? 'update' : 'unchanged',
        reason: 'تم اختيار السجل للمطابقة يدوياً',
        mergedPreview: {
          name: merged.name,
          batchNumber: merged.batchNumber,
          country: merged.country,
          governorate: merged.governorate,
          district: merged.district,
          subDistrict: merged.subDistrict,
          village: merged.village,
          street: merged.street,
          block: '',
          phones: merged.phones,
          addedPhonesCount: merged.addedPhonesCount,
          ...(merged.social ? { social: merged.social } : {}),
          customFields: merged.customFields,
        },
      };
    });
  };

  const handleEditItemAddress = (
    itemIndex: number,
    field: 'country' | 'governorate' | 'district' | 'subDistrict' | 'village' | 'street',
    value: string
  ) => {
    updateItemRow(itemIndex, (item) => {
      let nextCountry = item.record.country;
      let nextGov = item.record.governorate;
      let nextDist = item.record.district;
      let nextSubDist = item.record.subDistrict;
      let nextVillage = item.record.village;
      let nextStreet = item.record.street;

      if (field === 'country') {
        nextCountry = value;
        const normCountry = normalizeCountryName(value);
        if (normCountry && nextGov.trim()) {
          const validGovs = getGovernoratesForCountry(normCountry, [], firestoreContacts, geoNodes);
          const matchesGov = validGovs.some(
            (g) =>
              normalizeArabicText(g) ===
              normalizeArabicText(normalizeGovernorateName(nextGov, normCountry) || nextGov)
          );
          if (!matchesGov) {
            nextGov = '';
            nextDist = '';
            nextSubDist = '';
            nextVillage = '';
          }
        }
      } else if (field === 'governorate') {
        nextGov = value;
        if (
          nextDist.trim() &&
          !isDistrictValidForLocation(nextCountry, value, nextDist, [], firestoreContacts, geoNodes)
        ) {
          nextDist = '';
          nextSubDist = '';
          nextVillage = '';
        }
      } else if (field === 'district') {
        nextDist = value;
        if (
          nextSubDist.trim() &&
          !isSubDistrictValidForLocation(
            nextCountry,
            nextGov,
            value,
            nextSubDist,
            firestoreContacts,
            geoNodes
          )
        ) {
          nextSubDist = '';
          nextVillage = '';
        }
      } else if (field === 'subDistrict') {
        nextSubDist = value;
        if (
          nextVillage.trim() &&
          !isVillageValidForLocation(
            nextCountry,
            nextGov,
            nextDist,
            value,
            nextVillage,
            firestoreContacts,
            geoNodes
          )
        ) {
          nextVillage = '';
        }
      } else if (field === 'village') {
        nextVillage = value;
      } else if (field === 'street') {
        nextStreet = value;
      }

      const nextRecord: ParsedImportRecord = {
        ...item.record,
        country: nextCountry,
        governorate: nextGov,
        district: nextDist,
        subDistrict: nextSubDist,
        village: nextVillage,
        street: nextStreet,
        block: '',
        addressNeedsReview: false,
      };
      const merged = computeMergedContactFields(item.matchedContact, nextRecord, strategy);
      const nextAction: ImportRowAction =
        item.action === 'skip'
          ? 'skip'
          : item.matchedContact
          ? merged.hasAnyChange
            ? 'update'
            : 'unchanged'
          : item.candidates.length > 0
          ? 'review'
          : 'create';

      return {
        ...item,
        record: nextRecord,
        action: nextAction,
        mergedPreview: {
          name: merged.name,
          batchNumber: merged.batchNumber,
          country: merged.country,
          governorate: merged.governorate,
          district: merged.district,
          subDistrict: merged.subDistrict,
          village: merged.village,
          street: merged.street,
          block: '',
          phones: merged.phones,
          addedPhonesCount: merged.addedPhonesCount,
          ...(merged.social ? { social: merged.social } : {}),
          customFields: merged.customFields,
        },
      };
    });
  };

  const applyConfirmedLocationOnItem = (
    item: ImportPlanItem,
    level: ConfirmedGeoField
  ): ImportPlanItem => {
    const rawLoc = (item.record.unconfirmedLocationText || '').trim();
    if (!rawLoc) return item;

    let nextGov = item.record.governorate;
    let nextDist = item.record.district;
    let nextSubDist = item.record.subDistrict;
    let nextVillage = item.record.village;
    let nextRawAddress = item.record.rawAddress;

    if (level === 'governorate') {
      nextGov = rawLoc;
    } else if (level === 'district') {
      nextDist = rawLoc;
    } else if (level === 'subDistrict') {
      nextSubDist = rawLoc;
    } else if (level === 'village') {
      nextVillage = rawLoc;
    } else if (level === 'keep_unclassified') {
      if (!nextRawAddress.includes(rawLoc)) {
        nextRawAddress = [nextRawAddress, rawLoc].filter(Boolean).join(' - ');
      }
    }

    const nextRecord: ParsedImportRecord = {
      ...item.record,
      governorate: nextGov,
      district: nextDist,
      subDistrict: nextSubDist,
      village: nextVillage,
      rawAddress: nextRawAddress,
      confirmedLocationLevel: level,
      addressNeedsReview: false,
    };
    const merged = computeMergedContactFields(item.matchedContact, nextRecord, strategy);
    const nextAction: ImportRowAction =
      item.action === 'skip'
        ? 'skip'
        : item.matchedContact
        ? merged.hasAnyChange
          ? 'update'
          : 'unchanged'
        : item.candidates.length > 0
        ? 'review'
        : 'create';

    const levelLabel =
      level === 'subDistrict'
        ? 'عزلة / منطقة'
        : level === 'village'
        ? 'قرية / حي'
        : level === 'district'
        ? 'مديرية'
        : level === 'governorate'
        ? 'محافظة'
        : 'النص الأصلي دون تصنيف هرمي';

    return {
      ...item,
      record: nextRecord,
      action: nextAction,
      reason: `تم تأكيد تصنيف «${rawLoc}» كـ (${levelLabel})`,
      mergedPreview: {
        name: merged.name,
        batchNumber: merged.batchNumber,
        country: merged.country,
        governorate: merged.governorate,
        district: merged.district,
        subDistrict: merged.subDistrict,
        village: merged.village,
        street: merged.street,
        block: merged.block,
        phones: merged.phones,
        addedPhonesCount: merged.addedPhonesCount,
        ...(merged.social ? { social: merged.social } : {}),
        customFields: merged.customFields,
      },
    };
  };

  const handleConfirmUnconfirmedLocation = (
    itemIndex: number,
    level: ConfirmedGeoField,
    applyToAllMatching = false
  ) => {
    const targetText = (items[itemIndex]?.record.unconfirmedLocationText || '').trim();
    if (!targetText) return;
    setItems((prev) =>
      prev.map((it, i) => {
        if (i === itemIndex) return applyConfirmedLocationOnItem(it, level);
        if (applyToAllMatching && (it.record.unconfirmedLocationText || '').trim() === targetText) {
          return applyConfirmedLocationOnItem(it, level);
        }
        return it;
      })
    );
  };

  const selectedSheetNames = useMemo(
    () => sheetConfigs.filter((c) => c.selected).map((c) => c.sheetName),
    [sheetConfigs]
  );

  const handleConfirmImport = async () => {
    if (!summary) return;
    setErrorMsg('');
    setCommitting(true);
    try {
      const report = await commitSmartImportBatch(
        account,
        items,
        selectedFile?.name || 'import',
        selectedSheetNames
      );
      setImportReport(report);
      if (report.savedContacts.length > 0) {
        onImportedContacts?.(report.savedContacts);
      }
      if (report.errors.length > 0 && report.created === 0 && report.updated === 0) {
        setErrorMsg(`فشل حفظ السجلات (${report.errors.length} خطأ). راجع تفاصيل التقرير بالأسفل.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشل اعتماد الاستيراد.');
    } finally {
      setCommitting(false);
    }
  };

  const visibleItems = useMemo(() => {
    return items
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => {
        if (filterView !== 'all' && item.action !== filterView) return false;
        if (
          activeSheetTab !== 'ALL' &&
          !item.sourceSheets.includes(activeSheetTab) &&
          item.sheetName !== activeSheetTab
        ) {
          return false;
        }
        return true;
      });
  }, [items, filterView, activeSheetTab]);

  const restoreNonSkipAction = (item: ImportPlanItem, idx: number): ImportRowAction => {
    const saved = preSkipActions[idx];
    if (saved && saved !== 'skip') return saved;
    if (!item.matchedContact && (item.candidates.length > 0 || item.record.addressNeedsReview)) {
      return 'review';
    }
    if (item.matchedContact) {
      const merged = computeMergedContactFields(item.matchedContact, item.record, strategy);
      return merged.hasAnyChange ? 'update' : 'unchanged';
    }
    return 'create';
  };

  const handleToggleRowInclude = (idx: number, included: boolean) => {
    const target = items[idx];
    if (!target) return;
    if (!included && target.action !== 'skip') {
      setPreSkipActions((prev) => ({ ...prev, [idx]: target.action }));
      updateItemRow(idx, (it) => ({
        ...it,
        action: 'skip',
        reason: 'تم استبعاد السجل من التحديد',
      }));
    } else if (included && target.action === 'skip') {
      const restored = restoreNonSkipAction(target, idx);
      setPreSkipActions((prev) => {
        const next = { ...prev };
        delete next[idx];
        return next;
      });
      updateItemRow(idx, (it) => ({
        ...it,
        action: restored,
        reason:
          restored === 'review'
            ? 'يحتاج إلى مراجعة يدوية قبل الاعتماد'
            : 'تمت استعادة السجل ضمن التحديد',
      }));
    }
  };

  const allVisibleIncluded =
    visibleItems.length > 0 && visibleItems.every(({ item }) => item.action !== 'skip');

  const handleToggleAllVisible = (checked: boolean) => {
    if (visibleItems.length === 0) return;
    const visibleIdxSet = new Set(visibleItems.map((v) => v.idx));
    if (!checked) {
      const savedMap: Record<number, ImportRowAction> = { ...preSkipActions };
      for (const { item, idx } of visibleItems) {
        if (item.action !== 'skip') savedMap[idx] = item.action;
      }
      setPreSkipActions(savedMap);
      setItems((prev) =>
        prev.map((it, idx) =>
          visibleIdxSet.has(idx) && it.action !== 'skip'
            ? { ...it, action: 'skip', reason: 'تم استبعاد السجل عبر تحديد الكل' }
            : it
        )
      );
    } else {
      const nextPreSkip = { ...preSkipActions };
      setItems((prev) =>
        prev.map((it, idx) => {
          if (!visibleIdxSet.has(idx) || it.action !== 'skip') return it;
          const restored = restoreNonSkipAction(it, idx);
          delete nextPreSkip[idx];
          return {
            ...it,
            action: restored,
            reason:
              restored === 'review'
                ? 'يحتاج إلى مراجعة يدوية قبل الاعتماد'
                : 'تم تحديد السجل (تتطلب الحالات غير المؤكدة مراجعة يدوية)',
          };
        })
      );
      setPreSkipActions(nextPreSkip);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-[1px] p-2 sm:p-4 overflow-y-auto"
      dir="rtl"
    >
      <div className="theme-surface w-[90vw] max-w-full h-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl my-2 sm:my-4 flex flex-col max-h-[90dvh]">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 px-4 sm:px-6 py-3.5 sm:py-4 shrink-0 gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {onBack && <SettingsBackButton onClick={onBack} />}
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
              استيراد جهات الاتصال
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            data-tooltip="إغلاق"
            aria-label="إغلاق"
            className="rounded-lg p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {errorMsg && (
            <div className="rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-700 dark:text-red-300 flex items-center gap-2">
              <Icon name="alert-triangle" className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {firestoreWarning && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
              <Icon name="alert-triangle" className="h-4 w-4 shrink-0" />
              <span>{firestoreWarning}</span>
            </div>
          )}

          {importReport && (() => {
            const totalRead = items.length + inFileDupes + invalidRows.length;
            const duplicateSkippedCount =
              importReport.unchanged + importReport.skipped + inFileDupes;
            const invalidTotalCount = invalidRows.length + importReport.errors.length;
            const nonImportedReasons = [
              ...invalidRows.map((inv) => ({
                label: `${inv.sheetName ? `${inv.sheetName} · ` : ''}صف ${inv.rowIndex} (${inv.name})`,
                reason: inv.reason,
              })),
              ...items
                .filter((it) => it.action === 'skip' || it.action === 'review')
                .map((it) => ({
                  label: `${it.sheetName ? `${it.sheetName} · ` : ''}صف ${it.rowIndex} (${it.record.name})`,
                  reason: it.reason,
                })),
              ...importReport.errors.map((errItem) => ({
                label: `صف ${errItem.rowIndex} (${errItem.name})`,
                reason: errItem.reason,
              })),
            ];
            return (
              <div className="rounded-xl border border-teal-200 dark:border-teal-800/60 bg-teal-50/70 dark:bg-teal-950/25 p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-sm font-bold text-teal-900 dark:text-teal-200">
                    <Icon name="check-circle" className="h-5 w-5 text-teal-700 dark:text-teal-400 shrink-0" />
                    <span>
                      تقرير الاستيراد النهائي
                      {selectedSheetNames.length > 0 ? ` (${selectedSheetNames.length} صفحة)` : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
                  >
                    إغلاق
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-center">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">المقروءة</div>
                    <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {totalRead}
                    </div>
                  </div>
                  <div className="rounded-lg border border-teal-200 dark:border-teal-800/60 bg-white dark:bg-slate-900 p-2.5">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">المضافة</div>
                    <div className="text-lg font-bold text-teal-700 dark:text-teal-400 tabular-nums">
                      {importReport.created}
                    </div>
                  </div>
                  <div className="rounded-lg border border-blue-200 dark:border-blue-800/60 bg-white dark:bg-slate-900 p-2.5">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">المحدثة</div>
                    <div className="text-lg font-bold text-blue-700 dark:text-blue-400 tabular-nums">
                      {importReport.updated}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">المكررة المتخطاة</div>
                    <div className="text-lg font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                      {duplicateSkippedCount}
                    </div>
                  </div>
                  <div className="rounded-lg border border-red-200 dark:border-red-800/60 bg-white dark:bg-slate-900 p-2.5">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">غير الصالحة</div>
                    <div className="text-lg font-bold text-red-700 dark:text-red-400 tabular-nums">
                      {invalidTotalCount}
                    </div>
                  </div>
                  <div className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-white dark:bg-slate-900 p-2.5">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">أسباب عدم الاستيراد</div>
                    <div className="text-lg font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                      {nonImportedReasons.length}
                    </div>
                  </div>
                </div>

                {importReport.verifiedPersistedCount > 0 && (
                  <div className="text-xs text-teal-900 dark:text-teal-200">
                    تم التحقق من حفظ {importReport.verifiedPersistedCount} سجل فعلياً في قاعدة البيانات السحابية.
                  </div>
                )}

                {nonImportedReasons.length > 0 && (
                  <div className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-white dark:bg-slate-900 p-3 space-y-1 max-h-36 overflow-y-auto text-xs text-slate-700 dark:text-slate-200">
                    <div className="font-bold text-amber-800 dark:text-amber-300">
                      أسباب عدم الاستيراد ({nonImportedReasons.length}):
                    </div>
                    {nonImportedReasons.map((reasonRow, rIdx) => (
                      <div key={rIdx}>
                        <span className="font-semibold">{reasonRow.label}:</span> {reasonRow.reason}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Step 1: Import mode & file picker */}
          <div className="space-y-4 border-b border-slate-200 dark:border-slate-700 pb-5">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
                  خيار الاستيراد الافتراضي
                </label>
                <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => handleGlobalModeOrBatchChange('batch', batchNumber)}
                    className={`px-3 py-2 text-xs font-medium rounded-md transition-colors ${
                      importMode === 'batch'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    حسب الدفعة
                  </button>
                  <button
                    type="button"
                    onClick={() => handleGlobalModeOrBatchChange('bulk', batchNumber)}
                    className={`px-3 py-2 text-xs font-medium rounded-md transition-colors ${
                      importMode === 'bulk'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    استيراد جماعي
                  </button>
                </div>
              </div>

              {importMode === 'batch' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
                    رقم الدفعة المستهدفة
                  </label>
                  <input
                    type="text"
                    value={batchNumber}
                    onChange={(e) => handleGlobalModeOrBatchChange('batch', e.target.value)}
                    placeholder="أدخل رقم الدفعة"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm font-mono-tabular focus:border-teal-700 focus:outline-none"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
                    رقم دفعة افتراضي (إن لم يوجد بالملف)
                  </label>
                  <input
                    type="text"
                    value={batchNumber}
                    onChange={(e) => handleGlobalModeOrBatchChange('bulk', e.target.value)}
                    placeholder="اختياري — يُقرأ من الملف تلقائياً"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm font-mono-tabular focus:border-teal-700 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
                  {`ملف الاستيراد (${IMPORT_FORMAT_LABELS.length} صيغ مدعومة: ${IMPORT_FORMAT_LABELS.join(' و')})`}
                </label>
                <label className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-teal-700 hover:bg-teal-50/40 dark:hover:bg-teal-950/30 cursor-pointer transition-colors">
                  <Icon name="file-up" className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" />
                  <span className="truncate">
                    {selectedFile ? selectedFile.name : 'اختر ملفاً للمعاينة'}
                  </span>
                  <input
                    type="file"
                    accept=".xlsx,.csv,.vcf,.vcard"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        setSelectedFile(f);
                        void handleAnalyzeFile(f);
                      }
                    }}
                  />
                </label>
              </div>
            </div>
          </div>

          {vcfInfo && !loadingParse && !importReport && (
            <div className="rounded-lg border border-teal-200 dark:border-teal-800/60 bg-teal-50/70 dark:bg-teal-950/30 px-4 py-2.5 text-xs text-teal-900 dark:text-teal-200 flex flex-wrap items-center justify-between gap-2">
              <span>
                تم اكتشاف ملف بطاقات اتصال تلقائياً:{' '}
                <strong>
                  {vcfInfo.versions.length > 0
                    ? vcfInfo.versions.map((v) => `إصدار ${v}`).join(' + ')
                    : 'إصدار 3.0'}
                </strong>{' '}
                · إجمالي البطاقات المقروءة: <strong className="tabular-nums">{vcfInfo.cardCount}</strong>
              </span>
              <span className="text-[11px] opacity-85">
                يدعم تعدد الجهات، ترميز UTF-8 / Quoted-Printable، دمج الأسماء المكررة، وتوافق الأسطر الطويلة
              </span>
            </div>
          )}

          {invalidRows.length > 0 && !importReport && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
              <div className="font-bold">
                تنبيه: تم استبعاد {invalidRows.length} صف غير صالح أثناء قراءة الملف:
              </div>
              <div className="max-h-24 overflow-y-auto space-y-0.5">
                {invalidRows.slice(0, 20).map((inv, idxInv) => (
                  <div key={idxInv}>
                    {inv.sheetName ? `${inv.sheetName} · ` : ''}صف {inv.rowIndex} ({inv.name}):{' '}
                    {inv.reason}
                  </div>
                ))}
                {invalidRows.length > 20 && (
                  <div className="opacity-75">وعدد {invalidRows.length - 20} صفوف أخرى...</div>
                )}
              </div>
            </div>
          )}

          {/* Step 2: Multi-Worksheet Selection & Per-Sheet Batch Assignment */}
          {worksheets.length > 0 && !loadingParse && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/40 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-100/80 dark:bg-slate-800 px-4 py-2.5 border-b border-slate-200 dark:border-slate-700">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                  <Icon name="file-spreadsheet" className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                  <span>صفحات ملف إكسل المكتشفة ({worksheets.length})</span>
                  <span className="font-normal text-slate-500 dark:text-slate-400">
                    · المختار: {selectedSheetNames.length}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => handleSelectAllSheets(true)}
                    className="text-teal-700 dark:text-teal-400 font-medium hover:underline"
                  >
                    اختيار جميع الصفحات
                  </button>
                  <span className="text-slate-300 dark:text-slate-600">|</span>
                  <button
                    type="button"
                    onClick={() => handleSelectAllSheets(false)}
                    className="text-slate-600 dark:text-slate-300 hover:underline"
                  >
                    إلغاء التحديد
                  </button>
                </div>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-700 bg-white dark:bg-slate-900 max-h-56 overflow-y-auto">
                {worksheets.map((ws) => {
                  const cfg = sheetConfigs.find((c) => c.sheetName === ws.sheetName) || {
                    sheetName: ws.sheetName,
                    selected: false,
                    batchSource: 'records' as const,
                    sheetBatchNumber: '',
                  };
                  return (
                    <div
                      key={ws.sheetName}
                      className={`px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${
                        cfg.selected
                          ? 'bg-white dark:bg-slate-900'
                          : 'bg-slate-50/70 dark:bg-slate-800/50 opacity-70'
                      }`}
                    >
                      <label className="flex items-center gap-2.5 cursor-pointer min-w-0">
                        <input
                          type="checkbox"
                          checked={cfg.selected}
                          onChange={(e) =>
                            handleUpdateSheetConfig(ws.sheetName, (prev) => ({
                              ...prev,
                              selected: e.target.checked,
                            }))
                          }
                          className="h-4 w-4 accent-teal-700 rounded"
                        />
                        <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {ws.sheetName}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                          ({ws.detectedRecordCount} سجل)
                        </span>
                      </label>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={cfg.batchSource}
                          disabled={!cfg.selected}
                          onChange={(e) =>
                            handleUpdateSheetConfig(ws.sheetName, (prev) => ({
                              ...prev,
                              batchSource: e.target.value as 'records' | 'sheet_override',
                            }))
                          }
                          className="rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-2 py-1 text-xs disabled:opacity-50"
                        >
                          <option value="records">قراءة الدفعة من السجلات</option>
                          <option value="sheet_override">تعيين دفعة موحدة للصفحة</option>
                        </select>

                        <input
                          type="text"
                          disabled={!cfg.selected}
                          value={cfg.sheetBatchNumber}
                          onChange={(e) =>
                            handleUpdateSheetConfig(ws.sheetName, (prev) => ({
                              ...prev,
                              sheetBatchNumber: e.target.value,
                            }))
                          }
                          placeholder={
                            cfg.batchSource === 'sheet_override'
                              ? 'رقم دفعة هذه الصفحة'
                              : 'دفعة افتراضية (اختياري)'
                          }
                          className="w-36 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-2.5 py-1 text-xs font-mono-tabular disabled:opacity-50 focus:border-teal-700 focus:outline-none"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {selectedFile && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="strategy"
                    checked={strategy === 'merge'}
                    onChange={() => handleStrategyChange('merge')}
                    className="accent-teal-700"
                  />
                  <span>الدمج الذكي (تحديث الحقول الجديدة وعدم مسح القديمة)</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="strategy"
                    checked={strategy === 'replace'}
                    onChange={() => handleStrategyChange('replace')}
                    className="accent-teal-700"
                  />
                  <span>وضع التحديث الكامل مع حفظ غير الفارغ</span>
                </label>
              </div>
              <button
                type="button"
                onClick={() => selectedFile && handleAnalyzeFile(selectedFile)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Icon name="rotate-ccw" className="h-3.5 w-3.5" />
                <span>إعادة فحص السحابة والملف</span>
              </button>
            </div>
          )}

          {loadingParse && (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              جارٍ قراءة جميع صفحات الملف وفحص السجلات الحالية في السحابة...
            </div>
          )}

          {/* Summary KPI strip */}
          {summary && !loadingParse && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <button
                  type="button"
                  onClick={() => setFilterView('create')}
                  className={`rounded-lg border p-3 text-right transition-colors ${
                    filterView === 'create'
                      ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/40'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="text-xs text-slate-500 dark:text-slate-400">سجلات جديدة</div>
                  <div className="text-xl font-bold text-teal-700 dark:text-teal-400 tabular-nums mt-1">
                    {summary.newCount}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setFilterView('update')}
                  className={`rounded-lg border p-3 text-right transition-colors ${
                    filterView === 'update'
                      ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/40'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="text-xs text-slate-500 dark:text-slate-400">سجلات ستُحدّث</div>
                  <div className="text-xl font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
                    {summary.updateCount}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setFilterView('unchanged')}
                  className={`rounded-lg border p-3 text-right transition-colors ${
                    filterView === 'unchanged'
                      ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/40'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="text-xs text-slate-500 dark:text-slate-400">لم تتغير</div>
                  <div className="text-xl font-bold text-slate-600 dark:text-slate-300 tabular-nums mt-1">
                    {summary.unchangedCount}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setFilterView('all')}
                  className={`rounded-lg border p-3 text-right transition-colors ${
                    filterView === 'all'
                      ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/40'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="text-xs text-slate-500 dark:text-slate-400">مكررة تم التعرف عليها</div>
                  <div className="text-xl font-bold text-slate-700 dark:text-slate-200 tabular-nums mt-1">
                    {summary.duplicateCount}
                  </div>
                  {summary.inFileDuplicateCount > 0 && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      ({summary.inFileDuplicateCount} دُمجت بين الصفحات/الملف)
                    </div>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setFilterView('review')}
                  className={`rounded-lg border p-3 text-right transition-colors ${
                    filterView === 'review'
                      ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/40'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="text-xs text-slate-500 dark:text-slate-400">تحتاج إلى مراجعة</div>
                  <div className="text-xl font-bold text-amber-700 dark:text-amber-400 tabular-nums mt-1">
                    {summary.reviewCount}
                  </div>
                </button>
              </div>

              {/* Worksheet Review Tabs when 2+ worksheets selected */}
              {selectedSheetNames.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    مراجعة حسب الصفحة:
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveSheetTab('ALL')}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      activeSheetTab === 'ALL'
                        ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    كل الصفحات المختارة ({items.length})
                  </button>
                  {selectedSheetNames.map((sName) => {
                    const sheetCount = items.filter(
                      (it) => it.sourceSheets.includes(sName) || it.sheetName === sName
                    ).length;
                    return (
                      <button
                        key={sName}
                        type="button"
                        onClick={() => setActiveSheetTab(sName)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                          activeSheetTab === sName
                            ? 'border-teal-700 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-200'
                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                        }`}
                      >
                        {sName} ({sheetCount})
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Per-record review table */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                <div className="bg-slate-50 dark:bg-slate-800 px-4 py-2.5 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <div className="flex items-center gap-3">
                    {visibleItems.length > 0 && (
                      <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-800 dark:text-slate-100">
                        <input
                          type="checkbox"
                          checked={allVisibleIncluded}
                          onChange={(e) => handleToggleAllVisible(e.target.checked)}
                          className="h-4 w-4 accent-teal-700 rounded"
                        />
                        <span>تحديد الكل</span>
                      </label>
                    )}
                    <span>
                      معاينة السجلات ({visibleItems.length}) · تم الفحص مقابل{' '}
                      {firestoreContacts.length} سجل في السحابة
                    </span>
                  </div>
                  {filterView !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setFilterView('all')}
                      className="text-teal-700 dark:text-teal-400 font-medium hover:underline"
                    >
                      عرض الكل
                    </button>
                  )}
                </div>

                {visibleItems.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    لا توجد سجلات تطابق التصفية الحالية.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-700 max-h-96 overflow-y-auto">
                    {visibleItems.map(({ item, idx }) => {
                      const compareTarget = item.matchedContact || item.candidates[0]?.contact || null;
                      const previewAddress = formatFourPartAddress(item.mergedPreview);
                      const targetAddress = compareTarget
                        ? formatFourPartAddress(compareTarget)
                        : '';
                      const incomingAddress = formatFourPartAddress(
                        item.matchedContact ? item.mergedPreview : item.record
                      );
                      return (
                        <div key={idx} className="p-4 text-sm space-y-2 bg-white dark:bg-slate-900">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-start gap-2.5">
                              <input
                                type="checkbox"
                                checked={item.action !== 'skip'}
                                onChange={(e) => handleToggleRowInclude(idx, e.target.checked)}
                                className="mt-1 h-4 w-4 accent-teal-700 rounded shrink-0"
                                aria-label={`تحديد ${item.mergedPreview.name}`}
                              />
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {item.mergedPreview.name}
                                {previewAddress && (
                                  <>
                                    <span className="mx-2 text-slate-300 dark:text-slate-600">·</span>
                                    <span className="text-xs font-normal text-slate-600 dark:text-slate-300">
                                      {previewAddress}
                                    </span>
                                  </>
                                )}
                                <span className="mx-2 text-slate-300 dark:text-slate-600">·</span>
                                <span className="text-xs font-normal text-slate-600 dark:text-slate-300">
                                  الدفعة: {item.mergedPreview.batchNumber || '—'}
                                </span>
                                <span className="mx-2 text-slate-300 dark:text-slate-600">·</span>
                                <span
                                  className="text-xs font-normal text-slate-600 dark:text-slate-300 font-mono-tabular"
                                  dir="ltr"
                                >
                                  {item.mergedPreview.phones.join(' | ') || 'بدون رقم'}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <span
                                className={`text-xs font-semibold ${
                                  item.action === 'create'
                                    ? 'text-teal-700 dark:text-teal-400'
                                    : item.action === 'update'
                                    ? 'text-blue-700 dark:text-blue-400'
                                    : item.action === 'review'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {item.action === 'create' && 'إضافة جديد'}
                                {item.action === 'update' && 'تحديث سجل'}
                                {item.action === 'unchanged' && 'مطابق دون تغيير'}
                                {item.action === 'review' && 'يتطلب مراجعة'}
                                {item.action === 'skip' && 'تخطي'}
                              </span>

                              <select
                                value={
                                  item.action === 'skip'
                                    ? '__SKIP__'
                                    : item.matchedContact
                                    ? item.matchedContact.id
                                    : '__NEW__'
                                }
                                onChange={(e) => handleSelectCandidate(idx, e.target.value)}
                                className="rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-2 py-1 text-xs"
                              >
                                <option value="__NEW__">اعتماد كسجل جديد</option>
                                {item.matchedContact &&
                                  !item.candidates.some(
                                    (c) => c.contact.id === item.matchedContact!.id
                                  ) && (
                                    <option value={item.matchedContact.id}>
                                      تحديث: {item.matchedContact.name}
                                    </option>
                                  )}
                                {item.candidates.map((cand) => (
                                  <option key={cand.contact.id} value={cand.contact.id}>
                                    تحديث: {cand.contact.name} ({cand.contact.batchNumber || '—'})
                                  </option>
                                ))}
                                <option value="__SKIP__">تخطي السجل</option>
                              </select>
                            </div>
                          </div>

                          <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                            {item.sourceSheets.length > 0 && (
                              <span className="font-medium text-teal-800 dark:text-teal-300">
                                الصفحة: {item.sourceSheets.join(' + ')} (صف {item.rowIndex})
                              </span>
                            )}
                            {item.sourceSheets.length > 0 && (
                              <span className="text-slate-300 dark:text-slate-600">·</span>
                            )}
                            <span>{item.reason}</span>
                          </div>

                          {/* Clear Old vs New Comparison Box */}
                          {compareTarget && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
                              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-2.5 space-y-1 text-slate-800 dark:text-slate-200">
                                <div className="font-bold text-slate-700 dark:text-slate-200">
                                  {item.matchedContact
                                    ? 'البيانات الحالية في الدليل'
                                    : 'سجل مرشح حالي في الدليل'}
                                </div>
                                <div>
                                  الاسم: <strong>{compareTarget.name}</strong>
                                </div>
                                <div className="text-slate-600 dark:text-slate-300">
                                  العنوان: {targetAddress || 'غير مسجل'} · الدفعة:{' '}
                                  {compareTarget.batchNumber || '—'}
                                </div>
                                <div
                                  dir="ltr"
                                  className="text-right font-mono-tabular text-slate-600 dark:text-slate-300"
                                >
                                  {compareTarget.phones.join(' | ') || 'بدون رقم'}
                                </div>
                              </div>

                              <div className="rounded-lg border border-teal-200 dark:border-teal-800/60 bg-teal-50/40 dark:bg-teal-950/30 p-2.5 space-y-1 text-slate-800 dark:text-slate-200">
                                <div className="font-bold text-teal-900 dark:text-teal-200">
                                  {item.matchedContact
                                    ? 'البيانات الجديدة بعد الدمج'
                                    : 'البيانات الواردة من الملف'}
                                </div>
                                <div>
                                  الاسم:{' '}
                                  <strong>
                                    {item.matchedContact ? item.mergedPreview.name : item.record.name}
                                  </strong>
                                </div>
                                <div className="text-slate-700 dark:text-slate-300">
                                  العنوان: {incomingAddress || 'غير مسجل'} · الدفعة:{' '}
                                  {(item.matchedContact
                                    ? item.mergedPreview.batchNumber
                                    : item.record.batchNumber) || '—'}
                                </div>
                                <div
                                  dir="ltr"
                                  className="text-right font-mono-tabular text-slate-700 dark:text-slate-300"
                                >
                                  {(item.matchedContact
                                    ? item.mergedPreview.phones
                                    : item.record.phones
                                  ).join(' | ') || 'بدون رقم'}
                                </div>
                              </div>
                            </div>
                          )}

                          {/* Unconfirmed Location Confirmation Prompt */}
                          {item.record.unconfirmedLocationText && (
                            <div className="rounded-lg border border-amber-300 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/30 p-3 space-y-2 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="font-bold text-amber-900 dark:text-amber-200">
                                  تأكيد تصنيف الموقع: «{item.record.unconfirmedLocationText}»
                                  {item.record.confirmedLocationLevel && (
                                    <span className="mr-2 font-semibold text-teal-800 dark:text-teal-300">
                                      (تم التأكيد:{' '}
                                      {item.record.confirmedLocationLevel === 'subDistrict'
                                        ? 'عزلة / منطقة'
                                        : item.record.confirmedLocationLevel === 'village'
                                        ? 'قرية / حي'
                                        : item.record.confirmedLocationLevel === 'district'
                                        ? 'مديرية'
                                        : 'إبقاء النص الأصلي دون تصنيف'}
                                      )
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="text-amber-800 dark:text-amber-300">
                                تم الاحتفاظ بالنص الأصلي «{item.record.unconfirmedLocationText}» دون
                                تصنيف أو تعديل تلقائي. اختر مستواه الصحيح:
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleConfirmUnconfirmedLocation(idx, 'subDistrict', false)
                                  }
                                  className={`rounded-md border px-2.5 py-1 font-medium transition-colors ${
                                    item.record.confirmedLocationLevel === 'subDistrict'
                                      ? 'border-teal-700 bg-teal-700 text-white'
                                      : 'border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-teal-50 dark:hover:bg-teal-950/40'
                                  }`}
                                >
                                  تأكيد كـ: عزلة / منطقة
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleConfirmUnconfirmedLocation(idx, 'village', false)
                                  }
                                  className={`rounded-md border px-2.5 py-1 font-medium transition-colors ${
                                    item.record.confirmedLocationLevel === 'village'
                                      ? 'border-teal-700 bg-teal-700 text-white'
                                      : 'border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-teal-50 dark:hover:bg-teal-950/40'
                                  }`}
                                >
                                  تأكيد كـ: قرية / حي
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleConfirmUnconfirmedLocation(idx, 'district', false)
                                  }
                                  className={`rounded-md border px-2.5 py-1 font-medium transition-colors ${
                                    item.record.confirmedLocationLevel === 'district'
                                      ? 'border-teal-700 bg-teal-700 text-white'
                                      : 'border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-teal-50 dark:hover:bg-teal-950/40'
                                  }`}
                                >
                                  تأكيد كـ: مديرية
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleConfirmUnconfirmedLocation(
                                      idx,
                                      'keep_unclassified',
                                      false
                                    )
                                  }
                                  className={`rounded-md border px-2.5 py-1 font-medium transition-colors ${
                                    item.record.confirmedLocationLevel === 'keep_unclassified'
                                      ? 'border-slate-700 bg-slate-700 text-white'
                                      : 'border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                                  }`}
                                >
                                  إبقاء النص الأصلي دون تصنيف
                                </button>
                                {item.record.confirmedLocationLevel && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleConfirmUnconfirmedLocation(
                                        idx,
                                        item.record.confirmedLocationLevel!,
                                        true
                                      )
                                    }
                                    className="rounded-md border border-teal-700/40 bg-teal-50 dark:bg-teal-950/40 px-2.5 py-1 font-semibold text-teal-800 dark:text-teal-200 hover:bg-teal-100"
                                  >
                                    تطبيق على كل «{item.record.unconfirmedLocationText}»
                                  </button>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Consistent 2-column 6-field address editor for review or verification */}
                          {(item.action === 'review' || item.record.addressNeedsReview) &&
                            (() => {
                              const govOptions = getGovernoratesForCountry(
                                item.record.country,
                                [],
                                firestoreContacts,
                                geoNodes
                              );
                              const distOptions = getDistrictsForLocation(
                                item.record.country,
                                item.record.governorate,
                                [],
                                firestoreContacts,
                                geoNodes
                              );
                              const subDistOptions = getSubDistrictsForLocation(
                                item.record.country,
                                item.record.governorate,
                                item.record.district,
                                firestoreContacts,
                                geoNodes
                              );
                              const villageOptions = getVillagesForLocation(
                                item.record.country,
                                item.record.governorate,
                                item.record.district,
                                item.record.subDistrict,
                                firestoreContacts,
                                geoNodes
                              );
                              const govListId = `import-govs-${idx}`;
                              const distListId = `import-dists-${idx}`;
                              const subDistListId = `import-subs-${idx}`;
                              const villageListId = `import-vills-${idx}`;
                              return (
                                <div className="space-y-1.5 pt-1">
                                  {item.record.rawAddress && (
                                    <div className="text-[11px] text-amber-800 dark:text-amber-200 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/50 rounded px-2.5 py-1">
                                      العنوان الأصلي في الملف: {item.record.rawAddress}
                                    </div>
                                  )}
                                  <div className="grid grid-cols-2 gap-2">
                                    <input
                                      type="text"
                                      list={govListId}
                                      value={item.record.governorate}
                                      onChange={(e) =>
                                        handleEditItemAddress(idx, 'governorate', e.target.value)
                                      }
                                      placeholder="المحافظة"
                                      className="h-9 w-full min-w-0 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-2.5 text-xs"
                                    />
                                    <datalist id={govListId}>
                                      {govOptions.map((g) => (
                                        <option key={g} value={g} />
                                      ))}
                                    </datalist>

                                    <input
                                      type="text"
                                      list={distListId}
                                      value={item.record.district}
                                      onChange={(e) =>
                                        handleEditItemAddress(idx, 'district', e.target.value)
                                      }
                                      placeholder="المديرية"
                                      className="h-9 w-full min-w-0 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-2.5 text-xs"
                                    />
                                    <datalist id={distListId}>
                                      {distOptions.map((d) => (
                                        <option key={d} value={d} />
                                      ))}
                                    </datalist>

                                    <input
                                      type="text"
                                      list={subDistListId}
                                      value={item.record.subDistrict}
                                      onChange={(e) =>
                                        handleEditItemAddress(idx, 'subDistrict', e.target.value)
                                      }
                                      placeholder="العزلة / المنطقة"
                                      className="h-9 w-full min-w-0 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-2.5 text-xs"
                                    />
                                    <datalist id={subDistListId}>
                                      {subDistOptions.map((s) => (
                                        <option key={s} value={s} />
                                      ))}
                                    </datalist>

                                    <input
                                      type="text"
                                      list={villageListId}
                                      value={item.record.village}
                                      onChange={(e) =>
                                        handleEditItemAddress(idx, 'village', e.target.value)
                                      }
                                      placeholder="القرية / الحي"
                                      className="h-9 w-full min-w-0 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-2.5 text-xs"
                                    />
                                    <datalist id={villageListId}>
                                      {villageOptions.map((v) => (
                                        <option key={v} value={v} />
                                      ))}
                                    </datalist>

                                    <input
                                      type="text"
                                      value={item.record.street}
                                      onChange={(e) =>
                                        handleEditItemAddress(idx, 'street', e.target.value)
                                      }
                                      placeholder="الشارع (اختياري)"
                                      className="h-9 w-full min-w-0 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-2.5 text-xs"
                                    />
                                  </div>
                                </div>
                              );
                            })()}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-700 px-4 sm:px-6 py-3.5 sm:py-4 bg-slate-50 dark:bg-slate-800/80 shrink-0">
          <div className="text-xs text-slate-600 dark:text-slate-300">
            {summary && summary.reviewCount > 0
              ? `يوجد ${summary.reviewCount} سجل بحاجة إلى مراجعة قبل الاعتماد`
              : 'لن يتم حذف أي بيانات قديمة أو تعديل الملف الأصلي عند الاستيراد'}
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              إغلاق
            </button>
            {summary && !importReport && (
              <button
                type="button"
                disabled={
                  committing ||
                  (summary.newCount === 0 && summary.updateCount === 0)
                }
                onClick={handleConfirmImport}
                className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {committing
                  ? 'جارٍ الاعتماد...'
                  : `اعتماد الاستيراد (${summary.newCount + summary.updateCount})`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
