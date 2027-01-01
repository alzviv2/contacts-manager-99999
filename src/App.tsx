import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { APP_VERSION } from './config/appInfo';
import {
  Icon,
  getThemeGroupIconName,
  getThemeIconName,
} from './components/Icon';
import {
  getSelectableGovernorates,
  normalizeArabicText,
  PRIMARY_GOVERNORATES,
} from './data/yemenData';
import {
  applyAuthPersistence,
  auth,
  FIRESTORE_QUOTA_ERROR_AR,
  formatFirestoreErrorMessage,
  googleProvider,
  isFirestoreOfflineError,
  isFirestoreQuotaError,
  OFFICIAL_APP_URL,
  testConnection,
} from './firebase';
import {
  addOrCorrectDistrict,
  appendAuditLog,
  applyContactFindReplaceUpdates,
  checkUsernameAvailability,
  createCloudBackup,
  emptyEntireTrash,
  ensureUserAccount,
  fetchAppUpdateConfig,
  fetchBackupScheduleSetting,
  fetchTrashCount,
  forceCloudRefresh,
  markAllNotificationsRead,
  markNotificationRead,
  saveBackupScheduleSetting,
  saveContactRecord,
  softDeleteContacts,
  submitChangeRequest,
  submitDeleteRequest,
  submitVisitorChangeRequest,
  subscribeAppUpdateLive,
  subscribeChangeRequestsLive,
  subscribeContactsLive,
  subscribeDistrictsLive,
  subscribePermissionPoliciesForUser,
  subscribeUserNotificationsLive,
} from './services/firestoreService';
import firebaseConfig from '../firebase-applet-config.json';
import {
  formatProfileLoadError,
  isCredentialRejectionError,
  isValidAuthEmailFormat,
  mapFirebaseAuthError,
  normalizeAuthEmail,
  parseAuthActionLocation,
  validatePasswordInput,
  validateUsernameFormat,
} from './services/authHelpers';
import { exportContacts, type ExportFormat } from './services/exportEngine';
import {
  cacheSessionAccount,
  clearUserSessionCache,
  ensureLocalDatabaseReady,
  getAllCachedChangeRequests,
  getAllCachedContacts,
  getAllCachedDistricts,
  getCachedSessionAccount,
  logTechnicalErrorSilently,
} from './services/offlineDb';
import {
  buildContactSearchIndex,
  normalizeBatchNumber,
  searchIndexedContacts,
} from './services/smartSearch';
import {
  extractContactAddressFields,
  formatAddressFieldsForDisplay,
  normalizeAddressPartForDedup,
  scanContactsForDuplicateAddresses,
} from './services/addressDeduplication';
import {
  buildContactPatchesFromSelections,
  getAvailableFieldScopeOptions,
  scanContactsForFindReplace,
} from './services/findReplace';
import {
  canDirectWriteContact,
  canReviewChangeRequests,
} from './services/changeRequestPolicy';
import {
  computeGearBadgeBreakdown,
  filterNotificationsForAccount,
} from './services/notificationSelectors';
import {
  clearDismissedUpdateVersionCode,
  evaluateAppUpdate,
  getDismissedUpdateVersionCode,
  recordLastAppUpdateCheckAt,
  saveDismissedUpdateVersionCode,
  WEB_APP_VERSION_CODE,
  WEB_APP_VERSION_NAME,
} from './services/appUpdatePolicy';
import {
  PERMISSION_SECTION_TITLES,
  PermissionService,
  type PermissionKey,
  type PermissionSectionId,
} from './services/permissionService';
import { startSilentBackgroundSync } from './services/syncService';
import { installGlobalModalKeyboardController } from './services/modalKeyboardController';
import {
  applyThemeToDocument,
  getThemeDefinition,
  getThemeGroupForTheme,
  getThemesByGroup,
  THEME_GROUPS,
} from './services/themeEngine';
import type {
  AppUpdateConfig,
  ChangeRequest,
  Contact,
  ContactCustomField,
  DisplayPreferences,
  DistrictEntry,
  ThemeGroupId,
  UndoEntry,
  UserAccount,
  UserNotification,
  UserRole,
} from './types/contact';
import { AuthActionPage } from './components/AuthActionPage';
import { ContactCard } from './components/ContactCard';
import type { DuplicateAddressUndoEntry } from './components/DuplicateAddressesModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import type { FindReplaceUndoEntry } from './components/FindReplaceModal';
import { PressTooltipOverlay } from './components/PressTooltipOverlay';
import { PWAInstallButton } from './components/PWAInstallButton';
import {
  SavedAccountPasswordPrompt,
  SavedAccountsGrid,
} from './components/SavedAccountsView';
import { SettingsBackButton } from './components/SettingsBackButton';
import { SettingsGearButton } from './components/SettingsGearButton';

import { AccountsModal } from './components/AccountsModal';
import { AppUpdateAdminModal } from './components/AppUpdateAdminModal';
import { AppUpdateNoticeModal } from './components/AppUpdateNoticeModal';
import { AuditLogsModal } from './components/AuditLogsModal';
import { BackupsModal } from './components/BackupsModal';
import { ChangeRequestsModal } from './components/ChangeRequestsModal';
import { ContactCardMenuModal } from './components/ContactCardMenuModal';
import { ContactFormModal } from './components/ContactFormModal';
import { ExportModal } from './components/ExportModal';
import { ForgotPasswordModal } from './components/ForgotPasswordModal';
import { ImportModal } from './components/ImportModal';
import {
  SearchInspectionHubModal,
  type SearchInspectionHubTab,
} from './components/SearchInspectionHubModal';
import { TrashModal } from './components/TrashModal';
import {
  checkSavedAccountIdleStatus,
  listSavedAccounts,
  markSavedAccountSessionExpired,
  removeSavedAccountFromDevice,
  saveAuthenticatedAccountToDevice,
  signInWithSavedAccountOnDevice,
  touchSavedAccountActivity,
  type PublicSavedAccount,
} from './services/savedAccounts';
import { CardDensitySwitcher } from './components/CardDensitySwitcher';
import { FontSizeStepper } from './components/FontSizeStepper';
import { ThemeBrushIcon } from './components/ThemeCustomIcons';
import {
  DEFAULT_FONT_SIZE,
  DEFAULT_PREFS,
  loadPreferences,
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  normalizeFontSize,
  savePreferences,
  updateSearchPlaceholder,
} from './utils/displayPrefs';
import { copyTextToClipboard } from './utils/browserHelpers';

type SettingsNavKind =
  | 'gear'
  | 'export'
  | 'change_requests'
  | 'import'
  | 'trash'
  | 'audit_logs'
  | 'search_inspection_hub'
  | 'duplicate_addresses'
  | 'global_duplicates'
  | 'find_replace'
  | 'accounts'
  | 'backups'
  | 'app_updates'
  | 'switch_account';

type SettingsNavEntry = {
  kind: SettingsNavKind;
  hubTab?: SearchInspectionHubTab;
  exportFormat?: ExportFormat;
  trashEmptyConfirm?: boolean;
  backupsFocusSection?: 'create' | 'restore' | 'restore_latest';
  gearScrollTop?: number;
  gearSearchQuery?: string;
  gearShowInlineReplace?: boolean;
  gearShowReplaceAllConfirm?: boolean;
  gearShowDuplicateGroupsOnly?: boolean;
  authViewMode?: 'auto' | 'form' | 'password_only';
  passwordPromptAccount?: PublicSavedAccount | null;
};

function ContactsDirectoryApp() {
  const [authReady, setAuthReady] = useState(false);
  const [account, setAccount] = useState<UserAccount | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [authModalReason, setAuthModalReason] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authViewMode, setAuthViewMode] = useState<'auto' | 'form' | 'password_only'>('auto');
  const [savedAccounts, setSavedAccounts] = useState<PublicSavedAccount[]>([]);
  const [passwordPromptAccount, setPasswordPromptAccount] = useState<PublicSavedAccount | null>(null);
  const [signingInSavedUid, setSigningInSavedUid] = useState<string | null>(null);
  const [authError, setAuthError] = useState('');
  const [authSuccess, setAuthSuccess] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [signingInEmail, setSigningInEmail] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [showForgotPasswordModal, setShowForgotPasswordModal] = useState(false);
  const [forgotEmailPrefill, setForgotEmailPrefill] = useState('');
  const [forgotError, setForgotError] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState('');
  const [resetCooldown, setResetCooldown] = useState(0);
  const [authActionParams, setAuthActionParams] = useState<{
    mode: string;
    oobCode: string;
    apiKey?: string;
    continueUrl?: string;
    apiKeyMismatch?: boolean;
    passwordResetCompleted?: boolean;
    appOpenFailed?: boolean;
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    const parsed = parseAuthActionLocation(
      window.location.pathname,
      window.location.search,
      window.location.hash,
      firebaseConfig.apiKey
    );
    if (parsed.isAuthActionPath) {
      return {
        mode: parsed.mode,
        oobCode: parsed.oobCode,
        apiKey: parsed.apiKey,
        continueUrl: parsed.continueUrl,
        apiKeyMismatch: parsed.apiKeyMismatch,
        passwordResetCompleted: parsed.passwordResetCompleted,
        appOpenFailed: parsed.appOpenFailed,
      };
    }
    return null;
  });
  const pendingEmailVerifiedReturnRef = useRef<boolean>((() => {
    if (typeof window === 'undefined') return false;
    const sp = new URLSearchParams(window.location.search);
    return sp.get('emailVerified') === '1';
  })());
  const authActionVerifySucceededRef = useRef<boolean>(false);
  const [registerName, setRegisterName] = useState('');
  const [registerEmail, setRegisterEmail] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');
  const [registerConfirm, setRegisterConfirm] = useState('');
  const [showRegisterPassword, setShowRegisterPassword] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [rememberMe, setRememberMeState] = useState<boolean>(() => {
    try {
      return localStorage.getItem('auth_remember_me') !== 'false';
    } catch {
      return true;
    }
  });
  const rememberMeRef = useRef<boolean>(rememberMe);
  const setRememberMe = useCallback((value: boolean) => {
    rememberMeRef.current = value;
    setRememberMeState(value);
    try {
      localStorage.setItem('auth_remember_me', value ? 'true' : 'false');
    } catch {
      // Ignore storage errors
    }
  }, []);
  const [showVerificationScreen, setShowVerificationScreen] = useState(false);
  const [verifyCooldown, setVerifyCooldown] = useState(0);
  const [emailVerifiedState, setEmailVerifiedState] = useState(false);
  const [sendingVerification, setSendingVerification] = useState(false);
  const [refreshingAccount, setRefreshingAccount] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const verifyPollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const authSeqRef = useRef(0);
  const prevAuthUidRef = useRef<string | null>(null);
  const explicitLoginUidRef = useRef<string | null>(null);
  const lastActivityWriteRef = useRef<number>(0);
  const [isSwitchingAccount, setIsSwitchingAccount] = useState(false);
  const isSwitchingAccountRef = useRef(false);
  const switchOriginUidRef = useRef<string | null>(null);
  const settingsScrollRef = useRef<HTMLDivElement | null>(null);
  const settingsStackRef = useRef<SettingsNavEntry[]>([]);
  const settingsCurrentRef = useRef<SettingsNavEntry | null>(null);
  const settingsHistoryDepthRef = useRef(0);
  const [hasSettingsBack, setHasSettingsBack] = useState(false);
  const [activeSettingsNavEntry, setActiveSettingsNavEntry] = useState<SettingsNavEntry | null>(null);

  const setSwitchingAccountMode = useCallback(
    (active: boolean, originUid: string | null = null) => {
      isSwitchingAccountRef.current = active;
      switchOriginUidRef.current = active ? originUid : null;
      setIsSwitchingAccount(active);
    },
    []
  );

  const stopEmailVerificationPolling = useCallback(() => {
    if (verifyPollTimerRef.current) {
      clearInterval(verifyPollTimerRef.current);
      verifyPollTimerRef.current = null;
    }
  }, []);

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [customDistricts, setCustomDistricts] = useState<DistrictEntry[]>([]);
  const [changeRequests, setChangeRequests] = useState<ChangeRequest[]>([]);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [syncingNow, setSyncingNow] = useState(false);
  const [, setGeoQuotaNotice] = useState('');
  const wasOfflineRef = useRef(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Toast Notification (2 seconds)
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [toastTone, setToastTone] = useState<'success' | 'error'>('success');
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string, tone: 'success' | 'error' = 'success') => {
    setToastTone(tone);
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMsg(null);
    }, tone === 'error' ? 3200 : 2000);
  }, []);

  // Search, Filters, Display Preferences
  const [prefs, setPrefs] = useState<DisplayPreferences>(() => loadPreferences());
  const [fontSize, setFontSize] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('fontSize');
      if (saved !== null) {
        return normalizeFontSize(Number(saved));
      }
    } catch {
      // Ignore storage access errors
    }
    return normalizeFontSize(prefs.fontSize ?? DEFAULT_FONT_SIZE);
  });
  const handleFontChange = useCallback((px: number) => {
    const nextSize = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(Number(px))));
    const clamped = Number.isFinite(nextSize) ? nextSize : DEFAULT_FONT_SIZE;
    setFontSize(clamped);
    setPrefs((p) => (p.fontSize === clamped ? p : { ...p, fontSize: clamped }));
  }, []);
  const resetFontSizes = useCallback(() => {
    handleFontChange(DEFAULT_FONT_SIZE);
    showToast(`تمت إعادة ضبط حجم الخط إلى ${DEFAULT_FONT_SIZE} بكسل`);
  }, [handleFontChange, showToast]);
  const resetCardDensity = useCallback(() => {
    setPrefs((p) => ({
      ...p,
      cardDensity: DEFAULT_PREFS.cardDensity,
      viewMode: DEFAULT_PREFS.viewMode,
    }));
    showToast('تمت إعادة ضبط حجم البطاقات إلى الوضع الافتراضي');
  }, [showToast]);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [showInlineReplace, setShowInlineReplace] = useState(false);
  const [inlineReplaceText, setInlineReplaceText] = useState('');
  const [inlineFindScope, setInlineFindScope] = useState('all');
  const [inlineReplaceBusy, setInlineReplaceBusy] = useState(false);
  const [showReplaceAllConfirm, setShowReplaceAllConfirm] = useState(false);
  const [showDuplicateGroupsOnly, setShowDuplicateGroupsOnly] = useState(false);
  const [permissionsVersion, setPermissionsVersion] = useState(() =>
    PermissionService.getVersion()
  );
  const [showAllMenuModal, setShowAllMenuModal] = useState(false);
  const [isClosingSettingsDrawer, setIsClosingSettingsDrawer] = useState(false);
  const settingsDrawerCloseTimerRef = useRef<number | null>(null);
  const [settingsSearchQuery, setSettingsSearchQuery] = useState('');
  const [expandedSettingsItems, setExpandedSettingsItems] = useState<Record<string, boolean>>({});
  const toggleSettingsItem = useCallback((itemKey: string) => {
    setExpandedSettingsItems((prev) => ({
      ...prev,
      [itemKey]: !prev[itemKey],
    }));
  }, []);
  const [showDisplaySizeModal, setShowDisplaySizeModal] = useState(false);
  const [displayModalSection, setDisplayModalSection] = useState<'font' | 'card' | 'theme'>('theme');
  const [showQuickThemeBar, setShowQuickThemeBar] = useState(false);
  const [activeThemeGroup, setActiveThemeGroup] = useState<ThemeGroupId>(() =>
    getThemeGroupForTheme(prefs.theme)
  );
  const [showStyleListInModal, setShowStyleListInModal] = useState(true);
  const [expandedQuickGroup, setExpandedQuickGroup] = useState<ThemeGroupId | null>(null);
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [showGeoFilter, setShowGeoFilter] = useState(
    () => Boolean(prefs.filterGovernorate)
  );

  useEffect(() => {
    return PermissionService.subscribe(() => {
      setPermissionsVersion(PermissionService.getVersion());
    });
  }, []);

  useEffect(() => {
    setShowReplaceAllConfirm(false);
  }, [settingsSearchQuery, inlineReplaceText, inlineFindScope, showInlineReplace]);

  useEffect(() => {
    if (!showAllMenuModal) {
      if (settingsDrawerCloseTimerRef.current !== null) {
        window.clearTimeout(settingsDrawerCloseTimerRef.current);
        settingsDrawerCloseTimerRef.current = null;
      }
      setIsClosingSettingsDrawer(false);
    }
    if (!showAllMenuModal && !settingsCurrentRef.current) {
      setSettingsSearchQuery('');
      setShowInlineReplace(false);
      setShowReplaceAllConfirm(false);
      setShowDuplicateGroupsOnly(false);
    }
  }, [showAllMenuModal]);

  useEffect(() => {
    return () => {
      if (settingsDrawerCloseTimerRef.current !== null) {
        window.clearTimeout(settingsDrawerCloseTimerRef.current);
        settingsDrawerCloseTimerRef.current = null;
      }
    };
  }, []);

  // Selection & Undo
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectionMode, setSelectionMode] = useState(false);
  const [undoEntry, setUndoEntry] = useState<UndoEntry | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(120);

  // Favorites & Unified Exclusive Quick Filter (all | batch41 | batch40 | ... | favorites)
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('favorite_contact_ids');
      return raw ? new Set(JSON.parse(raw)) : new Set();
    } catch {
      return new Set();
    }
  });
  const [currentFilter, setCurrentFilter] = useState<string>(() =>
    prefs.filterBatch ? `batch${prefs.filterBatch}` : 'all'
  );
  const showFavoritesOnly = currentFilter === 'favorites';

  const applyFilter = useCallback((nextFilter: string) => {
    setCurrentFilter(nextFilter);
    const nextBatch = nextFilter.startsWith('batch') ? nextFilter.slice(5) : '';
    setPrefs((p) => (p.filterBatch === nextBatch ? p : { ...p, filterBatch: nextBatch }));
  }, []);

  const filterStripRef = useRef<HTMLDivElement | null>(null);
  const filterDragRef = useRef<{
    active: boolean;
    startX: number;
    startScrollLeft: number;
    didDrag: boolean;
  }>({ active: false, startX: 0, startScrollLeft: 0, didDrag: false });

  const handleFilterStripPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const el = filterStripRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    filterDragRef.current = {
      active: true,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
      didDrag: false,
    };

    const handlePointerMove = (moveEvent: PointerEvent) => {
      if (!filterDragRef.current.active || !filterStripRef.current) return;
      const dx = moveEvent.clientX - filterDragRef.current.startX;
      if (!filterDragRef.current.didDrag && Math.abs(dx) > 4) {
        filterDragRef.current.didDrag = true;
      }
      if (filterDragRef.current.didDrag) {
        filterStripRef.current.scrollLeft = filterDragRef.current.startScrollLeft - dx;
      }
    };

    const handlePointerUp = () => {
      filterDragRef.current.active = false;
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      if (filterDragRef.current.didDrag) {
        window.setTimeout(() => {
          filterDragRef.current.didDrag = false;
        }, 0);
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
  }, []);

  // Modals
  const [menuContact, setMenuContact] = useState<Contact | null>(null);
  const [editingContact, setEditingContact] = useState<Contact | null>(null);
  const [forceRequestMode, setForceRequestMode] = useState(false);
  const [showContactModal, setShowContactModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportInitialFormat, setExportInitialFormat] = useState<ExportFormat>('xlsx');
  const [singleExportContact, setSingleExportContact] = useState<Contact | null>(null);
  const [gearExportFormat, setGearExportFormat] = useState<ExportFormat>('xlsx');
  const [gearExportScope, setGearExportScope] = useState<
    'all' | 'selected' | 'batch' | 'governorate'
  >('all');
  const [gearExportBatch, setGearExportBatch] = useState('');
  const [gearExportGov, setGearExportGov] = useState('');
  const [gearExporting, setGearExporting] = useState(false);
  const [showTrashModal, setShowTrashModal] = useState(false);
  const [trashInitialEmptyConfirm, setTrashInitialEmptyConfirm] = useState(false);
  const [trashCount, setTrashCount] = useState<number>(0);
  const [gearEmptyingTrash, setGearEmptyingTrash] = useState(false);
  const [gearCreatingBackup, setGearCreatingBackup] = useState(false);
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [showAccountsModal, setShowAccountsModal] = useState(false);
  const [showBackupsModal, setShowBackupsModal] = useState(false);
  const [backupsInitialFocus, setBackupsInitialFocus] = useState<
    'create' | 'restore' | 'restore_latest' | undefined
  >(undefined);
  const [showChangeRequestsModal, setShowChangeRequestsModal] = useState(false);
  const [showSearchInspectionHub, setShowSearchInspectionHub] = useState(false);
  const [hubInitialTab, setHubInitialTab] = useState<SearchInspectionHubTab>('find_replace');
  const [duplicateAddressUndoEntry, setDuplicateAddressUndoEntry] =
    useState<DuplicateAddressUndoEntry | null>(null);
  const [findReplaceUndoEntry, setFindReplaceUndoEntry] =
    useState<FindReplaceUndoEntry | null>(null);
  const [copiedWebLink, setCopiedWebLink] = useState(false);

  // App Update System state
  const [appUpdateConfig, setAppUpdateConfig] = useState<AppUpdateConfig | null>(null);
  const [dismissedUpdateVersionCode, setDismissedUpdateVersionCode] = useState<
    number | null
  >(() => getDismissedUpdateVersionCode());
  const [showAppUpdateNoticeModal, setShowAppUpdateNoticeModal] = useState(false);
  const [showAppUpdateAdminModal, setShowAppUpdateAdminModal] = useState(false);
  const [checkingAppUpdate, setCheckingAppUpdate] = useState(false);

  const closeAllSettingsSubModals = useCallback(() => {
    setShowExportModal(false);
    setExportInitialFormat('xlsx');
    setSingleExportContact(null);
    setShowChangeRequestsModal(false);
    setShowImportModal(false);
    setShowTrashModal(false);
    setTrashInitialEmptyConfirm(false);
    setShowAuditModal(false);
    setShowSearchInspectionHub(false);
    setShowAccountsModal(false);
    setShowBackupsModal(false);
    setBackupsInitialFocus(undefined);
    setShowAppUpdateAdminModal(false);
  }, []);

  const clearSettingsNav = useCallback(
    (unwindHistory: boolean) => {
      settingsStackRef.current = [];
      settingsCurrentRef.current = null;
      setHasSettingsBack(false);
      setActiveSettingsNavEntry(null);
      setSwitchingAccountMode(false, null);
      if (unwindHistory && typeof window !== 'undefined' && settingsHistoryDepthRef.current > 0) {
        const depth = settingsHistoryDepthRef.current;
        settingsHistoryDepthRef.current = 0;
        window.history.go(-depth);
      }
    },
    [setSwitchingAccountMode]
  );

  const restoreSettingsEntry = useCallback(
    (entry: SettingsNavEntry) => {
      closeAllSettingsSubModals();
      if (entry.kind === 'gear') {
        const isBottom = settingsStackRef.current.length === 0;
        settingsCurrentRef.current = isBottom ? null : entry;
        setActiveSettingsNavEntry(null);
        setSwitchingAccountMode(false, null);
        setShowAuthModal(false);
        setShowAllMenuModal(true);
        return;
      }

      settingsCurrentRef.current = entry;
      setActiveSettingsNavEntry(entry);
      setShowAllMenuModal(true);
      if (entry.kind === 'switch_account') {
        setAuthError('');
        setAuthSuccess('');
        setAuthModalReason('');
        setLoginPassword('');
        setAuthViewMode(entry.authViewMode ?? 'auto');
        setPasswordPromptAccount(entry.passwordPromptAccount ?? null);
        setShowAuthModal(true);
        return;
      }

      setSwitchingAccountMode(false, null);
      setShowAuthModal(false);
      switch (entry.kind) {
        case 'export':
          setExportInitialFormat(entry.exportFormat ?? 'xlsx');
          setShowExportModal(true);
          break;
        case 'change_requests':
          setShowChangeRequestsModal(true);
          break;
        case 'import':
          setShowImportModal(true);
          break;
        case 'trash':
          setTrashInitialEmptyConfirm(Boolean(entry.trashEmptyConfirm));
          setShowTrashModal(true);
          break;
        case 'audit_logs':
          setShowAuditModal(true);
          break;
        case 'search_inspection_hub':
          setHubInitialTab(entry.hubTab ?? 'find_replace');
          setShowSearchInspectionHub(true);
          break;
        case 'duplicate_addresses':
          setHubInitialTab('duplicate_addresses');
          setShowSearchInspectionHub(true);
          break;
        case 'global_duplicates':
          setHubInitialTab('global_duplicates');
          setShowSearchInspectionHub(true);
          break;
        case 'find_replace':
          setHubInitialTab('find_replace');
          setShowSearchInspectionHub(true);
          break;
        case 'accounts':
          setShowAccountsModal(true);
          break;
        case 'backups':
          setBackupsInitialFocus(entry.backupsFocusSection);
          setShowBackupsModal(true);
          break;
        case 'app_updates':
          setShowAppUpdateAdminModal(true);
          break;
      }
    },
    [closeAllSettingsSubModals, setSwitchingAccountMode]
  );

  const openSettingsSubPage = useCallback(
    (target: SettingsNavEntry, openAction?: () => void) => {
      const current = settingsCurrentRef.current;
      const isDrillingWithinSwitchAccount = Boolean(
        current && current.kind === 'switch_account' && target.kind === 'switch_account'
      );
      const isOpeningFirstSubPane = !current || current.kind === 'gear';

      if (isOpeningFirstSubPane) {
        settingsStackRef.current.push({
          kind: 'gear',
          gearScrollTop: settingsScrollRef.current?.scrollTop ?? 0,
          gearSearchQuery: settingsSearchQuery,
          gearShowInlineReplace: showInlineReplace,
          gearShowReplaceAllConfirm: showReplaceAllConfirm,
          gearShowDuplicateGroupsOnly: showDuplicateGroupsOnly,
        });
        if (typeof window !== 'undefined' && window.history?.pushState) {
          const nextDepth = settingsHistoryDepthRef.current + 1;
          settingsHistoryDepthRef.current = nextDepth;
          const prevState =
            window.history.state && typeof window.history.state === 'object'
              ? window.history.state
              : {};
          window.history.pushState({ ...prevState, __settingsNavDepth: nextDepth }, '');
        }
      } else if (isDrillingWithinSwitchAccount && current) {
        settingsStackRef.current.push({
          ...current,
          authViewMode,
          passwordPromptAccount,
        });
        if (typeof window !== 'undefined' && window.history?.pushState) {
          const nextDepth = settingsHistoryDepthRef.current + 1;
          settingsHistoryDepthRef.current = nextDepth;
          const prevState =
            window.history.state && typeof window.history.state === 'object'
              ? window.history.state
              : {};
          window.history.pushState({ ...prevState, __settingsNavDepth: nextDepth }, '');
        }
      }

      settingsCurrentRef.current = target;
      setHasSettingsBack(settingsStackRef.current.length > 0);
      setActiveSettingsNavEntry(target);

      if (target.kind !== 'switch_account') {
        closeAllSettingsSubModals();
        setSwitchingAccountMode(false, null);
        setShowAuthModal(false);
      } else {
        closeAllSettingsSubModals();
      }
      setShowAllMenuModal(true);
      openAction?.();
    },
    [
      authViewMode,
      closeAllSettingsSubModals,
      passwordPromptAccount,
      setSwitchingAccountMode,
      settingsSearchQuery,
      showDuplicateGroupsOnly,
      showInlineReplace,
      showReplaceAllConfirm,
    ]
  );

  const popSettingsNav = useCallback((): boolean => {
    if (settingsStackRef.current.length === 0) return false;
    const prev = settingsStackRef.current.pop()!;
    setHasSettingsBack(settingsStackRef.current.length > 0);
    restoreSettingsEntry(prev);
    return true;
  }, [restoreSettingsEntry]);

  const goBackInSettings = useCallback(() => {
    if (settingsStackRef.current.length === 0) return;
    if (typeof window !== 'undefined' && settingsHistoryDepthRef.current > 0) {
      window.history.back();
      return;
    }
    popSettingsNav();
  }, [popSettingsNav]);

  const closeSettingsSubPaneOnly = useCallback(() => {
    closeAllSettingsSubModals();
    if (isSwitchingAccountRef.current || settingsCurrentRef.current?.kind === 'switch_account') {
      setShowAuthModal(false);
    }
    clearSettingsNav(true);
    setShowAllMenuModal(true);
  }, [clearSettingsNav, closeAllSettingsSubModals]);

  const closeSettingsCompletely = useCallback(() => {
    closeAllSettingsSubModals();
    setShowAllMenuModal(false);
    if (isSwitchingAccountRef.current || settingsCurrentRef.current?.kind === 'switch_account') {
      setShowAuthModal(false);
    }
    clearSettingsNav(true);
  }, [clearSettingsNav, closeAllSettingsSubModals]);

  const requestCloseSettingsDrawer = useCallback(() => {
    if (isClosingSettingsDrawer) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      closeSettingsCompletely();
      return;
    }
    setIsClosingSettingsDrawer(true);
    settingsDrawerCloseTimerRef.current = window.setTimeout(() => {
      settingsDrawerCloseTimerRef.current = null;
      setIsClosingSettingsDrawer(false);
      closeSettingsCompletely();
    }, 180);
  }, [isClosingSettingsDrawer, closeSettingsCompletely]);

  const handleOpenSwitchAccount = useCallback(() => {
    const originUid = account?.uid ?? auth.currentUser?.uid ?? null;
    setSwitchingAccountMode(true, originUid);
    openSettingsSubPage({ kind: 'switch_account', authViewMode: 'auto', passwordPromptAccount: null }, () => {
      setAuthError('');
      setAuthSuccess('');
      setAuthModalReason('');
      setLoginPassword('');
      setPasswordPromptAccount(null);
      setAuthViewMode('auto');
      setShowVerificationScreen(false);
      setShowAuthModal(true);
    });
  }, [account?.uid, openSettingsSubPage, setSwitchingAccountMode]);

  const appUpdateEval = useMemo(
    () =>
      evaluateAppUpdate(
        appUpdateConfig,
        WEB_APP_VERSION_CODE,
        dismissedUpdateVersionCode
      ),
    [appUpdateConfig, dismissedUpdateVersionCode]
  );

  // Bulk Delete Confirmation / Request Modals
  const [pendingBulkDeleteTargets, setPendingBulkDeleteTargets] = useState<Contact[] | null>(null);
  const [pendingBulkDeleteRequestTargets, setPendingBulkDeleteRequestTargets] = useState<Contact[] | null>(null);
  const [bulkDeleteReason, setBulkDeleteReason] = useState('');
  const [submittingBulkDelete, setSubmittingBulkDelete] = useState(false);

  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  // Apply & persist selected font size (--selected-font) to document and localStorage
  useEffect(() => {
    const safeFont = normalizeFontSize(fontSize);
    document.documentElement.style.setProperty('--selected-font', `${safeFont}px`);
    document.documentElement.style.setProperty('--font-scale', (safeFont / DEFAULT_FONT_SIZE).toFixed(4));
    try {
      localStorage.setItem('fontSize', String(safeFont));
    } catch {
      // Ignore storage quota errors
    }
  }, [fontSize]);

  // Apply theme CSS variables only when theme, fontSize, or cardDensity change
  useEffect(() => {
    applyThemeToDocument(prefs.theme, fontSize, prefs.cardDensity);
    setActiveThemeGroup(getThemeGroupForTheme(prefs.theme));
  }, [prefs.theme, fontSize, prefs.cardDensity]);

  // Persist display preferences separately so filter/sort toggles do not re-apply DOM theme CSS variables
  useEffect(() => {
    savePreferences({ ...prefs, fontSize });
  }, [prefs, fontSize]);

  // Lock background page scroll whenever any modal/dialog is open (prevents double-scroll on mobile)
  const hasAnyModalOpen = Boolean(
    showAuthModal ||
      showAllMenuModal ||
      showDisplaySizeModal ||
      menuContact ||
      showSearchInspectionHub ||
      showContactModal ||
      showImportModal ||
      showExportModal ||
      showTrashModal ||
      showAuditModal ||
      showAccountsModal ||
      showBackupsModal ||
      showChangeRequestsModal ||
      showAppUpdateNoticeModal ||
      showAppUpdateAdminModal ||
      pendingBulkDeleteTargets ||
      pendingBulkDeleteRequestTargets
  );

  useEffect(() => {
    if (!hasAnyModalOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [hasAnyModalOpen]);

  useEffect(() => installGlobalModalKeyboardController(), []);

  // Track online state & auto-resume sync when internet returns
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const pendingRegisterNameRef = useRef<string>('');

  // Boot: offline cache + Firebase Auth
  useEffect(() => {
    let mounted = true;
    const stopSync = startSilentBackgroundSync();

    const bootOfflineFirst = async () => {
      try {
        // Initialize native SQLite, run one-time IDB -> SQLite migration, and auto-import bundled snapshot.json
        await ensureLocalDatabaseReady();
        const [cachedAccount, cachedContacts, cachedDistricts, cachedReqs] =
          await Promise.all([
            getCachedSessionAccount(),
            getAllCachedContacts(),
            getAllCachedDistricts(),
            getAllCachedChangeRequests(),
          ]);
        if (!mounted) return;
        if (cachedContacts.length > 0 || cachedDistricts.length > 0) {
          setContacts(cachedContacts.filter((c) => c.deleted !== true));
          setCustomDistricts(cachedDistricts.filter((d) => d.deleted !== true));
          setLoadingInitial(false);
        }
        if (!navigator.onLine && cachedAccount && cachedAccount.active) {
          setAccount(cachedAccount);
          setChangeRequests(
            canReviewChangeRequests(cachedAccount).allowed ? cachedReqs : []
          );
        }
      } catch (err) {
        void logTechnicalErrorSilently('offline_boot', err);
      }
    };

    void bootOfflineFirst();
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void testConnection();
    }

    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      const seq = ++authSeqRef.current;
      if (!mounted) return;
      if (!firebaseUser) {
        prevAuthUidRef.current = null;
        explicitLoginUidRef.current = null;
        stopEmailVerificationPolling();
        PermissionService.replaceAllPolicies([]);
        setLoadingProfile(false);
        setAccount(null);
        setChangeRequests([]);
        setNotifications([]);
        setEmailVerifiedState(false);
        setShowVerificationScreen(false);
        setAuthReady(true);
        setLoadingInitial(false);
        return;
      }

      const isExplicitFreshLogin = explicitLoginUidRef.current === firebaseUser.uid;
      if (isExplicitFreshLogin) {
        explicitLoginUidRef.current = null;
      } else {
        const idleStatus = await checkSavedAccountIdleStatus(firebaseUser.uid).catch(() => null);
        if (!mounted || seq !== authSeqRef.current) return;
        if (idleStatus?.idleExpired) {
          stopEmailVerificationPolling();
          PermissionService.replaceAllPolicies([]);
          await clearUserSessionCache().catch(() => {});
          await signOut(auth).catch(() => {});
          const latestSaved = await listSavedAccounts().catch(() => []);
          if (!mounted || seq !== authSeqRef.current) return;
          setSavedAccounts(latestSaved);
          prevAuthUidRef.current = null;
          setAccount(null);
          setChangeRequests([]);
          setNotifications([]);
          setTrashCount(0);
          setSelectedIds(new Set());
          setSelectionMode(false);
          setEmailVerifiedState(false);
          setShowVerificationScreen(false);
          closeAllSettingsSubModals();
          setShowAllMenuModal(false);
          setAuthModalReason(
            'انتهت جلسة هذا الحساب بعد 30 يوماً من عدم النشاط؛ يرجى تسجيل الدخول مجدداً.'
          );
          setAuthMode('login');
          setAuthViewMode('auto');
          setShowAuthModal(true);
          setLoadingProfile(false);
          setAuthReady(true);
          setLoadingInitial(false);
          return;
        }
      }

      if (prevAuthUidRef.current && prevAuthUidRef.current !== firebaseUser.uid) {
        // Switching to a different UID: strictly clear previous account state, cached data, policies, and open sub-modals
        stopEmailVerificationPolling();
        PermissionService.replaceAllPolicies([]);
        void clearUserSessionCache().catch(() => {});
        closeAllSettingsSubModals();
        setShowAllMenuModal(false);
        setAccount(null);
        setChangeRequests([]);
        setNotifications([]);
        setTrashCount(0);
        setSelectedIds(new Set());
        setSelectionMode(false);
        setUndoEntry(null);
        setPendingBulkDeleteTargets(null);
        setPendingBulkDeleteRequestTargets(null);
        setEditingContact(null);
        setMenuContact(null);
        setSingleExportContact(null);
      }
      prevAuthUidRef.current = firebaseUser.uid;

      let activeUser = firebaseUser;
      setEmailVerifiedState(activeUser.emailVerified);

      if (navigator.onLine) {
        setLoadingProfile(true);
        try {
          if (!activeUser.emailVerified) {
            await activeUser.reload().catch(() => {});
            if (!mounted || seq !== authSeqRef.current) return;
            if (auth.currentUser && auth.currentUser.uid === firebaseUser.uid) {
              activeUser = auth.currentUser;
            }
          }
          setEmailVerifiedState(activeUser.emailVerified);
          if (activeUser.emailVerified) {
            await activeUser.getIdToken(true).catch(() => {});
            if (!mounted || seq !== authSeqRef.current) return;
          }
          const resolved = await ensureUserAccount(
            activeUser.uid,
            activeUser.email || '',
            activeUser.displayName || pendingRegisterNameRef.current || '',
            pendingRegisterNameRef.current || undefined
          );
          if (!mounted || seq !== authSeqRef.current) return;
          setAccount(resolved);
          await cacheSessionAccount(resolved);
          void saveAuthenticatedAccountToDevice(activeUser, resolved, {
            rememberSession: isExplicitFreshLogin ? rememberMeRef.current : false,
            preserveActivity: !isExplicitFreshLogin,
            keepExistingSessionIfPresent: true,
          }).then(() =>
            listSavedAccounts().then((list) => {
              if (mounted && seq === authSeqRef.current) setSavedAccounts(list);
            })
          );
          setAuthError('');
        } catch (err) {
          if (!mounted || seq !== authSeqRef.current) return;
          void logTechnicalErrorSilently('auth_resolve', err);
          const quotaExceeded = isFirestoreQuotaError(err);
          const offlineFallback = isFirestoreOfflineError(err);
          if (quotaExceeded) {
            setGeoQuotaNotice(FIRESTORE_QUOTA_ERROR_AR);
          }
          if (quotaExceeded || offlineFallback) {
            const cached = await getCachedSessionAccount();
            if (mounted && seq === authSeqRef.current && cached && cached.uid === firebaseUser.uid) {
              setAccount(cached);
              setAuthError('');
              setLoadingProfile(false);
              setAuthReady(true);
              setLoadingInitial(false);
              return;
            }
          }
          if (mounted && seq === authSeqRef.current) {
            setAccount(null);
            setAuthError(formatProfileLoadError(err));
          }
        } finally {
          if (mounted && seq === authSeqRef.current) {
            setLoadingProfile(false);
          }
        }
      } else {
        setLoadingProfile(false);
        const cached = await getCachedSessionAccount();
        if (mounted && seq === authSeqRef.current && cached && cached.uid === firebaseUser.uid) {
          setAccount(cached);
        }
      }

      if (mounted && seq === authSeqRef.current) {
        setAuthReady(true);
        setLoadingInitial(false);
      }
    });

    return () => {
      mounted = false;
      stopEmailVerificationPolling();
      unsubscribeAuth();
      stopSync();
    };
  }, [stopEmailVerificationPolling]);

  // Public read-only Firestore subscriptions for contacts directory & districts (allowed for Guests and signed-in users)
  useEffect(() => {
    if (!authReady) return;

    const unsubContacts = subscribeContactsLive(
      (liveList) => {
        setContacts(liveList);
        setLoadingInitial(false);
      },
      (err) => {
        if (isFirestoreQuotaError(err)) {
          setGeoQuotaNotice(FIRESTORE_QUOTA_ERROR_AR);
        }
        void logTechnicalErrorSilently('contacts_snapshot', err);
        setLoadingInitial(false);
      }
    );

    const unsubDistricts = subscribeDistrictsLive(
      (liveDistricts) => {
        setCustomDistricts(liveDistricts);
      },
      (err) => {
        if (isFirestoreQuotaError(err)) {
          setGeoQuotaNotice(FIRESTORE_QUOTA_ERROR_AR);
        }
        void logTechnicalErrorSilently('districts_meta_snapshot', err);
      }
    );

    return () => {
      unsubContacts();
      unsubDistricts();
    };
  }, [authReady]);

  // Authenticated-only live Firestore subscriptions (permission policies & personal notifications)
  useEffect(() => {
    const currentUser = auth.currentUser;
    if (
      !authReady ||
      !account ||
      !account.active ||
      !currentUser ||
      currentUser.uid !== account.uid
    ) {
      setNotifications((prev) => (prev.length === 0 ? prev : []));
      return;
    }

    const authCtx = {
      isSignedIn: true,
      uid: currentUser.uid,
      emailVerified: Boolean(currentUser.emailVerified || emailVerifiedState),
    };

    const unsubPolicies = subscribePermissionPoliciesForUser(account);

    const unsubNotifications = subscribeUserNotificationsLive(
      account,
      (liveNotifs) => {
        setNotifications(filterNotificationsForAccount(account, liveNotifs, authCtx));
      },
      (err) => {
        if (isFirestoreQuotaError(err)) {
          setGeoQuotaNotice(FIRESTORE_QUOTA_ERROR_AR);
        }
        void logTechnicalErrorSilently('notifications_snapshot', err);
      }
    );

    return () => {
      unsubPolicies();
      unsubNotifications();
      setNotifications((prev) => (prev.length === 0 ? prev : []));
    };
  }, [authReady, account?.uid, account?.active]);

  // Automatic app update subscription & mandatory gate (works for visitors & signed-in users via public_config/app_update get rule)
  useEffect(() => {
    if (!isOnline) return;
    const unsubUpdate = subscribeAppUpdateLive(
      (cfg) => {
        recordLastAppUpdateCheckAt();
        setAppUpdateConfig(cfg);
      },
      (err) => {
        void logTechnicalErrorSilently('app_update_snapshot', err);
      }
    );
    return () => {
      unsubUpdate();
    };
  }, [isOnline]);

  useEffect(() => {
    if (appUpdateEval.hasUpdate && appUpdateEval.isMandatory) {
      setShowAppUpdateNoticeModal(true);
    }
  }, [appUpdateEval.hasUpdate, appUpdateEval.isMandatory]);

  const handleDismissOptionalUpdate = useCallback(() => {
    if (!appUpdateConfig || appUpdateEval.isMandatory) return;
    saveDismissedUpdateVersionCode(appUpdateConfig.versionCode);
    setDismissedUpdateVersionCode(appUpdateConfig.versionCode);
    setShowAppUpdateNoticeModal(false);
  }, [appUpdateConfig, appUpdateEval.isMandatory]);

  const handleCheckForAppUpdates = useCallback(async () => {
    if (!isOnline) {
      showToast('يجب توفر اتصال بالإنترنت للتحقق من التحديثات');
      return;
    }
    setCheckingAppUpdate(true);
    try {
      const cfg = await fetchAppUpdateConfig();
      recordLastAppUpdateCheckAt();
      setAppUpdateConfig(cfg);
      const evaluation = evaluateAppUpdate(cfg, WEB_APP_VERSION_CODE, null);
      if (cfg && evaluation.hasUpdate) {
        clearDismissedUpdateVersionCode();
        setDismissedUpdateVersionCode(null);
        setShowAppUpdateNoticeModal(true);
      } else {
        showToast(`أنت تستخدم أحدث إصدار حالياً (v${WEB_APP_VERSION_NAME})`);
      }
    } catch (err) {
      void logTechnicalErrorSilently('manual_app_update_check', err);
      showToast(formatFirestoreErrorMessage(err, 'تعذر التحقق من التحديثات حالياً'));
    } finally {
      setCheckingAppUpdate(false);
    }
  }, [isOnline]);

  // Auto-refresh cloud snapshot ONLY when actually reconnecting from offline -> online (avoids startup double-read)
  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      return;
    }
    if (!wasOfflineRef.current) return;
    if (!authReady || !account || !account.active || !auth.currentUser) return;
    wasOfflineRef.current = false;

    void forceCloudRefresh()
      .then((refreshed) => {
        setContacts(refreshed.contacts);
        setCustomDistricts(refreshed.districts);
        if (refreshed.quotaExceeded) {
          setGeoQuotaNotice(refreshed.errorMessage || FIRESTORE_QUOTA_ERROR_AR);
        } else {
          setGeoQuotaNotice('');
        }
      })
      .catch((err) => {
        if (isFirestoreQuotaError(err)) {
          setGeoQuotaNotice(FIRESTORE_QUOTA_ERROR_AR);
        }
        void logTechnicalErrorSilently('auto_reconnect_refresh', err);
      });
  }, [isOnline, authReady, account?.uid, account?.active]);

  // 60-second cooldown timer for resending email verification
  useEffect(() => {
    if (verifyCooldown <= 0) return;
    const timer = setInterval(() => {
      setVerifyCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [verifyCooldown > 0]);

  // 60-second cooldown timer for password reset modal
  useEffect(() => {
    if (resetCooldown <= 0) return;
    const timer = setInterval(() => {
      setResetCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [resetCooldown > 0]);

  // Sync settings navigation stack and /auth-action route on browser/hardware back
  useEffect(() => {
    const onPopState = () => {
      if (settingsStackRef.current.length > 0) {
        settingsHistoryDepthRef.current = Math.max(0, settingsHistoryDepthRef.current - 1);
        popSettingsNav();
        return;
      }
      const parsed = parseAuthActionLocation(
        window.location.pathname,
        window.location.search,
        window.location.hash,
        firebaseConfig.apiKey
      );
      if (parsed.isAuthActionPath) {
        setAuthActionParams({
          mode: parsed.mode,
          oobCode: parsed.oobCode,
          apiKey: parsed.apiKey,
          continueUrl: parsed.continueUrl,
          apiKeyMismatch: parsed.apiKeyMismatch,
          passwordResetCompleted: parsed.passwordResetCompleted,
          appOpenFailed: parsed.appOpenFailed,
        });
      } else {
        setAuthActionParams(null);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [popSettingsNav]);

  // Auto-poll email verification every 3 seconds via reload() until verified
  useEffect(() => {
    if (!authReady || !isOnline || !auth.currentUser || emailVerifiedState) {
      stopEmailVerificationPolling();
      return;
    }
    let active = true;
    const expectedUid = auth.currentUser.uid;
    stopEmailVerificationPolling();
    verifyPollTimerRef.current = setInterval(async () => {
      const currentUser = auth.currentUser;
      if (!currentUser || currentUser.uid !== expectedUid || !active || !navigator.onLine) {
        return;
      }
      try {
        await currentUser.reload();
        if (!active || auth.currentUser?.uid !== expectedUid) return;
        const refreshed = auth.currentUser;
        if (refreshed.emailVerified) {
          stopEmailVerificationPolling();
          setEmailVerifiedState(true);
          await refreshed.getIdToken(true);
          if (!active || auth.currentUser?.uid !== expectedUid) return;
          const resolved = await ensureUserAccount(
            refreshed.uid,
            refreshed.email || '',
            refreshed.displayName || ''
          );
          if (!active || auth.currentUser?.uid !== expectedUid) return;
          setAccount(resolved);
          await cacheSessionAccount(resolved);
          setShowVerificationScreen(false);
          setShowAuthModal(false);
          setAuthModalReason('');
          setAuthError('');
          setAuthSuccess('');
          showToast('تم توثيق بريدك الإلكتروني بنجاح');
        }
      } catch (err) {
        if (!active || auth.currentUser?.uid !== expectedUid) return;
        if (!isFirestoreOfflineError(err) && auth.currentUser?.emailVerified) {
          void logTechnicalErrorSilently('verify_poll_resolve', err);
          if (isFirestoreQuotaError(err)) {
            setGeoQuotaNotice(FIRESTORE_QUOTA_ERROR_AR);
          }
          setAuthError(formatProfileLoadError(err));
        }
      }
    }, 3000);
    return () => {
      active = false;
      stopEmailVerificationPolling();
    };
  }, [authReady, isOnline, account?.uid, emailVerifiedState, showToast, stopEmailVerificationPolling]);

  // Load saved accounts strictly when the login modal opens; reset transient sub-view when closed
  useEffect(() => {
    if (!showAuthModal) {
      setAuthViewMode('auto');
      setPasswordPromptAccount(null);
      setSigningInSavedUid(null);
      return;
    }
    let active = true;
    void listSavedAccounts()
      .then((list) => {
        if (active) setSavedAccounts(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [showAuthModal]);

  // Automatically close Auth modal once account becomes active (unless showing email verification step or awaiting a switch to another account)
  useEffect(() => {
    if (!account || !account.active || !showAuthModal || showVerificationScreen) return;
    if (isSwitchingAccountRef.current && switchOriginUidRef.current && account.uid === switchOriginUidRef.current) {
      return;
    }
    const wasSwitching = isSwitchingAccountRef.current;
    setShowAuthModal(false);
    setAuthModalReason('');
    setAuthError('');
    setAuthSuccess('');
    if (wasSwitching) {
      clearSettingsNav(true);
    }
    showToast('تم تسجيل الدخول بنجاح');
  }, [account?.uid, account?.active, showAuthModal, showVerificationScreen, isSwitchingAccount, clearSettingsNav, showToast]);

  // Track real user interactions only (never background syncs or passive open tabs)
  // to maintain the per-account 30-day inactivity timeout accurately.
  useEffect(() => {
    const activeUid = account?.uid;
    if (!activeUid || !auth.currentUser || auth.currentUser.uid !== activeUid) return;
    lastActivityWriteRef.current = 0;
    const ACTIVITY_THROTTLE_MS = 60 * 1000;
    let dirty = false;

    const recordActivity = (force = false) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden' && !force) {
        return;
      }
      const now = Date.now();
      if (!force && now - lastActivityWriteRef.current < ACTIVITY_THROTTLE_MS) {
        dirty = true;
        return;
      }
      lastActivityWriteRef.current = now;
      dirty = false;
      void touchSavedAccountActivity(activeUid, now).catch(() => {});
    };

    const onUserInteraction = () => recordActivity(false);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && dirty) {
        recordActivity(true);
      }
    };

    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'input',
      'click',
      'touchstart',
      'wheel',
    ];
    for (const evt of events) {
      window.addEventListener(evt, onUserInteraction, { passive: true });
    }
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      for (const evt of events) {
        window.removeEventListener(evt, onUserInteraction);
      }
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (dirty) {
        void touchSavedAccountActivity(activeUid, Date.now()).catch(() => {});
      }
    };
  }, [account?.uid]);

  // Silent scheduled auto-backup check for super_admin
  useEffect(() => {
    if (!account || account.role !== 'super_admin' || !isOnline || contacts.length === 0) return;
    const runAutoBackupIfDue = async () => {
      try {
        const sched = await fetchBackupScheduleSetting();
        if (!sched || !sched.autoBackupEnabled) return;
        const lastMs = sched.lastAutoBackupAt ? Date.parse(sched.lastAutoBackupAt) : 0;
        const now = Date.now();
        const intervalMs =
          sched.frequency === 'monthly'
            ? 30 * 24 * 60 * 60 * 1000
            : sched.frequency === 'weekly'
            ? 7 * 24 * 60 * 60 * 1000
            : 24 * 60 * 60 * 1000;
        if (!lastMs || now - lastMs >= intervalMs) {
          await createCloudBackup(
            account,
            contacts,
            `نسخة تلقائية ${new Date().toLocaleDateString('ar-YE-u-nu-latn')}`,
            'auto'
          );
          await saveBackupScheduleSetting(account, {
            autoBackupEnabled: sched.autoBackupEnabled,
            frequency: sched.frequency,
            retentionCount: sched.retentionCount,
            lastAutoBackupAt: new Date(now).toISOString(),
          });
        }
      } catch (err) {
        void logTechnicalErrorSilently('auto_backup_check', err);
      }
    };
    void runAutoBackupIfDue();
  }, [account?.uid, account?.role, isOnline, contacts.length > 0]);

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setAuthSuccess('');
    try {
      await applyAuthPersistence(rememberMe);
      const cred = await signInWithPopup(auth, googleProvider);
      if (
        isSwitchingAccountRef.current &&
        switchOriginUidRef.current &&
        cred.user.uid === switchOriginUidRef.current
      ) {
        setAuthModalReason('هذا الحساب نشط حالياً. اختر حساباً آخر للتبديل أو اضغط رجوع.');
        return;
      }
      explicitLoginUidRef.current = cred.user.uid;
      setEmailVerifiedState(cred.user.emailVerified);
      setShowVerificationScreen(false);
      await saveAuthenticatedAccountToDevice(cred.user, null, {
        rememberSession: rememberMe,
        preserveActivity: false,
      }).catch(() => {});
      void listSavedAccounts().then(setSavedAccounts).catch(() => {});
    } catch (err) {
      explicitLoginUidRef.current = null;
      setAuthError(mapFirebaseAuthError(err));
    }
  };

  const signInWithEmailCredentials = async (rawEmail: string, rawPassword: string) => {
    setAuthError('');
    setAuthSuccess('');
    if (Date.now() < cooldownUntil) {
      const secs = Math.ceil((cooldownUntil - Date.now()) / 1000);
      setAuthError(`تم إيقاف المحاولات مؤقتاً، يرجى الانتظار ${secs} ثانية.`);
      return;
    }
    const email = normalizeAuthEmail(rawEmail);
    if (!email || !isValidAuthEmailFormat(email)) {
      setAuthError('يرجى إدخال بريد إلكتروني صالح.');
      return;
    }
    const passwordErr = validatePasswordInput(rawPassword);
    if (passwordErr) {
      setAuthError(passwordErr);
      return;
    }
    setSigningInEmail(true);
    try {
      await applyAuthPersistence(rememberMe);
      const cred = await signInWithEmailAndPassword(auth, email, rawPassword);
      explicitLoginUidRef.current = cred.user.uid;
      setEmailVerifiedState(cred.user.emailVerified);
      setLoginPassword('');
      setFailedAttempts(0);
      setCooldownUntil(0);
      await saveAuthenticatedAccountToDevice(cred.user, null, {
        rememberSession: rememberMe,
        preserveActivity: false,
      }).catch(() => {});
      void listSavedAccounts().then(setSavedAccounts).catch(() => {});
      if (!cred.user.emailVerified) {
        setShowVerificationScreen(true);
      } else {
        setShowVerificationScreen(false);
      }
    } catch (err) {
      explicitLoginUidRef.current = null;
      if (isCredentialRejectionError(err)) {
        const nextFails = failedAttempts + 1;
        setFailedAttempts(nextFails);
        if (nextFails >= 5) {
          setCooldownUntil(Date.now() + 30000);
        }
      }
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setSigningInEmail(false);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    await signInWithEmailCredentials(loginEmail, loginPassword);
  };

  const handleSavedAccountPasswordSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordPromptAccount) return;
    await signInWithEmailCredentials(passwordPromptAccount.email, loginPassword);
  };

  const handleSelectSavedAccount = async (savedAcc: PublicSavedAccount) => {
    if (signingInSavedUid || signingInEmail) return;
    setAuthError('');
    setAuthSuccess('');
    if (isSwitchingAccountRef.current && account && savedAcc.uid === account.uid) {
      setAuthModalReason('هذا الحساب نشط حالياً. اختر حساباً آخر للتبديل أو اضغط رجوع.');
      return;
    }
    setSigningInSavedUid(savedAcc.uid);
    explicitLoginUidRef.current = savedAcc.uid;
    try {
      const result = await signInWithSavedAccountOnDevice(savedAcc.uid);
      if (result.status === 'restored') {
        const updatedList = await listSavedAccounts().catch(() => null);
        if (updatedList) setSavedAccounts(updatedList);
        return;
      }
      explicitLoginUidRef.current = null;
      if (result.status === 'expired') {
        const updatedList = await listSavedAccounts().catch(() => null);
        if (updatedList) setSavedAccounts(updatedList);
        const nextPrompt: PublicSavedAccount = { ...savedAcc, sessionExpired: true };
        setLoginEmail(savedAcc.email);
        setLoginPassword('');
        setAuthError('');
        setAuthModalReason(result.reason);
        if (isSwitchingAccountRef.current) {
          openSettingsSubPage(
            {
              kind: 'switch_account',
              authViewMode: 'password_only',
              passwordPromptAccount: nextPrompt,
            },
            () => {
              setPasswordPromptAccount(nextPrompt);
              setAuthViewMode('password_only');
            }
          );
        } else {
          setPasswordPromptAccount(nextPrompt);
          setAuthViewMode('password_only');
        }
        return;
      }
      setAuthError(result.reason);
    } catch (err) {
      explicitLoginUidRef.current = null;
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setSigningInSavedUid(null);
    }
  };

  const handleRemoveSavedAccount = async (uid: string) => {
    await removeSavedAccountFromDevice(uid);
    const updatedList = await listSavedAccounts().catch(() => []);
    setSavedAccounts(updatedList);
    if (passwordPromptAccount?.uid === uid) {
      setPasswordPromptAccount(null);
      setAuthViewMode('auto');
    }
    showToast('تمت إزالة الحساب من قائمة الحسابات المحفوظة على هذا الجهاز');
  };

  const handleEmailRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthSuccess('');
    const usernameCheck = validateUsernameFormat(registerName);
    if (!usernameCheck.valid) {
      setAuthError(usernameCheck.error || 'اسم المستخدم غير صالح.');
      return;
    }
    const cleanEmail = normalizeAuthEmail(registerEmail);
    if (!isValidAuthEmailFormat(cleanEmail)) {
      setAuthError('يرجى إدخال بريد إلكتروني صحيح.');
      return;
    }
    const passwordErr = validatePasswordInput(registerPassword);
    if (passwordErr) {
      setAuthError(passwordErr);
      return;
    }
    if (registerPassword !== registerConfirm) {
      setAuthError('كلمتا المرور غير متطابقتين.');
      return;
    }
    if (!navigator.onLine) {
      setAuthError('يجب توفر اتصال بالإنترنت لإنشاء حساب جديد.');
      return;
    }

    setRegistering(true);
    let accountCreated = false;
    try {
      const available = await checkUsernameAvailability(usernameCheck.username);
      if (!available) {
        setAuthError('اسم المستخدم مستخدم بالفعل، يرجى اختيار اسم آخر.');
        return;
      }

      pendingRegisterNameRef.current = usernameCheck.username;
      setShowVerificationScreen(true);
      await applyAuthPersistence(rememberMe);
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, registerPassword);
      accountCreated = true;
      await updateProfile(cred.user, { displayName: usernameCheck.username });
      const resolved = await ensureUserAccount(
        cred.user.uid,
        cleanEmail,
        usernameCheck.username,
        usernameCheck.username
      );
      setAccount(resolved);
      await cacheSessionAccount(resolved);
      explicitLoginUidRef.current = cred.user.uid;
      await saveAuthenticatedAccountToDevice(cred.user, resolved, {
        rememberSession: rememberMe,
        preserveActivity: false,
      }).catch(() => {});
      void listSavedAccounts().then(setSavedAccounts).catch(() => {});
      setEmailVerifiedState(cred.user.emailVerified);
      setRegisterPassword('');
      setRegisterConfirm('');

      if (!cred.user.emailVerified) {
        try {
          await sendVerificationEmailWithContinueUrl(cred.user);
          setVerifyCooldown(60);
          setAuthSuccess(
            'تم إنشاء الحساب وإرسال رابط التوثيق إلى بريدك الإلكتروني. تحقق من البريد الوارد ومجلد الرسائل غير المرغوب فيها (Spam).'
          );
        } catch (verifyErr) {
          setAuthError(mapFirebaseAuthError(verifyErr));
        }
      } else {
        setShowVerificationScreen(false);
      }
    } catch (err) {
      if (!accountCreated) {
        setShowVerificationScreen(false);
      }
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      pendingRegisterNameRef.current = '';
      setRegistering(false);
    }
  };

  const handleOpenForgotPassword = () => {
    setForgotEmailPrefill(normalizeAuthEmail(loginEmail) || loginEmail.trim());
    setForgotError('');
    setForgotSuccess('');
    setShowForgotPasswordModal(true);
  };

  const handlePasswordResetSubmit = async (rawEmail: string) => {
    if (sendingReset || resetCooldown > 0) return;
    setForgotError('');
    setForgotSuccess('');
    const email = normalizeAuthEmail(rawEmail);
    if (!email || !isValidAuthEmailFormat(email)) {
      setForgotError('يرجى إدخال بريد إلكتروني صالح.');
      return;
    }
    if (!navigator.onLine) {
      setForgotError('تعذر الاتصال بالشبكة، تحقق من اتصالك بالإنترنت.');
      return;
    }
    setSendingReset(true);
    try {
      try {
        await sendPasswordResetEmail(auth, email, {
          url: `${OFFICIAL_APP_URL}/auth-action?passwordReset=1`,
          handleCodeInApp: false,
        });
      } catch (innerErr) {
        const code =
          innerErr && typeof innerErr === 'object' && 'code' in innerErr
            ? String((innerErr as { code?: unknown }).code || '')
            : '';
        if (
          code === 'auth/unauthorized-continue-uri' ||
          code === 'auth/invalid-continue-uri' ||
          code === 'auth/missing-continue-uri'
        ) {
          await sendPasswordResetEmail(auth, email);
        } else {
          throw innerErr;
        }
      }
      setResetCooldown(60);
      setForgotSuccess('إن كان البريد مسجلاً فستصلك رسالة، وانظر في Spam.');
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      // Never reveal whether an email is registered
      if (code === 'auth/user-not-found') {
        setResetCooldown(60);
        setForgotSuccess('إن كان البريد مسجلاً فستصلك رسالة، وانظر في Spam.');
      } else {
        setForgotError(mapFirebaseAuthError(err));
      }
    } finally {
      setSendingReset(false);
    }
  };

  const getEmailVerificationContinueUrl = useCallback((): string => {
    if (typeof window !== 'undefined' && /^https?:\/\//i.test(window.location.origin)) {
      const host = window.location.hostname.toLowerCase();
      if (host === 'localhost' || host === '127.0.0.1') {
        return `${window.location.origin}/?emailVerified=1`;
      }
    }
    return `${OFFICIAL_APP_URL}/?emailVerified=1`;
  }, []);

  const sendVerificationEmailWithContinueUrl = useCallback(
    async (firebaseUser: NonNullable<typeof auth.currentUser>) => {
      try {
        await sendEmailVerification(firebaseUser, {
          url: getEmailVerificationContinueUrl(),
          handleCodeInApp: false,
        });
      } catch (innerErr) {
        const code =
          innerErr && typeof innerErr === 'object' && 'code' in innerErr
            ? String((innerErr as { code?: unknown }).code || '')
            : '';
        if (
          code === 'auth/unauthorized-continue-uri' ||
          code === 'auth/invalid-continue-uri' ||
          code === 'auth/missing-continue-uri'
        ) {
          await sendEmailVerification(firebaseUser);
        } else {
          throw innerErr;
        }
      }
    },
    [getEmailVerificationContinueUrl]
  );

  const handleSendVerificationEmail = async () => {
    const firebaseUser = auth.currentUser;
    if (!firebaseUser || sendingVerification || verifyCooldown > 0) return;
    setAuthError('');
    setAuthSuccess('');
    setSendingVerification(true);
    try {
      await sendVerificationEmailWithContinueUrl(firebaseUser);
      setVerifyCooldown(60);
      setAuthSuccess(
        `تم إعادة إرسال رابط توثيق البريد الإلكتروني إلى ${firebaseUser.email}. تحقق من البريد الوارد ومجلد الرسائل غير المرغوب فيها (Spam).`
      );
      showToast('تم إرسال رابط توثيق البريد الإلكتروني');
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setSendingVerification(false);
    }
  };

  const handleRefreshApproval = async () => {
    const firebaseUser = auth.currentUser;
    if (!firebaseUser) return;
    setRefreshingAccount(true);
    setAuthError('');
    setAuthSuccess('');
    try {
      await firebaseUser.reload();
      await firebaseUser.getIdToken(true);
      const refreshedUser = auth.currentUser || firebaseUser;
      setEmailVerifiedState(refreshedUser.emailVerified);
      const resolved = await ensureUserAccount(
        refreshedUser.uid,
        refreshedUser.email || '',
        refreshedUser.displayName || ''
      );
      setAccount(resolved);
      await cacheSessionAccount(resolved);
      if (refreshedUser.emailVerified) {
        setShowVerificationScreen(false);
        if (resolved.active) {
          showToast('تم توثيق بريدك الإلكتروني بنجاح');
        }
      } else {
        setAuthSuccess(
          'بريدك الإلكتروني غير موثّق بعد. اضغط الرابط المرسل إلى بريدك (وتحقق من مجلد Spam) أو سجّل الدخول عبر Google.'
        );
      }
      if (!resolved.active) {
        setAuthError('هذا الحساب متوقف حالياً.');
      }
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        setGeoQuotaNotice(FIRESTORE_QUOTA_ERROR_AR);
        const cached = await getCachedSessionAccount();
        if (cached && cached.uid === firebaseUser.uid) {
          setAccount(cached);
          setAuthError('');
          setRefreshingAccount(false);
          return;
        }
      }
      setAuthError(formatProfileLoadError(err));
    } finally {
      setRefreshingAccount(false);
    }
  };

  const handleSignOut = async () => {
    stopEmailVerificationPolling();
    try {
      const signingOutUser = auth.currentUser;
      const signingOutAccount = account;
      if (signingOutUser) {
        // Expire ONLY the account being signed out; preserve other saved accounts' sessions
        await saveAuthenticatedAccountToDevice(signingOutUser, signingOutAccount, {
          rememberSession: false,
        }).catch(() => {});
      }
      const latestSaved = await listSavedAccounts().catch(() => []);
      PermissionService.replaceAllPolicies([]);
      explicitLoginUidRef.current = null;
      await signOut(auth);
      authSeqRef.current += 1;
      await clearUserSessionCache();
      setSavedAccounts(latestSaved);
      prevAuthUidRef.current = null;
      clearSettingsNav(true);
      setShowAllMenuModal(false);
      setShowDisplaySizeModal(false);
      setShowTrashModal(false);
      setShowAuditModal(false);
      setShowAccountsModal(false);
      setShowBackupsModal(false);
      setShowAppUpdateAdminModal(false);
      setShowChangeRequestsModal(false);
      setShowImportModal(false);
      setShowExportModal(false);
      setShowContactModal(false);
      setShowSearchInspectionHub(false);
      setShowForgotPasswordModal(false);
      setEditingContact(null);
      setMenuContact(null);
      setSingleExportContact(null);
      setPendingBulkDeleteTargets(null);
      setPendingBulkDeleteRequestTargets(null);
      setForceRequestMode(false);
      setShowVerificationScreen(false);
      setVerifyCooldown(0);
      setResetCooldown(0);
      setEmailVerifiedState(false);
      setSendingVerification(false);
      setRefreshingAccount(false);
      setSigningInEmail(false);
      setSigningInSavedUid(null);
      setRegistering(false);
      setLoadingProfile(false);
      setAuthError('');
      setAuthSuccess('');
      setAuthModalReason('');
      setForgotError('');
      setForgotSuccess('');
      setForgotEmailPrefill('');
      setLoginEmail('');
      setLoginPassword('');
      setShowLoginPassword(false);
      setRegisterName('');
      setRegisterEmail('');
      setRegisterPassword('');
      setRegisterConfirm('');
      setShowRegisterPassword(false);
      setFailedAttempts(0);
      setCooldownUntil(0);
      setGeoQuotaNotice('');
      pendingRegisterNameRef.current = '';
      setAccount(null);
      setChangeRequests([]);
      setNotifications([]);
      setTrashCount(0);
      setSelectedIds(new Set());
      setSelectionMode(false);
      setUndoEntry(null);
      setPasswordPromptAccount(null);
      setAuthViewMode('auto');
      setShowAuthModal(true);
      showToast('تم تسجيل الخروج بنجاح');
    } catch (err) {
      void logTechnicalErrorSilently('sign_out', err);
      showToast('تعذر تسجيل الخروج، يرجى إعادة المحاولة', 'error');
    }
  };

  const requireAuthorizedAction = useCallback(
    (
      minRole: 'user' | 'admin' | 'super_admin',
      action: () => void,
      reason?: string,
      requireVerified = false
    ) => {
      if (!account) {
        setAuthError('');
        setAuthSuccess('');
        setShowVerificationScreen(false);
        setAuthModalReason(reason || 'يرجى تسجيل الدخول للمتابعة وتنفيذ هذا الإجراء.');
        setShowAuthModal(true);
        return;
      }
      if (!account.active) {
        setAuthError('');
        setAuthSuccess('');
        setShowVerificationScreen(false);
        setAuthModalReason('هذا الحساب متوقف حالياً.');
        setShowAuthModal(true);
        return;
      }
      if (minRole === 'super_admin' && account.role !== 'super_admin') {
        showToast('هذا الإجراء مخصص للمدير الرئيسي فقط');
        return;
      }
      if (minRole === 'admin' && account.role !== 'admin' && account.role !== 'super_admin') {
        showToast('هذا الإجراء مخصص للمشرفين والمدير الرئيسي فقط');
        return;
      }
      if (requireVerified && account.role === 'user' && !auth.currentUser?.emailVerified) {
        setAuthError('');
        setAuthSuccess('');
        setAuthModalReason('يرجى توثيق بريدك الإلكتروني أولاً لتتمكن من إرسال طلبات الإضافة أو التعديل أو الحذف.');
        setShowVerificationScreen(true);
        setShowAuthModal(true);
        return;
      }
      action();
    },
    [account, showToast]
  );

  const handleManualSync = async () => {
    if (!account || !account.active) {
      requireAuthorizedAction(
        'user',
        () => void handleManualSync(),
        'يرجى تسجيل الدخول لمزامنة البيانات مع قاعدة البيانات السحابية.'
      );
      return;
    }
    if (!isOnline) {
      showToast('أنت تعمل حالياً دون اتصال؛ ستتم المزامنة تلقائياً فور توفر الشبكة');
      return;
    }
    setSyncingNow(true);
    try {
      const refreshed = await forceCloudRefresh({ ignoreMetaCheck: true });
      await testConnection();
      setContacts(refreshed.contacts);
      setCustomDistricts(refreshed.districts);
      if (refreshed.quotaExceeded) {
        const msg = refreshed.errorMessage || FIRESTORE_QUOTA_ERROR_AR;
        setGeoQuotaNotice(msg);
        showToast('تم تجاوز الحصة اليومية — تم الاحتفاظ بالبيانات المحلية');
      } else {
        setGeoQuotaNotice('');
        showToast('تمت المزامنة وتحديث البيانات بنجاح');
      }
    } catch (err) {
      if (isFirestoreQuotaError(err)) {
        setGeoQuotaNotice(FIRESTORE_QUOTA_ERROR_AR);
      }
      showToast(formatFirestoreErrorMessage(err, 'تعذر إتمام المزامنة، يرجى المحاولة مجدداً'));
    } finally {
      setSyncingNow(false);
    }
  };

  // Pre-computed local search index (rebuilt only on contact sync/mutations; zero per-keystroke Firestore calls)
  const contactSearchIndex = useMemo(
    () => buildContactSearchIndex(contacts),
    [contacts]
  );

  // Distinct batches and exact counts built dynamically from contact data, sorted descending
  const batchStats = useMemo(() => {
    const counts = new Map<string, number>();
    let noBatchCount = 0;
    for (const c of contacts) {
      const b = normalizeBatchNumber(c.batchNumber);
      if (!b) {
        noBatchCount += 1;
      } else {
        counts.set(b, (counts.get(b) || 0) + 1);
      }
    }
    const batches = Array.from(counts.keys()).sort((a, b) => {
      const numA = Number(a);
      const numB = Number(b);
      const isNumA = a !== '' && Number.isFinite(numA);
      const isNumB = b !== '' && Number.isFinite(numB);
      if (isNumA && isNumB && numA !== numB) {
        return numB - numA;
      }
      return b.localeCompare(a, 'ar', { numeric: true });
    });
    return { batches, counts, noBatchCount };
  }, [contacts]);

  const availableBatches = batchStats.batches;
  const noBatchCount = batchStats.noBatchCount;

  const activeFavoriteCount = useMemo(
    () => contacts.reduce((acc, c) => (favoriteIds.has(c.id) ? acc + 1 : acc), 0),
    [contacts, favoriteIds]
  );

  useEffect(() => {
    if (currentFilter === 'nobatch' && noBatchCount === 0 && contacts.length > 0) {
      applyFilter('all');
    }
  }, [currentFilter, noBatchCount, contacts.length, applyFilter]);

  const availableFilterGovernorates = useMemo(
    () => (showGeoFilter ? getSelectableGovernorates(customDistricts, contacts) : []),
    [showGeoFilter, customDistricts, contacts]
  );

  // Smart Search + Exclusive Filter (currentFilter: all | batch... | nobatch | favorites) + Governorate Filter + Sort
  const filteredContacts = useMemo(() => {
    const activeBatch = currentFilter.startsWith('batch') ? currentFilter.slice(5) : '';
    let list = searchIndexedContacts(
      contactSearchIndex,
      searchQuery,
      {
        filterBatch: activeBatch,
        filterGovernorate: prefs.filterGovernorate,
        filterDistrict: '',
        filterSubDistrict: '',
      },
      prefs.sortOrder
    );
    if (currentFilter === 'nobatch') {
      list = list.filter((c) => !normalizeBatchNumber(c.batchNumber));
    } else if (currentFilter === 'favorites') {
      list = list.filter((c) => favoriteIds.has(c.id));
    }
    return list;
  }, [
    contactSearchIndex,
    searchQuery,
    currentFilter,
    prefs.filterGovernorate,
    prefs.sortOrder,
    favoriteIds,
  ]);

  // Reset progressive render slice on search/sort/filter changes
  useEffect(() => {
    setVisibleLimit(120);
  }, [
    searchQuery,
    currentFilter,
    prefs.filterGovernorate,
    prefs.sortOrder,
  ]);

  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleLimit((prev) => Math.min(filteredContacts.length, prev + 120));
        }
      },
      { rootMargin: '300px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [filteredContacts.length]);

  const visibleContacts = useMemo(
    () => filteredContacts.slice(0, visibleLimit),
    [filteredContacts, visibleLimit]
  );

  // Selection Handlers
  const selectedContacts = useMemo(
    () => contacts.filter((c) => selectedIds.has(c.id)),
    [contacts, selectedIds]
  );

  const toggleSelectId = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      if (next.size === 0) setSelectionMode(false);
      return next;
    });
  }, []);

  const handleLongPressSelect = useCallback((id: string) => {
    setSelectionMode(true);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const handleLongPressSelectAuthorized = useCallback(
    (id: string) => {
      requireAuthorizedAction(
        'user',
        () => handleLongPressSelect(id),
        'يرجى تسجيل الدخول للمتابعة.'
      );
    },
    [requireAuthorizedAction, handleLongPressSelect]
  );

  const handleOpenContactMenu = useCallback((c: Contact) => {
    setMenuContact(c);
  }, []);

  const handleSelectAllFiltered = () => {
    setSelectionMode(true);
    setSelectedIds(new Set(filteredContacts.map((c) => c.id)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setSelectionMode(false);
  };

  const toggleFavorite = useCallback((contact: Contact) => {
    setFavoriteIds((prev) => {
      const next = new Set(prev);
      const isFav = next.has(contact.id);
      if (isFav) {
        next.delete(contact.id);
        showToast(`تمت إزالة «${contact.name}» من المفضلة`);
      } else {
        next.add(contact.id);
        showToast(`تمت إضافة «${contact.name}» إلى المفضلة`);
      }
      try {
        localStorage.setItem('favorite_contact_ids', JSON.stringify([...next]));
      } catch {
        // Storage restricted
      }
      return next;
    });
  }, [showToast]);

  // Single-source-of-truth RBAC checks driven live by PermissionService
  const isAuthenticatedActive = Boolean(account && account.active);
  const effectiveRole: UserRole = isAuthenticatedActive && account ? account.role : 'user';
  const canSetting = useCallback(
    (key: PermissionKey): boolean => PermissionService.can(account, key),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [account, permissionsVersion]
  );
  const canSearchSettingsBar = useMemo(
    () => PermissionService.canSearchSettings(account),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [account, permissionsVersion]
  );
  const canUseAdminFeatures = Boolean(
    account &&
      account.active &&
      (account.role === 'admin' || account.role === 'super_admin') &&
      isOnline
  );
  const canUseSuperAdminFeatures = Boolean(
    account && account.active && PermissionService.isSuperAdmin(account) && isOnline
  );
  const canReviewRequests = useMemo(
    () =>
      canReviewChangeRequests(account, {
        isSignedIn: Boolean(auth.currentUser),
        uid: auth.currentUser?.uid ?? null,
        emailVerified: Boolean(auth.currentUser?.emailVerified || emailVerifiedState),
      }).allowed,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [account, emailVerifiedState, permissionsVersion]
  );

  // Authorized-only live change_requests subscription (separated from permission policies to avoid re-subscribe loops)
  useEffect(() => {
    const currentUser = auth.currentUser;
    if (
      !authReady ||
      !account ||
      !account.active ||
      !currentUser ||
      currentUser.uid !== account.uid ||
      !canReviewRequests
    ) {
      setChangeRequests((prev) => (prev.length === 0 ? prev : []));
      return;
    }

    const unsubRequests = subscribeChangeRequestsLive(
      account,
      (liveReqs) => {
        setChangeRequests(liveReqs);
      },
      (err) => {
        if (isFirestoreQuotaError(err)) {
          setGeoQuotaNotice(FIRESTORE_QUOTA_ERROR_AR);
        }
        void logTechnicalErrorSilently('change_requests_snapshot', err);
      }
    );

    return () => {
      unsubRequests();
      setChangeRequests((prev) => (prev.length === 0 ? prev : []));
    };
  }, [authReady, account?.uid, account?.active, account?.role, emailVerifiedState, canReviewRequests]);
  const canUseInlineReplace = Boolean(
    canSetting('settings.find_replace') && isOnline && account && account.active
  );
  const canUseDuplicateGroups = Boolean(
    canSetting('settings.duplicate_addresses')
  );
  const canUseGlobalDuplicates = Boolean(
    canSetting('settings.global_duplicates') && canUseSuperAdminFeatures
  );

  const openAuthorizedSetting = useCallback(
    (key: PermissionKey, action: () => void) => {
      try {
        PermissionService.assertPermission(account, key);
        action();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'ليس لديك صلاحية للوصول إلى هذا الإعداد.');
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [account, permissionsVersion, showToast]
  );

  const gearExportBatches = useMemo(
    () =>
      Array.from(new Set(contacts.map((c) => c.batchNumber.trim()).filter(Boolean))).sort(),
    [contacts]
  );

  const gearExportGovernorates = useMemo(() => {
    const base = getSelectableGovernorates([], contacts);
    const seen = new Set(base.map((g) => normalizeArabicText(g)));
    const extra: string[] = [];
    for (const c of contacts) {
      const gov = (c.governorate || '').trim();
      if (!gov) continue;
      const norm = normalizeArabicText(gov);
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        extra.push(gov);
      }
    }
    return [...base, ...extra.sort((a, b) => a.localeCompare(b, 'ar'))];
  }, [contacts]);

  const effectiveGearExportScope =
    gearExportScope === 'selected' && selectedContacts.length === 0
      ? 'all'
      : gearExportScope;
  const effectiveGearExportBatch = gearExportBatches.includes(gearExportBatch)
    ? gearExportBatch
    : gearExportBatches[0] || '';
  const effectiveGearExportGov = gearExportGovernorates.includes(gearExportGov)
    ? gearExportGov
    : gearExportGovernorates[0] || PRIMARY_GOVERNORATES[0];

  const gearExportTargets = useMemo(() => {
    switch (effectiveGearExportScope) {
      case 'selected':
        return selectedContacts;
      case 'batch':
        return contacts.filter((c) => c.batchNumber.trim() === effectiveGearExportBatch);
      case 'governorate': {
        const normGov = normalizeArabicText(effectiveGearExportGov);
        return contacts.filter((c) => normalizeArabicText(c.governorate) === normGov);
      }
      case 'all':
      default:
        return contacts;
    }
  }, [
    effectiveGearExportScope,
    selectedContacts,
    contacts,
    effectiveGearExportBatch,
    effectiveGearExportGov,
  ]);

  const handleGearDirectExport = useCallback(() => {
    openAuthorizedSetting('settings.export', () => {
      if (gearExportTargets.length === 0 || gearExporting) return;
      void (async () => {
        setGearExporting(true);
        try {
          let label = 'جهات_الاتصال';
          if (effectiveGearExportScope === 'batch') label = `دفعة_${effectiveGearExportBatch}`;
          else if (effectiveGearExportScope === 'governorate') label = effectiveGearExportGov;

          await exportContacts(gearExportTargets, gearExportFormat, label);
          if (account && account.active && canUseAdminFeatures) {
            void appendAuditLog(
              account,
              'export',
              `تصدير ${gearExportTargets.length} جهة اتصال بصيغة ${gearExportFormat.toUpperCase()} (${effectiveGearExportScope})`
            );
          }
          showToast(
            `تم تصدير ${gearExportTargets.length} جهة اتصال بصيغة ${gearExportFormat.toUpperCase()}`
          );
        } finally {
          setGearExporting(false);
        }
      })();
    });
  }, [
    openAuthorizedSetting,
    gearExportTargets,
    gearExporting,
    effectiveGearExportScope,
    effectiveGearExportBatch,
    effectiveGearExportGov,
    gearExportFormat,
    account,
    canUseAdminFeatures,
    showToast,
  ]);

  const handleGearDirectEmptyTrash = useCallback(() => {
    openAuthorizedSetting('settings.trash', () => {
      if (!canUseSuperAdminFeatures || !account) {
        showToast('إفراغ سلة المحذوفات مخصص للمدير الرئيسي فقط.', 'error');
        return;
      }
      if (!isOnline) {
        showToast('يرجى الاتصال بالإنترنت لإفراغ سلة المحذوفات.', 'error');
        return;
      }
      if (gearEmptyingTrash) return;
      void (async () => {
        setGearEmptyingTrash(true);
        try {
          const deletedCount = await emptyEntireTrash(account);
          setTrashCount(0);
          if (deletedCount > 0) {
            showToast(`تم إفراغ سلة المحذوفات وحذف ${deletedCount} سجل نهائيًا`);
          } else {
            showToast('سلة المحذوفات فارغة حالياً');
          }
        } catch (err) {
          showToast(
            err instanceof Error ? err.message : 'تعذر إفراغ سلة المحذوفات',
            'error'
          );
        } finally {
          setGearEmptyingTrash(false);
        }
      })();
    });
  }, [openAuthorizedSetting, canUseSuperAdminFeatures, account, isOnline, gearEmptyingTrash, showToast]);

  const handleGearDirectCreateBackup = useCallback(() => {
    openAuthorizedSetting('settings.backups', () => {
      if (!canUseSuperAdminFeatures || !account) {
        showToast('إنشاء النسخ الاحتياطية مخصص للمدير الرئيسي فقط.', 'error');
        return;
      }
      if (!isOnline) {
        showToast('يرجى الاتصال بالإنترنت لإنشاء نسخة احتياطية.', 'error');
        return;
      }
      if (gearCreatingBackup) return;
      void (async () => {
        setGearCreatingBackup(true);
        try {
          const label = `نسخة يدوية ${new Date().toLocaleDateString('ar-YE-u-nu-latn')} ${new Date().toLocaleTimeString('ar-YE-u-nu-latn')}`;
          const freshLocal = await getAllCachedContacts().catch(() => contacts);
          const snapshotContacts =
            freshLocal.length > 0 || contacts.length === 0 ? freshLocal : contacts;
          const created = await createCloudBackup(account, snapshotContacts, label, 'manual');
          showToast(`تم إنشاء النسخة الاحتياطية بنجاح (${created.contactCount} جهة اتصال)`);
        } catch (err) {
          showToast(
            err instanceof Error ? err.message : 'فشل إنشاء النسخة الاحتياطية',
            'error'
          );
        } finally {
          setGearCreatingBackup(false);
        }
      })();
    });
  }, [
    openAuthorizedSetting,
    canUseSuperAdminFeatures,
    account,
    isOnline,
    gearCreatingBackup,
    contacts,
    showToast,
  ]);

  const openAuthorizedSettingsSubPage = useCallback(
    (key: PermissionKey, target: SettingsNavEntry, action: () => void) => {
      try {
        PermissionService.assertPermission(account, key);
        openSettingsSubPage(target, action);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'ليس لديك صلاحية للوصول إلى هذا الإعداد.');
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [account, permissionsVersion, openSettingsSubPage, showToast]
  );

  const openSearchInspectionHub = useCallback(
    (tab: SearchInspectionHubTab, permissionKey: PermissionKey) => {
      openAuthorizedSettingsSubPage(
        permissionKey,
        { kind: 'search_inspection_hub', hubTab: tab },
        () => {
          setHubInitialTab(tab);
          setShowSearchInspectionHub(true);
        }
      );
    },
    [openAuthorizedSettingsSubPage]
  );

  // If user loses permissions live while toggles/modals are active, close them cleanly
  useEffect(() => {
    if (!canUseInlineReplace && showInlineReplace) {
      setShowInlineReplace(false);
      setShowReplaceAllConfirm(false);
    }
    if (!canUseDuplicateGroups && showDuplicateGroupsOnly) {
      setShowDuplicateGroupsOnly(false);
    }
    if (!canReviewRequests && showChangeRequestsModal) {
      setShowChangeRequestsModal(false);
    }
  }, [
    canUseInlineReplace,
    showInlineReplace,
    canUseDuplicateGroups,
    showDuplicateGroupsOnly,
    canReviewRequests,
    showChangeRequestsModal,
  ]);

  // Unified bar (inside Gear menu): available field scopes & live find/replace matches
  const inlineFieldScopeOptions = useMemo(
    () => (showAllMenuModal && showInlineReplace ? getAvailableFieldScopeOptions(contacts) : []),
    [showAllMenuModal, showInlineReplace, contacts]
  );

  const inlineFindReplaceMatches = useMemo(() => {
    if (!showInlineReplace || !canUseInlineReplace || !settingsSearchQuery.trim()) return [];
    return scanContactsForFindReplace(contacts, {
      findText: settingsSearchQuery,
      replaceText: inlineReplaceText,
      fieldScope: inlineFindScope,
      matchMode: 'partial',
      ignoreDiacriticsAndTatweel: true,
      unifyArabicLetters: true,
    });
  }, [
    showInlineReplace,
    canUseInlineReplace,
    contacts,
    settingsSearchQuery,
    inlineReplaceText,
    inlineFindScope,
  ]);

  const inlineAffectedContactsCount = useMemo(
    () => new Set(inlineFindReplaceMatches.map((m) => m.contact.id)).size,
    [inlineFindReplaceMatches]
  );

  const applyInlineReplaceEntries = useCallback(
    async (
      targets: typeof inlineFindReplaceMatches,
      successLabel: string
    ) => {
      if (!account || targets.length === 0) return;
      setInlineReplaceBusy(true);
      try {
        PermissionService.assertPermission(account, 'settings.find_replace');
        const selections = targets.map((item) => ({
          item,
          nextValue: item.proposedValue,
        }));
        const built = buildContactPatchesFromSelections(selections);
        if (built.length === 0) {
          showToast('لا توجد تغييرات فعلية للتطبيق');
          return;
        }
        const updatedContacts = await applyContactFindReplaceUpdates(
          account,
          built.map((b) => ({ contact: b.contact, patch: b.patch })),
          false
        );
        if (updatedContacts.length > 0) {
          setContacts((prev) => {
            const map = new Map(prev.map((c) => [c.id, c]));
            for (const item of updatedContacts) map.set(item.id, item);
            return Array.from(map.values());
          });
        }
        setFindReplaceUndoEntry({
          appliedAt: Date.now(),
          findText: settingsSearchQuery,
          replaceText: inlineReplaceText,
          affectedMatchesCount: targets.length,
          items: built.map((b) => ({
            contactId: b.contact.id,
            name: b.contact.name,
            revertPatch: b.revertPatch,
          })),
        });
        setShowReplaceAllConfirm(false);
        showToast(successLabel);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'تعذر تنفيذ الاستبدال');
      } finally {
        setInlineReplaceBusy(false);
      }
    },
    [account, settingsSearchQuery, inlineReplaceText, showToast]
  );

  const handleInlineReplaceOne = () => {
    if (inlineFindReplaceMatches.length === 0) return;
    const first = inlineFindReplaceMatches[0];
    void applyInlineReplaceEntries([first], `تم استبدال مطابقة واحدة في (${first.contact.name})`);
  };

  const handleInlineReplaceAllConfirm = () => {
    if (inlineFindReplaceMatches.length === 0) return;
    void applyInlineReplaceEntries(
      inlineFindReplaceMatches,
      `تم استبدال ${inlineFindReplaceMatches.length} عنصر في ${inlineAffectedContactsCount} جهة اتصال`
    );
  };

  const handleInlineUndoReplace = async () => {
    if (!account || !findReplaceUndoEntry) return;
    setInlineReplaceBusy(true);
    try {
      PermissionService.assertPermission(account, 'settings.find_replace');
      const byId = new Map(contacts.map((c) => [c.id, c]));
      const revertTargets = findReplaceUndoEntry.items
        .map((item) => {
          const current = byId.get(item.contactId);
          return current ? { contact: current, patch: item.revertPatch } : null;
        })
        .filter((x): x is { contact: Contact; patch: typeof findReplaceUndoEntry.items[number]['revertPatch'] } => x !== null);
      if (revertTargets.length === 0) {
        setFindReplaceUndoEntry(null);
        showToast('لم تعد السجلات السابقة متاحة للتراجع');
        return;
      }
      const reverted = await applyContactFindReplaceUpdates(
        account,
        revertTargets,
        true
      );
      if (reverted.length > 0) {
        setContacts((prev) => {
          const map = new Map(prev.map((c) => [c.id, c]));
          for (const item of reverted) map.set(item.id, item);
          return Array.from(map.values());
        });
      }
      setFindReplaceUndoEntry(null);
      showToast('تم التراجع عن آخر عملية استبدال');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر التراجع عن الاستبدال');
    } finally {
      setInlineReplaceBusy(false);
    }
  };

  // Unified bar (inside Gear menu): duplicate addresses grouped and sorted with repeat counts
  const internalDuplicateCandidates = useMemo(
    () =>
      showAllMenuModal && canUseDuplicateGroups ? scanContactsForDuplicateAddresses(contacts) : [],
    [showAllMenuModal, canUseDuplicateGroups, contacts]
  );

  const duplicateAddressGroups = useMemo(() => {
    if (!canUseDuplicateGroups || internalDuplicateCandidates.length === 0) return [];
    return [
      {
        key: '__internal_card_duplicates__',
        label: 'تكرار داخل نفس البطاقة',
        contacts: internalDuplicateCandidates.map((c) => c.contact),
        isInternal: true,
      },
    ];
  }, [canUseDuplicateGroups, internalDuplicateCandidates]);

  const duplicateContactsBadgeCount = useMemo(() => {
    const ids = new Set<string>();
    for (const g of duplicateAddressGroups) {
      for (const c of g.contacts) ids.add(c.id);
    }
    return ids.size;
  }, [duplicateAddressGroups]);

  const notificationAuthContext = useMemo(
    () => ({
      isSignedIn: Boolean(auth.currentUser),
      uid: auth.currentUser?.uid ?? null,
      emailVerified: Boolean(auth.currentUser?.emailVerified || emailVerifiedState),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [account?.uid, emailVerifiedState, authReady]
  );

  const accountNotifications = useMemo(
    () => filterNotificationsForAccount(account, notifications, notificationAuthContext),
    [account, notifications, notificationAuthContext]
  );

  const gearBadgeBreakdown = useMemo(
    () =>
      computeGearBadgeBreakdown({
        account,
        changeRequests,
        notifications: accountNotifications,
        authContext: notificationAuthContext,
        canReviewRequests,
      }),
    [account, changeRequests, accountNotifications, notificationAuthContext, canReviewRequests]
  );

  const pendingReviewRequestsCount = gearBadgeBreakdown.pendingReviewRequestsCount;
  const unreadPersonalNotificationsCount = gearBadgeBreakdown.unreadPersonalNotificationsCount;
  const gearBadgeCount = gearBadgeBreakdown.totalGearBadgeCount;

  // Sync dynamic Trash counter from Firestore for users authorized to access trash
  useEffect(() => {
    if (!canSetting('settings.trash') || !isOnline || !auth.currentUser) {
      setTrashCount(0);
      return;
    }
    let cancelled = false;
    void fetchTrashCount()
      .then((count) => {
        if (!cancelled) setTrashCount(count);
      })
      .catch((err) => {
        void logTechnicalErrorSilently('trash_count_fetch', err);
      });
    return () => {
      cancelled = true;
    };
  }, [canSetting, isOnline, account?.uid]);

  // Save / Edit Contact (routes non-admins to change_requests, admins to direct save)
  const handleSaveContact = async (formData: {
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
  }) => {
    if (!account) {
      if (forceRequestMode && editingContact) {
        if (!navigator.onLine) {
          const offlineMsg = 'يجب توفر اتصال بالإنترنت لإرسال طلب التعديل';
          showToast(offlineMsg, 'error');
          throw new Error(offlineMsg);
        }
        try {
          await submitVisitorChangeRequest(editingContact, formData);
          setEditingContact(null);
          setForceRequestMode(false);
          showToast('تم إرسال طلب التعديل للمراجعة والاعتماد');
          return;
        } catch (err) {
          const errText = formatFirestoreErrorMessage(
            err,
            'تعذر إرسال طلب التعديل، يرجى المحاولة مجدداً'
          );
          showToast(errText, 'error');
          throw new Error(errText);
        }
      }
      requireAuthorizedAction('user', () => {}, 'يرجى تسجيل الدخول لإتمام الحفظ.');
      return;
    }

    if (!account.active) {
      requireAuthorizedAction('user', () => {}, 'هذا الحساب متوقف حالياً.');
      throw new Error('هذا الحساب غير مفعّل ولا يمكنه تنفيذ التعديلات أو إرسال الطلبات.');
    }

    const sendAsRequest = forceRequestMode || account.role === 'user';
    if (sendAsRequest) {
      if (!navigator.onLine) {
        const offlineMsg = 'يجب توفر اتصال بالإنترنت لإرسال طلب التعديل';
        showToast(offlineMsg, 'error');
        throw new Error(offlineMsg);
      }
      if (!auth.currentUser?.emailVerified) {
        setShowContactModal(false);
        setForceRequestMode(false);
        setAuthError('');
        setAuthSuccess('');
        setAuthModalReason('يرجى توثيق بريدك الإلكتروني أولاً لتتمكن من إرسال طلبات الإضافة أو التعديل.');
        setShowVerificationScreen(true);
        setShowAuthModal(true);
        return;
      }
      const previousSummary = editingContact
        ? `${editingContact.name} — ${[editingContact.governorate, editingContact.district, editingContact.subDistrict, editingContact.village, editingContact.street].filter(Boolean).join(' - ') || 'بدون عنوان'} — الدفعة ${editingContact.batchNumber || '-'} — ${editingContact.phones.join(' | ')}`
        : undefined;
      try {
        const createdReq = await submitChangeRequest(
          account,
          editingContact ? 'update' : 'create',
          editingContact?.id || '',
          {
            ...formData,
            ...(editingContact?.social ? { social: editingContact.social } : {}),
          },
          previousSummary,
          undefined,
          editingContact
            ? { targetVersion: editingContact.version, previousContact: editingContact }
            : undefined
        );
        if (canReviewRequests) {
          setChangeRequests((prev) => [createdReq, ...prev.filter((r) => r.id !== createdReq.id)]);
        }
        setEditingContact(null);
        setForceRequestMode(false);
        showToast(
          editingContact
            ? 'تم إرسال طلب التعديل للمراجعة والاعتماد'
            : 'تم إرسال الطلب للمراجعة والاعتماد'
        );
        return;
      } catch (err) {
        const errText = formatFirestoreErrorMessage(err, 'تعذر إرسال طلب التعديل، يرجى المحاولة مجدداً');
        showToast(errText, 'error');
        throw new Error(errText);
      }
    }

    const directCheck = canDirectWriteContact(account, {
      isSignedIn: Boolean(auth.currentUser),
      uid: auth.currentUser?.uid ?? null,
      emailVerified: Boolean(auth.currentUser?.emailVerified || emailVerifiedState),
    });
    if (!directCheck.allowed) {
      const deniedMsg =
        directCheck.reason || 'لا يملك هذا الحساب صلاحية الحفظ المباشر؛ يتم إرسال التعديل كطلب مراجعة.';
      showToast(deniedMsg, 'error');
      throw new Error(deniedMsg);
    }

    const previousSnapshot = editingContact
      ? {
          ...editingContact,
          phones: [...editingContact.phones],
          customFields: editingContact.customFields
            ? editingContact.customFields.map((f) => ({ ...f }))
            : [],
          social: editingContact.social ? { ...editingContact.social } : undefined,
        }
      : null;

    const cleanFormData = {
      ...formData,
      block: '',
    };

    const saved = await saveContactRecord(account, cleanFormData, editingContact);

    setContacts((prev) => {
      const idx = prev.findIndex((c) => c.id === saved.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = saved;
        return copy;
      }
      return [saved, ...prev];
    });

    if (previousSnapshot) {
      setUndoEntry({
        contactId: saved.id,
        previousContact: previousSnapshot,
        timestamp: Date.now(),
      });
    }
    showToast(editingContact ? 'تم حفظ التعديلات بنجاح' : 'تمت إضافة جهة الاتصال');
    setEditingContact(null);
  };

  const handleUndoLastEdit = async () => {
    if (!account || !account.active || account.role === 'user' || !undoEntry) return;
    const current = contacts.find((c) => c.id === undoEntry.contactId) || null;
    const prev = undoEntry.previousContact;
    const restored = await saveContactRecord(
      account,
      {
        name: prev.name,
        batchNumber: prev.batchNumber,
        country: prev.country || '',
        governorate: prev.governorate,
        district: prev.district,
        subDistrict: prev.subDistrict || '',
        village: prev.village,
        street: prev.street,
        block: '',
        social: prev.social,
        customFields: prev.customFields || [],
        phones: prev.phones,
      },
      current
    );
    setContacts((list) => list.map((c) => (c.id === restored.id ? restored : c)));
    setUndoEntry(null);
    showToast('تم التراجع عن آخر تعديل');
  };

  const handleDeleteContacts = async (targets: Contact[]) => {
    if (!account || !canUseAdminFeatures || targets.length === 0) return;
    await softDeleteContacts(account, targets);
    const removedSet = new Set(targets.map((t) => t.id));
    setContacts((prev) => prev.filter((c) => !removedSet.has(c.id)));
    setTrashCount((prev) => prev + targets.length);
    clearSelection();
    showToast(`تم نقل ${targets.length} إلى سلة المحذوفات`);
  };

  const navigateFromAuthAction = useCallback(
    (opts?: {
      openLogin?: boolean;
      prefillEmail?: string;
      openForgot?: boolean;
      openVerification?: boolean;
    }) => {
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', '/');
      }
      setAuthActionParams(null);
      authActionVerifySucceededRef.current = false;
      if (opts?.prefillEmail) {
        setLoginEmail(opts.prefillEmail);
        setForgotEmailPrefill(opts.prefillEmail);
      }
      if (opts?.openLogin) {
        setAuthMode('login');
        setAuthViewMode(opts?.prefillEmail ? 'form' : 'auto');
        setPasswordPromptAccount(null);
        setShowVerificationScreen(Boolean(opts.openVerification));
        setAuthError('');
        setAuthSuccess('');
        setAuthModalReason('');
        setShowAuthModal(true);
      }
      if (opts?.openForgot) {
        setForgotError('');
        setForgotSuccess('');
        setShowForgotPasswordModal(true);
      }
    },
    []
  );

  // Handle returning from Firebase email verification link (?emailVerified=1)
  useEffect(() => {
    if (!authReady || !pendingEmailVerifiedReturnRef.current) return;
    pendingEmailVerifiedReturnRef.current = false;

    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('emailVerified')) {
        url.searchParams.delete('emailVerified');
        window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
      }
    }

    const currentUser = auth.currentUser;
    if (!currentUser) {
      setAuthError('');
      setAuthSuccess('');
      setAuthModalReason(
        'تم فتح رابط التوثيق في متصفح أو جهاز غير مسجّل الدخول. يرجى تسجيل الدخول لمتابعة استخدام الدليل.'
      );
      setAuthMode('login');
      setAuthViewMode('auto');
      setShowAuthModal(true);
      return;
    }

    let active = true;
    const syncVerifiedReturn = async () => {
      try {
        await currentUser.reload();
        if (!active || auth.currentUser?.uid !== currentUser.uid) return;
        const refreshed = auth.currentUser;
        setEmailVerifiedState(refreshed.emailVerified);
        if (refreshed.emailVerified) {
          stopEmailVerificationPolling();
          await refreshed.getIdToken(true);
          if (!active || auth.currentUser?.uid !== currentUser.uid) return;
          const resolved = await ensureUserAccount(
            refreshed.uid,
            refreshed.email || '',
            refreshed.displayName || ''
          );
          if (!active || auth.currentUser?.uid !== currentUser.uid) return;
          setAccount(resolved);
          await cacheSessionAccount(resolved);
          setShowVerificationScreen(false);
          setShowAuthModal(false);
          setAuthModalReason('');
          setAuthError('');
          setAuthSuccess('');
          showToast('تم توثيق بريدك الإلكتروني بنجاح');
        }
      } catch (err) {
        if (!active) return;
        void logTechnicalErrorSilently('verify_return_reload', err);
      }
    };
    void syncVerifiedReturn();
    return () => {
      active = false;
    };
  }, [authReady, showToast, stopEmailVerificationPolling]);

  const handleAuthActionGoHome = useCallback(() => {
    const wasVerifyEmail = (authActionParams?.mode || '').trim() === 'verifyEmail';
    const hasSession = Boolean(auth.currentUser);
    const didVerify = authActionVerifySucceededRef.current;
    if (wasVerifyEmail && didVerify && typeof window !== 'undefined') {
      const host = window.location.hostname.toLowerCase();
      const isOfficialOrLocal =
        host === 'contacts-manager-70389.web.app' ||
        host === 'contacts-manager-70389.firebaseapp.com' ||
        host === 'localhost' ||
        host === '127.0.0.1';
      if (!isOfficialOrLocal && !hasSession) {
        authActionVerifySucceededRef.current = false;
        window.location.assign(`${OFFICIAL_APP_URL}/?emailVerified=1`);
        return;
      }
    }
    navigateFromAuthAction();
    if (wasVerifyEmail && hasSession && didVerify) {
      showToast('تم توثيق بريدك الإلكتروني بنجاح');
    }
  }, [authActionParams?.mode, navigateFromAuthAction, showToast]);

  const handleAuthActionGoToLogin = useCallback(
    (prefillEmail?: string) => {
      navigateFromAuthAction({ openLogin: true, prefillEmail });
    },
    [navigateFromAuthAction]
  );

  const handleAuthActionRequestNewReset = useCallback(
    (prefillEmail?: string) => {
      navigateFromAuthAction({
        openLogin: true,
        prefillEmail,
        openForgot: true,
      });
    },
    [navigateFromAuthAction]
  );

  const handleAuthActionEmailVerified = useCallback(async () => {
    const currentUser = auth.currentUser;
    if (!currentUser) return;
    stopEmailVerificationPolling();
    await currentUser.reload();
    await currentUser.getIdToken(true);
    const refreshed = auth.currentUser || currentUser;
    setEmailVerifiedState(refreshed.emailVerified);
    if (!refreshed.emailVerified) {
      authActionVerifySucceededRef.current = false;
      return;
    }
    authActionVerifySucceededRef.current = true;
    const resolved = await ensureUserAccount(
      refreshed.uid,
      refreshed.email || '',
      refreshed.displayName || ''
    );
    setAccount(resolved);
    await cacheSessionAccount(resolved);
    setShowVerificationScreen(false);
    setShowAuthModal(false);
    setAuthModalReason('');
  }, [stopEmailVerificationPolling]);

  const handleAuthActionRequestNewVerification = useCallback(async () => {
    const currentUser = auth.currentUser;
    if (currentUser) {
      try {
        if (verifyCooldown === 0) {
          await sendVerificationEmailWithContinueUrl(currentUser);
          setVerifyCooldown(60);
        }
        navigateFromAuthAction({ openLogin: true, openVerification: true });
        setAuthSuccess(
          `تم إرسال رابط توثيق جديد إلى ${currentUser.email}. تحقق من البريد الوارد ومجلد Spam.`
        );
      } catch (err) {
        navigateFromAuthAction({ openLogin: true, openVerification: true });
        setAuthError(mapFirebaseAuthError(err));
      }
      return;
    }
    navigateFromAuthAction({ openLogin: true });
    setAuthModalReason('سجّل الدخول لإعادة إرسال رابط توثيق البريد الإلكتروني.');
  }, [navigateFromAuthAction, sendVerificationEmailWithContinueUrl, verifyCooldown]);

  const handleAfterPasswordReset = useCallback(async (resetEmail: string) => {
    const normalizedTarget = normalizeAuthEmail(resetEmail);
    const activeUser = auth.currentUser;
    if (activeUser && (!normalizedTarget || normalizeAuthEmail(activeUser.email) === normalizedTarget)) {
      await markSavedAccountSessionExpired(activeUser.uid).catch(() => {});
      await signOut(auth).catch(() => {});
      await clearUserSessionCache().catch(() => {});
      const latestSaved = await listSavedAccounts().catch(() => null);
      if (latestSaved) setSavedAccounts(latestSaved);
    }
  }, []);

  const dockAuthModalInGear = Boolean(
    showAuthModal &&
      hasSettingsBack &&
      activeSettingsNavEntry?.kind === 'switch_account'
  );
  const canRenderExportSubModal = Boolean(showExportModal);
  const canRenderChangeRequestsSubModal = Boolean(
    showChangeRequestsModal && isAuthenticatedActive && account && canReviewRequests
  );
  const canRenderImportSubModal = Boolean(
    showImportModal && canSetting('settings.import') && canUseSuperAdminFeatures && account
  );
  const canRenderTrashSubModal = Boolean(
    showTrashModal && canSetting('settings.trash') && isOnline && account
  );
  const canRenderAuditSubModal = Boolean(
    showAuditModal && canSetting('settings.audit_logs') && canUseSuperAdminFeatures && account
  );
  const canRenderHubSubModal = Boolean(
    showSearchInspectionHub &&
      account &&
      (Boolean(canSetting('settings.find_replace') && canUseSuperAdminFeatures) ||
        Boolean(canSetting('settings.duplicate_addresses') && canUseSuperAdminFeatures) ||
        canUseGlobalDuplicates)
  );
  const canRenderAccountsSubModal = Boolean(
    showAccountsModal && canSetting('settings.accounts') && canUseSuperAdminFeatures && account
  );
  const canRenderBackupsSubModal = Boolean(
    showBackupsModal && canSetting('settings.backups') && canUseSuperAdminFeatures && account
  );
  const canRenderAppUpdateAdminSubModal = Boolean(
    showAppUpdateAdminModal && canSetting('settings.app_updates') && canUseSuperAdminFeatures && account
  );

  const hasConnectedGearSubPane = Boolean(
    showAllMenuModal &&
      hasSettingsBack &&
      (canRenderExportSubModal ||
        canRenderChangeRequestsSubModal ||
        canRenderImportSubModal ||
        canRenderTrashSubModal ||
        canRenderAuditSubModal ||
        canRenderHubSubModal ||
        canRenderAccountsSubModal ||
        canRenderBackupsSubModal ||
        canRenderAppUpdateAdminSubModal ||
        dockAuthModalInGear)
  );

  const connectedSubPaneSize: 'compact' | 'wide' =
    canRenderChangeRequestsSubModal ||
    canRenderImportSubModal ||
    canRenderAuditSubModal ||
    canRenderHubSubModal ||
    canRenderAccountsSubModal ||
    canRenderBackupsSubModal
      ? 'wide'
      : 'compact';

  const connectedSubPaneKey = canRenderHubSubModal
    ? 'search_inspection_hub'
    : canRenderBackupsSubModal
    ? 'backups'
    : canRenderAccountsSubModal
    ? 'accounts'
    : canRenderTrashSubModal
    ? 'trash'
    : canRenderAuditSubModal
    ? 'audit_logs'
    : canRenderImportSubModal
    ? 'import'
    : canRenderChangeRequestsSubModal
    ? 'change_requests'
    : canRenderAppUpdateAdminSubModal
    ? 'app_updates'
    : canRenderExportSubModal
    ? 'export'
    : dockAuthModalInGear
    ? 'switch_account'
    : 'none';

  const activeGearSettingKey: PermissionKey | null = canRenderChangeRequestsSubModal
    ? 'settings.change_requests'
    : canRenderTrashSubModal
    ? 'settings.trash'
    : canRenderAuditSubModal
    ? 'settings.audit_logs'
    : canRenderImportSubModal
    ? 'settings.import'
    : canRenderAccountsSubModal
    ? 'settings.accounts'
    : canRenderBackupsSubModal
    ? 'settings.backups'
    : canRenderAppUpdateAdminSubModal
    ? 'settings.app_updates'
    : canRenderExportSubModal
    ? 'settings.export'
    : canRenderHubSubModal
    ? hubInitialTab === 'duplicate_addresses'
      ? 'settings.duplicate_addresses'
      : hubInitialTab === 'global_duplicates'
      ? 'settings.global_duplicates'
      : 'settings.find_replace'
    : null;

  useEffect(() => {
    if (!showAllMenuModal || !activeSettingsNavEntry) return;
    const raf = requestAnimationFrame(() => {
      const container = settingsScrollRef.current;
      const activeEl = container?.querySelector<HTMLElement>('[data-active-setting="true"]');
      activeEl?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(raf);
  }, [showAllMenuModal, activeSettingsNavEntry, hubInitialTab, backupsInitialFocus]);

  const renderSettingsSubModals = (dockedInGear: boolean) => {
    const handleSubModalClose = (standaloneClose: () => void) => {
      if (dockedInGear) {
        closeSettingsSubPaneOnly();
      } else {
        standaloneClose();
      }
    };
    const subOnBack = dockedInGear ? goBackInSettings : undefined;

    return (
      <>
        {canRenderExportSubModal && (
          <ExportModal
            allContacts={contacts}
            selectedContacts={selectedContacts}
            initialSingleContact={singleExportContact}
            initialFormat={exportInitialFormat}
            onAfterExport={(count, format: ExportFormat, scopeLabel) => {
              if (account && account.active && canUseAdminFeatures) {
                void appendAuditLog(
                  account,
                  'export',
                  `تصدير ${count} جهة اتصال بصيغة ${format.toUpperCase()} (${scopeLabel})`
                );
              }
              showToast(`تم تصدير ${count} جهة اتصال بصيغة ${format.toUpperCase()}`);
            }}
            onBack={subOnBack}
            onClose={() =>
              handleSubModalClose(() => {
                setShowExportModal(false);
                setSingleExportContact(null);
              })
            }
          />
        )}

        {canRenderChangeRequestsSubModal && account && (
          <ChangeRequestsModal
            account={account}
            requests={changeRequests}
            contacts={contacts}
            dockedInGear={dockedInGear}
            onBack={subOnBack}
            onClose={() => handleSubModalClose(() => setShowChangeRequestsModal(false))}
            onToast={showToast}
            onCleared={() => setChangeRequests([])}
          />
        )}

        {canRenderImportSubModal && account && (
          <ImportModal
            account={account}
            existingContacts={contacts}
            onImportedContacts={(saved) => {
              if (saved.length === 0) return;
              setContacts((prev) => {
                const map = new Map(prev.map((c) => [c.id, c]));
                for (const s of saved) map.set(s.id, s);
                return Array.from(map.values());
              });
              showToast(`تم حفظ ${saved.length} سجل في الدليل`);
            }}
            onBack={subOnBack}
            onClose={() => handleSubModalClose(() => setShowImportModal(false))}
          />
        )}

        {canRenderTrashSubModal && account && (
          <TrashModal
            key={trashInitialEmptyConfirm ? 'trash-empty' : 'trash-browse'}
            account={account}
            activeContacts={contacts}
            initialEmptyConfirm={trashInitialEmptyConfirm}
            onTrashCountChange={(nextCount) => setTrashCount(nextCount)}
            onRestoredMany={(restoredList) => {
              if (restoredList.length === 0) return;
              setContacts((prev) => {
                const map = new Map(prev.map((c) => [c.id, c]));
                for (const item of restoredList) map.set(item.id, item);
                return Array.from(map.values());
              });
            }}
            onBack={subOnBack}
            onClose={() => handleSubModalClose(() => setShowTrashModal(false))}
          />
        )}

        {canRenderAuditSubModal && account && (
          <AuditLogsModal
            account={account}
            dockedInGear={dockedInGear}
            onBack={subOnBack}
            onClose={() => handleSubModalClose(() => setShowAuditModal(false))}
          />
        )}

        {canRenderHubSubModal && account && (
          <SearchInspectionHubModal
            account={account}
            contacts={contacts}
            initialTab={hubInitialTab}
            canAccessFindReplace={Boolean(
              canSetting('settings.find_replace') && canUseSuperAdminFeatures
            )}
            canAccessDuplicateAddresses={Boolean(
              canSetting('settings.duplicate_addresses') && canUseSuperAdminFeatures
            )}
            canAccessGlobalDuplicates={canUseGlobalDuplicates}
            findReplaceUndoEntry={findReplaceUndoEntry}
            onFindReplaceUndoEntryChange={setFindReplaceUndoEntry}
            duplicateAddressUndoEntry={duplicateAddressUndoEntry}
            onDuplicateAddressUndoEntryChange={setDuplicateAddressUndoEntry}
            onContactsUpdated={(updatedContacts) => {
              if (updatedContacts.length === 0) return;
              setContacts((prev) => {
                const map = new Map(prev.map((c) => [c.id, c]));
                for (const item of updatedContacts) map.set(item.id, item);
                return Array.from(map.values());
              });
            }}
            onContactsDeleted={(removedIds) => {
              const removedSet = new Set(removedIds);
              setContacts((prev) => prev.filter((c) => !removedSet.has(c.id)));
            }}
            onOpenContact={(c) => {
              if (dockedInGear) {
                closeSettingsCompletely();
              } else {
                setShowSearchInspectionHub(false);
              }
              setMenuContact(c);
            }}
            onToast={showToast}
            onTabChange={(nextTab) => {
              setHubInitialTab(nextTab);
              if (settingsCurrentRef.current?.kind === 'search_inspection_hub') {
                const updated: SettingsNavEntry = {
                  ...settingsCurrentRef.current,
                  hubTab: nextTab,
                };
                settingsCurrentRef.current = updated;
                setActiveSettingsNavEntry(updated);
              }
            }}
            onBack={subOnBack}
            onClose={() => handleSubModalClose(() => setShowSearchInspectionHub(false))}
          />
        )}

        {canRenderAccountsSubModal && account && (
          <AccountsModal
            currentAccount={account}
            dockedInGear={dockedInGear}
            onBack={subOnBack}
            onClose={() => handleSubModalClose(() => setShowAccountsModal(false))}
          />
        )}

        {canRenderBackupsSubModal && account && (
          <BackupsModal
            key={backupsInitialFocus || 'backups-default'}
            account={account}
            currentContacts={contacts}
            initialFocusSection={backupsInitialFocus}
            dockedInGear={dockedInGear}
            onBack={subOnBack}
            onClose={() => handleSubModalClose(() => setShowBackupsModal(false))}
          />
        )}

        {canRenderAppUpdateAdminSubModal && account && (
          <AppUpdateAdminModal
            account={account}
            currentConfig={appUpdateConfig}
            onUpdated={(nextCfg) => setAppUpdateConfig(nextCfg)}
            onToast={showToast}
            onBack={subOnBack}
            onClose={() => handleSubModalClose(() => setShowAppUpdateAdminModal(false))}
          />
        )}
      </>
    );
  };

  const renderAuthGateModal = (dockedInGear: boolean) => {
    const showBackBtn = dockedInGear || (isSwitchingAccount && hasSettingsBack);
    const handleAuthClose = () => {
      if (dockedInGear) {
        closeSettingsSubPaneOnly();
      } else if (isSwitchingAccount) {
        closeSettingsCompletely();
      } else {
        setShowAuthModal(false);
      }
    };

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-hidden overscroll-none"
        dir="rtl"
        onClick={dockedInGear ? undefined : handleAuthClose}
      >
        <div
          data-anchor-max-width="400"
          className="w-[90vw] max-w-full h-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl text-right flex flex-col max-h-[90dvh] overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-3 px-6 pt-5 pb-4 sm:px-7 border-b border-slate-200 dark:border-slate-700 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              {showBackBtn && <SettingsBackButton onClick={goBackInSettings} />}
              <h2 className="text-lg font-bold truncate">
                {isSwitchingAccount ? 'تبديل الحساب' : 'دليل الدفعة 40 و41'}
              </h2>
            </div>
            <button
              type="button"
              onClick={handleAuthClose}
              className="rounded-lg p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              data-tooltip="إغلاق"
              aria-label={dockedInGear ? 'إغلاق القسم الفرعي' : 'إغلاق'}
            >
              <Icon name="x" />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-6 sm:p-7 space-y-4">
            {authModalReason && (
              <div className="rounded-xl border border-teal-200 dark:border-teal-900/70 bg-teal-50 dark:bg-teal-950/40 px-4 py-2.5 text-xs font-medium text-[#004D46] dark:text-teal-200">
                {authModalReason}
              </div>
            )}

            {authError && (
              <div className="rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300">
                {authError}
              </div>
            )}

            {authSuccess && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
                {authSuccess}
              </div>
            )}

            {showVerificationScreen && auth.currentUser && !emailVerifiedState ? (
              <div className="space-y-4">
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-2.5">
                  <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
                    <Icon name="mail" size={20} className="h-5 w-5 text-amber-600 shrink-0" />
                    <span>توثيق البريد الإلكتروني</span>
                  </div>
                  <p className="text-xs text-amber-900 leading-relaxed break-words [overflow-wrap:anywhere]">
                    أرسلنا رابط التوثيق إلى بريدك الإلكتروني{' '}
                    <strong dir="ltr" className="break-all">{auth.currentUser.email}</strong>. افتح الرسالة واضغط على الرابط لإكمال التوثيق.
                  </p>
                  <p className="text-xs text-amber-800 leading-relaxed">
                    <strong>ملاحظة:</strong> إذا لم تجد الرسالة في البريد الوارد، يرجى التحقق من مجلد الرسائل غير المرغوب فيها (Spam / Junk).
                  </p>
                </div>

                <button
                  type="button"
                  disabled={sendingVerification || verifyCooldown > 0}
                  onClick={() => void handleSendVerificationEmail()}
                  className="w-full rounded-xl bg-[#004D46] px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60 transition-opacity"
                >
                  {sendingVerification
                    ? 'جارٍ إعادة الإرسال...'
                    : verifyCooldown > 0
                    ? `إعادة الإرسال بعد ${verifyCooldown} ثانية`
                    : 'إعادة الإرسال'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowVerificationScreen(false);
                    setShowAuthModal(false);
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  تصفح الدليل الآن
                </button>

                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="w-full rounded-xl border border-transparent px-4 py-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                >
                  تسجيل الخروج
                </button>
              </div>
            ) : account && !account.active ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 space-y-2">
                  <div className="text-sm font-bold text-red-900">
                    هذا الحساب متوقف حالياً
                  </div>
                  <p className="text-xs text-red-800 leading-relaxed">
                    مرحباً <strong>{account.displayName}</strong> (<span dir="ltr">{account.email}</span>). يمكنك تسجيل الخروج والاستمرار في التصفح المحلي.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={refreshingAccount}
                  onClick={() => void handleRefreshApproval()}
                  className="w-full rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
                >
                  {refreshingAccount ? 'جارٍ التحقق...' : 'تحديث حالة الحساب'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowAuthModal(false);
                    void handleSignOut();
                  }}
                  className="w-full rounded-xl border border-transparent px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100"
                >
                  تسجيل الخروج والعودة لوضع الزائر
                </button>
              </div>
            ) : auth.currentUser && !account && (loadingProfile || signingInEmail || refreshingAccount) ? (
              <div className="rounded-xl border border-teal-200 dark:border-teal-900/70 bg-teal-50/70 dark:bg-teal-950/30 p-5 flex items-center justify-center gap-2.5 text-sm font-semibold text-[#004D46] dark:text-teal-200">
                <Icon name="refresh-cw" size={20} className="h-4 w-4 animate-spin shrink-0" />
                <span>جارٍ تحميل بيانات الحساب من السحابة...</span>
              </div>
            ) : auth.currentUser && !account ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-2">
                  <div className="text-sm font-bold text-amber-900">
                    نجحت المصادقة — تعذر تحميل بيانات الحساب من السحابة
                  </div>
                  <p className="text-xs text-amber-800 leading-relaxed">
                    تم التحقق من هويتك لحساب (<span dir="ltr">{auth.currentUser.email || auth.currentUser.uid}</span>)، لكن تعذر تحميل بيانات الحساب حالياً. يمكنك إعادة المحاولة أو تسجيل الخروج.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={refreshingAccount}
                  onClick={() => void handleRefreshApproval()}
                  className="w-full rounded-xl bg-[#004D46] px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
                >
                  {refreshingAccount ? 'جارٍ إعادة التحقق...' : 'إعادة محاولة تحميل الحساب'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowAuthModal(false);
                    void handleSignOut();
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  تسجيل الخروج والعودة لوضع الزائر
                </button>
              </div>
            ) : authViewMode === 'password_only' && passwordPromptAccount ? (
              <SavedAccountPasswordPrompt
                savedAccount={passwordPromptAccount}
                password={loginPassword}
                showPassword={showLoginPassword}
                rememberMe={rememberMe}
                signingIn={signingInEmail}
                onPasswordChange={setLoginPassword}
                onToggleShowPassword={() => setShowLoginPassword((prev) => !prev)}
                onRememberMeChange={setRememberMe}
                onForgotPassword={() => {
                  setForgotEmailPrefill(passwordPromptAccount.email);
                  setForgotError('');
                  setForgotSuccess('');
                  setShowForgotPasswordModal(true);
                }}
                onSubmit={handleSavedAccountPasswordSignIn}
                onGoogleFallback={() => void handleGoogleSignIn()}
                onBack={() => {
                  if (
                    isSwitchingAccountRef.current &&
                    settingsStackRef.current.length > 0 &&
                    settingsStackRef.current[settingsStackRef.current.length - 1].kind === 'switch_account'
                  ) {
                    goBackInSettings();
                    return;
                  }
                  setAuthError('');
                  setAuthSuccess('');
                  setLoginPassword('');
                  setPasswordPromptAccount(null);
                  setAuthViewMode('auto');
                }}
              />
            ) : authViewMode === 'auto' && savedAccounts.length > 0 ? (
              <SavedAccountsGrid
                savedAccounts={savedAccounts}
                signingInUid={signingInSavedUid}
                onSelectAccount={(acc) => void handleSelectSavedAccount(acc)}
                onRemoveAccount={handleRemoveSavedAccount}
                onUseAnotherAccount={() => {
                  setAuthError('');
                  setAuthSuccess('');
                  setLoginPassword('');
                  setAuthMode('login');
                  if (isSwitchingAccountRef.current) {
                    openSettingsSubPage({ kind: 'switch_account', authViewMode: 'form' }, () =>
                      setAuthViewMode('form')
                    );
                  } else {
                    setAuthViewMode('form');
                  }
                }}
              />
            ) : (
              <div className="space-y-4">
                {savedAccounts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        isSwitchingAccountRef.current &&
                        settingsStackRef.current.length > 0 &&
                        settingsStackRef.current[settingsStackRef.current.length - 1].kind === 'switch_account'
                      ) {
                        goBackInSettings();
                        return;
                      }
                      setAuthError('');
                      setAuthSuccess('');
                      setAuthViewMode('auto');
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#004D46] dark:text-teal-300 hover:underline"
                  >
                    <Icon name="arrow-right" size={16} className="h-4 w-4" />
                    <span>العودة إلى الحسابات المحفوظة</span>
                  </button>
                )}

                {/* Primary prominent CTA: Google Sign-In */}
                <button
                  type="button"
                  onClick={() => void handleGoogleSignIn()}
                  className="w-full flex items-center justify-center gap-3 rounded-xl bg-[#004D46] px-5 py-3.5 text-sm sm:text-base font-bold text-white shadow-md hover:opacity-95 active:scale-[0.99] transition-all"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-[#004D46] shrink-0">
                    <Icon name="google" size={20} className="h-4 w-4" />
                  </span>
                  <span>المتابعة عبر حساب جوجل</span>
                </button>

                <div className="flex items-center gap-3 py-0.5">
                  <div className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    أو باستخدام البريد الإلكتروني وكلمة المرور
                  </span>
                  <div className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
                </div>

                {/* Secondary Option: Email & Password */}
                <div className="space-y-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-3.5">
                  <div className="grid grid-cols-2 rounded-xl bg-slate-200/70 dark:bg-slate-900/70 p-1 gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('login');
                        setAuthError('');
                        setAuthSuccess('');
                      }}
                      className={`rounded-lg py-1.5 text-xs font-bold transition-colors ${
                        authMode === 'login'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      تسجيل الدخول
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('register');
                        setAuthError('');
                        setAuthSuccess('');
                      }}
                      className={`rounded-lg py-1.5 text-xs font-bold transition-colors ${
                        authMode === 'register'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      إنشاء حساب جديد
                    </button>
                  </div>

                  {authMode === 'login' ? (
                    <form onSubmit={handleEmailSignIn} noValidate className="space-y-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          البريد الإلكتروني
                        </label>
                        <div className="relative">
                          <Icon name="mail" size={20} className="text-slate-400 dark:text-slate-500 absolute right-3 top-3" />
                          <input
                            type="email"
                            autoComplete="email"
                            dir="ltr"
                            value={loginEmail}
                            onChange={(e) => setLoginEmail(e.target.value)}
                            placeholder="name@example.com"
                            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 pr-9 pl-3 py-2 text-sm text-left focus:border-[#004D46] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-xs font-medium text-slate-700 dark:text-slate-300">كلمة المرور</label>
                          <button
                            type="button"
                            onClick={handleOpenForgotPassword}
                            className="text-[11px] font-medium text-[#004D46] dark:text-teal-300 hover:underline"
                          >
                            نسيت كلمة المرور؟
                          </button>
                        </div>
                        <div className="relative">
                          <Icon name="lock" size={20} className="text-slate-400 dark:text-slate-500 absolute right-3 top-3" />
                          <input
                            type={showLoginPassword ? 'text' : 'password'}
                            autoComplete="current-password"
                            dir="ltr"
                            value={loginPassword}
                            onChange={(e) => setLoginPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 pr-9 pl-10 py-2 text-sm text-left focus:border-[#004D46] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowLoginPassword((prev) => !prev)}
                            className="absolute left-2.5 top-2 rounded-lg p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                            aria-label={showLoginPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                            title={showLoginPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                          >
                            {showLoginPassword ? <Icon name="eye-off" size={20} className="h-4 w-4" /> : <Icon name="eye" size={20} className="h-4 w-4" />}
                          </button>
                        </div>
                        <label className="mt-2 inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={rememberMe}
                            onChange={(e) => setRememberMe(e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300 accent-[#004D46]"
                          />
                          <span>تذكّرني</span>
                        </label>
                      </div>

                      <button
                        type="submit"
                        disabled={signingInEmail}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-5 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors"
                      >
                        {signingInEmail ? 'جارٍ تسجيل الدخول...' : 'تسجيل الدخول'}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleEmailRegister} noValidate className="space-y-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          اسم المستخدم
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          autoComplete="username"
                          value={registerName}
                          onChange={(e) => setRegisterName(e.target.value)}
                          placeholder="ahmed2025"
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-3 py-2 text-sm text-left focus:border-[#004D46] focus:outline-none"
                        />
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          أحرف إنجليزية وأرقام فقط دون مسافات (من 2 إلى 30 خانة).
                        </p>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          البريد الإلكتروني
                        </label>
                        <div className="relative">
                          <Icon name="mail" size={20} className="text-slate-400 dark:text-slate-500 absolute right-3 top-3" />
                          <input
                            type="email"
                            autoComplete="email"
                            dir="ltr"
                            value={registerEmail}
                            onChange={(e) => setRegisterEmail(e.target.value)}
                            placeholder="name@example.com"
                            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 pr-9 pl-3 py-2 text-sm text-left focus:border-[#004D46] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          كلمة المرور (6 خانات على الأقل)
                        </label>
                        <div className="relative">
                          <Icon name="lock" size={20} className="text-slate-400 dark:text-slate-500 absolute right-3 top-3" />
                          <input
                            type={showRegisterPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            dir="ltr"
                            value={registerPassword}
                            onChange={(e) => setRegisterPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 pr-9 pl-10 py-2 text-sm text-left focus:border-[#004D46] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => setShowRegisterPassword((prev) => !prev)}
                            className="absolute left-2.5 top-2 rounded-lg p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                            aria-label={showRegisterPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                            title={showRegisterPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                          >
                            {showRegisterPassword ? <Icon name="eye-off" size={20} className="h-4 w-4" /> : <Icon name="eye" size={20} className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          تأكيد كلمة المرور
                        </label>
                        <div className="relative">
                          <Icon name="lock" size={20} className="text-slate-400 dark:text-slate-500 absolute right-3 top-3" />
                          <input
                            type={showRegisterPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            dir="ltr"
                            value={registerConfirm}
                            onChange={(e) => setRegisterConfirm(e.target.value)}
                            placeholder="••••••••"
                            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 pr-9 pl-3 py-2 text-sm text-left focus:border-[#004D46] focus:outline-none"
                          />
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={registering}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-5 py-2.5 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors"
                      >
                        {registering ? 'جارٍ إنشاء الحساب...' : 'إنشاء الحساب'}
                      </button>
                    </form>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  if (authActionParams) {
    return (
      <>
        <AuthActionPage
          mode={authActionParams.mode}
          oobCode={authActionParams.oobCode}
          apiKey={authActionParams.apiKey}
          continueUrl={authActionParams.continueUrl}
          apiKeyMismatch={Boolean(authActionParams.apiKeyMismatch)}
          passwordResetCompleted={Boolean(authActionParams.passwordResetCompleted)}
          appOpenFailed={Boolean(authActionParams.appOpenFailed)}
          isSignedIn={Boolean(auth.currentUser)}
          onGoHome={handleAuthActionGoHome}
          onGoToLogin={handleAuthActionGoToLogin}
          onRequestNewResetLink={handleAuthActionRequestNewReset}
          onRequestNewVerificationLink={handleAuthActionRequestNewVerification}
          onEmailVerifiedSuccess={handleAuthActionEmailVerified}
          onAfterPasswordReset={handleAfterPasswordReset}
        />
        {showForgotPasswordModal && (
          <React.Suspense fallback={null}>
            <ForgotPasswordModal
              initialEmail={forgotEmailPrefill}
              cooldown={resetCooldown}
              sending={sendingReset}
              error={forgotError}
              success={forgotSuccess}
              onSubmit={handlePasswordResetSubmit}
              onClose={() => setShowForgotPasswordModal(false)}
            />
          </React.Suspense>
        )}
      </>
    );
  }

  return (
    <div
      className="min-h-screen flex flex-col transition-colors"
      style={{
        backgroundColor: 'var(--app-bg)',
        backgroundImage: 'var(--app-bg-gradient)',
        backgroundAttachment: 'fixed',
        color: 'var(--app-text)',
      }}
      dir="rtl"
    >
      <PressTooltipOverlay />

      {/* Floating Toast (emerald for success, red for errors) */}
      {toastMsg && (
        <div
          role={toastTone === 'error' ? 'alert' : 'status'}
          aria-live={toastTone === 'error' ? 'assertive' : 'polite'}
          className={`fixed bottom-20 left-1/2 -translate-x-1/2 z-[90] rounded-full px-5 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-lg flex items-center gap-2 pointer-events-none ${
            toastTone === 'error' ? 'bg-red-600' : 'bg-[#009B72]'
          }`}
        >
          <Icon name={toastTone === 'error' ? 'alert-triangle' : 'check'} size={20} className="shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Top Bar: Brand, Login (when Visitor/Pending), Theme Icon, Sync & PWA Install */}
      <header className="sticky top-0 z-30 rounded-b-2xl theme-header shadow-2xs">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Zone 1: Brand */}
          <div className="flex items-center gap-3 min-w-0">
            <span className="simplified-arabic-title text-base sm:text-lg font-bold whitespace-nowrap shrink-0">
              دليل الدفعة 40 و41
            </span>
          </div>

          {/* Zone 2: All-Menu Gear & PWA Install */}
          <div className="flex items-center gap-2 shrink-0">
            <SettingsGearButton
              variant="header"
              onClick={() => {
                setShowAllMenuModal(true);
                if (canSetting('settings.trash') && isOnline) {
                  void fetchTrashCount()
                    .then((count) => setTrashCount(count))
                    .catch(() => {});
                }
              }}
              ariaLabel="عرض جميع عناصر القائمة"
              title="عرض جميع عناصر القائمة"
              badgeCount={gearBadgeCount}
            />

            <PWAInstallButton />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 py-5 space-y-4">
        {appUpdateConfig && appUpdateEval.shouldShowNotice && (
          <div
            role="status"
            onClick={() => setShowAppUpdateNoticeModal(true)}
            className={`cursor-pointer rounded-2xl border px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 transition-colors ${
              appUpdateEval.isMandatory
                ? 'border-red-300 bg-red-50 text-red-950 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100'
                : 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100'
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <Icon
                name={appUpdateEval.isMandatory ? 'alert-triangle' : 'download'}
                className={`shrink-0 mt-0.5 ${
                  appUpdateEval.isMandatory
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold leading-snug">
                  {appUpdateEval.isMandatory
                    ? `تحديث إلزامي متاح (v${appUpdateConfig.versionName})`
                    : `يتوفر إصدار جديد (${appUpdateConfig.versionName})`}
                </div>
                {appUpdateConfig.changelog && (
                  <div className="text-[11px] opacity-85 truncate mt-0.5">
                    {appUpdateConfig.changelog}
                  </div>
                )}
              </div>
            </div>
            <div
              className="flex items-center gap-2 shrink-0"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setShowAppUpdateNoticeModal(true)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold text-white hover:opacity-90 ${
                  appUpdateEval.isMandatory ? 'bg-red-600' : 'bg-emerald-700'
                }`}
              >
                تحديث
              </button>
              {!appUpdateEval.isMandatory && (
                <button
                  type="button"
                  onClick={handleDismissOptionalUpdate}
                  className="rounded-lg p-1.5 text-emerald-800 dark:text-emerald-300 hover:bg-black/5 dark:hover:bg-white/10"
                  title="إخفاء الإشعار"
                  data-tooltip="إخفاء"
                  aria-label="إخفاء إشعار التحديث"
                >
                  <Icon name="x" size={16} className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        )}
        {isAuthenticatedActive && account && (() => {
          const unreadNotifs = accountNotifications.filter((n) => !n.read);
          if (unreadNotifs.length === 0) return null;
          return (
            <div
              role="status"
              aria-live="polite"
              className="rounded-2xl border theme-border theme-surface px-4 py-3 space-y-2 shadow-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold">
                  <Icon name="bell" size={18} className="text-[var(--app-accent)] shrink-0" />
                  <span>إشعاراتك الجديدة ({unreadNotifs.length})</span>
                </div>
                {unreadNotifs.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      void markAllNotificationsRead(
                        account,
                        unreadNotifs.map((n) => n.id)
                      ).catch(() => {})
                    }
                    className="text-xs font-semibold text-[var(--app-primary-strong)] hover:underline shrink-0"
                  >
                    تعليم الكل كمقروء
                  </button>
                )}
              </div>
              <div className="space-y-1.5">
                {unreadNotifs.slice(0, 5).map((n) => {
                  const typeLabel =
                    n.requestType === 'create'
                      ? 'إضافة'
                      : n.requestType === 'delete'
                      ? 'حذف'
                      : 'تعديل';
                  const isApproved = n.decision === 'approved';
                  return (
                    <div
                      key={n.id}
                      className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                        isApproved
                          ? 'border-emerald-300 bg-emerald-50/70 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100'
                          : 'border-red-300 bg-red-50/70 text-red-950 dark:border-red-800 dark:bg-red-950/30 dark:text-red-100'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5 leading-relaxed">
                        <div className="font-bold">
                          {isApproved
                            ? `تم اعتماد طلب ${typeLabel}: ${n.targetName}`
                            : `تم رفض طلب ${typeLabel}: ${n.targetName}`}
                        </div>
                        <div className="opacity-85">
                          المراجع: {n.reviewedByName}
                          {n.reviewNote ? ` · ملاحظة: ${n.reviewNote}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void markNotificationRead(account, n.id).catch(() => {})}
                        className="rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
                        aria-label="تعليم الإشعار كمقروء"
                        data-tooltip="تعليم كمقروء"
                      >
                        <Icon name="x" size={16} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}
        {authReady && !account && !isOnline && (
          <div className="rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-slate-800 dark:text-slate-100">
            <div className="text-xs leading-relaxed">
              <strong>وضع القراءة فقط دون إنترنت:</strong> يمكنك التصفح والبحث في البيانات المحفوظة محلياً. سجّل الدخول عند توفر الإنترنت للتعديل والمزامنة.
            </div>
          </div>
        )}
        {account && auth.currentUser && !emailVerifiedState && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 flex flex-col items-stretch gap-3 text-amber-950 overflow-hidden">
            <div className="flex items-start gap-2.5 min-w-0 w-full">
              <Icon name="mail" className="text-amber-600 shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                <strong>بريدك الإلكتروني غير موثّق بعد:</strong> يمكنك تصفح الدليل الآن. لتقديم طلبات إضافة أو تعديل أو حذف، افتح رابط التوثيق المرسل إلى <span dir="ltr" className="inline-block max-w-full break-all">{account.email}</span> (وتحقق من مجلد Spam).
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full">
              <button
                type="button"
                disabled={sendingVerification || verifyCooldown > 0}
                onClick={() => void handleSendVerificationEmail()}
                className="rounded-xl border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60 max-w-full"
              >
                {sendingVerification
                  ? 'جارٍ الإرسال...'
                  : verifyCooldown > 0
                  ? `إعادة الإرسال (${verifyCooldown}ث)`
                  : 'إعادة الإرسال'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthError('');
                  setAuthSuccess('');
                  setShowVerificationScreen(true);
                  setShowAuthModal(true);
                }}
                className="rounded-xl bg-[#004D46] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 max-w-full"
              >
                عرض خطوة التوثيق
              </button>
            </div>
          </div>
        )}
        {/* Search, Square (+) Add Button, Filter, Export, Sort, Selection & Appearance Controls */}
        <section className="space-y-3">
          <div className="flex flex-col gap-3">
            {/* Search Input + Standalone Square (+) Icon-Only Add Button */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Icon name="search" className="absolute right-[0.9em] top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={updateSearchPlaceholder(filteredContacts.length)}
                  className="w-full min-w-0 rounded-[1em] border theme-surface pr-[2.6em] pl-[2.6em] py-[0.6em] text-[1em] shadow-2xs focus:border-[#004D46] focus:outline-none focus:ring-2 focus:ring-[#004D46]/15"
                />
                {searchQuery && (
                  <div className="absolute left-[0.5em] top-1/2 -translate-y-1/2 flex items-center">
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="inline-flex min-h-[2.2em] min-w-[2.2em] items-center justify-center text-slate-400 hover:text-slate-700 p-[0.2em] active:scale-90 transition-all"
                      data-tooltip="مسح البحث"
                      aria-label="مسح البحث"
                    >
                      <Icon name="x" size={20} />
                    </button>
                  </div>
                )}
              </div>

              {isAuthenticatedActive && (
                <button
                  type="button"
                  onClick={() =>
                    requireAuthorizedAction(
                      'user',
                      () => {
                        setEditingContact(null);
                        setForceRequestMode(false);
                        setShowContactModal(true);
                      },
                      'سجّل الدخول لإضافة جهة اتصال جديدة أو إرسال طلب إضافة.',
                      true
                    )
                  }
                  className="inline-flex min-h-[2.5em] min-w-[2.5em] h-[2.5em] w-auto px-[0.65em] items-center justify-center rounded-[0.75em] bg-[#004D46] text-white hover:opacity-90 active:scale-95 transition-all shadow-xs shrink-0"
                  aria-label={effectiveRole === 'user' ? 'طلب إضافة جهة اتصال' : 'إضافة جهة اتصال جديدة'}
                  data-tooltip={effectiveRole === 'user' ? 'طلب إضافة جهة اتصال' : 'إضافة جهة اتصال جديدة'}
                >
                  <Icon name="user-plus" />
                </button>
              )}
            </div>

            {/* Secondary Controls: Horizontally scrollable [Filter] [View Switcher] [Font Stepper] [Theme] */}
            <div className="toolbar-fixed-scale flex items-center gap-[0.5em] overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setShowGeoFilter((v) => !v)}
                data-tooltip="خيارات التصفية والترتيب"
                aria-label="خيارات التصفية والترتيب"
                className={`inline-flex min-h-[2.5em] min-w-[2.5em] h-[2.5em] w-auto items-center justify-center gap-[0.4em] rounded-[0.75em] border px-[0.8em] text-[1em] font-medium active:scale-95 transition-all whitespace-nowrap shrink-0 ${
                  showGeoFilter || prefs.filterGovernorate
                    ? 'border-[#004D46] theme-accent-soft text-[#004D46]'
                    : 'theme-surface hover:opacity-90'
                }`}
              >
                <Icon name="filter" className="text-[#004D46]" />
              </button>

              <CardDensitySwitcher
                viewMode={prefs.viewMode}
                onViewModeChange={(viewMode) => setPrefs((p) => ({ ...p, viewMode }))}
                cardDensity={prefs.cardDensity}
                onCardDensityChange={(cardDensity) => setPrefs((p) => ({ ...p, cardDensity }))}
              />

              <FontSizeStepper
                fontSize={fontSize}
                min={MIN_FONT_SIZE}
                max={MAX_FONT_SIZE}
                defaultSize={DEFAULT_FONT_SIZE}
                onChange={handleFontChange}
                onReset={resetFontSizes}
              />

              <button
                type="button"
                onClick={() => {
                  setDisplayModalSection('theme');
                  setShowDisplaySizeModal(true);
                }}
                title="المظهر والسمات"
                data-tooltip="المظهر والسمات"
                aria-label="المظهر والسمات"
                className="theme-color-fill-btn"
              >
                <ThemeBrushIcon className="shrink-0" />
              </button>
            </div>

            {showGeoFilter && (
              <div className="flex flex-wrap items-center gap-2 rounded-2xl border theme-surface p-2.5">
                {/* Sort Control nested inside Filter panel */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowSortMenu((v) => !v)}
                    data-tooltip="تغيير الترتيب"
                    aria-label="تغيير الترتيب"
                    className="inline-flex items-center gap-1.5 rounded-xl border theme-surface px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 active:scale-95 transition-all whitespace-nowrap"
                  >
                    <Icon name="arrow-down-up" className="text-[#004D46]" />
                    <span>
                      {prefs.sortOrder === 'asc'
                        ? 'أبجدي (أ ← ي)'
                        : prefs.sortOrder === 'desc'
                        ? 'أبجدي (ي ← أ)'
                        : 'الأحدث إضافة'}
                    </span>
                  </button>

                  {showSortMenu && (
                    <div
                      className="absolute right-0 mt-1.5 w-56 max-w-[calc(100vw-2rem)] rounded-2xl border theme-surface p-2 shadow-xl z-40 space-y-1"
                      onMouseLeave={() => setShowSortMenu(false)}
                    >
                      {(
                        [
                          { id: 'asc', label: 'ترتيب أبجدي (أ ← ي)' },
                          { id: 'desc', label: 'ترتيب أبجدي (ي ← أ)' },
                          { id: 'recent', label: 'الأحدث إضافة وتعديلاً' },
                        ] as const
                      ).map((opt) => (
                        <label
                          key={opt.id}
                          data-tooltip={opt.label}
                          className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <input
                            type="radio"
                            name="sortOrder"
                            checked={prefs.sortOrder === opt.id}
                            onChange={() => {
                              setPrefs((p) => ({ ...p, sortOrder: opt.id }));
                              setShowSortMenu(false);
                            }}
                            className="accent-[#004D46]"
                          />
                          <span>{opt.label}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                <select
                  value={prefs.filterGovernorate}
                  onChange={(e) =>
                    setPrefs((p) => ({
                      ...p,
                      filterGovernorate: e.target.value,
                      filterDistrict: '',
                      filterSubDistrict: '',
                    }))
                  }
                  className="rounded-xl border theme-surface px-3 py-1.5 text-xs font-medium focus:border-[#004D46] focus:outline-none"
                  aria-label="تصفية حسب المحافظة"
                >
                  <option value="">كل المحافظات</option>
                  {availableFilterGovernorates.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>

                {prefs.filterGovernorate && (
                  <button
                    type="button"
                    onClick={() =>
                      setPrefs((p) => ({
                        ...p,
                        filterGovernorate: '',
                        filterDistrict: '',
                        filterSubDistrict: '',
                      }))
                    }
                    data-tooltip="مسح التصفية"
                    aria-label="مسح التصفية"
                    className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                  >
                    <Icon name="x" size={20} />
                    <span>مسح التصفية</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Exclusive Radio Filter Strip: الكل | الدفعات تنازليًا | المفضلة */}
          <div
            ref={filterStripRef}
            onPointerDown={handleFilterStripPointerDown}
            onClickCapture={(e) => {
              if (filterDragRef.current.didDrag) {
                e.preventDefault();
                e.stopPropagation();
                filterDragRef.current.didDrag = false;
              }
            }}
            className="flex flex-nowrap items-center gap-2 overflow-x-auto no-scrollbar touch-pan-x select-none pb-1"
            role="radiogroup"
            aria-label="تصفية جهات الاتصال"
          >
            <button
              type="button"
              role="radio"
              aria-checked={currentFilter === 'all'}
              onClick={() => applyFilter('all')}
              data-tooltip="عرض كل الدفعات"
              aria-label="عرض كل الدفعات"
              className={`shrink-0 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                currentFilter === 'all'
                  ? 'active border-[#004D46] bg-[#004D46] text-white'
                  : 'theme-surface hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              الكل ({contacts.length})
            </button>
            {availableBatches.map((b) => {
              const filterKey = `batch${b}`;
              const isBatchActive = currentFilter === filterKey;
              const countInBatch = batchStats.counts.get(b) || 0;
              return (
                <button
                  key={b}
                  type="button"
                  role="radio"
                  aria-checked={isBatchActive}
                  onClick={() => applyFilter(filterKey)}
                  data-tooltip={`تصفية الدفعة ${b}`}
                  aria-label={`تصفية الدفعة ${b}`}
                  className={`shrink-0 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                    isBatchActive
                      ? 'active border-[#004D46] bg-[#004D46] text-white'
                      : 'theme-surface hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {b} ({countInBatch})
                </button>
              );
            })}
            {noBatchCount > 0 && (
              <button
                type="button"
                role="radio"
                aria-checked={currentFilter === 'nobatch'}
                onClick={() => applyFilter('nobatch')}
                data-tooltip="عرض جهات الاتصال بدون رقم دفعة"
                aria-label="عرض جهات الاتصال بدون رقم دفعة"
                className={`shrink-0 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                  currentFilter === 'nobatch'
                    ? 'active border-[#004D46] bg-[#004D46] text-white'
                    : 'theme-surface hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                بدون دفعة ({noBatchCount})
              </button>
            )}
            <button
              type="button"
              role="radio"
              aria-checked={currentFilter === 'favorites'}
              onClick={() => applyFilter('favorites')}
              data-tooltip="عرض جهات الاتصال المفضلة"
              aria-label="عرض جهات الاتصال المفضلة"
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold active:scale-95 transition-all whitespace-nowrap ${
                currentFilter === 'favorites'
                  ? 'active border-amber-400 bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-700 shadow-xs'
                  : 'theme-surface hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon name="star" size={20} className="text-[#f59e0b]" />
              <span>المفضلة</span>
              {activeFavoriteCount > 0 && (
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.2 rounded-full tabular-nums ${
                    currentFilter === 'favorites'
                      ? 'bg-amber-200 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200'
                      : 'bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {activeFavoriteCount}
                </span>
              )}
            </button>
          </div>

          {/* Always-ON Results Bar + Total/Visible Badges + Compact Select Button */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm theme-muted-text px-1">
            <div className="flex flex-wrap items-center gap-2 tabular-nums">
              <span>
                إجمالي الدليل: <strong>{contacts.length}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                النتائج الظاهرة:{' '}
                <strong className="text-[#004D46]">{filteredContacts.length}</strong>
              </span>
              {showFavoritesOnly && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-600 dark:text-amber-400 font-semibold inline-flex items-center gap-1">
                    <Icon name="star" size={20} className="text-amber-500 inline" />
                    تصفية المفضلة
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {undoEntry && isAuthenticatedActive && effectiveRole !== 'user' && (
                <button
                  type="button"
                  onClick={handleUndoLastEdit}
                  data-tooltip={`تراجع عن تعديل ${undoEntry.previousContact.name}`}
                  aria-label={`تراجع عن تعديل ${undoEntry.previousContact.name}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#004D46] hover:underline whitespace-nowrap"
                >
                  <Icon name="rotate-ccw" size={20} />
                  <span>تراجع ({undoEntry.previousContact.name})</span>
                </button>
              )}

              {isAuthenticatedActive && (
                <button
                  type="button"
                  onClick={() => {
                    if (selectionMode) {
                      clearSelection();
                    } else {
                      requireAuthorizedAction(
                        'user',
                        () => setSelectionMode(true),
                        'يرجى تسجيل الدخول للمتابعة.'
                      );
                    }
                  }}
                  data-tooltip={selectionMode ? 'إلغاء التحديد' : 'تحديد متعدد'}
                  aria-label={selectionMode ? 'إلغاء التحديد' : 'تحديد متعدد'}
                  className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-medium active:scale-95 transition-all whitespace-nowrap shrink-0 ${
                    selectionMode
                      ? 'border-[#004D46] theme-accent-soft text-[#004D46]'
                      : 'theme-surface hover:opacity-90'
                  }`}
                >
                  <Icon name="check-square" size={20} />
                  <span>تحديد</span>
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Selection Action Bar */}
        {selectionMode && (
          <div className="sticky top-16 z-20 rounded-2xl border border-[#004D46]/35 theme-elevated px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center flex-wrap gap-2.5 text-sm">
              <span className="font-bold text-[#004D46] tabular-nums">
                تم تحديد {selectedIds.size} جهة
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleSelectAllFiltered}
                  data-tooltip={`تحديد الكل (${filteredContacts.length})`}
                  aria-label={`تحديد الكل (${filteredContacts.length})`}
                  className="rounded-xl border theme-surface px-3 py-1.5 text-xs font-semibold text-[#004D46] hover:opacity-90 active:scale-95 transition-all whitespace-nowrap shadow-xs"
                >
                  تحديد الكل ({filteredContacts.length})
                </button>
                <button
                  type="button"
                  onClick={clearSelection}
                  data-tooltip="إلغاء التحديد"
                  aria-label="إلغاء التحديد"
                  className="rounded-xl border theme-surface px-3 py-1.5 text-xs font-semibold theme-muted-text hover:opacity-90 active:scale-95 transition-all whitespace-nowrap shadow-xs"
                >
                  إلغاء التحديد
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={selectedContacts.length === 0}
                onClick={() => {
                  setSingleExportContact(null);
                  setShowExportModal(true);
                }}
                data-tooltip="تصدير المحدد"
                aria-label="تصدير المحدد"
                className="inline-flex items-center gap-1.5 rounded-xl border theme-surface px-3 py-1.5 text-xs font-medium disabled:opacity-50"
              >
                <Icon name="download" size={20} />
                <span>تصدير</span>
              </button>
              {canUseAdminFeatures ? (
                <button
                  type="button"
                  disabled={selectedContacts.length === 0}
                  onClick={() => setPendingBulkDeleteTargets(selectedContacts)}
                  data-tooltip={selectedContacts.length === 1 ? 'حذف' : 'حذف جماعي'}
                  aria-label={selectedContacts.length === 1 ? 'حذف' : 'حذف جماعي'}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  <Icon name="trash" size={20} />
                  <span>{selectedContacts.length === 1 ? 'حذف' : 'حذف جماعي'}</span>
                </button>
              ) : (
                effectiveRole === 'user' &&
                isAuthenticatedActive &&
                isOnline && (
                  <button
                    type="button"
                    disabled={selectedContacts.length === 0}
                    onClick={() => {
                      if (!emailVerifiedState) {
                        setAuthError('');
                        setAuthSuccess('');
                        setAuthModalReason('يرجى توثيق بريدك الإلكتروني أولاً قبل إرسال طلبات الحذف.');
                        setShowVerificationScreen(true);
                        setShowAuthModal(true);
                        return;
                      }
                      setBulkDeleteReason('');
                      setPendingBulkDeleteRequestTargets(selectedContacts);
                    }}
                    data-tooltip={selectedContacts.length === 1 ? 'طلب حذف' : 'طلب حذف جماعي'}
                    aria-label={selectedContacts.length === 1 ? 'طلب حذف' : 'طلب حذف جماعي'}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >
                    <Icon name="trash" size={20} />
                    <span>{selectedContacts.length === 1 ? 'طلب حذف' : 'طلب حذف جماعي'}</span>
                  </button>
                )
              )}
            </div>
          </div>
        )}

        {/* Main Directory (Full Width, Alphabet Bar Removed) */}
        <div className="w-full">
          {/* Contacts List */}
          <div
            className={`w-full ${
              prefs.cardDensity === 'compact'
                ? 'space-y-1.5'
                : prefs.cardDensity === 'spacious'
                ? 'space-y-3.5'
                : 'space-y-2.5'
            }`}
          >
            {loadingInitial && contacts.length === 0 ? (
              <div className="space-y-2.5">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-28 rounded-2xl border theme-surface p-5 animate-pulse"
                  />
                ))}
              </div>
            ) : filteredContacts.length === 0 ? (
              <div className="rounded-2xl border theme-surface py-16 px-6 text-center space-y-3">
                <p className="text-base font-semibold">
                  {contacts.length === 0
                    ? 'لا توجد جهات اتصال مضافة حتى الآن'
                    : showFavoritesOnly
                    ? 'لا توجد جهات اتصال في المفضلة'
                    : 'لا توجد نتائج تطابق البحث'}
                </p>
                <p className="text-sm theme-muted-text">
                  {contacts.length === 0
                    ? 'ابدأ بإضافة جهة اتصال جديدة أو الاستيراد الذكي من ملف.'
                    : showFavoritesOnly
                    ? 'يمكنك إضافة جهات اتصال إلى المفضلة بالضغط على بطاقة جهة الاتصال واختيار أيقونة النجمة.'
                    : 'جرّب تعديل كلمات البحث أو اختيار عرض الكل.'}
                </p>
                {showFavoritesOnly && contacts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => applyFilter('all')}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    <span>عرض كل جهات الاتصال</span>
                  </button>
                )}
                {contacts.length === 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      requireAuthorizedAction(
                        'user',
                        () => {
                          setEditingContact(null);
                          setForceRequestMode(false);
                          setShowContactModal(true);
                        },
                        'سجّل الدخول لإضافة جهة اتصال أو تحديث البيانات.',
                        true
                      )
                    }
                    className="inline-flex items-center gap-2 rounded-xl bg-[#004D46] px-4 py-2 text-sm font-medium text-white hover:opacity-90 active:scale-95 transition-all"
                  >
                    <Icon name="plus" />
                    <span>{isAuthenticatedActive ? 'إضافة أول جهة اتصال' : 'تسجيل الدخول لعرض وتحديث الدليل'}</span>
                  </button>
                )}
              </div>
            ) : (
              <>
                {visibleContacts.map((contact) => (
                  <div key={contact.id} className="min-w-0">
                    <ContactCard
                      contact={contact}
                      fontSize={fontSize}
                      cardDensity={prefs.cardDensity}
                      viewMode={prefs.viewMode}
                      selectionMode={selectionMode}
                      isSelected={selectedIds.has(contact.id)}
                      isFavorite={favoriteIds.has(contact.id)}
                      onToggleSelect={toggleSelectId}
                      onLongPressSelect={handleLongPressSelectAuthorized}
                      onOpenMenu={handleOpenContactMenu}
                      onToggleFavorite={toggleFavorite}
                      onCopiedToast={showToast}
                    />
                  </div>
                ))}
                {visibleLimit < filteredContacts.length && (
                  <div
                    ref={loadMoreRef}
                    className="py-4 text-center text-xs theme-muted-text"
                  >
                    عرض المزيد...
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </main>

      {/* Bottom Bar: Attribution, Quick Theme Shortcuts & Contacts Quick Icon */}
      <footer className="sticky bottom-0 z-30 rounded-t-2xl theme-header shadow-2xs pb-[env(safe-area-inset-bottom)]">
        {showQuickThemeBar && (
          <div
            className="border-b theme-border theme-surface shadow-inner animate-in slide-in-from-bottom-2 duration-200"
            dir="rtl"
          >
            {/* Active Group Sub-Styles Strip (unified relative icons, 1.25em SVG, tooltip on press) */}
            {expandedQuickGroup && (
              <div className="border-b theme-border theme-elevated px-[0.75em] py-[0.5em] flex items-center gap-[0.5em] overflow-x-auto no-scrollbar">
                {getThemesByGroup(expandedQuickGroup).map((style) => {
                  const isStyleSelected = prefs.theme === style.id;
                  return (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => setPrefs((p) => ({ ...p, theme: style.id }))}
                      title={style.nameAr}
                      data-tooltip={style.nameAr}
                      aria-label={`نمط ${style.nameAr}`}
                      className="inline-flex min-h-[2.5em] min-w-[2.5em] h-[2.5em] w-auto px-[0.55em] items-center justify-center rounded-[0.75em] border-[0.1em] border-solid transition-all active:scale-95 shrink-0 hover:opacity-90"
                      style={{
                        backgroundColor: isStyleSelected
                          ? style.previewAccent
                          : style.previewElevated,
                        color: isStyleSelected ? style.previewOnAccent : style.previewAccent,
                        borderColor: isStyleSelected ? style.previewAccent : style.previewBorder,
                      }}
                    >
                      <Icon
                        name={getThemeIconName(style.id)}
                        className="theme-svg-icon theme-svg-quick"
                      />
                    </button>
                  );
                })}
              </div>
            )}

            {/* Theme Groups Row */}
            <div className="px-[1em] py-[0.5em] flex items-center justify-center gap-[0.5em] overflow-x-auto no-scrollbar">
              {THEME_GROUPS.map((group) => {
                const isGroupSelected =
                  expandedQuickGroup === group.id ||
                  (!expandedQuickGroup && getThemeGroupForTheme(prefs.theme) === group.id);
                return (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => {
                      setExpandedQuickGroup(group.id);
                      if (getThemeGroupForTheme(prefs.theme) !== group.id) {
                        setPrefs((p) => ({ ...p, theme: group.defaultThemeId }));
                      }
                    }}
                    title={`سمة ${group.nameAr}`}
                    data-tooltip={`سمة ${group.nameAr}`}
                    aria-label={`سمة ${group.nameAr}`}
                    className="inline-flex min-h-[2.5em] min-w-[2.5em] h-[2.5em] w-auto px-[0.55em] items-center justify-center rounded-[0.75em] border-[0.1em] border-solid transition-all active:scale-95 shrink-0 hover:opacity-90"
                    style={
                      isGroupSelected
                        ? {
                            backgroundColor: 'var(--app-primary-strong)',
                            color: 'var(--app-on-accent)',
                            borderColor: 'var(--app-primary-strong)',
                          }
                        : {
                            backgroundColor: 'var(--app-elevated)',
                            color: 'var(--app-text)',
                            borderColor: 'var(--app-border)',
                          }
                    }
                  >
                    <Icon name={getThemeGroupIconName(group.id)} className="theme-svg-icon theme-svg-quick" />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="mx-auto max-w-6xl px-4 sm:px-6 min-h-14 py-3 flex items-center justify-between gap-3">
          <div className="text-xs sm:text-sm font-semibold leading-snug">
            إعداد محمد شاكر الذفيف
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() =>
                setShowQuickThemeBar((prev) => {
                  const next = !prev;
                  if (next) {
                    setExpandedQuickGroup(getThemeGroupForTheme(prefs.theme));
                  }
                  return next;
                })
              }
              className={`inline-flex min-h-[2.5em] min-w-[2.5em] h-[2.5em] w-auto px-[0.7em] items-center justify-center rounded-xl border-0 transition-all shrink-0 active:scale-95 ${
                showQuickThemeBar
                  ? 'bg-[#004D46] shadow-xs'
                  : 'theme-surface text-[#004D46] hover:opacity-85'
              }`}
              title="أيقونات المظهر السريعة"
              data-tooltip="المظهر السريع"
              aria-label="أيقونات المظهر السريعة"
            >
              <Icon name="palette" />
            </button>

            <button
              type="button"
              onClick={() => {
                setShowAllMenuModal(false);
                applyFilter('all');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="inline-flex min-h-[2.5em] min-w-[2.5em] h-[2.5em] w-auto px-[0.7em] items-center justify-center rounded-xl border-0 theme-surface text-[#004D46] hover:opacity-85 active:scale-95 transition-all shrink-0"
              data-tooltip="جهات الاتصال"
              aria-label="جهات الاتصال"
            >
              <Icon name="users" className="text-[#20B2A6]" />
            </button>
          </div>
        </div>
      </footer>

      {/* Admin Bulk Soft-Delete Confirmation Modal */}
      {pendingBulkDeleteTargets && pendingBulkDeleteTargets.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          dir="rtl"
          onClick={() => !submittingBulkDelete && setPendingBulkDeleteTargets(null)}
        >
          <div
            data-anchor-max-width="420"
            className="w-[90vw] max-w-full h-auto rounded-2xl border theme-surface p-6 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-red-700">
                {pendingBulkDeleteTargets.length === 1
                  ? 'تأكيد نقل جهة الاتصال إلى سلة المحذوفات'
                  : `تأكيد حذف جماعي لجهات الاتصال (${pendingBulkDeleteTargets.length})`}
              </h3>
              <button
                type="button"
                disabled={submittingBulkDelete}
                onClick={() => setPendingBulkDeleteTargets(null)}
                title="إغلاق"
                data-tooltip="إغلاق"
                aria-label="إغلاق"
                className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Icon name="x" />
              </button>
            </div>
            <p className="text-xs sm:text-sm theme-muted-text leading-relaxed">
              {pendingBulkDeleteTargets.length === 1 ? (
                <>
                  هل أنت متأكد من نقل جهة الاتصال «<strong className="text-slate-900 dark:text-slate-100">{pendingBulkDeleteTargets[0].name}</strong>» إلى سلة المحذوفات؟ لن يتم الحذف النهائي إلا بتأكيد مستقل من السلة.
                </>
              ) : (
                <>
                  هل أنت متأكد من نقل{' '}
                  <strong className="tabular-nums">{pendingBulkDeleteTargets.length}</strong> جهات اتصال (حذف جماعي)
                  إلى سلة المحذوفات؟ لن يتم الحذف النهائي إلا بتأكيد مستقل من السلة.
                </>
              )}
            </p>
            <div className="max-h-36 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 p-2.5 text-xs space-y-1">
              {pendingBulkDeleteTargets.slice(0, 15).map((c) => (
                <div key={c.id} className="truncate font-medium">
                  • {c.name}
                </div>
              ))}
              {pendingBulkDeleteTargets.length > 15 && (
                <div className="theme-muted-text">
                  و {pendingBulkDeleteTargets.length - 15} جهات أخرى...
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submittingBulkDelete}
                onClick={() => setPendingBulkDeleteTargets(null)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={submittingBulkDelete}
                onClick={async () => {
                  setSubmittingBulkDelete(true);
                  try {
                    await handleDeleteContacts(pendingBulkDeleteTargets);
                    setPendingBulkDeleteTargets(null);
                  } finally {
                    setSubmittingBulkDelete(false);
                  }
                }}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {submittingBulkDelete ? 'جارٍ التنفيذ...' : 'نقل إلى سلة المحذوفات'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Regular User Bulk Delete-Request Modal */}
      {pendingBulkDeleteRequestTargets && pendingBulkDeleteRequestTargets.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          dir="rtl"
          onClick={() => !submittingBulkDelete && setPendingBulkDeleteRequestTargets(null)}
        >
          <div
            data-anchor-max-width="420"
            className="w-[90vw] max-w-full h-auto rounded-2xl border theme-surface p-6 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-red-700">
                {pendingBulkDeleteRequestTargets.length === 1
                  ? 'تقديم طلب حذف جهة الاتصال للمشرفين'
                  : `تقديم طلب حذف جماعي للمشرفين (${pendingBulkDeleteRequestTargets.length})`}
              </h3>
              <button
                type="button"
                disabled={submittingBulkDelete}
                onClick={() => setPendingBulkDeleteRequestTargets(null)}
                title="إغلاق"
                data-tooltip="إغلاق"
                aria-label="إغلاق"
                className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Icon name="x" />
              </button>
            </div>
            <p className="text-xs sm:text-sm theme-muted-text leading-relaxed">
              {pendingBulkDeleteRequestTargets.length === 1
                ? `لن يتم حذف السجل مباشرة؛ سيتم إرسال طلب حذف جهة الاتصال «${pendingBulkDeleteRequestTargets[0].name}» إلى قائمة مراجعة المشرفين ولن تنتقل للسلة إلا بعد الموافقة.`
                : 'لن يتم حذف أي سجل مباشرة؛ سيتم إرسال طلبات الحذف الجماعي إلى قائمة مراجعة المشرفين ولن تنتقل للسلة إلا بعد الموافقة.'}
            </p>
            <div className="max-h-32 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 p-2.5 text-xs space-y-1">
              {pendingBulkDeleteRequestTargets.slice(0, 15).map((c) => (
                <div key={c.id} className="truncate font-medium">
                  • {c.name}
                </div>
              ))}
              {pendingBulkDeleteRequestTargets.length > 15 && (
                <div className="theme-muted-text">
                  و {pendingBulkDeleteRequestTargets.length - 15} جهات أخرى...
                </div>
              )}
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold">سبب الحذف (اختياري)</label>
              <input
                type="text"
                value={bulkDeleteReason}
                onChange={(e) => setBulkDeleteReason(e.target.value)}
                placeholder="مثال: تكرار السجل أو رقم قديم..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs focus:border-[#004D46] focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submittingBulkDelete}
                onClick={() => setPendingBulkDeleteRequestTargets(null)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={submittingBulkDelete}
                onClick={async () => {
                  if (!account) return;
                  setSubmittingBulkDelete(true);
                  try {
                    const createdList: ChangeRequest[] = [];
                    for (const target of pendingBulkDeleteRequestTargets) {
                      const req = await submitDeleteRequest(account, target, bulkDeleteReason);
                      createdList.push(req);
                    }
                    if (canReviewRequests) {
                      setChangeRequests((prev) => {
                        const ids = new Set(createdList.map((r) => r.id));
                        return [...createdList, ...prev.filter((r) => !ids.has(r.id))];
                      });
                    }
                    clearSelection();
                    setPendingBulkDeleteRequestTargets(null);
                    setBulkDeleteReason('');
                    showToast('تم إرسال طلبات الحذف لمراجعة المشرفين');
                  } catch (err) {
                    showToast(
                      err instanceof Error ? err.message : 'تعذر إرسال طلبات الحذف'
                    );
                  } finally {
                    setSubmittingBulkDelete(false);
                  }
                }}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {submittingBulkDelete ? 'جارٍ الإرسال...' : 'إرسال طلبات الحذف'}
              </button>
            </div>
          </div>
        </div>
      )}

      <React.Suspense fallback={null}>
      {/* Interactive Contact Card Tap Menu */}
      {menuContact && (
        <ContactCardMenuModal
          contact={menuContact}
          account={account}
          userRole={effectiveRole}
          canAdminActions={canUseAdminFeatures}
          isFavorite={favoriteIds.has(menuContact.id)}
          onToggleFavorite={toggleFavorite}
          onEdit={(c) =>
            requireAuthorizedAction(
              'admin',
              () => {
                setEditingContact(c);
                setForceRequestMode(false);
                setShowContactModal(true);
              },
              'التعديل مخصص للمشرفين والمدير الرئيسي فقط.'
            )
          }
          onRequestEdit={(c) => {
            setEditingContact(c);
            setForceRequestMode(true);
            setShowContactModal(true);
          }}
          onDelete={async (c) => {
            if (!canUseAdminFeatures) {
              requireAuthorizedAction('admin', () => {}, 'الحذف مخصص للمشرفين والمدير الرئيسي فقط.');
              return;
            }
            await handleDeleteContacts([c]);
          }}
          onRequestDelete={
            isAuthenticatedActive && account?.role === 'user' && isOnline
              ? async (c, reason) => {
                  if (!auth.currentUser?.emailVerified) {
                    setMenuContact(null);
                    setAuthError('');
                    setAuthSuccess('');
                    setAuthModalReason('يرجى توثيق بريدك الإلكتروني أولاً قبل إرسال طلبات الحذف.');
                    setShowVerificationScreen(true);
                    setShowAuthModal(true);
                    return;
                  }
                  const createdReq = await submitDeleteRequest(account, c, reason);
                  if (canReviewRequests) {
                    setChangeRequests((prev) => [
                      createdReq,
                      ...prev.filter((r) => r.id !== createdReq.id),
                    ]);
                  }
                  showToast('تم إرسال طلب الحذف لمراجعة المشرفين');
                }
              : undefined
          }
          onToast={showToast}
          onClose={() => setMenuContact(null)}
        />
      )}

      {/* Add / Edit / Submit-Change-Request Modal */}
      {showContactModal && ((isAuthenticatedActive && account) || (forceRequestMode && editingContact)) && (
        <ContactFormModal
          initialContact={editingContact}
          userRole={account?.role || 'user'}
          forceRequestMode={forceRequestMode}
          customDistricts={customDistricts}
          contacts={contacts}
          onAddDistrict={async (gov, name, existingId, country, entryType) => {
            if (!account) return;
            const added = await addOrCorrectDistrict(
              account,
              gov,
              name,
              existingId,
              country,
              entryType
            );
            setCustomDistricts((prev) => {
              const filtered = prev.filter((d) => d.id !== added.id);
              return [...filtered, added];
            });
          }}
          onSave={handleSaveContact}
          onCopiedToast={showToast}
          onClose={() => {
            setShowContactModal(false);
            setEditingContact(null);
            setForceRequestMode(false);
          }}
        />
      )}

      {!hasConnectedGearSubPane && renderSettingsSubModals(false)}

      {showAppUpdateNoticeModal && appUpdateConfig && appUpdateEval.hasUpdate && (
        <AppUpdateNoticeModal
          config={appUpdateConfig}
          evaluation={appUpdateEval}
          installedVersionName={WEB_APP_VERSION_NAME}
          installedVersionCode={WEB_APP_VERSION_CODE}
          onDismissOptional={handleDismissOptionalUpdate}
          onClosePreviewOnly={() => {
            if (!appUpdateEval.isMandatory) {
              setShowAppUpdateNoticeModal(false);
            }
          }}
        />
      )}
      </React.Suspense>

      {/* Split Appearance Modal: Dedicated Panel per Toolbar Button (Font Size / Card Size / Themes & Styles) */}
      {showDisplaySizeModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 sm:p-4"
          dir="rtl"
          onClick={() => setShowDisplaySizeModal(false)}
        >
          <div
            data-anchor-max-width="540"
            className="w-[90vw] max-w-full h-auto rounded-2xl border theme-surface shadow-xl flex flex-col max-h-[90dvh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b theme-border px-6 py-4 shrink-0">
              <div className="flex items-center gap-2.5">
                {displayModalSection === 'font' ? (
                  <Icon name="font-size" className="theme-svg-icon text-[#20B2A6] shrink-0" />
                ) : displayModalSection === 'card' ? (
                  <Icon name="card-size" className="theme-svg-icon text-[#20B2A6] shrink-0" />
                ) : (
                  <Icon name="palette" className="theme-svg-icon text-[#20B2A6] shrink-0" />
                )}
                <div>
                  <h2 className="text-lg font-bold">
                    {displayModalSection === 'font'
                      ? 'حجم الخط'
                      : displayModalSection === 'card'
                      ? 'حجم البطاقات'
                      : 'المظهر والسمات'}
                  </h2>
                  <p className="text-xs theme-muted-text">
                    {displayModalSection === 'font'
                      ? 'تخصيص حجم النصوص والعناوين في التطبيق'
                      : displayModalSection === 'card'
                      ? 'تخصيص أبعاد وكثافة عرض بطاقات جهات الاتصال'
                      : 'تخصيص الأنماط والألوان على كامل الموقع'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDisplaySizeModal(false)}
                className="rounded-lg p-1.5 hover:bg-black/5 dark:hover:bg-white/10"
                title="إغلاق"
                data-tooltip="إغلاق"
                aria-label="إغلاق إعدادات التصميم"
              >
                <Icon name="x" />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-6">
              {/* 1. Card Size / Density & Classic View (Shown ONLY when Card Size button is pressed) */}
              {displayModalSection === 'card' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-bold">حجم البطاقات ونمط العرض</div>
                    {(prefs.cardDensity !== DEFAULT_PREFS.cardDensity ||
                      prefs.viewMode !== DEFAULT_PREFS.viewMode) && (
                      <button
                        type="button"
                        onClick={resetCardDensity}
                        title="إعادة التعيين (متوسط - مريح)"
                        data-tooltip="افتراضي (متوسط)"
                        aria-label="إعادة ضبط حجم البطاقات الافتراضي"
                        className="inline-flex items-center gap-1 rounded-lg border theme-surface px-2 py-1 text-[11px] font-semibold hover:opacity-90 active:scale-95 transition-all"
                      >
                        <Icon name="rotate-ccw" size={20} />
                        <span>إعادة تعيين</span>
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    {(
                      [
                        {
                          id: 'compact',
                          label: 'صغير (مضغوط)',
                          shortLabel: 'مضغوط',
                          type: 'density' as const,
                          density: 'compact' as const,
                          icon: <Icon name="card-compact" size={24} />,
                        },
                        {
                          id: 'comfortable',
                          label: 'متوسط (مريح)',
                          shortLabel: 'مريح',
                          type: 'density' as const,
                          density: 'comfortable' as const,
                          icon: <Icon name="card-comfortable" size={24} />,
                        },
                        {
                          id: 'spacious',
                          label: 'كبير (واسع)',
                          shortLabel: 'واسع',
                          type: 'density' as const,
                          density: 'spacious' as const,
                          icon: <Icon name="card-spacious" size={24} />,
                        },
                        {
                          id: 'classic',
                          label: 'كلاسيكي (قائمة)',
                          shortLabel: 'كلاسيكي',
                          type: 'view' as const,
                          viewMode: 'classic' as const,
                          icon: <Icon name="card-classic" size={24} />,
                        },
                      ]
                    ).map((opt) => {
                      const isSelected =
                        opt.type === 'view'
                          ? prefs.viewMode === opt.viewMode
                          : prefs.viewMode !== 'classic' && prefs.cardDensity === opt.density;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          title={opt.label}
                          data-tooltip={opt.label}
                          aria-label={opt.label}
                          onClick={() => {
                            if (opt.type === 'view') {
                              setPrefs((p) => ({ ...p, viewMode: opt.viewMode }));
                            } else {
                              setPrefs((p) => ({
                                ...p,
                                viewMode: 'detailed',
                                cardDensity: opt.density,
                              }));
                            }
                          }}
                          className={`card-size-btn inline-flex flex-col items-center justify-center gap-1 rounded-xl border p-2.5 transition-colors active:scale-95 ${
                            isSelected
                              ? 'border-[#004D46] bg-[#004D46] text-white'
                              : 'theme-surface hover:opacity-90'
                          }`}
                        >
                          {opt.icon}
                          <span className="text-[11px] font-semibold leading-none">{opt.shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 2. Font Size (Shown ONLY when Font button is pressed: direct 9..20px range slider & buttons) */}
              {displayModalSection === 'font' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-bold">حجم الخط ({MIN_FONT_SIZE} – {MAX_FONT_SIZE} بكسل)</div>
                    <div className="flex items-center gap-2">
                      {fontSize !== DEFAULT_FONT_SIZE && (
                        <button
                          type="button"
                          onClick={resetFontSizes}
                          title={`افتراضي (${DEFAULT_FONT_SIZE} بكسل)`}
                          data-tooltip={`افتراضي (${DEFAULT_FONT_SIZE} بكسل)`}
                          aria-label="إعادة ضبط حجم الخط الافتراضي"
                          className="inline-flex items-center gap-1 rounded-lg border theme-surface px-2 py-1 text-[11px] font-semibold hover:opacity-90 active:scale-95 transition-all"
                        >
                          <Icon name="rotate-ccw" size={20} />
                          <span>إعادة تعيين</span>
                        </button>
                      )}
                      <span className="rounded-lg bg-[#004D46] px-2.5 py-1 text-xs font-bold tabular-nums">
                        {fontSize} بكسل
                      </span>
                    </div>
                  </div>

                  <div className="rounded-2xl border theme-surface p-3 space-y-3">
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleFontChange(fontSize - 1)}
                        disabled={fontSize <= MIN_FONT_SIZE}
                        aria-label="تصغير الخط"
                        data-tooltip="تصغير الخط"
                        className="inline-flex items-center justify-center rounded-xl border theme-surface p-2 hover:opacity-90 active:scale-95 disabled:opacity-40 transition-all shrink-0"
                      >
                        <Icon name="minus" size={20} />
                      </button>

                      <div className="flex-1 min-w-0">
                        <input
                          type="range"
                          min={MIN_FONT_SIZE}
                          max={MAX_FONT_SIZE}
                          step={1}
                          value={fontSize}
                          onChange={(e) => handleFontChange(Number(e.target.value))}
                          title={`حجم الخط: ${fontSize} بكسل`}
                          data-tooltip={`حجم الخط: ${fontSize} بكسل`}
                          aria-label={`شريط تمرير حجم الخط من ${MIN_FONT_SIZE} إلى ${MAX_FONT_SIZE}`}
                          className="w-full h-2 rounded-lg cursor-pointer accent-[#004D46]"
                        />
                        <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums theme-muted-text mt-1">
                          <span>{MIN_FONT_SIZE} بكسل</span>
                          <span>افتراضي: {DEFAULT_FONT_SIZE} بكسل</span>
                          <span>{MAX_FONT_SIZE} بكسل</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleFontChange(fontSize + 1)}
                        disabled={fontSize >= MAX_FONT_SIZE}
                        aria-label="تكبير الخط"
                        data-tooltip="تكبير الخط"
                        className="inline-flex items-center justify-center rounded-xl border theme-surface p-2 hover:opacity-90 active:scale-95 disabled:opacity-40 transition-all shrink-0"
                      >
                        <Icon name="plus" size={20} />
                      </button>
                    </div>

                    <div className="grid grid-cols-7 gap-1.5">
                      {[9, 10, 12, 14, 16, 18, 20].map((size) => {
                        const isSelected = fontSize === size;
                        return (
                          <button
                            key={size}
                            type="button"
                            onClick={() => handleFontChange(size)}
                            aria-pressed={isSelected}
                            data-tooltip={`${size} بكسل`}
                            aria-label={`${size} بكسل`}
                            className={`rounded-xl border py-1.5 text-xs font-bold tabular-nums transition-all active:scale-95 ${
                              isSelected
                                ? 'active border-[var(--accent)] bg-[#004D46] text-white shadow-xs'
                                : 'theme-surface hover:opacity-90'
                            }`}
                          >
                            {size}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-xl border theme-surface px-3 py-2.5">
                    <div
                      className="font-semibold flex items-center gap-[0.4em]"
                      style={{ fontSize: `${fontSize}px`, lineHeight: 1.4 }}
                    >
                      <Icon name="eye" size={20} />
                      <span>معاينة حجم الخط والأيقونات ({fontSize} بكسل)</span>
                    </div>
                  </div>
                </div>
              )}

              {/* 3. Theme & Colors (Shown ONLY when Brush button is pressed) */}
              {/* المجموعات: ضوء، داكن، كرز، غروب الشمس، المحيط، غابة */}
              {displayModalSection === 'theme' && (
                <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-sm font-bold flex items-center gap-2">
                    <span>المظهر والسمات</span>
                    <span className="rounded-full theme-elevated border theme-border px-2 py-0.5 text-[11px] font-semibold">
                      {getThemeDefinition(prefs.theme).nameAr}
                    </span>
                  </div>
                  <div className="text-xs theme-muted-text">
                    {getThemeDefinition(prefs.theme).isDark ? 'الوضع الداكن' : 'الوضع الفاتح'}
                  </div>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                  {THEME_GROUPS.map((group) => {
                    const groupThemes = getThemesByGroup(group.id);
                    const isGroupExpanded = activeThemeGroup === group.id;
                    const isGroupActive = getThemeGroupForTheme(prefs.theme) === group.id;
                    const activeThemeInGroup = isGroupActive
                      ? getThemeDefinition(prefs.theme)
                      : getThemeDefinition(group.defaultThemeId);
                    const bg = activeThemeInGroup.previewBg;
                    const text = activeThemeInGroup.previewText;
                    const accent = activeThemeInGroup.previewAccent;
                    const onAccent = activeThemeInGroup.previewOnAccent;

                    if (isGroupExpanded) {
                      return (
                        <div
                          key={group.id}
                          title={`مجموعة سمات ${group.nameAr}`}
                          aria-label={`مجموعة سمات ${group.nameAr}`}
                          className="col-span-3 sm:col-span-6 rounded-2xl border-2 p-4 sm:p-5 shadow-md flex flex-col gap-3.5 expand-on-select"
                          style={{
                            backgroundColor: bg,
                            backgroundImage: activeThemeInGroup.gradient,
                            color: text,
                            borderColor: accent,
                          }}
                        >
                          {/* Top row: Group icon + Title + Styles list toggle + Active badge */}
                          <div className="flex flex-wrap items-center justify-between gap-2.5">
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className="flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-2xl shadow-sm shrink-0"
                                style={{
                                  backgroundColor: `${accent}22`,
                                  color: accent,
                                }}
                              >
                                <Icon name={getThemeGroupIconName(group.id)} className="theme-svg-icon theme-svg-cat" />
                              </div>
                              <div className="min-w-0">
                                <div className="text-base font-bold flex flex-wrap items-center gap-2">
                                  <span>{group.nameAr}</span>
                                  <span
                                    className="rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0"
                                    style={{ backgroundColor: accent, color: onAccent }}
                                  >
                                    {activeThemeInGroup.nameAr}
                                  </span>
                                </div>
                                <p className="text-xs opacity-80 mt-0.5 line-clamp-1">
                                  {group.descriptionAr}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => setShowStyleListInModal((v) => !v)}
                                title="قائمة الأنماط"
                                data-tooltip="قائمة الأنماط"
                                aria-label="عرض أو إخفاء قائمة الأنماط"
                                className="inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition-all active:scale-95"
                                style={{
                                  borderColor: `${accent}55`,
                                  backgroundColor: showStyleListInModal ? `${accent}22` : 'transparent',
                                  color: text,
                                }}
                              >
                                <Icon name="clipboard-list" size={20} />
                                <span className="tabular-nums">{groupThemes.length}</span>
                              </button>

                              <span
                                data-avatar="true"
                                className="avatar inline-flex h-[2.5em] w-[2.5em] items-center justify-center rounded-full shrink-0 shadow-xs"
                                style={{ backgroundColor: accent, color: onAccent }}
                              >
                                <Icon name="check" size={20} />
                              </span>
                            </div>
                          </div>

                          {/* Group Sub-Styles List (unified relative single-border icon tiles, 1.25em SVG, press tooltip) */}
                          {showStyleListInModal && (
                            <div className="flex flex-wrap items-center gap-[0.5em] pt-1">
                              {groupThemes.map((style) => {
                                const isStyleSelected = prefs.theme === style.id;
                                return (
                                  <button
                                    key={style.id}
                                    type="button"
                                    onClick={() => setPrefs((p) => ({ ...p, theme: style.id }))}
                                    title={style.nameAr}
                                    data-tooltip={style.nameAr}
                                    aria-label={`اختيار نمط ${style.nameAr}`}
                                    className="inline-flex min-h-[2.5em] min-w-[2.5em] h-[2.5em] w-auto px-[0.55em] items-center justify-center rounded-[0.75em] border-[0.1em] border-solid transition-all active:scale-95 shrink-0 hover:opacity-90"
                                    style={{
                                      backgroundColor: isStyleSelected
                                        ? style.previewAccent
                                        : style.previewElevated,
                                      color: isStyleSelected
                                        ? style.previewOnAccent
                                        : style.previewAccent,
                                      borderColor: isStyleSelected
                                        ? style.previewAccent
                                        : style.previewBorder,
                                    }}
                                  >
                                    <Icon
                                      name={getThemeIconName(style.id)}
                                      className="theme-svg-icon theme-svg-quick"
                                    />
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {/* Bottom row: Color palette dots */}
                          <div
                            className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t"
                            style={{ borderColor: `${accent}33` }}
                          >
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <span
                                className="h-3.5 w-3.5 rounded-full border border-black/15"
                                style={{ backgroundColor: activeThemeInGroup.previewBg }}
                                title="خلفية التطبيق"
                                data-tooltip="خلفية التطبيق"
                              />
                              <span
                                className="h-3.5 w-3.5 rounded-full border border-black/15"
                                style={{ backgroundColor: activeThemeInGroup.previewSurface }}
                                title="البطاقات"
                                data-tooltip="البطاقات"
                              />
                              <span
                                className="h-3.5 w-3.5 rounded-full border border-black/15"
                                style={{ backgroundColor: activeThemeInGroup.previewElevated }}
                                title="العناصر المرتفعة"
                                data-tooltip="العناصر المرتفعة"
                              />
                              <span
                                className="h-3.5 w-3.5 rounded-full border border-black/15"
                                style={{ backgroundColor: activeThemeInGroup.previewAccent }}
                                title="اللون المميز"
                                data-tooltip="اللون المميز"
                              />
                              <span
                                className="h-3.5 w-3.5 rounded-full border border-black/15"
                                style={{ backgroundColor: activeThemeInGroup.previewAccentSoft }}
                                title="المميز الناعم"
                                data-tooltip="المميز الناعم"
                              />
                              <span
                                className="h-3.5 w-3.5 rounded-full border border-black/15"
                                style={{ backgroundColor: activeThemeInGroup.previewText }}
                                title="النص الرئيسي"
                                data-tooltip="النص الرئيسي"
                              />
                              <span
                                className="h-3.5 w-3.5 rounded-full border border-black/15"
                                style={{ backgroundColor: activeThemeInGroup.previewTextMuted }}
                                title="النص الثانوي"
                                data-tooltip="النص الثانوي"
                              />
                              <span
                                className="h-3.5 w-3.5 rounded-full border border-black/15"
                                style={{ backgroundColor: activeThemeInGroup.previewBorder }}
                                title="الحدود"
                                data-tooltip="الحدود"
                              />
                              <span
                                className="h-3.5 w-3.5 rounded-full border border-black/15"
                                style={{ backgroundColor: activeThemeInGroup.previewOnAccent }}
                                title="النص فوق المميز"
                                data-tooltip="النص فوق المميز"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    }

                    const groupPreviewDef = getThemeDefinition(group.defaultThemeId);
                    return (
                      <button
                        key={group.id}
                        type="button"
                        onClick={() => {
                          setActiveThemeGroup(group.id);
                          setShowStyleListInModal(true);
                          if (getThemeGroupForTheme(prefs.theme) !== group.id) {
                            setPrefs((p) => ({ ...p, theme: group.defaultThemeId }));
                          }
                        }}
                        title={`اختيار سمة ${group.nameAr}`}
                        data-tooltip={`اختيار سمة ${group.nameAr}`}
                        aria-label={`اختيار سمة ${group.nameAr}`}
                        className="col-span-1 flex flex-col items-center justify-center gap-1.5 rounded-2xl border theme-surface p-2.5 sm:p-3 text-center transition-all duration-200 hover:shadow-xs active:scale-95 min-h-[84px] expand-on-select"
                        style={{
                          backgroundImage: groupPreviewDef.gradient,
                          color: groupPreviewDef.previewText,
                          borderColor: groupPreviewDef.previewBorder,
                        }}
                      >
                        <div
                          className="flex h-8 w-8 items-center justify-center rounded-xl transition-colors"
                          style={{
                            backgroundColor: `${groupPreviewDef.previewAccent}22`,
                            color: groupPreviewDef.previewAccent,
                          }}
                        >
                          <Icon name={getThemeGroupIconName(group.id)} className="theme-svg-icon theme-svg-cat" />
                        </div>
                        <span className="text-[11px] font-bold leading-tight truncate w-full">
                          {group.nameAr}
                        </span>
                      </button>
                    );
                  })}
                </div>
                </div>
              )}
            </div>

            <div className="border-t border-slate-200 dark:border-slate-700 px-6 py-3.5 flex justify-end shrink-0">
              <button
                type="button"
                title="تم"
                data-tooltip="تم"
                aria-label="تم"
                onClick={() => setShowDisplaySizeModal(false)}
                className="rounded-xl bg-[#004D46] px-5 py-2 text-sm font-semibold text-white hover:opacity-90"
              >
                تم
              </button>
            </div>
          </div>
        </div>
      )}

      {/* All Menu Items Side Drawer (Left edge, RTL content, auto height) */}
      {showAllMenuModal && (
        <div
          className={`settings-drawer-backdrop fixed inset-0 z-50 flex items-start justify-start bg-slate-900/45 overflow-hidden overscroll-none pt-[calc(0.75rem+env(safe-area-inset-top))] pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pt-[calc(1rem+env(safe-area-inset-top))] sm:pb-[calc(1rem+env(safe-area-inset-bottom))]${
            isClosingSettingsDrawer ? ' is-closing' : ''
          }`}
          dir="ltr"
          onClick={requestCloseSettingsDrawer}
        >
          <div
            dir="ltr"
            data-has-subpane={hasConnectedGearSubPane ? 'true' : 'false'}
            className={`settings-connected-shell flex flex-col md:flex-row items-stretch min-h-0 border-y border-r rounded-r-2xl theme-surface shadow-2xl overflow-hidden${
              isClosingSettingsDrawer ? ' is-closing' : ''
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="جميع عناصر القائمة"
              dir="rtl"
              className="settings-drawer-panel flex flex-col min-h-0 overflow-hidden"
            >
            <div className="flex items-center justify-between border-b theme-border px-4 py-3 gap-2 shrink-0">
              <div className="min-w-0">
                <h2 className="simplified-arabic-title text-lg font-bold">جميع عناصر القائمة</h2>
                <div className="text-xs theme-muted-text mt-0.5">
                  {account ? (
                    <>
                      {account.displayName} ·{' '}
                      {!account.active
                        ? 'موقوف'
                        : account.role === 'super_admin'
                        ? 'المدير الرئيسي'
                        : account.role === 'admin'
                        ? 'مشرف'
                        : 'مستخدم'}
                    </>
                  ) : (
                    'زائر · وضع التصفح المحلي فقط'
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={requestCloseSettingsDrawer}
                className="settings-close-btn min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-xl theme-elevated hover:opacity-80 shrink-0"
                data-tooltip="إغلاق"
                aria-label="إغلاق"
              >
                <Icon name="x" />
              </button>
            </div>

            {/* Privacy / Usage Notice Banner */}
            <div
              role="note"
              className="mx-5 mt-3 flex items-center gap-2 rounded-xl border theme-border theme-accent-soft px-3.5 py-2.5 text-xs font-semibold leading-relaxed shrink-0"
            >
              <Icon name="lock" size={20} className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0" />
              <span>هذا الدليل خاص بطلبة الدفعة 41 و40 ويمنع تداوله</span>
            </div>

            {(() => {
              const closeSettings = () => setShowAllMenuModal(false);
              const trimmedSearch = settingsSearchQuery.trim();
              const isSearching = canSearchSettingsBar && trimmedSearch.length > 0;

              type SettingMeta = {
                icon: React.ReactNode;
                badge?: string;
                trailingText?: string;
                trailingNode?: React.ReactNode;
                available?: boolean;
                href?: string;
                fullWidth?: boolean;
                onSelect: () => void;
              };

              const metaMap: Partial<Record<PermissionKey, SettingMeta>> = {
                'settings.change_requests': {
                  icon: <Icon name="clipboard-list" size={20} className="h-4 w-4 text-[var(--app-accent)] shrink-0" />,
                  badge:
                    canReviewRequests && pendingReviewRequestsCount > 0
                      ? String(pendingReviewRequestsCount)
                      : undefined,
                  available: Boolean(canReviewRequests),
                  onSelect: () => {
                    openAuthorizedSettingsSubPage(
                      'settings.change_requests',
                      { kind: 'change_requests' },
                      () =>
                        requireAuthorizedAction(
                          'admin',
                          () => setShowChangeRequestsModal(true),
                          'مراجعة طلبات التعديل مخصصة للمشرفين والمدير الرئيسي فقط.',
                          true
                        )
                    );
                  },
                },
                'settings.export': {
                  icon: <Icon name="download" size={20} className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0" />,
                  onSelect: () => {
                    openAuthorizedSetting('settings.export', () => {
                      setSettingsSearchQuery('');
                      setExpandedSettingsItems((prev) => ({
                        ...prev,
                        'settings.export': true,
                      }));
                    });
                  },
                },
                'settings.trash': {
                  icon: <Icon name="trash" size={20} className="h-4 w-4 theme-muted-text shrink-0" />,
                  badge: String(trashCount),
                  available: Boolean(isOnline && account),
                  onSelect: () => {
                    openAuthorizedSettingsSubPage('settings.trash', { kind: 'trash' }, () =>
                      setShowTrashModal(true)
                    );
                  },
                },
                'settings.audit_logs': {
                  // سجل النشاط
                  icon: <Icon name="history" size={20} className="h-4 w-4 theme-muted-text shrink-0" />,
                  available: Boolean(canUseSuperAdminFeatures),
                  onSelect: () => {
                    openAuthorizedSettingsSubPage(
                      'settings.audit_logs',
                      { kind: 'audit_logs' },
                      () => setShowAuditModal(true)
                    );
                  },
                },
                'settings.import': {
                  icon: <Icon name="file-up" size={20} className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0" />,
                  available: Boolean(canUseSuperAdminFeatures),
                  onSelect: () => {
                    openAuthorizedSettingsSubPage('settings.import', { kind: 'import' }, () =>
                      setShowImportModal(true)
                    );
                  },
                },
                'settings.duplicate_addresses': {
                  icon: <Icon name="sparkles" size={20} className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0" />,
                  available: Boolean(isOnline && account),
                  onSelect: () => {
                    openSearchInspectionHub('duplicate_addresses', 'settings.duplicate_addresses');
                  },
                },
                'settings.find_replace': {
                  icon: <Icon name="replace" size={20} className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0" />,
                  available: Boolean(isOnline && account),
                  onSelect: () => {
                    openSearchInspectionHub('find_replace', 'settings.find_replace');
                  },
                },
                'settings.cloud_web': {
                  // فتح الموقع السحابي الرسمي على Firebase Hosting
                  icon: <Icon name="external-link" size={20} className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0" />,
                  href: OFFICIAL_APP_URL,
                  fullWidth: true,
                  onSelect: () => {
                    closeSettings();
                  },
                },
                'settings.check_updates': {
                  icon: (
                    <Icon
                      name="refresh-cw"
                      size={20}
                      className={`h-4 w-4 text-[var(--app-primary-strong)] shrink-0 ${
                        checkingAppUpdate ? 'animate-spin' : ''
                      }`}
                    />
                  ),
                  badge: appUpdateEval.hasUpdate && appUpdateConfig
                    ? `جديد v${appUpdateConfig.versionName}`
                    : undefined,
                  onSelect: () => {
                    openAuthorizedSetting('settings.check_updates', () => {
                      void handleCheckForAppUpdates();
                    });
                  },
                },
                'settings.accounts': {
                  icon: <Icon name="shield" size={20} className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0" />,
                  available: Boolean(canUseSuperAdminFeatures),
                  onSelect: () => {
                    openAuthorizedSettingsSubPage('settings.accounts', { kind: 'accounts' }, () =>
                      setShowAccountsModal(true)
                    );
                  },
                },
                'settings.backups': {
                  icon: <Icon name="hard-drive" size={20} className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0" />,
                  available: Boolean(canUseSuperAdminFeatures),
                  onSelect: () => {
                    openAuthorizedSettingsSubPage('settings.backups', { kind: 'backups' }, () =>
                      setShowBackupsModal(true)
                    );
                  },
                },
                'settings.app_updates': {
                  icon: <Icon name="shield-check" size={20} className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0" />,
                  available: Boolean(canUseSuperAdminFeatures && isOnline),
                  badge: appUpdateConfig?.isActive
                    ? `v${appUpdateConfig.versionName}`
                    : undefined,
                  onSelect: () => {
                    openAuthorizedSettingsSubPage(
                      'settings.app_updates',
                      { kind: 'app_updates' },
                      () => setShowAppUpdateAdminModal(true)
                    );
                  },
                },
                'settings.manual_sync': {
                  icon: (
                    <Icon
                      name="refresh-cw"
                      size={20}
                      className={`h-4 w-4 text-[var(--app-primary-strong)] shrink-0 ${
                        syncingNow ? 'animate-spin' : ''
                      }`}
                    />
                  ),
                  available: Boolean(canUseAdminFeatures),
                  onSelect: () => {
                    openAuthorizedSetting('settings.manual_sync', () => void handleManualSync());
                  },
                },
              };

              const isRegularOrGuestInSettings = !account || account.role === 'user';

              const visibleDefs = PermissionService.getVisibleSettings(account).filter((def) => {
                // Hide «طلبات التعديل» only from regular users/guests inside the Gear settings menu
                if (isRegularOrGuestInSettings && def.key === 'settings.change_requests') {
                  return false;
                }
                // Find/Replace and Duplicate Addresses are now merged into the unified bar at top of the Gear menu
                if (
                  def.key === 'settings.duplicate_addresses' ||
                  def.key === 'settings.find_replace'
                ) {
                  return false;
                }
                const meta = metaMap[def.key];
                if (!meta) return false;
                if (meta.available === false) return false;
                return true;
              });

              const sectionOrder: PermissionSectionId[] = [
                'navigation',
                'admin',
                'super_admin',
              ];

              const visibleSections = sectionOrder
                .map((sectionId) => ({
                  id: sectionId,
                  title: PERMISSION_SECTION_TITLES[sectionId],
                  items: visibleDefs.filter((def) => def.section === sectionId),
                }))
                .filter((sec) => sec.items.length > 0);

              // Search via PermissionService + match section titles over already-permitted visibleDefs
              const normalizedSettingsQuery = isSearching
                ? normalizeAddressPartForDedup(trimmedSearch)
                : '';
              const matchedByService = isSearching
                ? PermissionService.searchSettings(account, settingsSearchQuery).filter((def) => {
                    if (isRegularOrGuestInSettings && def.key === 'settings.change_requests') {
                      return false;
                    }
                    const meta = metaMap[def.key];
                    return Boolean(meta && meta.available !== false);
                  })
                : [];
              const matchedBySection = isSearching && normalizedSettingsQuery
                ? visibleDefs.filter((def) => {
                    const secTitle = normalizeAddressPartForDedup(
                      PERMISSION_SECTION_TITLES[def.section]
                    );
                    return secTitle.includes(normalizedSettingsQuery);
                  })
                : [];
              const matchedSettingsKeys = new Set<string>();
              const matchedSettings = [...matchedByService, ...matchedBySection].filter((def) => {
                if (matchedSettingsKeys.has(def.key)) return false;
                matchedSettingsKeys.add(def.key);
                return true;
              });

              const canOpenFindReplace = Boolean(
                canSetting('settings.find_replace') && canUseSuperAdminFeatures
              );
              const canOpenDuplicateAddresses = Boolean(
                canSetting('settings.duplicate_addresses') && canUseSuperAdminFeatures
              );
              const showGearSearchBar =
                canSearchSettingsBar || showInlineReplace || showDuplicateGroupsOnly;
              const showGearToolsBar =
                canOpenFindReplace || canOpenDuplicateAddresses || canUseGlobalDuplicates;

              const normalizedDupQuery = normalizeAddressPartForDedup(settingsSearchQuery);
              const filteredDuplicateGroups = normalizedDupQuery
                ? duplicateAddressGroups.filter((g) => {
                    if (normalizeAddressPartForDedup(g.label).includes(normalizedDupQuery)) {
                      return true;
                    }
                    return g.contacts.some((c) =>
                      normalizeAddressPartForDedup(
                        `${c.name} ${c.governorate || ''} ${c.district || ''} ${c.subDistrict || ''} ${c.village || ''} ${c.street || ''}`
                      ).includes(normalizedDupQuery)
                    );
                  })
                : duplicateAddressGroups;

              const hasAnyGearTool =
                visibleSections.length > 0 ||
                canUseInlineReplace ||
                canUseDuplicateGroups ||
                canUseGlobalDuplicates;

              const renderCloudWebBar = (defKey: string, title: string, webLinkUrl: string) => {
                const handleCopyLink = async () => {
                  const copied = await copyTextToClipboard(webLinkUrl);
                  if (copied) {
                    setCopiedWebLink(true);
                    showToast('تم نسخ رابط نسخة الويب');
                    window.setTimeout(() => setCopiedWebLink(false), 2000);
                  } else {
                    showToast('تعذر نسخ الرابط');
                  }
                };

                return (
                  <div
                    key={defKey}
                    className="w-full min-h-[48px] rounded-xl border border-[var(--app-primary-strong)]/40 theme-accent-soft flex items-center justify-between gap-2 px-1.5 py-1 shadow-2xs transition-colors hover:border-[var(--app-primary-strong)]"
                  >
                    <a
                      href={webLinkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={title}
                      className="min-h-[44px] flex-1 min-w-0 flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-right font-bold text-[var(--app-text)] hover:opacity-90 transition-opacity"
                    >
                      <Icon
                        name="external-link"
                        size={20}
                        className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0"
                      />
                      <span className="min-w-0 whitespace-normal sm:whitespace-nowrap">
                        {title}
                      </span>
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleCopyLink()}
                      title="نسخ الرابط"
                      data-tooltip="نسخ الرابط"
                      aria-label="نسخ الرابط"
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border theme-border theme-surface hover:opacity-90 shrink-0 transition-opacity"
                    >
                      {copiedWebLink ? (
                        <Icon name="check" size={20} className="h-4 w-4 text-[var(--app-primary-strong)]" />
                      ) : (
                        <Icon name="copy" size={20} className="h-4 w-4 text-[var(--app-primary-strong)]" />
                      )}
                    </button>
                  </div>
                );
              };

              return (
                <>
                  {showGearSearchBar && (
                    <div
                      data-modal-controls="true"
                      className="px-5 pt-3.5 pb-2.5 border-b theme-border shrink-0 space-y-2 overflow-y-auto overscroll-contain"
                    >
                      <div className="relative w-full min-w-0">
                        <Icon
                          name="search"
                          size={20}
                          className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 theme-muted-text"
                        />
                        <input
                          ref={searchInputRef}
                          type="text"
                          inputMode="search"
                          value={settingsSearchQuery}
                          onChange={(e) => setSettingsSearchQuery(e.target.value)}
                          placeholder={
                            showInlineReplace
                              ? 'ابحث أو اكتب النص المطلوب استبداله...'
                              : showDuplicateGroupsOnly
                              ? 'تصفية العناوين المكررة...'
                              : 'ابحث في الإعدادات...'
                          }
                          aria-label="ابحث في الإعدادات"
                          className="w-full min-w-0 min-h-[48px] rounded-xl border theme-border theme-elevated pr-10 pl-12 text-sm focus:border-[var(--app-primary-strong)] focus:outline-none transition-colors"
                        />
                        {settingsSearchQuery && (
                          <button
                            type="button"
                            onClick={() => {
                              setSettingsSearchQuery('');
                              searchInputRef.current?.focus();
                            }}
                            className="absolute left-1 top-1/2 -translate-y-1/2 inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl theme-muted-text hover:opacity-80"
                            aria-label="مسح البحث"
                            data-tooltip="مسح البحث"
                          >
                            <Icon name="x" size={20} className="h-4 w-4" />
                          </button>
                        )}
                      </div>

                      {showInlineReplace && canUseInlineReplace && (
                        <div className="border-t theme-border pt-2 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={inlineReplaceText}
                              onChange={(e) => setInlineReplaceText(e.target.value)}
                              placeholder="النص البديل..."
                              aria-label="النص البديل"
                              className="flex-1 min-w-[140px] min-h-[48px] rounded-xl border theme-border theme-elevated px-3 text-sm focus:border-[var(--app-primary-strong)] focus:outline-none"
                            />
                            <select
                              value={inlineFindScope}
                              onChange={(e) => setInlineFindScope(e.target.value)}
                              aria-label="نطاق الاستبدال"
                              className="min-h-[48px] rounded-xl border theme-border theme-surface px-3 text-xs font-medium focus:border-[var(--app-primary-strong)] focus:outline-none"
                            >
                              {inlineFieldScopeOptions.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={inlineReplaceBusy || inlineFindReplaceMatches.length === 0}
                              onClick={handleInlineReplaceOne}
                              className="min-h-[48px] rounded-xl border theme-border theme-elevated px-4 text-sm font-semibold hover:opacity-90 disabled:opacity-45 shrink-0"
                            >
                              استبدال
                            </button>
                            <button
                              type="button"
                              disabled={inlineReplaceBusy || inlineFindReplaceMatches.length === 0}
                              onClick={() => setShowReplaceAllConfirm(true)}
                              className="min-h-[48px] rounded-xl bg-[var(--app-primary-strong)] px-4 text-sm font-semibold text-[var(--app-on-accent)] hover:opacity-90 disabled:opacity-45 shrink-0"
                            >
                              استبدال الكل
                            </button>
                            {findReplaceUndoEntry && (
                              <button
                                type="button"
                                disabled={inlineReplaceBusy}
                                onClick={() => void handleInlineUndoReplace()}
                                className="min-h-[48px] inline-flex items-center gap-1.5 rounded-xl border theme-border theme-surface px-3 text-xs font-semibold hover:opacity-90 disabled:opacity-45 shrink-0"
                              >
                                <Icon name="rotate-ccw" size={20} className="h-4 w-4" />
                                <span className="truncate">تراجع</span>
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs theme-muted-text">
                            <span>
                              {!settingsSearchQuery.trim()
                                ? 'اكتب الكلمة أو الرقم في حقل البحث أعلاه لعرض المطابقات.'
                                : inlineFindReplaceMatches.length === 0
                                ? 'لا توجد مطابقات للاستبدال.'
                                : `تم العثور على ${inlineFindReplaceMatches.length} مطابقة في ${inlineAffectedContactsCount} جهة اتصال.`}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                openSearchInspectionHub('find_replace', 'settings.find_replace');
                              }}
                              className="text-xs font-semibold text-[var(--app-primary-strong)] hover:underline"
                            >
                              مراجعة يدوية مفصّلة
                            </button>
                          </div>

                          {showReplaceAllConfirm && inlineFindReplaceMatches.length > 0 && (
                            <div
                              role="alertdialog"
                              aria-label="تأكيد استبدال الكل"
                              className="rounded-xl border theme-border theme-accent-soft p-3 flex flex-wrap items-center justify-between gap-3"
                            >
                              <div className="text-sm font-semibold">
                                سيتم استبدال {inlineFindReplaceMatches.length} عنصر في{' '}
                                {inlineAffectedContactsCount} جهة اتصال. هل تريد المتابعة؟
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={inlineReplaceBusy}
                                  onClick={handleInlineReplaceAllConfirm}
                                  className="min-h-[48px] rounded-xl bg-[var(--app-primary-strong)] px-4 text-sm font-semibold text-[var(--app-on-accent)] hover:opacity-90 disabled:opacity-50"
                                >
                                  {inlineReplaceBusy ? 'جارٍ الاستبدال...' : 'تأكيد الاستبدال'}
                                </button>
                                <button
                                  type="button"
                                  disabled={inlineReplaceBusy}
                                  onClick={() => setShowReplaceAllConfirm(false)}
                                  className="min-h-[48px] rounded-xl border theme-border theme-surface px-4 text-sm font-semibold hover:opacity-90"
                                >
                                  إلغاء
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div ref={settingsScrollRef} className="flex-1 min-h-0 px-4 py-4 overflow-y-auto overscroll-contain space-y-4 text-sm">
                    {isAuthenticatedActive &&
                      account &&
                      !isSearching &&
                      !showDuplicateGroupsOnly &&
                      accountNotifications.length > 0 && (
                        <section
                          aria-label="إشعاراتك"
                          className="rounded-xl border theme-border theme-surface p-3.5 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <Icon
                                name="bell"
                                size={18}
                                className="text-[var(--app-accent)] shrink-0"
                              />
                              <span className="text-xs font-bold truncate">إشعاراتك</span>
                              {unreadPersonalNotificationsCount > 0 && (
                                <span className="rounded-full bg-[#009B72] px-2 py-0.5 text-[10px] font-bold text-white tabular-nums shrink-0">
                                  {unreadPersonalNotificationsCount} غير مقروء
                                </span>
                              )}
                            </div>
                            {unreadPersonalNotificationsCount > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  void markAllNotificationsRead(
                                    account,
                                    accountNotifications.filter((n) => !n.read).map((n) => n.id)
                                  ).catch(() => {})
                                }
                                className="text-[11px] font-semibold text-[var(--app-primary-strong)] hover:underline shrink-0"
                              >
                                تعليم الكل كمقروء
                              </button>
                            )}
                          </div>
                          <div className="space-y-1.5 max-h-56 overflow-y-auto overscroll-contain">
                            {accountNotifications.map((n) => {
                              const typeLabel =
                                n.requestType === 'create'
                                  ? 'إضافة'
                                  : n.requestType === 'delete'
                                  ? 'حذف'
                                  : 'تعديل';
                              const isApproved = n.decision === 'approved';
                              return (
                                <div
                                  key={n.id}
                                  className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                                    n.read
                                      ? 'theme-border theme-elevated opacity-75'
                                      : isApproved
                                      ? 'border-emerald-300 bg-emerald-50/70 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-100'
                                      : 'border-red-300 bg-red-50/70 text-red-950 dark:border-red-800 dark:bg-red-950/30 dark:text-red-100'
                                  }`}
                                >
                                  <div className="min-w-0 flex-1 space-y-0.5 leading-relaxed">
                                    <div className="font-bold">
                                      {isApproved
                                        ? `تم اعتماد طلب ${typeLabel}: ${n.targetName}`
                                        : `تم رفض طلب ${typeLabel}: ${n.targetName}`}
                                    </div>
                                    <div className="opacity-85">
                                      المراجع: {n.reviewedByName}
                                      {n.reviewNote ? ` · ملاحظة: ${n.reviewNote}` : ''}
                                    </div>
                                  </div>
                                  {n.read ? (
                                    <span className="text-[10px] font-semibold theme-muted-text shrink-0 pt-0.5">
                                      مقروء
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void markNotificationRead(account, n.id).catch(() => {})
                                      }
                                      className="rounded-lg border theme-border bg-white/80 dark:bg-slate-900/60 px-2 py-1 text-[10px] font-bold hover:opacity-90 shrink-0"
                                    >
                                      تعليم كمقروء
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      )}
                    {showDuplicateGroupsOnly && canUseDuplicateGroups ? (
                      filteredDuplicateGroups.length === 0 ? (
                        <div className="py-10 text-center space-y-3">
                          <Icon name="sparkles" className="mx-auto h-6 w-6 text-[var(--app-primary-strong)]" />
                          <p className="text-sm font-semibold theme-muted-text">
                            لا توجد تكرارات داخل البطاقات حالياً.
                          </p>
                          <button
                            type="button"
                            onClick={() => setShowDuplicateGroupsOnly(false)}
                            className="min-h-[48px] inline-flex items-center justify-center rounded-xl border theme-border theme-elevated px-5 text-sm font-semibold hover:opacity-90"
                          >
                            العودة إلى الإعدادات
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-xs font-bold theme-muted-text">
                              التكرارات داخل نفس البطاقة ({duplicateContactsBadgeCount})
                            </div>
                            <button
                              type="button"
                              onClick={() => setShowDuplicateGroupsOnly(false)}
                              className="min-h-[48px] inline-flex items-center gap-1.5 rounded-xl border theme-border theme-elevated px-3 text-xs font-semibold hover:opacity-90"
                            >
                              <Icon name="x" size={20} className="h-4 w-4" />
                              <span>إغلاق العرض</span>
                            </button>
                          </div>

                          {filteredDuplicateGroups.map((group) => (
                            <section
                              key={group.key}
                              className="rounded-xl border theme-border theme-surface overflow-hidden"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b theme-border theme-elevated px-4 py-3">
                                <div className="flex items-center gap-2 min-w-0">
                                  <Icon name="sparkles" size={20} className="h-4 w-4 shrink-0 text-[var(--app-primary-strong)]" />
                                  <span className="text-sm font-bold truncate">{group.label}</span>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  {group.isInternal && isOnline && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        openSearchInspectionHub(
                                          'duplicate_addresses',
                                          'settings.duplicate_addresses'
                                        );
                                      }}
                                      className="min-h-[48px] rounded-xl border theme-border theme-surface px-3 text-xs font-semibold text-[var(--app-primary-strong)] hover:opacity-90"
                                    >
                                      مراجعة وتنظيف
                                    </button>
                                  )}
                                  <span className="inline-flex items-center rounded-full theme-accent-soft px-3 py-1 text-xs font-bold tabular-nums">
                                    {group.isInternal
                                      ? `العدد: ${group.contacts.length}`
                                      : `مكرر ${group.contacts.length} مرات`}
                                  </span>
                                </div>
                              </div>
                              <div className="divide-y divide-[var(--app-border)]/30">
                                {group.contacts.map((contact) => (
                                  <button
                                    key={`${group.key}-${contact.id}`}
                                    type="button"
                                    onClick={() => {
                                      closeSettingsCompletely();
                                      setMenuContact(contact);
                                    }}
                                    className="w-full min-h-[48px] px-4 py-2.5 text-right hover:opacity-90 flex items-center justify-between gap-3"
                                  >
                                    <div className="min-w-0">
                                      <div className="font-semibold truncate">{contact.name}</div>
                                      <div className="text-xs theme-muted-text truncate">
                                        {formatAddressFieldsForDisplay(
                                          extractContactAddressFields(contact)
                                        ) || 'بدون عنوان'}
                                      </div>
                                    </div>
                                    {contact.phones?.[0] && (
                                      <span
                                        dir="ltr"
                                        className="text-xs theme-muted-text font-mono-tabular shrink-0"
                                      >
                                        {contact.phones[0]}
                                      </span>
                                    )}
                                  </button>
                                ))}
                              </div>
                            </section>
                          ))}
                        </div>
                      )
                    ) : isSearching ? (
                      matchedSettings.length === 0 ? (
                        <div className="py-10 text-center space-y-3">
                          <p className="text-sm font-semibold theme-muted-text">
                            لا توجد إعدادات مطابقة
                          </p>
                          <button
                            type="button"
                            onClick={() => setSettingsSearchQuery('')}
                            className="min-h-[48px] inline-flex items-center gap-1.5 rounded-xl border theme-border theme-elevated px-4 text-xs font-semibold hover:opacity-90"
                          >
                            <Icon name="x" size={20} className="h-4 w-4" />
                            <span>مسح البحث</span>
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {matchedSettings.map((def) => {
                            const meta = metaMap[def.key]!;
                            const itemClass =
                              'settings-option w-full min-h-[48px] rounded-xl border theme-border theme-surface px-4 py-3 text-right hover:opacity-90 flex items-center justify-between gap-3';
                            const itemInner = (
                              <>
                                <span className="flex items-center gap-3 min-w-0">
                                  {meta.icon}
                                  <span className="min-w-0">
                                    <span className="block font-semibold whitespace-normal">{def.title}</span>
                                    <span className="block text-xs theme-muted-text whitespace-normal">
                                      {def.description}
                                    </span>
                                  </span>
                                </span>
                                <span className="text-[11px] theme-muted-text whitespace-nowrap shrink-0">
                                  {PERMISSION_SECTION_TITLES[def.section]}
                                </span>
                              </>
                            );

                            if (meta.href) {
                              return renderCloudWebBar(def.key, def.title, meta.href);
                            }

                            return (
                              <button
                                key={def.key}
                                type="button"
                                data-active-setting={activeGearSettingKey === def.key ? 'true' : undefined}
                                onClick={meta.onSelect}
                                className={itemClass}
                              >
                                {itemInner}
                              </button>
                            );
                          })}
                        </div>
                      )
                    ) : !hasAnyGearTool ? (
                      <div className="py-12 text-center">
                        <p className="text-sm font-semibold theme-muted-text">
                          لا توجد إعدادات متاحة لك
                        </p>
                      </div>
                    ) : (
                      visibleSections.map((section, idx) => (
                        <div
                          key={section.id}
                          className={`space-y-2 ${idx > 0 ? 'pt-3 border-t theme-border' : ''}`}
                        >
                          <div className="text-xs font-bold theme-muted-text px-1">
                            {section.title}
                          </div>
                          <div className="grid grid-cols-1 gap-2">
                            {section.items.map((def) => {
                              const meta = metaMap[def.key]!;
                              const hasSubmenu =
                                def.key === 'settings.export' ||
                                def.key === 'settings.check_updates' ||
                                def.key === 'settings.trash' ||
                                def.key === 'settings.backups';
                              const isItemOpen = hasSubmenu && Boolean(expandedSettingsItems[def.key]);

                              if (meta.href) {
                                return renderCloudWebBar(def.key, def.title, meta.href);
                              }

                              if (!hasSubmenu) {
                                return (
                                  <button
                                    key={def.key}
                                    type="button"
                                    data-active-setting={
                                      activeGearSettingKey === def.key ? 'true' : undefined
                                    }
                                    disabled={def.key === 'settings.manual_sync' && syncingNow}
                                    onClick={meta.onSelect}
                                    className="settings-option w-full min-h-[48px] rounded-xl border theme-border theme-surface px-3.5 py-2.5 text-right font-medium hover:opacity-90 flex items-center justify-between gap-2.5 disabled:opacity-60"
                                  >
                                    <span className="flex items-center gap-2.5 min-w-0">
                                      {meta.icon}
                                      <span className="min-w-0 whitespace-normal sm:whitespace-nowrap">
                                        {def.title}
                                      </span>
                                    </span>
                                    <span className="flex items-center gap-2 shrink-0">
                                      {meta.badge !== undefined && (
                                        <span className="rounded-full theme-accent-soft px-2 py-0.5 text-[11px] font-bold tabular-nums shrink-0">
                                          {meta.badge}
                                        </span>
                                      )}
                                      {meta.trailingText && (
                                        <span className="text-xs theme-muted-text font-mono shrink-0">
                                          {meta.trailingText}
                                        </span>
                                      )}
                                    </span>
                                  </button>
                                );
                              }

                              return (
                                <div
                                  key={def.key}
                                  className="rounded-xl border theme-border theme-surface overflow-hidden"
                                >
                                  <button
                                    type="button"
                                    onClick={() => toggleSettingsItem(def.key)}
                                    aria-expanded={isItemOpen}
                                    aria-controls={`settings-item-${def.key}`}
                                    data-active-setting={
                                      activeGearSettingKey === def.key ? 'true' : undefined
                                    }
                                    className="settings-option w-full min-h-[48px] px-3.5 py-2.5 text-right font-medium hover:opacity-90 flex items-center justify-between gap-2.5"
                                  >
                                    <span className="flex items-center gap-2.5 min-w-0">
                                      {meta.icon}
                                      <span className="min-w-0 whitespace-normal sm:whitespace-nowrap">
                                        {def.title}
                                      </span>
                                    </span>
                                    <span className="flex items-center gap-2 shrink-0">
                                      {meta.badge !== undefined && (
                                        <span className="rounded-full theme-accent-soft px-2 py-0.5 text-[11px] font-bold tabular-nums shrink-0">
                                          {meta.badge}
                                        </span>
                                      )}
                                      {meta.trailingText && (
                                        <span className="text-xs theme-muted-text font-mono shrink-0">
                                          {meta.trailingText}
                                        </span>
                                      )}
                                      <Icon
                                        name="chevron-down"
                                        size={20}
                                        className={`h-5 w-5 text-[var(--app-primary-strong)] transition-transform duration-200 ease-out shrink-0 ${
                                          isItemOpen ? 'rotate-0' : 'rotate-90'
                                        }`}
                                      />
                                    </span>
                                  </button>

                                  <div
                                    id={`settings-item-${def.key}`}
                                    className="settings-section-collapse"
                                    data-open={isItemOpen ? 'true' : 'false'}
                                  >
                                    <div className="border-t theme-border/60 px-3.5 py-2.5 space-y-1.5">
                                      {def.key === 'settings.export' && (
                                        <div className="space-y-2.5">
                                          <div className="grid grid-cols-2 gap-1.5">
                                            {(
                                              [
                                                { id: 'xlsx', label: 'إكسل (XLSX)', icon: 'file-spreadsheet' },
                                                { id: 'csv', label: 'جدول نصي (CSV)', icon: 'file-text' },
                                                { id: 'vcf', label: 'جهات اتصال (VCF)', icon: 'contact' },
                                                { id: 'html', label: 'صفحة ويب (HTML)', icon: 'globe' },
                                              ] as const
                                            ).map((opt) => {
                                              const isSelected = gearExportFormat === opt.id;
                                              return (
                                                <button
                                                  key={opt.id}
                                                  type="button"
                                                  aria-pressed={isSelected}
                                                  onClick={() => setGearExportFormat(opt.id)}
                                                  className={`min-h-[44px] flex items-center gap-2 rounded-xl border px-2.5 py-2 text-xs text-right transition-colors ${
                                                    isSelected
                                                      ? 'border-[var(--app-primary-strong)] theme-accent-soft font-bold text-[var(--app-text)]'
                                                      : 'theme-border theme-elevated font-semibold text-[var(--app-text)] hover:opacity-90'
                                                  }`}
                                                >
                                                  <Icon
                                                    name={opt.icon}
                                                    size={18}
                                                    className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0"
                                                  />
                                                  <span className="min-w-0 truncate">{opt.label}</span>
                                                </button>
                                              );
                                            })}
                                          </div>

                                          <div className="border-t theme-border/60 pt-2.5 space-y-2">
                                            <div>
                                              <label
                                                htmlFor="gear-export-scope"
                                                className="block text-xs font-bold theme-muted-text mb-1"
                                              >
                                                نطاق التصدير
                                              </label>
                                              <select
                                                id="gear-export-scope"
                                                value={effectiveGearExportScope}
                                                onChange={(e) =>
                                                  setGearExportScope(
                                                    e.target.value as
                                                      | 'all'
                                                      | 'selected'
                                                      | 'batch'
                                                      | 'governorate'
                                                  )
                                                }
                                                className="w-full min-h-[44px] rounded-xl border theme-border theme-elevated px-3 text-xs font-semibold text-[var(--app-text)] focus:border-[var(--app-primary-strong)] focus:outline-none"
                                              >
                                                {selectedContacts.length > 0 && (
                                                  <option value="selected">
                                                    الجهات المحددة ({selectedContacts.length})
                                                  </option>
                                                )}
                                                <option value="all">
                                                  تحديد الكل ({contacts.length})
                                                </option>
                                                <option value="batch">حسب الدفعة</option>
                                                <option value="governorate">حسب المحافظة</option>
                                              </select>
                                            </div>

                                            {effectiveGearExportScope === 'batch' && (
                                              <div>
                                                <label
                                                  htmlFor="gear-export-batch"
                                                  className="block text-[11px] font-semibold theme-muted-text mb-1"
                                                >
                                                  رقم الدفعة
                                                </label>
                                                <select
                                                  id="gear-export-batch"
                                                  value={effectiveGearExportBatch}
                                                  onChange={(e) => setGearExportBatch(e.target.value)}
                                                  className="w-full min-h-[44px] rounded-xl border theme-border theme-elevated px-3 text-xs font-semibold text-[var(--app-text)] focus:border-[var(--app-primary-strong)] focus:outline-none"
                                                >
                                                  {gearExportBatches.length === 0 ? (
                                                    <option value="">لا توجد دفعات</option>
                                                  ) : (
                                                    gearExportBatches.map((b) => (
                                                      <option key={b} value={b}>
                                                        الدفعة {b}
                                                      </option>
                                                    ))
                                                  )}
                                                </select>
                                              </div>
                                            )}

                                            {effectiveGearExportScope === 'governorate' && (
                                              <div>
                                                <label
                                                  htmlFor="gear-export-gov"
                                                  className="block text-[11px] font-semibold theme-muted-text mb-1"
                                                >
                                                  المحافظة
                                                </label>
                                                <select
                                                  id="gear-export-gov"
                                                  value={effectiveGearExportGov}
                                                  onChange={(e) => setGearExportGov(e.target.value)}
                                                  className="w-full min-h-[44px] rounded-xl border theme-border theme-elevated px-3 text-xs font-semibold text-[var(--app-text)] focus:border-[var(--app-primary-strong)] focus:outline-none"
                                                >
                                                  {gearExportGovernorates.map((g) => (
                                                    <option key={g} value={g}>
                                                      {g}
                                                    </option>
                                                  ))}
                                                </select>
                                              </div>
                                            )}

                                            <div className="flex items-center justify-between gap-2 rounded-xl border theme-border theme-elevated px-3 py-2 text-xs">
                                              <span className="theme-muted-text">
                                                عدد الجهات الجاهزة للتصدير
                                              </span>
                                              <strong className="tabular-nums font-bold">
                                                {gearExportTargets.length}
                                              </strong>
                                            </div>

                                            <button
                                              type="button"
                                              disabled={gearExportTargets.length === 0 || gearExporting}
                                              onClick={handleGearDirectExport}
                                              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--app-primary-strong)] px-4 text-xs font-bold text-[var(--app-on-accent)] hover:opacity-90 disabled:opacity-50 transition-opacity"
                                            >
                                              <Icon name="download" size={18} className="h-4 w-4 shrink-0" />
                                              <span>
                                                {gearExporting
                                                  ? 'جارٍ التجهيز...'
                                                  : `تنزيل الملف (${gearExportFormat.toUpperCase()})`}
                                              </span>
                                            </button>
                                          </div>
                                        </div>
                                      )}

                                      {def.key === 'settings.check_updates' && (
                                        <>
                                          {isItemOpen && (
                                            <div className="flex items-center justify-between gap-2 rounded-lg border theme-border theme-elevated px-3 py-1.5 text-xs">
                                              <span className="theme-muted-text">رقم الإصدار</span>
                                              <span dir="ltr" className="font-mono font-semibold tabular-nums">
                                                v{APP_VERSION}
                                              </span>
                                            </div>
                                          )}
                                          <button
                                            type="button"
                                            onClick={meta.onSelect}
                                            className="w-full min-h-[44px] flex items-center gap-2.5 rounded-xl border theme-border theme-elevated px-3 text-xs font-semibold text-right hover:opacity-90"
                                          >
                                            {meta.icon}
                                            <span>فحص التحديثات الآن</span>
                                          </button>
                                          {appUpdateEval.hasUpdate && appUpdateConfig && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setShowAppUpdateNoticeModal(true);
                                              }}
                                              className="w-full min-h-[44px] flex items-center justify-between gap-2 rounded-xl border theme-border theme-accent-soft px-3 text-xs font-semibold text-right hover:opacity-90"
                                            >
                                              <span>عرض تفاصيل التحديث</span>
                                              <span dir="ltr" className="font-mono text-[11px]">
                                                v{appUpdateConfig.versionName}
                                              </span>
                                            </button>
                                          )}
                                        </>
                                      )}

                                      {def.key === 'settings.trash' && (
                                        <>
                                          <button
                                            type="button"
                                            data-active-setting={
                                              activeGearSettingKey === 'settings.trash' &&
                                              !trashInitialEmptyConfirm
                                                ? 'true'
                                                : undefined
                                            }
                                            onClick={() =>
                                              openAuthorizedSettingsSubPage(
                                                'settings.trash',
                                                { kind: 'trash', trashEmptyConfirm: false },
                                                () => {
                                                  setTrashInitialEmptyConfirm(false);
                                                  setShowTrashModal(true);
                                                }
                                              )
                                            }
                                            className="settings-option w-full min-h-[44px] flex items-center justify-between gap-2 rounded-xl border theme-border theme-elevated px-3 text-xs font-semibold text-right hover:opacity-90"
                                          >
                                            <span className="flex items-center gap-2.5 min-w-0">
                                              <Icon
                                                name="rotate-ccw"
                                                size={18}
                                                className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0"
                                              />
                                              <span>عرض واستعادة السجلات</span>
                                            </span>
                                            <span className="rounded-full theme-accent-soft px-2 py-0.5 text-[11px] font-bold tabular-nums shrink-0">
                                              {trashCount}
                                            </span>
                                          </button>
                                          {canUseSuperAdminFeatures && (
                                            <button
                                              type="button"
                                              disabled={gearEmptyingTrash || !isOnline}
                                              onClick={handleGearDirectEmptyTrash}
                                              className="w-full min-h-[44px] flex items-center gap-2.5 rounded-xl border theme-border theme-elevated px-3 text-xs font-semibold text-red-600 dark:text-red-300 text-right hover:opacity-90 disabled:opacity-50"
                                            >
                                              <Icon name="trash" size={18} className="h-4 w-4 shrink-0" />
                                              <span>
                                                {gearEmptyingTrash
                                                  ? 'جارٍ الإفراغ...'
                                                  : 'إفراغ سلة المحذوفات'}
                                              </span>
                                            </button>
                                          )}
                                        </>
                                      )}

                                      {def.key === 'settings.backups' && (
                                        <>
                                          <button
                                            type="button"
                                            disabled={gearCreatingBackup || !isOnline}
                                            onClick={handleGearDirectCreateBackup}
                                            className="w-full min-h-[44px] flex items-center gap-2.5 rounded-xl border theme-border theme-elevated px-3 text-xs font-semibold text-right hover:opacity-90 disabled:opacity-50"
                                          >
                                            <Icon
                                              name="hard-drive"
                                              size={18}
                                              className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0"
                                            />
                                            <span>
                                              {gearCreatingBackup
                                                ? 'جارٍ إنشاء النسخة...'
                                                : 'إنشاء نسخة احتياطية'}
                                            </span>
                                          </button>
                                          <button
                                            type="button"
                                            data-active-setting={
                                              activeGearSettingKey === 'settings.backups' &&
                                              backupsInitialFocus === 'restore_latest'
                                                ? 'true'
                                                : undefined
                                            }
                                            onClick={() =>
                                              openAuthorizedSettingsSubPage(
                                                'settings.backups',
                                                { kind: 'backups', backupsFocusSection: 'restore_latest' },
                                                () => {
                                                  setBackupsInitialFocus('restore_latest');
                                                  setShowBackupsModal(true);
                                                }
                                              )
                                            }
                                            className="settings-option w-full min-h-[44px] flex items-center gap-2.5 rounded-xl border theme-border theme-elevated px-3 text-xs font-semibold text-right hover:opacity-90"
                                          >
                                            <Icon
                                              name="rotate-ccw"
                                              size={18}
                                              className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0"
                                            />
                                            <span>استعادة من آخر نسخة احتياطية</span>
                                          </button>
                                          <button
                                            type="button"
                                            data-active-setting={
                                              activeGearSettingKey === 'settings.backups' &&
                                              backupsInitialFocus === 'restore'
                                                ? 'true'
                                                : undefined
                                            }
                                            onClick={() =>
                                              openAuthorizedSettingsSubPage(
                                                'settings.backups',
                                                { kind: 'backups', backupsFocusSection: 'restore' },
                                                () => {
                                                  setBackupsInitialFocus('restore');
                                                  setShowBackupsModal(true);
                                                }
                                              )
                                            }
                                            className="settings-option w-full min-h-[44px] flex items-center gap-2.5 rounded-xl border theme-border theme-elevated px-3 text-xs font-semibold text-right hover:opacity-90"
                                          >
                                            <Icon
                                              name="database"
                                              size={18}
                                              className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0"
                                            />
                                            <span>عرض النسخ الاحتياطية</span>
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                            {section.id === 'super_admin' && showGearToolsBar && (() => {
                              const hubKey = 'unified.search_inspection_hub';
                              const isHubOpen = Boolean(expandedSettingsItems[hubKey]);
                              return (
                                <div
                                  key={hubKey}
                                  className="rounded-xl border theme-border theme-surface overflow-hidden"
                                >
                                  <button
                                    type="button"
                                    onClick={() => toggleSettingsItem(hubKey)}
                                    aria-expanded={isHubOpen}
                                    aria-controls={`settings-item-${hubKey}`}
                                    data-active-setting={canRenderHubSubModal ? 'true' : undefined}
                                    className="settings-option w-full min-h-[48px] px-3.5 py-2.5 text-right font-medium hover:opacity-90 flex items-center justify-between gap-2.5"
                                  >
                                    <span className="flex items-center gap-2.5 min-w-0">
                                      <Icon
                                        name="layers"
                                        size={20}
                                        className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0"
                                      />
                                      <span className="min-w-0 whitespace-normal sm:whitespace-nowrap">
                                        مركز البحث والفحص
                                      </span>
                                    </span>
                                    <span className="flex items-center gap-2 shrink-0">
                                      {duplicateContactsBadgeCount > 0 && canOpenDuplicateAddresses && (
                                        <span className="rounded-full theme-accent-soft px-2 py-0.5 text-[11px] font-bold tabular-nums shrink-0">
                                          {duplicateContactsBadgeCount}
                                        </span>
                                      )}
                                      <Icon
                                        name="chevron-down"
                                        size={20}
                                        className={`h-5 w-5 text-[var(--app-primary-strong)] transition-transform duration-200 ease-out shrink-0 ${
                                          isHubOpen ? 'rotate-0' : 'rotate-90'
                                        }`}
                                      />
                                    </span>
                                  </button>
                                  <div
                                    id={`settings-item-${hubKey}`}
                                    className="settings-section-collapse"
                                    data-open={isHubOpen ? 'true' : 'false'}
                                  >
                                    <div className="border-t theme-border/60 px-3.5 py-2.5 space-y-1.5">
                                      {canOpenFindReplace && (
                                        <button
                                          type="button"
                                          data-active-setting={
                                            activeGearSettingKey === 'settings.find_replace'
                                              ? 'true'
                                              : undefined
                                          }
                                          onClick={() =>
                                            openSearchInspectionHub(
                                              'find_replace',
                                              'settings.find_replace'
                                            )
                                          }
                                          className="settings-option w-full min-h-[44px] flex items-center gap-2.5 rounded-xl border theme-border theme-elevated px-3 text-xs font-semibold text-right hover:opacity-90"
                                        >
                                          <Icon
                                            name="replace"
                                            size={18}
                                            className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0"
                                          />
                                          <span>البحث والاستبدال</span>
                                        </button>
                                      )}
                                      {canOpenDuplicateAddresses && (
                                        <button
                                          type="button"
                                          data-active-setting={
                                            activeGearSettingKey === 'settings.duplicate_addresses'
                                              ? 'true'
                                              : undefined
                                          }
                                          onClick={() =>
                                            openSearchInspectionHub(
                                              'duplicate_addresses',
                                              'settings.duplicate_addresses'
                                            )
                                          }
                                          className="settings-option w-full min-h-[44px] flex items-center justify-between gap-2 rounded-xl border theme-border theme-elevated px-3 text-xs font-semibold text-right hover:opacity-90"
                                        >
                                          <span className="flex items-center gap-2.5 min-w-0">
                                            <Icon
                                              name="sparkles"
                                              size={18}
                                              className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0"
                                            />
                                            <span>العناوين المتكررة</span>
                                          </span>
                                          {duplicateContactsBadgeCount > 0 && (
                                            <span className="rounded-full theme-accent-soft px-2 py-0.5 text-[11px] font-bold tabular-nums shrink-0">
                                              {duplicateContactsBadgeCount}
                                            </span>
                                          )}
                                        </button>
                                      )}
                                      {canUseGlobalDuplicates && (
                                        <button
                                          type="button"
                                          data-active-setting={
                                            activeGearSettingKey === 'settings.global_duplicates'
                                              ? 'true'
                                              : undefined
                                          }
                                          onClick={() =>
                                            openSearchInspectionHub(
                                              'global_duplicates',
                                              'settings.global_duplicates'
                                            )
                                          }
                                          className="settings-option w-full min-h-[44px] flex items-center gap-2.5 rounded-xl border theme-border theme-elevated px-3 text-xs font-semibold text-right hover:opacity-90"
                                        >
                                          <Icon
                                            name="layers"
                                            size={18}
                                            className="h-4 w-4 text-[var(--app-primary-strong)] shrink-0"
                                          />
                                          <span>البحث الشامل</span>
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              );
            })()}

            <div className="border-t theme-border px-3.5 py-3 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
              {account ? (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="min-h-[48px] rounded-xl border theme-border theme-elevated px-3 text-xs font-semibold text-red-600 dark:text-red-300 hover:opacity-90 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Icon name="log-out" size={20} className="h-4 w-4 shrink-0" />
                    <span>تسجيل الخروج</span>
                  </button>
                  <button
                    type="button"
                    data-active-setting={dockAuthModalInGear ? 'true' : undefined}
                    onClick={handleOpenSwitchAccount}
                    className="settings-option min-h-[48px] rounded-xl border theme-border theme-elevated px-3 text-xs font-semibold text-[var(--app-primary-strong)] hover:opacity-90 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Icon name="users" size={20} className="h-4 w-4 shrink-0" />
                    <span>تبديل الحساب</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  data-active-setting={dockAuthModalInGear ? 'true' : undefined}
                  onClick={() => {
                    openSettingsSubPage(
                      { kind: 'switch_account', authViewMode: 'auto', passwordPromptAccount: null },
                      () => {
                        setAuthModalReason('');
                        setShowAuthModal(true);
                      }
                    );
                  }}
                  className="settings-option min-h-[48px] rounded-xl border border-[var(--app-primary-strong)] theme-accent-soft px-3.5 text-xs font-semibold text-[var(--app-primary-strong)] hover:opacity-90 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Icon name="log-in" size={20} className="h-4 w-4 shrink-0" />
                  <span>تسجيل الدخول</span>
                </button>
              )}
              <button
                type="button"
                onClick={requestCloseSettingsDrawer}
                className="settings-close-btn min-h-[48px] rounded-xl bg-[var(--app-primary-strong)] px-4 text-sm font-semibold text-[var(--app-on-accent)] hover:opacity-90 whitespace-nowrap shrink-0"
              >
                إغلاق
              </button>
            </div>
            </div>

            {hasConnectedGearSubPane && (
              <div
                className="settings-connected-subpane"
                dir="rtl"
                data-pane-size={connectedSubPaneSize}
                role="region"
                aria-label="تفاصيل القسم المحدد"
              >
                <div key={connectedSubPaneKey} className="settings-connected-subpane-body">
                  <React.Suspense
                    fallback={
                      <div className="p-6 text-center text-xs theme-muted-text">
                        جارٍ التحميل...
                      </div>
                    }
                  >
                    {renderSettingsSubModals(true)}
                    {dockAuthModalInGear && renderAuthGateModal(true)}
                  </React.Suspense>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Auth Gate Modal (Triggered on Protected Actions or Explicit Standalone Login) */}
      {showAuthModal && !dockAuthModalInGear && renderAuthGateModal(false)}

      {showForgotPasswordModal && (
        <React.Suspense fallback={null}>
          <ForgotPasswordModal
            initialEmail={forgotEmailPrefill}
            cooldown={resetCooldown}
            sending={sendingReset}
            error={forgotError}
            success={forgotSuccess}
            onSubmit={handlePasswordResetSubmit}
            onClose={() => setShowForgotPasswordModal(false)}
          />
        </React.Suspense>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ContactsDirectoryApp />
    </ErrorBoundary>
  );
}
