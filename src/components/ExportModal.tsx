import React, { useMemo, useState } from 'react';
import { Icon, type IconName } from './Icon';
import { SettingsBackButton } from './SettingsBackButton';
import {
  getSelectableGovernorates,
  normalizeArabicText,
  PRIMARY_GOVERNORATES,
} from '../data/yemenData';
import { exportContacts, type ExportFormat } from '../services/exportEngine';
import type { Contact } from '../types/contact';

type ExportScope =
  | 'filtered'
  | 'all'
  | 'selected'
  | 'batch'
  | 'governorate'
  | 'single';

interface ExportModalProps {
  allContacts: Contact[];
  filteredContacts: Contact[];
  selectedContacts: Contact[];
  initialSingleContact?: Contact | null;
  onAfterExport: (count: number, format: ExportFormat, scopeLabel: string) => void;
  onClose: () => void;
  onBack?: () => void;
}

const EXPORT_FORMAT_OPTIONS: Array<{
  id: ExportFormat;
  label: string;
  sub: string;
  iconName: IconName;
}> = [
  { id: 'xlsx', label: 'إكسل', sub: 'جدول إكسل', iconName: 'file-spreadsheet' },
  { id: 'csv', label: 'جدول نصي', sub: 'فواصل نصية', iconName: 'file-text' },
  { id: 'vcf', label: 'VCF', sub: 'جهات اتصال', iconName: 'contact' },
  { id: 'html', label: 'صفحة ويب', sub: 'تقرير للعرض', iconName: 'globe' },
];

export const ExportModal: React.FC<ExportModalProps> = ({
  allContacts,
  filteredContacts,
  selectedContacts,
  initialSingleContact,
  onAfterExport,
  onClose,
  onBack,
}) => {
  const [format, setFormat] = useState<ExportFormat>('xlsx');
  const [exporting, setExporting] = useState(false);
  const [scope, setScope] = useState<ExportScope>(
    initialSingleContact
      ? 'single'
      : selectedContacts.length > 0
      ? 'selected'
      : 'filtered'
  );

  const batches = useMemo(
    () =>
      Array.from(new Set(allContacts.map((c) => c.batchNumber.trim()).filter(Boolean))).sort(),
    [allContacts]
  );

  const availableGovernorates = useMemo(() => {
    const base = getSelectableGovernorates([], allContacts);
    const seen = new Set(base.map((g) => normalizeArabicText(g)));
    const extra: string[] = [];
    for (const c of allContacts) {
      const gov = (c.governorate || '').trim();
      if (!gov) continue;
      const norm = normalizeArabicText(gov);
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        extra.push(gov);
      }
    }
    return [...base, ...extra.sort((a, b) => a.localeCompare(b, 'ar'))];
  }, [allContacts]);

  const [selectedBatch, setSelectedBatch] = useState(batches[0] || '');
  const [selectedGov, setSelectedGov] = useState(availableGovernorates[0] || PRIMARY_GOVERNORATES[0]);

  const targetContacts = useMemo(() => {
    switch (scope) {
      case 'single':
        return initialSingleContact ? [initialSingleContact] : [];
      case 'selected':
        return selectedContacts;
      case 'all':
        return allContacts;
      case 'batch':
        return allContacts.filter((c) => c.batchNumber.trim() === selectedBatch);
      case 'governorate': {
        const normGov = normalizeArabicText(selectedGov);
        return allContacts.filter((c) => normalizeArabicText(c.governorate) === normGov);
      }
      case 'filtered':
      default:
        return filteredContacts;
    }
  }, [
    scope,
    initialSingleContact,
    selectedContacts,
    allContacts,
    filteredContacts,
    selectedBatch,
    selectedGov,
  ]);

  const handleExport = async () => {
    if (targetContacts.length === 0) return;
    setExporting(true);
    try {
      let label = 'جهات_الاتصال';
      if (scope === 'batch') label = `دفعة_${selectedBatch}`;
      else if (scope === 'governorate') label = selectedGov;
      else if (scope === 'single' && initialSingleContact) label = initialSingleContact.name;

      await exportContacts(targetContacts, format, label);
      onAfterExport(targetContacts.length, format, scope);
      onClose();
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 overflow-hidden overscroll-none" dir="rtl">
      <div className="w-[90vw] max-w-full h-auto rounded-2xl border theme-surface shadow-xl flex flex-col max-h-[90dvh] overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 px-6 py-4 shrink-0 gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {onBack && <SettingsBackButton onClick={onBack} />}
            <h2 className="text-lg font-bold truncate">تصدير جهات الاتصال</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            data-tooltip="إغلاق"
            aria-label="إغلاق"
            className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-95 transition-all"
          >
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-5">
          <div>
            <label className="block text-sm font-semibold mb-2.5">
              اختر صيغة التصدير ({EXPORT_FORMAT_OPTIONS.length} صيغ مدعومة)
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {EXPORT_FORMAT_OPTIONS.map(({ id, label, sub, iconName }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFormat(id)}
                  className={`flex flex-col items-center justify-center gap-1 rounded-xl border py-2.5 px-2 text-xs font-semibold active:scale-95 transition-all ${
                    format === id
                      ? 'border-[#004D46] bg-teal-50/70 text-[#004D46]'
                      : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon name={iconName} className="h-4 w-4" />
                  <span>{label}</span>
                  <span className="text-[10px] font-normal opacity-75">{sub}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-semibold mb-2">نطاق التصدير</label>
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as ExportScope)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-transparent px-3 py-2 text-sm focus:border-[#004D46] focus:outline-none"
            >
              {initialSingleContact && (
                <option value="single">جهة واحدة ({initialSingleContact.name})</option>
              )}
              {selectedContacts.length > 0 && (
                <option value="selected">الجهات المحددة ({selectedContacts.length})</option>
              )}
              <option value="filtered">جميع النتائج بعد التصفية ({filteredContacts.length})</option>
              <option value="all">تحديد الكل ({allContacts.length})</option>
              <option value="batch">حسب الدفعة</option>
              <option value="governorate">حسب المحافظة</option>
            </select>
          </div>

          {scope === 'batch' && (
            <div>
              <label className="block text-xs font-medium theme-muted-text mb-1">رقم الدفعة</label>
              <select
                value={selectedBatch}
                onChange={(e) => setSelectedBatch(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-transparent px-3 py-2 text-sm"
              >
                {batches.length === 0 ? (
                  <option value="">لا توجد دفعات</option>
                ) : (
                  batches.map((b) => (
                    <option key={b} value={b}>
                      الدفعة {b}
                    </option>
                  ))
                )}
              </select>
            </div>
          )}

          {scope === 'governorate' && (
            <div>
              <label className="block text-xs font-medium theme-muted-text mb-1">المحافظة</label>
              <select
                value={selectedGov}
                onChange={(e) => setSelectedGov(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-transparent px-3 py-2 text-sm"
              >
                {availableGovernorates.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 px-4 py-3 text-sm">
            <div>
              عدد الجهات الجاهزة للتصدير:{' '}
              <strong className="tabular-nums">{targetContacts.length}</strong>
            </div>
          </div>
        </div>

        <div className="shrink-0 flex items-center justify-end gap-3 border-t border-slate-200 dark:border-slate-700 px-5 sm:px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2 text-sm font-medium active:scale-95 transition-all"
          >
            إلغاء
          </button>
          <button
            type="button"
            disabled={targetContacts.length === 0 || exporting}
            onClick={() => void handleExport()}
            className="rounded-lg bg-[#004D46] px-5 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50 active:scale-95 transition-all"
          >
            {exporting ? 'جارٍ التجهيز...' : `تنزيل الملف (${format.toUpperCase()})`}
          </button>
        </div>
      </div>
    </div>
  );
};
