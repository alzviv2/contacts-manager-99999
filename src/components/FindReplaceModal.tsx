import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import { SettingsBackButton } from './SettingsBackButton';
import {
  buildContactPatchesFromSelections,
  FIND_REPLACE_SCOPE_OPTIONS,
  scanContactsForLiteralFindReplace,
  type ContactPatchPayload,
  type FindReplaceFieldScope,
  type FindReplaceMatchRange,
} from '../services/findReplace';
import { applyContactFindReplaceUpdates } from '../services/firestoreService';
import { PermissionService } from '../services/permissionService';
import type { Contact, UserAccount } from '../types/contact';

export interface FindReplaceUndoEntry {
  appliedAt: number;
  findText: string;
  replaceText: string;
  affectedMatchesCount: number;
  items: Array<{
    contactId: string;
    name: string;
    revertPatch: ContactPatchPayload;
  }>;
}

interface FindReplaceModalProps {
  account: UserAccount;
  contacts: Contact[];
  undoEntry: FindReplaceUndoEntry | null;
  onUndoEntryChange: (entry: FindReplaceUndoEntry | null) => void;
  onContactsUpdated: (updatedContacts: Contact[]) => void;
  onOpenContact?: (contact: Contact) => void;
  onToast?: (msg: string) => void;
  onClose: () => void;
  onBack?: () => void;
  embedded?: boolean;
  onSummaryCountChange?: (label: string | null) => void;
}

function renderHighlightedText(
  text: string,
  ranges: FindReplaceMatchRange[] | undefined
): React.ReactNode {
  if (!text) return '—';
  if (!ranges || ranges.length === 0) return text;

  const nodes: React.ReactNode[] = [];
  let cursor = 0;

  ranges.forEach((range, idx) => {
    if (range.start > cursor) {
      nodes.push(
        <React.Fragment key={`t-${idx}`}>{text.slice(cursor, range.start)}</React.Fragment>
      );
    }
    const slice = text.slice(range.start, range.end);
    nodes.push(
      <mark
        key={`m-${idx}`}
        className="rounded-[2px] bg-amber-200/90 dark:bg-amber-600/60 text-inherit ring-1 ring-amber-400/70 dark:ring-amber-400/50"
      >
        {slice}
      </mark>
    );
    cursor = range.end;
  });

  if (cursor < text.length) {
    nodes.push(<React.Fragment key="t-end">{text.slice(cursor)}</React.Fragment>);
  }

  return nodes;
}

export const FindReplaceModal: React.FC<FindReplaceModalProps> = ({
  account,
  contacts,
  undoEntry,
  onUndoEntryChange,
  onContactsUpdated,
  onToast,
  onClose,
  onBack,
  embedded = false,
  onSummaryCountChange,
}) => {
  const modalContainerRef = useRef<HTMLDivElement | null>(null);
  const controlsContainerRef = useRef<HTMLDivElement | null>(null);
  const resultsContainerRef = useRef<HTMLDivElement | null>(null);

  const isAuthorizedAdmin = PermissionService.can(account, 'settings.find_replace');

  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [fieldScope, setFieldScope] = useState<FindReplaceFieldScope>('all');
  const [showReplaceInput, setShowReplaceInput] = useState(false);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [ignoredIds, setIgnoredIds] = useState<Set<string>>(new Set());
  const [manualValues, setManualValues] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');

  const [showConfirmApply, setShowConfirmApply] = useState(false);
  const [applying, setApplying] = useState(false);
  const [reverting, setReverting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const scanResult = useMemo(() => {
    if (!isAuthorizedAdmin || findText.length === 0) {
      return { items: [], totalMatchesCount: 0, uniqueContactsCount: 0 };
    }
    return scanContactsForLiteralFindReplace(contacts, findText, replaceText, fieldScope);
  }, [contacts, fieldScope, findText, isAuthorizedAdmin, replaceText]);

  const matches = scanResult.items;

  const resetReviewState = () => {
    setSelectedIds(new Set());
    setIgnoredIds(new Set());
    setManualValues({});
    setEditingId(null);
    setEditingValue('');
    setShowConfirmApply(false);
    setErrorMsg('');
  };

  const resetToInitialState = () => {
    setFindText('');
    setReplaceText('');
    setShowReplaceInput(false);
    resetReviewState();
  };

  const selectableMatchIds = useMemo(
    () => matches.filter((m) => !ignoredIds.has(m.id)).map((m) => m.id),
    [ignoredIds, matches]
  );

  const allMatchesSelected =
    selectableMatchIds.length > 0 && selectableMatchIds.every((id) => selectedIds.has(id));

  const selectedMatches = useMemo(
    () => matches.filter((m) => selectedIds.has(m.id) && !ignoredIds.has(m.id)),
    [ignoredIds, matches, selectedIds]
  );

  const selectedOccurrencesCount = useMemo(
    () => selectedMatches.reduce((acc, m) => acc + (m.matchCount ?? 1), 0),
    [selectedMatches]
  );

  useEffect(() => {
    if (!embedded || !onSummaryCountChange) return;
    if (findText.length === 0) {
      onSummaryCountChange(null);
    } else {
      onSummaryCountChange(
        `المطابقات: ${scanResult.totalMatchesCount} · الجهات: ${scanResult.uniqueContactsCount}`
      );
    }
  }, [
    embedded,
    findText.length,
    onSummaryCountChange,
    scanResult.totalMatchesCount,
    scanResult.uniqueContactsCount,
  ]);

  if (!isAuthorizedAdmin) {
    return null;
  }

  const toggleSelectOne = (matchId: string) => {
    setErrorMsg('');
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(matchId)) {
        next.delete(matchId);
      } else {
        next.add(matchId);
      }
      return next;
    });
    if (ignoredIds.has(matchId)) {
      setIgnoredIds((prev) => {
        const next = new Set(prev);
        next.delete(matchId);
        return next;
      });
    }
  };

  const handleToggleSelectAll = () => {
    setErrorMsg('');
    if (selectableMatchIds.length === 0) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allMatchesSelected) {
        for (const id of selectableMatchIds) next.delete(id);
      } else {
        for (const id of selectableMatchIds) next.add(id);
      }
      return next;
    });
  };

  const handleReplaceToggleClick = () => {
    setErrorMsg('');
    setShowReplaceInput((prev) => {
      const next = !prev;
      if (!next) setShowConfirmApply(false);
      return next;
    });
  };

  const handleReplaceAllClick = () => {
    if (selectableMatchIds.length === 0 || applying || reverting) return;
    setErrorMsg('');
    setShowReplaceInput(true);
    setSelectedIds(new Set(selectableMatchIds));
    setShowConfirmApply(true);
  };

  const handleIgnore = (matchId: string) => {
    setErrorMsg('');
    const wasIgnored = ignoredIds.has(matchId);
    setIgnoredIds((prev) => {
      const next = new Set(prev);
      if (wasIgnored) {
        next.delete(matchId);
      } else {
        next.add(matchId);
      }
      return next;
    });
    if (!wasIgnored) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(matchId);
        return next;
      });
      if (editingId === matchId) {
        setEditingId(null);
        setEditingValue('');
      }
    }
  };

  const handleStartManualEdit = (matchId: string, baseValue: string) => {
    setErrorMsg('');
    setEditingId(matchId);
    setEditingValue(baseValue);
  };

  const handleSaveManualEdit = (matchId: string) => {
    setManualValues((prev) => ({ ...prev, [matchId]: editingValue }));
    setIgnoredIds((prev) => {
      const next = new Set(prev);
      next.delete(matchId);
      return next;
    });
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.add(matchId);
      return next;
    });
    setEditingId(null);
    setEditingValue('');
  };

  const handleConfirmApply = async () => {
    if (selectedMatches.length === 0 || applying || reverting) return;
    setApplying(true);
    setErrorMsg('');
    setStatusMsg('');

    try {
      const selections = selectedMatches.map((item) => ({
        item,
        nextValue: Object.prototype.hasOwnProperty.call(manualValues, item.id)
          ? manualValues[item.id]
          : item.proposedValue,
      }));

      const builtEntries = buildContactPatchesFromSelections(selections, {
        preserveWhitespace: true,
      });
      if (builtEntries.length === 0) {
        setErrorMsg('لا توجد تغييرات فعلية لتطبيقها على الحقول المحددة.');
        setShowConfirmApply(false);
        return;
      }

      const undoSnapshot: FindReplaceUndoEntry = {
        appliedAt: Date.now(),
        findText,
        replaceText,
        affectedMatchesCount: builtEntries.reduce((acc, e) => acc + e.changedFieldsCount, 0),
        items: builtEntries.map((entry) => ({
          contactId: entry.contact.id,
          name: entry.contact.name,
          revertPatch: entry.revertPatch,
        })),
      };

      const updatedContacts = await applyContactFindReplaceUpdates(
        account,
        builtEntries.map((entry) => ({ contact: entry.contact, patch: entry.patch })),
        false
      );

      if (updatedContacts.length > 0) {
        onContactsUpdated(updatedContacts);
        onUndoEntryChange(undoSnapshot);
        const appliedMatchIds = new Set(selectedMatches.map((m) => m.id));
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (const id of appliedMatchIds) next.delete(id);
          return next;
        });
        setManualValues((prev) => {
          const next = { ...prev };
          for (const id of appliedMatchIds) delete next[id];
          return next;
        });
        const msg = `تم تطبيق البحث والاستبدال على ${updatedContacts.length} بطاقة بنجاح.`;
        setStatusMsg(msg);
        onToast?.(msg);
      } else {
        setErrorMsg('لم يتم العثور على البطاقات المحددة لتحديثها.');
      }
      setShowConfirmApply(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تطبيق التعديلات.');
      setShowConfirmApply(false);
    } finally {
      setApplying(false);
    }
  };

  const handleUndoLastApply = async () => {
    if (!undoEntry || undoEntry.items.length === 0 || applying || reverting) return;
    setReverting(true);
    setErrorMsg('');
    setStatusMsg('');

    try {
      const contactById = new Map(contacts.map((c) => [c.id, c]));
      const revertEntries = undoEntry.items
        .map((saved) => {
          const currentContact = contactById.get(saved.contactId);
          if (!currentContact) return null;
          return {
            contact: currentContact,
            patch: saved.revertPatch,
          };
        })
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

      if (revertEntries.length === 0) {
        onUndoEntryChange(null);
        setErrorMsg('تعذر العثور على البطاقات السابقة للتراجع عنها.');
        return;
      }

      const revertedContacts = await applyContactFindReplaceUpdates(
        account,
        revertEntries,
        true
      );

      if (revertedContacts.length > 0) {
        onContactsUpdated(revertedContacts);
        onUndoEntryChange(null);
        const msg = `تم التراجع وإعادة القيم الأصلية لعدد ${revertedContacts.length} بطاقة.`;
        setStatusMsg(msg);
        onToast?.(msg);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر التراجع عن التعديلات.');
    } finally {
      setReverting(false);
    }
  };

  const content = (
    <div
      ref={modalContainerRef}
      className={
        embedded
          ? 'flex flex-col flex-1 min-h-0 overflow-hidden'
          : 'w-[90vw] max-w-full h-auto rounded-2xl border theme-surface shadow-2xl flex flex-col max-h-[90dvh] overflow-hidden'
      }
      onClick={embedded ? undefined : (e) => e.stopPropagation()}
    >
      {/* Fixed Header (hidden when embedded in unified hub) */}
      {!embedded && (
        <div className="flex items-center justify-between border-b theme-border px-4 sm:px-6 py-3 sm:py-4 shrink-0 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {onBack && <SettingsBackButton onClick={onBack} />}
            <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 flex items-center justify-center shrink-0">
              <Icon
                name="replace"
                className="h-4.5 w-4.5 sm:h-5 sm:w-5 text-[#004D46] dark:text-teal-300"
              />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold">بحث واستبدال</h2>
                {findText.length > 0 && (
                  <>
                    <span className="rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800 px-2.5 py-0.5 text-xs font-bold text-[#004D46] dark:text-teal-200 tabular-nums">
                      عدد المطابقات: {scanResult.totalMatchesCount}
                    </span>
                    <span className="rounded-lg border theme-border bg-white/80 dark:bg-slate-900/60 px-2.5 py-0.5 text-xs font-bold tabular-nums">
                      جهات الاتصال: {scanResult.uniqueContactsCount}
                    </span>
                  </>
                )}
              </div>
              <p className="text-xs theme-muted-text mt-0.5 hidden sm:block">
                معاينة ومراجعة النتائج يدوياً قبل تطبيق أي استبدال على قاعدة البيانات المحلية والسحابية.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 theme-muted-text hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
            data-tooltip="إغلاق"
            aria-label="إغلاق"
          >
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>
      )}

        {/* Fixed Top Controls & Action Buttons */}
        <div
          ref={controlsContainerRef}
          data-modal-controls="true"
          className="shrink-0 overflow-y-auto overscroll-contain border-b theme-border px-4 sm:px-6 py-3 sm:py-4 space-y-3"
        >
          {/* Search & Replace Panel */}
          <div className="rounded-2xl border theme-border theme-elevated p-3.5 sm:p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold theme-muted-text mb-1">
                  ابحث عن
                </label>
                <div className="relative">
                  <Icon
                    name="search"
                    className="h-4 w-4 theme-muted-text absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  />
                  <input
                    type="text"
                    value={findText}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      if (nextVal.length === 0) {
                        resetToInitialState();
                      } else {
                        setFindText(nextVal);
                        resetReviewState();
                      }
                    }}
                    placeholder="اكتب النص أو الرقم أو الرمز أو المسافة للبحث الحرفي المباشر..."
                    className="w-full rounded-xl border theme-border bg-white/90 dark:bg-slate-900/70 pr-9 pl-8 py-2 text-sm focus:border-[#004D46] focus:outline-none"
                  />
                  {findText.length > 0 && (
                    <button
                      type="button"
                      onClick={resetToInitialState}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 theme-muted-text hover:bg-black/5 dark:hover:bg-white/10"
                      data-tooltip="مسح نص البحث"
                      aria-label="مسح نص البحث"
                    >
                      <Icon name="x" className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="find-replace-field-scope"
                  className="block text-xs font-semibold theme-muted-text mb-1"
                >
                  نطاق البحث
                </label>
                <select
                  id="find-replace-field-scope"
                  value={fieldScope}
                  onChange={(e) => {
                    setFieldScope(e.target.value as FindReplaceFieldScope);
                    resetReviewState();
                  }}
                  className="w-full rounded-xl border theme-border bg-white/90 dark:bg-slate-900/70 px-3 py-2 text-sm focus:border-[#004D46] focus:outline-none"
                >
                  {FIND_REPLACE_SCOPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {showReplaceInput && (
              <div>
                <label className="block text-xs font-semibold theme-muted-text mb-1">
                  استبدل بـ
                </label>
                <input
                  type="text"
                  value={replaceText}
                  onChange={(e) => {
                    setReplaceText(e.target.value);
                    setShowConfirmApply(false);
                    setErrorMsg('');
                  }}
                  placeholder="النص البديل (اتركه فارغاً لحذف النص المطابق)..."
                  className="w-full rounded-xl border theme-border bg-white/90 dark:bg-slate-900/70 px-3 py-2 text-sm focus:border-[#004D46] focus:outline-none"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                aria-pressed={showReplaceInput}
                onClick={handleReplaceToggleClick}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  showReplaceInput
                    ? 'border-[#004D46] bg-[#004D46] text-white'
                    : 'theme-border bg-white/80 dark:bg-slate-900/60 hover:bg-black/5 dark:hover:bg-white/10'
                }`}
              >
                <Icon name="replace" className="h-3.5 w-3.5" />
                <span>استبدال</span>
              </button>

              <button
                type="button"
                disabled={selectableMatchIds.length === 0 || applying || reverting}
                onClick={handleReplaceAllClick}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#004D46] bg-[#004D46] text-white px-3.5 py-1.5 text-xs font-bold hover:opacity-95 disabled:opacity-50 transition-all"
              >
                <Icon name="check" className="h-3.5 w-3.5" />
                <span>استبدال الكل</span>
              </button>
            </div>
          </div>

          {/* Status / Undo / Error Banners */}
          {(undoEntry || statusMsg || errorMsg) && (
            <div className="space-y-2">
              {undoEntry && (
                <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs sm:text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                    تم تطبيق الاستبدال على {undoEntry.items.length} بطاقة (
                    {undoEntry.affectedMatchesCount} حقل). يمكنك التراجع فوراً.
                  </div>
                  <button
                    type="button"
                    disabled={reverting || applying}
                    onClick={() => void handleUndoLastApply()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-3.5 py-1.5 text-xs font-bold shadow-xs disabled:opacity-60 transition-colors"
                  >
                    <Icon
                      name="rotate-ccw"
                      className={`h-3.5 w-3.5 ${reverting ? 'animate-spin' : ''}`}
                    />
                    <span>{reverting ? 'جارٍ التراجع...' : 'تراجع'}</span>
                  </button>
                </div>
              )}

              {statusMsg && !undoEntry && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs sm:text-sm font-medium text-emerald-800 dark:text-emerald-200">
                  {statusMsg}
                </div>
              )}

              {errorMsg && (
                <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-xs sm:text-sm font-medium text-red-700 dark:text-red-300">
                  {errorMsg}
                </div>
              )}
            </div>
          )}

          {/* Review Action Bar */}
          {findText.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border theme-border theme-elevated px-3.5 py-2.5">
              <div className="text-xs font-semibold theme-muted-text tabular-nums">
                المطابقات: <strong>{scanResult.totalMatchesCount}</strong> — جهات الاتصال:{' '}
                <strong>{scanResult.uniqueContactsCount}</strong> — المحدد:{' '}
                <strong>{selectedMatches.length}</strong>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={selectableMatchIds.length === 0 || applying || reverting}
                  onClick={handleToggleSelectAll}
                  className="inline-flex items-center gap-1.5 rounded-xl border theme-border px-3 py-1.5 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-50 transition-colors"
                >
                  {allMatchesSelected ? (
                    <Icon name="check-square" className="h-4 w-4 text-[#004D46] dark:text-teal-300" />
                  ) : (
                    <Icon name="square" className="h-4 w-4 theme-muted-text" />
                  )}
                  <span>{allMatchesSelected ? 'إلغاء تحديد الكل' : 'تحديد الكل'}</span>
                </button>

                <button
                  type="button"
                  disabled={selectedMatches.length === 0 || applying || reverting}
                  onClick={() => {
                    setShowReplaceInput(true);
                    setShowConfirmApply(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#004D46] hover:opacity-95 text-white px-4 py-1.5 text-xs font-bold shadow-xs disabled:opacity-50 transition-all"
                >
                  <Icon name="check" className="h-4 w-4" />
                  <span>
                    تطبيق المحدد
                    {selectedMatches.length > 0 ? ` (${selectedMatches.length})` : ''}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Confirm Apply Bar */}
          {showConfirmApply && selectedMatches.length > 0 && (
            <div
              role="alertdialog"
              aria-label="تأكيد التطبيق"
              className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                <Icon
                  name="alert-triangle"
                  className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
                />
                <div className="text-xs sm:text-sm text-amber-950 dark:text-amber-100 leading-relaxed">
                  <strong>تأكيد التطبيق:</strong> سيتم تحديث{' '}
                  <span className="font-bold tabular-nums">{selectedMatches.length}</span> حقل (
                  <span className="font-bold tabular-nums">{selectedOccurrencesCount}</span> مطابقة)
                  في السحابة (Firestore) وقاعدة البيانات المحلية معاً
                  {replaceText === '' ? ' (سيتم حذف النص المطابق).' : '.'}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={applying}
                  onClick={() => setShowConfirmApply(false)}
                  className="rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3.5 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={applying}
                  onClick={() => void handleConfirmApply()}
                  className="rounded-xl bg-[#004D46] px-4 py-1.5 text-xs font-bold text-white hover:opacity-90 disabled:opacity-60"
                >
                  {applying ? 'جارٍ التطبيق...' : 'تأكيد التطبيق'}
                </button>
              </div>
            </div>
          )}

        </div>

        {/* Scrollable Results List Only */}
        <div
          ref={resultsContainerRef}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-3 sm:py-4"
        >
          <div className="space-y-3 pb-2">
            {findText.length === 0 ? (
              <div className="rounded-2xl border border-dashed theme-border p-8 text-center space-y-2">
                <div className="text-sm font-bold">ابدأ بكتابة النص المراد البحث عنه</div>
                <p className="text-xs theme-muted-text">
                  يتم البحث الحرفي الفوري مباشرة أثناء الكتابة، بما يشمل المسافات والرموز والفواصل وعلامات التشكيل.
                </p>
              </div>
            ) : matches.length === 0 ? (
              <div className="rounded-2xl border border-dashed theme-border p-8 text-center space-y-2">
                <div className="text-sm font-bold">لا توجد نتائج مطابقة</div>
                <p className="text-xs theme-muted-text">
                  جرّب تعديل نص البحث للعثور على تطابق حرفي.
                </p>
              </div>
            ) : (
              matches.map((item) => {
                const isIgnored = ignoredIds.has(item.id);
                const isSelected = selectedIds.has(item.id) && !isIgnored;
                const isEditing = editingId === item.id;
                const hasManualEdit = Object.prototype.hasOwnProperty.call(
                  manualValues,
                  item.id
                );
                const effectiveNextValue = hasManualEdit
                  ? manualValues[item.id]
                  : item.proposedValue;
                const showPreviewReplacement = showReplaceInput || hasManualEdit;

                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl border p-3.5 sm:p-4 transition-colors ${
                      isIgnored
                        ? 'theme-border opacity-60 bg-slate-100/60 dark:bg-slate-800/30'
                        : isSelected
                        ? 'border-[#004D46] bg-teal-50/40 dark:bg-teal-950/20'
                        : 'theme-border theme-elevated'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        disabled={applying || reverting}
                        onClick={() => toggleSelectOne(item.id)}
                        className="mt-0.5 rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
                        aria-label={`تحديد ${item.contact.name} - ${item.fieldLabel}`}
                      >
                        {isSelected ? (
                          <Icon
                            name="check-square"
                            className="h-5 w-5 text-[#004D46] dark:text-teal-300"
                          />
                        ) : (
                          <Icon name="square" className="h-5 w-5 theme-muted-text" />
                        )}
                      </button>

                      <div className="flex-1 min-w-0 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <h3 className="text-sm sm:text-base font-bold truncate">
                              {item.contact.name}
                            </h3>
                            <span className="rounded-md bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 px-2 py-0.5 text-[11px] font-semibold text-[#004D46] dark:text-teal-200">
                              {item.fieldLabel}
                            </span>
                            <span className="rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:text-amber-200 tabular-nums">
                              مطابقات: {item.matchCount ?? 1}
                            </span>
                            {item.contact.batchNumber && (
                              <span className="rounded-md bg-slate-200/80 dark:bg-slate-700 px-2 py-0.5 text-[11px] font-semibold theme-muted-text tabular-nums">
                                دفعة {item.contact.batchNumber}
                              </span>
                            )}
                            {hasManualEdit && (
                              <span className="rounded-md bg-sky-100 dark:bg-sky-950/60 border border-sky-300 dark:border-sky-800 px-2 py-0.5 text-[11px] font-semibold text-sky-800 dark:text-sky-200">
                                معدّل يدوياً
                              </span>
                            )}
                            {isIgnored && (
                              <span className="rounded-md bg-slate-200 dark:bg-slate-700 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                                تم التجاهل
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={applying || reverting}
                              onClick={() =>
                                isEditing
                                  ? (setEditingId(null), setEditingValue(''))
                                  : handleStartManualEdit(item.id, effectiveNextValue)
                              }
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold border transition-colors ${
                                isEditing
                                  ? 'border-[#004D46] bg-teal-50 dark:bg-teal-950/50 text-[#004D46] dark:text-teal-200'
                                  : 'theme-border hover:bg-black/5 dark:hover:bg-white/10'
                              }`}
                            >
                              <Icon name="edit" className="h-3.5 w-3.5" />
                              <span>تعديل يدوي</span>
                            </button>

                            <button
                              type="button"
                              disabled={applying || reverting}
                              onClick={() => handleIgnore(item.id)}
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold border transition-colors ${
                                isIgnored
                                  ? 'border-slate-400 bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-slate-100'
                                  : 'theme-border hover:bg-black/5 dark:hover:bg-white/10 theme-muted-text'
                              }`}
                            >
                              <Icon name="eye-off" className="h-3.5 w-3.5" />
                              <span>تجاهل</span>
                            </button>
                          </div>
                        </div>

                        <div
                          className={`grid grid-cols-1 gap-2 text-xs ${
                            showPreviewReplacement ? 'md:grid-cols-2' : ''
                          }`}
                        >
                          <div className="rounded-xl border border-rose-200/90 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/25 px-3 py-2 space-y-0.5">
                            <div className="font-bold text-rose-800 dark:text-rose-300">
                              القيمة الحالية
                            </div>
                            <div className="text-slate-800 dark:text-slate-100 leading-relaxed break-words whitespace-pre-wrap">
                              {renderHighlightedText(item.currentValue, item.ranges)}
                            </div>
                          </div>

                          {showPreviewReplacement && (
                            <div className="rounded-xl border border-emerald-200/90 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25 px-3 py-2 space-y-0.5">
                              <div className="font-bold text-emerald-800 dark:text-emerald-300">
                                القيمة بعد الاستبدال
                              </div>
                              <div className="text-slate-800 dark:text-slate-100 leading-relaxed break-words whitespace-pre-wrap">
                                {effectiveNextValue.length > 0 ? effectiveNextValue : '— (فارغ)'}
                              </div>
                            </div>
                          )}
                        </div>

                        {isEditing && (
                          <div className="rounded-xl border theme-border bg-white/90 dark:bg-slate-900/80 p-3 space-y-2.5">
                            <label className="block text-xs font-bold text-[#004D46] dark:text-teal-300">
                              تعديل القيمة الجديدة يدوياً
                            </label>
                            <input
                              type="text"
                              value={editingValue}
                              onChange={(e) => setEditingValue(e.target.value)}
                              className="w-full rounded-lg border theme-border bg-white dark:bg-slate-800 px-3 py-1.5 text-xs focus:border-[#004D46] focus:outline-none"
                            />
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingId(null);
                                  setEditingValue('');
                                }}
                                className="rounded-lg border theme-border px-3 py-1.5 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10"
                              >
                                إلغاء
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSaveManualEdit(item.id)}
                                className="rounded-lg bg-[#004D46] px-3.5 py-1.5 text-xs font-bold text-white hover:opacity-90"
                              >
                                حفظ التعديل
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Fixed Footer */}
        <div className="border-t theme-border px-4 sm:px-6 py-3 flex items-center justify-between gap-3 shrink-0 bg-[var(--app-surface)]">
          <div className="text-xs theme-muted-text tabular-nums">
            المحدد للتطبيق: <strong>{selectedMatches.length}</strong>
          </div>
          {!embedded && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border theme-border px-4 py-2 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10"
            >
              إغلاق
            </button>
          )}
        </div>
    </div>
  );

  if (embedded) {
    return content;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2 sm:p-4 overflow-hidden overscroll-none"
      dir="rtl"
      onClick={onClose}
    >
      {content}
    </div>
  );
};
