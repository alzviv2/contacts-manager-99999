import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import { SettingsBackButton } from './SettingsBackButton';
import { FindReplaceModal, type FindReplaceUndoEntry } from './FindReplaceModal';
import {
  DuplicateAddressesModal,
  type DuplicateAddressUndoEntry,
} from './DuplicateAddressesModal';
import { GlobalDuplicatesModal } from './GlobalDuplicatesModal';
import { PermissionService, type PermissionKey } from '../services/permissionService';
import type { Contact, UserAccount } from '../types/contact';

export type SearchInspectionHubTab =
  | 'find_replace'
  | 'duplicate_addresses'
  | 'global_duplicates';

interface SearchInspectionHubModalProps {
  account: UserAccount;
  contacts: Contact[];
  initialTab: SearchInspectionHubTab;
  canAccessFindReplace: boolean;
  canAccessDuplicateAddresses: boolean;
  canAccessGlobalDuplicates: boolean;
  findReplaceUndoEntry: FindReplaceUndoEntry | null;
  onFindReplaceUndoEntryChange: (entry: FindReplaceUndoEntry | null) => void;
  duplicateAddressUndoEntry: DuplicateAddressUndoEntry | null;
  onDuplicateAddressUndoEntryChange: (entry: DuplicateAddressUndoEntry | null) => void;
  onContactsUpdated: (updatedContacts: Contact[]) => void;
  onContactsDeleted: (removedIds: string[]) => void;
  onOpenContact: (contact: Contact) => void;
  onToast: (msg: string) => void;
  onClose: () => void;
  onBack?: () => void;
  onTabChange?: (tab: SearchInspectionHubTab) => void;
}

interface HubTabDef {
  id: SearchInspectionHubTab;
  label: string;
  subtitle: string;
  icon: 'replace' | 'sparkles' | 'layers';
  permissionKey: PermissionKey;
}

const HUB_TABS: HubTabDef[] = [
  {
    id: 'find_replace',
    label: 'بحث واستبدال',
    subtitle: 'معاينة ومراجعة النتائج يدوياً قبل تطبيق أي استبدال على قاعدة البيانات المحلية والسحابية.',
    icon: 'replace',
    permissionKey: 'settings.find_replace',
  },
  {
    id: 'duplicate_addresses',
    label: 'العناوين المتكررة',
    subtitle: 'فحص تكرار أجزاء العنوان داخل كل بطاقة على حدة ومراجعتها يدوياً قبل أي تعديل.',
    icon: 'sparkles',
    permissionKey: 'settings.duplicate_addresses',
  },
  {
    id: 'global_duplicates',
    label: 'التكرار الشامل',
    subtitle: 'فحص تكرار الأسماء والأرقام والبطاقة كاملة مع النقل الآمن إلى سلة المحذوفات.',
    icon: 'layers',
    permissionKey: 'settings.global_duplicates',
  },
];

export const SearchInspectionHubModal: React.FC<SearchInspectionHubModalProps> = ({
  account,
  contacts,
  initialTab,
  canAccessFindReplace,
  canAccessDuplicateAddresses,
  canAccessGlobalDuplicates,
  findReplaceUndoEntry,
  onFindReplaceUndoEntryChange,
  duplicateAddressUndoEntry,
  onDuplicateAddressUndoEntryChange,
  onContactsUpdated,
  onContactsDeleted,
  onOpenContact,
  onToast,
  onClose,
  onBack,
  onTabChange,
}) => {
  const allowedTabs = useMemo(() => {
    return HUB_TABS.filter((tab) => {
      if (!PermissionService.can(account, tab.permissionKey)) return false;
      if (tab.id === 'find_replace') return canAccessFindReplace;
      if (tab.id === 'duplicate_addresses') return canAccessDuplicateAddresses;
      if (tab.id === 'global_duplicates') return canAccessGlobalDuplicates;
      return false;
    });
  }, [account, canAccessDuplicateAddresses, canAccessFindReplace, canAccessGlobalDuplicates]);

  const resolveAllowedTab = (requested: SearchInspectionHubTab): SearchInspectionHubTab | null => {
    if (allowedTabs.some((t) => t.id === requested)) return requested;
    return allowedTabs[0]?.id ?? null;
  };

  const [activeTab, setActiveTab] = useState<SearchInspectionHubTab | null>(() =>
    resolveAllowedTab(initialTab)
  );
  // Track only tabs the user has actually opened so inactive/unvisited tools (especially
  // GlobalDuplicatesModal's automatic scan) do not mount or consume resources until activated.
  const [visitedTabs, setVisitedTabs] = useState<Set<SearchInspectionHubTab>>(() => {
    const initial = resolveAllowedTab(initialTab);
    return initial ? new Set([initial]) : new Set();
  });
  const [summaryBadges, setSummaryBadges] = useState<
    Partial<Record<SearchInspectionHubTab, string | null>>
  >({});

  const panelRefs = useRef<Partial<Record<SearchInspectionHubTab, HTMLDivElement | null>>>({});
  const savedScrollTopsRef = useRef<Partial<Record<SearchInspectionHubTab, number>>>({});

  const captureScrollPosition = useCallback((tabId: SearchInspectionHubTab | null) => {
    if (!tabId) return;
    const panel = panelRefs.current[tabId];
    if (!panel) return;
    const scroller = panel.querySelector<HTMLElement>('.overflow-y-auto.flex-1');
    if (scroller) {
      savedScrollTopsRef.current[tabId] = scroller.scrollTop;
    }
  }, []);

  const restoreScrollPosition = useCallback((tabId: SearchInspectionHubTab | null) => {
    if (!tabId) return;
    const saved = savedScrollTopsRef.current[tabId];
    if (typeof saved !== 'number') return;
    if (typeof requestAnimationFrame !== 'function') return;
    requestAnimationFrame(() => {
      const panel = panelRefs.current[tabId];
      const scroller = panel?.querySelector<HTMLElement>('.overflow-y-auto.flex-1');
      if (scroller) {
        scroller.scrollTop = saved;
      }
    });
  }, []);

  const markTabVisited = useCallback((tabId: SearchInspectionHubTab) => {
    setVisitedTabs((prev) => {
      if (prev.has(tabId)) return prev;
      const next = new Set(prev);
      next.add(tabId);
      return next;
    });
  }, []);

  const updateSummaryBadge = useCallback(
    (tabId: SearchInspectionHubTab, label: string | null) => {
      setSummaryBadges((prev) => {
        if (prev[tabId] === label) return prev;
        return { ...prev, [tabId]: label };
      });
    },
    []
  );

  const handleFindReplaceSummary = useCallback(
    (label: string | null) => updateSummaryBadge('find_replace', label),
    [updateSummaryBadge]
  );
  const handleDuplicateAddressesSummary = useCallback(
    (label: string | null) => updateSummaryBadge('duplicate_addresses', label),
    [updateSummaryBadge]
  );
  const handleGlobalDuplicatesSummary = useCallback(
    (label: string | null) => updateSummaryBadge('global_duplicates', label),
    [updateSummaryBadge]
  );

  // Sync if caller requests a different initial tab while open
  useEffect(() => {
    const resolved = resolveAllowedTab(initialTab);
    if (!resolved) return;
    if (resolved !== activeTab) {
      captureScrollPosition(activeTab);
      setActiveTab(resolved);
      markTabVisited(resolved);
      restoreScrollPosition(resolved);
    } else {
      markTabVisited(resolved);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab]);

  // Fall back cleanly and prune unauthorized tabs if permissions change live
  useEffect(() => {
    const allowedIdSet = new Set(allowedTabs.map((t) => t.id));
    setVisitedTabs((prev) => {
      let changed = false;
      const next = new Set<SearchInspectionHubTab>();
      for (const id of prev) {
        if (allowedIdSet.has(id)) {
          next.add(id);
        } else {
          changed = true;
          delete savedScrollTopsRef.current[id];
        }
      }
      return changed ? next : prev;
    });

    if (allowedTabs.length === 0) {
      setActiveTab(null);
      return;
    }
    if (!activeTab || !allowedIdSet.has(activeTab)) {
      const next = allowedTabs[0].id;
      setActiveTab(next);
      markTabVisited(next);
      restoreScrollPosition(next);
      onTabChange?.(next);
    }
  }, [activeTab, allowedTabs, markTabVisited, onTabChange, restoreScrollPosition]);

  const handleSelectTab = (tab: HubTabDef) => {
    if (!PermissionService.can(account, tab.permissionKey)) {
      onToast('ليس لديك صلاحية للوصول إلى هذا التبويب.');
      return;
    }
    if (!allowedTabs.some((t) => t.id === tab.id)) return;
    if (tab.id === activeTab) return;
    captureScrollPosition(activeTab);
    setActiveTab(tab.id);
    markTabVisited(tab.id);
    restoreScrollPosition(tab.id);
    onTabChange?.(tab.id);
  };

  if (allowedTabs.length === 0 || !activeTab) {
    return null;
  }

  const activeDef = allowedTabs.find((t) => t.id === activeTab) ?? allowedTabs[0];
  const activeSummaryBadge = summaryBadges[activeTab] ?? null;
  const isTabAllowed = (tabId: SearchInspectionHubTab) =>
    allowedTabs.some((t) => t.id === tabId);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2 sm:p-4 overflow-hidden overscroll-none"
      dir="rtl"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="search-inspection-hub-title"
        className="w-[94vw] max-w-5xl h-auto rounded-2xl border theme-border theme-surface shadow-2xl flex flex-col max-h-[90dvh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Unified Header */}
        <div className="flex items-center justify-between border-b theme-border px-4 sm:px-6 py-3 sm:py-4 shrink-0 gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            {onBack && <SettingsBackButton onClick={onBack} />}
            <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 flex items-center justify-center shrink-0">
              <Icon
                name={activeDef.icon}
                className="h-4.5 w-4.5 sm:h-5 sm:w-5 text-[#004D46] dark:text-teal-300"
              />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="search-inspection-hub-title"
                  className="text-base sm:text-lg font-bold truncate"
                >
                  مركز البحث والفحص
                </h2>
                {activeSummaryBadge && (
                  <span className="rounded-lg bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800 px-2.5 py-0.5 text-xs font-bold text-[#004D46] dark:text-teal-200 tabular-nums whitespace-nowrap">
                    {activeSummaryBadge}
                  </span>
                )}
              </div>
              <p className="text-xs theme-muted-text mt-0.5 truncate hidden sm:block">
                {activeDef.subtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border theme-border theme-muted-text hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
            data-tooltip="إغلاق"
            aria-label="إغلاق"
          >
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>

        {/* Unified Tabs Bar */}
        <div
          role="tablist"
          aria-label="أدوات مركز البحث والفحص"
          className="flex flex-nowrap items-center gap-2 overflow-x-auto no-scrollbar border-b theme-border theme-elevated/40 px-4 sm:px-6 py-2.5 shrink-0"
        >
          {allowedTabs.map((tab) => {
            const isSelected = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`hub-tab-${tab.id}`}
                aria-selected={isSelected}
                aria-controls={`hub-panel-${tab.id}`}
                onClick={() => handleSelectTab(tab)}
                className={`shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors min-h-[40px] ${
                  isSelected
                    ? 'border-[var(--app-primary-strong)] bg-[var(--app-primary-strong)] text-[var(--app-on-accent)] shadow-xs'
                    : 'theme-border theme-surface text-[var(--app-text)] hover:opacity-90'
                }`}
              >
                <Icon name={tab.icon} className="h-4 w-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tool Panels: lazy-mounted on first visit and kept mounted (hidden when inactive) */}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {isTabAllowed('find_replace') && visitedTabs.has('find_replace') && (
            <div
              ref={(el) => {
                panelRefs.current.find_replace = el;
              }}
              role="tabpanel"
              id="hub-panel-find_replace"
              aria-labelledby="hub-tab-find_replace"
              hidden={activeTab !== 'find_replace'}
              className={
                activeTab === 'find_replace'
                  ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
                  : 'hidden'
              }
            >
              <FindReplaceModal
                embedded
                account={account}
                contacts={contacts}
                undoEntry={findReplaceUndoEntry}
                onUndoEntryChange={onFindReplaceUndoEntryChange}
                onContactsUpdated={onContactsUpdated}
                onOpenContact={onOpenContact}
                onToast={onToast}
                onSummaryCountChange={handleFindReplaceSummary}
                onClose={onClose}
                onBack={onBack}
              />
            </div>
          )}

          {isTabAllowed('duplicate_addresses') && visitedTabs.has('duplicate_addresses') && (
            <div
              ref={(el) => {
                panelRefs.current.duplicate_addresses = el;
              }}
              role="tabpanel"
              id="hub-panel-duplicate_addresses"
              aria-labelledby="hub-tab-duplicate_addresses"
              hidden={activeTab !== 'duplicate_addresses'}
              className={
                activeTab === 'duplicate_addresses'
                  ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
                  : 'hidden'
              }
            >
              <DuplicateAddressesModal
                embedded
                account={account}
                contacts={contacts}
                undoEntry={duplicateAddressUndoEntry}
                onUndoEntryChange={onDuplicateAddressUndoEntryChange}
                onContactsUpdated={onContactsUpdated}
                onToast={onToast}
                onSummaryCountChange={handleDuplicateAddressesSummary}
                onClose={onClose}
                onBack={onBack}
              />
            </div>
          )}

          {isTabAllowed('global_duplicates') && visitedTabs.has('global_duplicates') && (
            <div
              ref={(el) => {
                panelRefs.current.global_duplicates = el;
              }}
              role="tabpanel"
              id="hub-panel-global_duplicates"
              aria-labelledby="hub-tab-global_duplicates"
              hidden={activeTab !== 'global_duplicates'}
              className={
                activeTab === 'global_duplicates'
                  ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
                  : 'hidden'
              }
            >
              <GlobalDuplicatesModal
                embedded
                account={account}
                contacts={contacts}
                onOpenContact={onOpenContact}
                onContactsDeleted={onContactsDeleted}
                onToast={onToast}
                onSummaryCountChange={handleGlobalDuplicatesSummary}
                onClose={onClose}
                onBack={onBack}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
