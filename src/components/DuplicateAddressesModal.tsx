import React, { useEffect, useMemo, useState } from 'react';
import { Icon } from './Icon';
import { SettingsBackButton } from './SettingsBackButton';
import {
  ADDRESS_FIELD_LABELS_AR,
  ADDRESS_FIELD_ORDER,
  areAddressFieldsEqual,
  extractContactAddressFields,
  formatAddressFieldsForDisplay,
  normalizeAddressPartForDedup,
  scanContactsForDuplicateAddresses,
  type ContactAddressFields,
} from '../services/addressDeduplication';
import { applyContactAddressDeduplicationUpdates } from '../services/firestoreService';
import { PermissionService } from '../services/permissionService';
import type { Contact, UserAccount } from '../types/contact';

export interface DuplicateAddressUndoEntry {
  appliedAt: number;
  items: Array<{
    contactId: string;
    name: string;
    originalFields: ContactAddressFields;
  }>;
}

interface DuplicateAddressesModalProps {
  account: UserAccount;
  contacts: Contact[];
  undoEntry: DuplicateAddressUndoEntry | null;
  onUndoEntryChange: (entry: DuplicateAddressUndoEntry | null) => void;
  onContactsUpdated: (updatedContacts: Contact[]) => void;
  onToast?: (msg: string) => void;
  onClose: () => void;
  onBack?: () => void;
  embedded?: boolean;
  onSummaryCountChange?: (label: string | null) => void;
}

export const DuplicateAddressesModal: React.FC<DuplicateAddressesModalProps> = ({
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
  const isAuthorizedAdmin = PermissionService.can(
    account,
    'settings.duplicate_addresses'
  );

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [ignoredIds, setIgnoredIds] = useState<Set<string>>(new Set());
  const [customDrafts, setCustomDrafts] = useState<Record<string, ContactAddressFields>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState<ContactAddressFields | null>(null);
  const [showConfirmApply, setShowConfirmApply] = useState(false);
  const [applying, setApplying] = useState(false);
  const [reverting, setReverting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const candidates = useMemo(() => {
    if (!isAuthorizedAdmin) return [];
    return scanContactsForDuplicateAddresses(contacts);
  }, [contacts, isAuthorizedAdmin]);

  const filteredCandidates = useMemo(() => {
    const q = normalizeAddressPartForDedup(searchTerm);
    const rawQ = searchTerm.trim().toLowerCase();
    if (!q && !rawQ) return candidates;

    return candidates.filter((item) => {
      const draft = customDrafts[item.contact.id] || item.proposedFields;
      const draftDisplay = formatAddressFieldsForDisplay(draft);
      const nameNorm = normalizeAddressPartForDedup(item.contact.name);
      const curNorm = normalizeAddressPartForDedup(item.currentAddress);
      const propNorm = normalizeAddressPartForDedup(draftDisplay);
      if (q && (nameNorm.includes(q) || curNorm.includes(q) || propNorm.includes(q))) {
        return true;
      }
      if (
        rawQ &&
        (item.contact.name.toLowerCase().includes(rawQ) ||
          item.currentAddress.toLowerCase().includes(rawQ) ||
          draftDisplay.toLowerCase().includes(rawQ) ||
          item.contact.batchNumber.toLowerCase().includes(rawQ))
      ) {
        return true;
      }
      return false;
    });
  }, [candidates, customDrafts, searchTerm]);

  const selectableFilteredIds = useMemo(
    () =>
      filteredCandidates
        .filter((item) => !ignoredIds.has(item.contact.id))
        .map((item) => item.contact.id),
    [filteredCandidates, ignoredIds]
  );

  const allFilteredSelected =
    selectableFilteredIds.length > 0 &&
    selectableFilteredIds.every((id) => selectedIds.has(id));

  const selectedCandidatesToApply = useMemo(
    () =>
      candidates.filter(
        (item) => selectedIds.has(item.contact.id) && !ignoredIds.has(item.contact.id)
      ),
    [candidates, ignoredIds, selectedIds]
  );

  useEffect(() => {
    if (!embedded || !onSummaryCountChange) return;
    onSummaryCountChange(
      searchTerm.trim()
        ? `النتائج: ${filteredCandidates.length} من ${candidates.length}`
        : `عدد النتائج: ${candidates.length}`
    );
  }, [candidates.length, embedded, filteredCandidates.length, onSummaryCountChange, searchTerm]);

  if (!isAuthorizedAdmin) {
    return null;
  }

  const toggleSelectOne = (contactId: string) => {
    setErrorMsg('');
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(contactId)) {
        next.delete(contactId);
      } else {
        next.add(contactId);
      }
      return next;
    });
    if (ignoredIds.has(contactId)) {
      setIgnoredIds((prev) => {
        const next = new Set(prev);
        next.delete(contactId);
        return next;
      });
    }
  };

  const handleToggleSelectAll = () => {
    setErrorMsg('');
    if (selectableFilteredIds.length === 0) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const id of selectableFilteredIds) next.delete(id);
      } else {
        for (const id of selectableFilteredIds) next.add(id);
      }
      return next;
    });
  };

  const handleAccept = (contactId: string) => {
    setErrorMsg('');
    setIgnoredIds((prev) => {
      const next = new Set(prev);
      next.delete(contactId);
      return next;
    });
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.add(contactId);
      return next;
    });
  };

  const handleIgnore = (contactId: string) => {
    setErrorMsg('');
    const wasIgnored = ignoredIds.has(contactId);
    setIgnoredIds((prev) => {
      const next = new Set(prev);
      if (wasIgnored) {
        next.delete(contactId);
      } else {
        next.add(contactId);
      }
      return next;
    });
    if (!wasIgnored) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(contactId);
        return next;
      });
      if (editingId === contactId) {
        setEditingId(null);
        setEditingDraft(null);
      }
    }
  };

  const handleStartManualEdit = (contactId: string, baseFields: ContactAddressFields) => {
    setErrorMsg('');
    setEditingId(contactId);
    setEditingDraft({ ...baseFields });
  };

  const handleSaveManualEdit = (contactId: string) => {
    if (!editingDraft) return;
    const cleanedDraft: ContactAddressFields = {
      governorate: editingDraft.governorate.trim(),
      district: editingDraft.district.trim(),
      subDistrict: editingDraft.subDistrict.trim(),
      street: editingDraft.street.trim(),
      village: editingDraft.village.trim(),
    };
    setCustomDrafts((prev) => ({ ...prev, [contactId]: cleanedDraft }));
    setIgnoredIds((prev) => {
      const next = new Set(prev);
      next.delete(contactId);
      return next;
    });
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.add(contactId);
      return next;
    });
    setEditingId(null);
    setEditingDraft(null);
  };

  const handleConfirmApply = async () => {
    if (selectedCandidatesToApply.length === 0 || applying || reverting) return;
    setApplying(true);
    setErrorMsg('');
    setStatusMsg('');

    try {
      const entriesToUpdate = selectedCandidatesToApply.map((item) => {
        const draft = customDrafts[item.contact.id] || item.proposedFields;
        return {
          contact: item.contact,
          nextFields: draft,
        };
      });

      const undoSnapshot: DuplicateAddressUndoEntry = {
        appliedAt: Date.now(),
        items: selectedCandidatesToApply.map((item) => ({
          contactId: item.contact.id,
          name: item.contact.name,
          originalFields: extractContactAddressFields(item.contact),
        })),
      };

      const updatedContacts = await applyContactAddressDeduplicationUpdates(
        account,
        entriesToUpdate,
        false
      );

      if (updatedContacts.length > 0) {
        onContactsUpdated(updatedContacts);
        onUndoEntryChange(undoSnapshot);
        const appliedIdSet = new Set(updatedContacts.map((c) => c.id));
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (const id of appliedIdSet) next.delete(id);
          return next;
        });
        setCustomDrafts((prev) => {
          const next = { ...prev };
          for (const id of appliedIdSet) delete next[id];
          return next;
        });
        const msg = `تم تطبيق تعديل العنوان على ${updatedContacts.length} بطاقة بنجاح.`;
        setStatusMsg(msg);
        onToast?.(msg);
      } else {
        setErrorMsg('لم يتم العثور على البطاقات المحددة لتحديثها.');
      }
      setShowConfirmApply(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تطبيق التعديلات على العناوين.');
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
            nextFields: saved.originalFields,
          };
        })
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

      if (revertEntries.length === 0) {
        onUndoEntryChange(null);
        setErrorMsg('تعذر العثور على البطاقات السابقة للتراجع عنها.');
        return;
      }

      const revertedContacts = await applyContactAddressDeduplicationUpdates(
        account,
        revertEntries,
        true
      );

      if (revertedContacts.length > 0) {
        onContactsUpdated(revertedContacts);
        onUndoEntryChange(null);
        const msg = `تم التراجع وإعادة العناوين الأصلية فورًا لعدد ${revertedContacts.length} بطاقة.`;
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
      className={
        embedded
          ? 'flex flex-col flex-1 min-h-0 overflow-hidden'
          : 'w-[90vw] max-w-full h-auto rounded-2xl border theme-surface shadow-2xl flex flex-col max-h-[90dvh]'
      }
      onClick={embedded ? undefined : (e) => e.stopPropagation()}
    >
      {/* Header (hidden when embedded in unified hub) */}
      {!embedded && (
        <div className="flex items-center justify-between border-b theme-border px-5 sm:px-6 py-4 shrink-0 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {onBack && <SettingsBackButton onClick={onBack} />}
            <div className="h-10 w-10 rounded-xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 flex items-center justify-center shrink-0">
              <Icon name="sparkles" className="h-5 w-5 text-[#004D46] dark:text-teal-300" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold">فرز العناوين المكررة</h2>
                <span className="rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800 px-2.5 py-0.5 text-xs font-bold text-[#004D46] dark:text-teal-200 tabular-nums">
                  {searchTerm.trim()
                    ? `النتائج: ${filteredCandidates.length} من ${candidates.length}`
                    : `عدد النتائج: ${candidates.length}`}
                </span>
              </div>
              <p className="text-xs theme-muted-text mt-0.5">
                فحص تكرار أجزاء العنوان داخل كل بطاقة على حدة ومراجعتها يدوياً قبل أي تعديل.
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

        {/* Status / Undo / Error Banners */}
        {(undoEntry || statusMsg || errorMsg) && (
          <div className="px-5 sm:px-6 pt-3 space-y-2 shrink-0">
            {undoEntry && (
              <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs sm:text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                  تم تطبيق التعديلات على {undoEntry.items.length} بطاقة. يمكنك التراجع فوراً لإعادة العناوين الأصلية.
                </div>
                <button
                  type="button"
                  disabled={reverting || applying}
                  onClick={() => void handleUndoLastApply()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white px-3.5 py-1.5 text-xs font-bold shadow-xs disabled:opacity-60 transition-colors"
                >
                  <Icon name="rotate-ccw" className={`h-3.5 w-3.5 ${reverting ? 'animate-spin' : ''}`} />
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

        {/* Toolbar: Search + Select All + Apply Selected */}
        <div className="px-5 sm:px-6 py-3 border-b theme-border flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0">
          <div className="relative flex-1">
            <Icon name="search" className="h-4 w-4 theme-muted-text absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="بحث بالاسم أو العنوان داخل النتائج..."
              className="w-full rounded-xl border theme-border bg-white/80 dark:bg-slate-900/70 pr-9 pl-8 py-2 text-sm focus:border-[#004D46] focus:outline-none"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 theme-muted-text hover:bg-black/5 dark:hover:bg-white/10"
                data-tooltip="مسح البحث"
                aria-label="مسح البحث"
              >
                <Icon name="x" className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={selectableFilteredIds.length === 0 || applying || reverting}
              onClick={handleToggleSelectAll}
              className="inline-flex items-center gap-1.5 rounded-xl border theme-border px-3 py-2 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-50 transition-colors"
            >
              {allFilteredSelected ? (
                <Icon name="check-square" className="h-4 w-4 text-[#004D46] dark:text-teal-300" />
              ) : (
                <Icon name="square" className="h-4 w-4 theme-muted-text" />
              )}
              <span>{allFilteredSelected ? 'إلغاء تحديد الكل' : 'تحديد الكل'}</span>
            </button>

            <button
              type="button"
              disabled={selectedCandidatesToApply.length === 0 || applying || reverting}
              onClick={() => setShowConfirmApply(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#004D46] hover:opacity-95 text-white px-4 py-2 text-xs font-bold shadow-xs disabled:opacity-50 transition-all"
            >
              <Icon name="check" className="h-4 w-4" />
              <span>
                تطبيق المحدد
                {selectedCandidatesToApply.length > 0
                  ? ` (${selectedCandidatesToApply.length})`
                  : ''}
              </span>
            </button>
          </div>
        </div>

        {/* Confirm Apply Dialog Bar */}
        {showConfirmApply && selectedCandidatesToApply.length > 0 && (
          <div
            role="alertdialog"
            aria-label="تأكيد التطبيق"
            className="mx-5 sm:mx-6 mt-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0"
          >
            <div className="flex items-start gap-2.5">
              <Icon name="alert-triangle" className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm text-amber-950 dark:text-amber-100 leading-relaxed">
                <strong>تأكيد التطبيق:</strong> سيتم تحديث العناوين في{' '}
                <span className="font-bold tabular-nums">{selectedCandidatesToApply.length}</span>{' '}
                بطاقة محددة في السحابة (Firestore) وقاعدة البيانات المحلية معاً.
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

        {/* Results List */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 min-h-0 space-y-3">
          {candidates.length === 0 ? (
            <div className="rounded-2xl border border-dashed theme-border p-8 text-center space-y-2">
              <div className="text-sm font-bold">لا توجد عناوين مكررة</div>
              <p className="text-xs theme-muted-text">
                تم فحص جميع البطاقات ({contacts.filter((c) => c.deleted !== true).length}) ولم يتم العثور على أجزاء عنوان مكررة داخل أي بطاقة.
              </p>
            </div>
          ) : filteredCandidates.length === 0 ? (
            <div className="rounded-2xl border border-dashed theme-border p-8 text-center space-y-2">
              <div className="text-sm font-bold">لا توجد نتائج مطابقة للبحث</div>
              <p className="text-xs theme-muted-text">
                جرّب كلمة بحث أخرى أو امسح مربع البحث لعرض جميع النتائج ({candidates.length}).
              </p>
            </div>
          ) : (
            filteredCandidates.map((item) => {
              const contactId = item.contact.id;
              const isIgnored = ignoredIds.has(contactId);
              const isSelected = selectedIds.has(contactId) && !isIgnored;
              const isEditing = editingId === contactId;
              const activeDraft = customDrafts[contactId] || item.proposedFields;
              const proposedAddressDisplay = formatAddressFieldsForDisplay(activeDraft);
              const isManuallyEdited = Boolean(
                customDrafts[contactId] &&
                  !areAddressFieldsEqual(customDrafts[contactId], item.proposedFields)
              );

              return (
                <div
                  key={contactId}
                  className={`rounded-2xl border p-3.5 sm:p-4 transition-colors ${
                    isIgnored
                      ? 'theme-border opacity-60 bg-slate-100/60 dark:bg-slate-800/30'
                      : isSelected
                      ? 'border-[#004D46] bg-teal-50/40 dark:bg-teal-950/20'
                      : 'theme-border theme-elevated'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {/* Checkbox */}
                    <button
                      type="button"
                      disabled={applying || reverting}
                      onClick={() => toggleSelectOne(contactId)}
                      className="mt-0.5 rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
                      aria-label={`تحديد ${item.contact.name}`}
                    >
                      {isSelected ? (
                        <Icon name="check-square" className="h-5 w-5 text-[#004D46] dark:text-teal-300" />
                      ) : (
                        <Icon name="square" className="h-5 w-5 theme-muted-text" />
                      )}
                    </button>

                    <div className="flex-1 min-w-0 space-y-2.5">
                      {/* Card Header: Name + Status Badges */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <h3 className="text-sm sm:text-base font-bold truncate">
                            {item.contact.name}
                          </h3>
                          {item.contact.batchNumber && (
                            <span className="rounded-md bg-slate-200/80 dark:bg-slate-700 px-2 py-0.5 text-[11px] font-semibold theme-muted-text tabular-nums">
                              دفعة {item.contact.batchNumber}
                            </span>
                          )}
                          {isManuallyEdited && (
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

                        {/* Action Buttons */}
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={applying || reverting}
                            onClick={() => handleAccept(contactId)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold border transition-colors ${
                              isSelected
                                ? 'border-[#004D46] bg-[#004D46] text-white'
                                : 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                            }`}
                          >
                            <Icon name="check" className="h-3.5 w-3.5" />
                            <span>قبول</span>
                          </button>

                          <button
                            type="button"
                            disabled={applying || reverting}
                            onClick={() => handleIgnore(contactId)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold border transition-colors ${
                              isIgnored
                                ? 'border-slate-400 bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-slate-100'
                                : 'theme-border hover:bg-black/5 dark:hover:bg-white/10 theme-muted-text'
                            }`}
                          >
                            <Icon name="eye-off" className="h-3.5 w-3.5" />
                            <span>تجاهل</span>
                          </button>

                          <button
                            type="button"
                            disabled={applying || reverting}
                            onClick={() =>
                              isEditing
                                ? (setEditingId(null), setEditingDraft(null))
                                : handleStartManualEdit(contactId, activeDraft)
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
                        </div>
                      </div>

                      {/* Current vs Proposed Address */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                        <div className="rounded-xl border border-rose-200/90 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/25 px-3 py-2 space-y-0.5">
                          <div className="font-bold text-rose-800 dark:text-rose-300">
                            العنوان الحالي
                          </div>
                          <div className="text-slate-800 dark:text-slate-100 leading-relaxed break-words">
                            {item.currentAddress || '—'}
                          </div>
                        </div>

                        <div className="rounded-xl border border-emerald-200/90 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25 px-3 py-2 space-y-0.5">
                          <div className="font-bold text-emerald-800 dark:text-emerald-300">
                            العنوان المقترح
                          </div>
                          <div className="text-slate-800 dark:text-slate-100 leading-relaxed break-words">
                            {proposedAddressDisplay || '—'}
                          </div>
                        </div>
                      </div>

                      {/* Inline Manual Editor */}
                      {isEditing && editingDraft && (
                        <div className="rounded-xl border theme-border bg-white/90 dark:bg-slate-900/80 p-3 space-y-3">
                          <div className="text-xs font-bold text-[#004D46] dark:text-teal-300">
                            تعديل أجزاء العنوان يدوياً
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {ADDRESS_FIELD_ORDER.map((fieldKey) => (
                              <div key={fieldKey}>
                                <label className="block text-[11px] font-semibold theme-muted-text mb-1">
                                  {ADDRESS_FIELD_LABELS_AR[fieldKey]}
                                </label>
                                <input
                                  type="text"
                                  value={editingDraft[fieldKey]}
                                  onChange={(e) =>
                                    setEditingDraft((prev) =>
                                      prev
                                        ? { ...prev, [fieldKey]: e.target.value }
                                        : prev
                                    )
                                  }
                                  className="w-full rounded-lg border theme-border bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs focus:border-[#004D46] focus:outline-none"
                                />
                              </div>
                            ))}
                          </div>
                          <div className="rounded-lg bg-slate-100/80 dark:bg-slate-800/70 px-3 py-2 text-xs">
                            <span className="font-semibold theme-muted-text">
                              المعاينة بعد التعديل:{' '}
                            </span>
                            <span className="font-semibold">
                              {formatAddressFieldsForDisplay(editingDraft) || '—'}
                            </span>
                          </div>
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setEditingDraft(null);
                              }}
                              className="rounded-lg border theme-border px-3 py-1.5 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10"
                            >
                              إلغاء
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveManualEdit(contactId)}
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

        {/* Footer */}
        <div className="border-t theme-border px-5 sm:px-6 py-3 flex items-center justify-between gap-3 shrink-0">
          <div className="text-xs theme-muted-text tabular-nums">
            المحدد للتطبيق: <strong>{selectedCandidatesToApply.length}</strong>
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-4"
      dir="rtl"
      onClick={onClose}
    >
      {content}
    </div>
  );
};
