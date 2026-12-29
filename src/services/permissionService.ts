import type { UserAccount, UserRole } from '../types/contact';

export type PermissionSectionId = 'navigation' | 'admin' | 'super_admin';

export type PermissionKey =
  | 'settings.change_requests'
  | 'settings.export'
  | 'settings.trash'
  | 'settings.audit_logs'
  | 'settings.import'
  | 'settings.duplicate_addresses'
  | 'settings.global_duplicates'
  | 'settings.find_replace'
  | 'settings.cloud_web'
  | 'settings.check_updates'
  | 'settings.accounts'
  | 'settings.backups'
  | 'settings.app_updates'
  | 'settings.manual_sync'
  | 'settings.search';

interface SettingPermissionDefinition {
  key: PermissionKey;
  title: string;
  description: string;
  section: PermissionSectionId;
  keywords: string;
  superAdminOnly?: boolean;
  adminOnly?: boolean;
  hiddenFromMenuList?: boolean;
}

export interface PermissionPolicyDoc {
  id: string;
  targetType: 'role' | 'user';
  targetId: string;
  allowedKeys: PermissionKey[];
  updatedBy: string;
  updatedAt: number;
}

interface PermissionPoliciesState {
  rolePolicies: Partial<Record<'user' | 'admin', PermissionKey[]>>;
  userPolicies: Record<string, PermissionKey[]>;
}

export const PERMISSION_SECTION_TITLES: Record<PermissionSectionId, string> = {
  navigation: 'التنقل',
  admin: 'أدوات المشرفين',
  super_admin: 'صلاحيات المدير الرئيسي',
};

const SETTING_PERMISSION_DEFINITIONS: SettingPermissionDefinition[] = [
  {
    key: 'settings.change_requests',
    title: 'طلبات التعديل',
    description: 'مراجعة ومتابعة طلبات الإضافة والتعديل والحذف',
    section: 'navigation',
    keywords: 'طلبات التعديل الحذف الإضافة مراجعة اعتماد قبول رفض معلقة',
    adminOnly: true,
  },
  {
    key: 'settings.export',
    title: 'تصدير جهات الاتصال',
    description: 'تصدير بيانات الدليل بصيغ Excel أو CSV أو VCF أو JSON',
    section: 'navigation',
    keywords: 'تصدير تنزيل ملف vcf vcard excel xlsx csv json نسخة',
  },
  {
    key: 'settings.trash',
    title: 'سلة المحذوفات',
    description: 'عرض واستعادة العناصر المحذوفة مؤقتاً',
    section: 'admin',
    keywords: 'سلة المحذوفات حذف نهائي استعادة إفراغ مهملات',
  },
  {
    key: 'settings.audit_logs',
    title: 'سجل النشاط',
    description: 'استعراض العمليات والتعديلات والتراجع عنها',
    section: 'super_admin',
    keywords: 'سجل النشاط العمليات التراجع إفراغ التاريخ بحث فلترة',
    superAdminOnly: true,
  },
  {
    key: 'settings.import',
    title: 'استيراد جهات الاتصال',
    description: 'استيراد ملفات جهات الاتصال ودمج السجلات الجديدة',
    section: 'super_admin',
    keywords: 'استيراد رفع ملف excel xlsx csv vcf دمج دفعة',
    superAdminOnly: true,
  },
  {
    key: 'settings.duplicate_addresses',
    title: 'فرز العناوين المكررة',
    description: 'فحص ومراجعة تكرار أجزاء العنوان داخل كل بطاقة',
    section: 'super_admin',
    keywords: 'فرز العناوين المكررة تكرار عنوان بطاقة عزلة قرية مراجعة تنظيف',
    superAdminOnly: true,
  },
  {
    key: 'settings.global_duplicates',
    title: 'بحث التكرار الشامل',
    description: 'فحص تكرار الأسماء والأرقام والبطاقة كاملة مع الحذف الفردي المؤكد',
    section: 'super_admin',
    keywords: 'تكرار شامل اسماء ارقام بطاقة كاملة حذف مكرر',
    superAdminOnly: true,
    hiddenFromMenuList: true,
  },
  {
    key: 'settings.find_replace',
    title: 'بحث واستبدال',
    description: 'البحث عن نص أو رقم واستبداله مع المراجعة اليدوية',
    section: 'super_admin',
    keywords: 'بحث واستبدال استبدال تعديل جماعي تغيير قيمة حقل مراجعة',
    superAdminOnly: true,
  },
  {
    key: 'settings.cloud_web',
    title: 'فتح الموقع السحابي',
    description: 'الانتقال إلى النسخة السحابية للتطبيق في المتصفح',
    section: 'super_admin',
    keywords: 'الموقع السحابي رابط الويب النسخة السحابية فتح',
    superAdminOnly: true,
  },
  {
    key: 'settings.check_updates',
    title: 'التحقق من التحديثات',
    description: 'فحص توفر إصدار جديد أو تحديث إلزامي للتطبيق',
    section: 'navigation',
    keywords: 'تحديث تحديثات اصدار جديد تحميل تطبيق apk',
  },
  {
    key: 'settings.accounts',
    title: 'إدارة الحسابات والصلاحيات',
    description: 'إدارة الحسابات والأدوار ومربعات صلاحيات الإعدادات',
    section: 'super_admin',
    keywords: 'الحسابات الصلاحيات المستخدمين المشرفين تفعيل دعوة ترقية أدوار',
    superAdminOnly: true,
  },
  {
    key: 'settings.backups',
    title: 'النسخ الاحتياطي والاستعادة',
    description: 'إنشاء وجدولة وفحص واستعادة النسخ الاحتياطية',
    section: 'super_admin',
    keywords: 'نسخ احتياطي استعادة جدولة تلقائي تنزيل فحص سحابي محلي backup',
    superAdminOnly: true,
  },
  {
    key: 'settings.app_updates',
    title: 'إدارة تحديثات التطبيق',
    description: 'نشر أو إيقاف التحديثات المركزية للتطبيق للمستخدمين',
    section: 'super_admin',
    keywords: 'تحديثات التطبيق نشر اصدار apk sha256 الزامي اختياري',
    superAdminOnly: true,
  },
  {
    key: 'settings.manual_sync',
    title: 'مزامنة الدليل الآن',
    description: 'تشغيل مزامنة يدوية مع قاعدة البيانات السحابية',
    section: 'admin',
    keywords: 'مزامنة الدليل الآن مزامنة الآن سحابة تنشيط إعادة تحميل sync',
  },
  {
    key: 'settings.search',
    title: 'شريط البحث في الإعدادات',
    description: 'السماح باستخدام البحث المباشر داخل شاشة الإعدادات',
    section: 'super_admin',
    keywords: 'بحث إعدادات تصفية',
    superAdminOnly: true,
    hiddenFromMenuList: true,
  },
];

const ALL_PERMISSION_KEYS: PermissionKey[] = SETTING_PERMISSION_DEFINITIONS.map(
  (d) => d.key
);

const ALL_PERMISSION_KEY_SET = new Set<PermissionKey>(ALL_PERMISSION_KEYS);

export const ASSIGNABLE_PERMISSION_DEFINITIONS: SettingPermissionDefinition[] =
  SETTING_PERMISSION_DEFINITIONS.filter((d) => !d.superAdminOnly);

export function getAssignablePermissionsForTargetRole(
  role: 'user' | 'admin'
): SettingPermissionDefinition[] {
  return ASSIGNABLE_PERMISSION_DEFINITIONS.filter(
    (d) => !d.adminOnly || role === 'admin'
  );
}

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, PermissionKey[]> = {
  user: ['settings.export', 'settings.check_updates'],
  admin: [
    'settings.change_requests',
    'settings.export',
    'settings.check_updates',
    'settings.trash',
    'settings.manual_sync',
  ],
  super_admin: [...ALL_PERMISSION_KEYS],
};

const GUEST_DEFAULT_PERMISSIONS: PermissionKey[] = [
  'settings.export',
  'settings.check_updates',
];


const STORAGE_KEY = 'contacts_permission_policies_v1';

function sanitizeKeys(raw: unknown): PermissionKey[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<PermissionKey>();
  for (const item of raw) {
    if (typeof item === 'string' && ALL_PERMISSION_KEY_SET.has(item as PermissionKey)) {
      unique.add(item as PermissionKey);
    }
  }
  return Array.from(unique);
}

function loadInitialPolicies(): PermissionPoliciesState {
  if (typeof window === 'undefined') {
    return { rolePolicies: {}, userPolicies: {} };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { rolePolicies: {}, userPolicies: {} };
    const parsed = JSON.parse(raw) as Partial<PermissionPoliciesState>;
    const rolePolicies: Partial<Record<'user' | 'admin', PermissionKey[]>> = {};
    if (parsed.rolePolicies && typeof parsed.rolePolicies === 'object') {
      if (Array.isArray(parsed.rolePolicies.user)) {
        rolePolicies.user = sanitizeKeys(parsed.rolePolicies.user);
      }
      if (Array.isArray(parsed.rolePolicies.admin)) {
        rolePolicies.admin = sanitizeKeys(parsed.rolePolicies.admin);
      }
    }
    const userPolicies: Record<string, PermissionKey[]> = {};
    if (parsed.userPolicies && typeof parsed.userPolicies === 'object') {
      for (const [uid, list] of Object.entries(parsed.userPolicies)) {
        if (uid && Array.isArray(list)) {
          userPolicies[uid] = sanitizeKeys(list);
        }
      }
    }
    return { rolePolicies, userPolicies };
  } catch {
    return { rolePolicies: {}, userPolicies: {} };
  }
}

function persistPolicies(state: PermissionPoliciesState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

function normalizeSearchArabic(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

type PermissionListener = () => void;

class PermissionServiceImpl {
  private state: PermissionPoliciesState = loadInitialPolicies();
  private listeners = new Set<PermissionListener>();
  private version = 0;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        if (e.key === STORAGE_KEY) {
          this.state = loadInitialPolicies();
          this.emit();
        }
      });
    }
  }

  private emit(): void {
    this.version += 1;
    for (const listener of this.listeners) {
      listener();
    }
  }

  getVersion(): number {
    return this.version;
  }

  subscribe(listener: PermissionListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState(): PermissionPoliciesState {
    return this.state;
  }

  applyRolePolicy(role: 'user' | 'admin', allowedKeys: PermissionKey[] | null): void {
    const nextRolePolicies = { ...this.state.rolePolicies };
    if (allowedKeys === null) {
      delete nextRolePolicies[role];
    } else {
      nextRolePolicies[role] = sanitizeKeys(allowedKeys);
    }
    this.state = { ...this.state, rolePolicies: nextRolePolicies };
    persistPolicies(this.state);
    this.emit();
  }

  applyUserPolicy(uid: string, allowedKeys: PermissionKey[] | null): void {
    if (!uid) return;
    const nextUserPolicies = { ...this.state.userPolicies };
    if (allowedKeys === null) {
      delete nextUserPolicies[uid];
    } else {
      nextUserPolicies[uid] = sanitizeKeys(allowedKeys);
    }
    this.state = { ...this.state, userPolicies: nextUserPolicies };
    persistPolicies(this.state);
    this.emit();
  }

  replaceAllPolicies(docs: PermissionPolicyDoc[]): void {
    const rolePolicies: Partial<Record<'user' | 'admin', PermissionKey[]>> = {};
    const userPolicies: Record<string, PermissionKey[]> = {};
    for (const d of docs) {
      const cleanKeys = sanitizeKeys(d.allowedKeys);
      if (d.targetType === 'role' && (d.targetId === 'user' || d.targetId === 'admin')) {
        rolePolicies[d.targetId] = cleanKeys;
      } else if (d.targetType === 'user' && d.targetId) {
        userPolicies[d.targetId] = cleanKeys;
      }
    }
    this.state = { rolePolicies, userPolicies };
    persistPolicies(this.state);
    this.emit();
  }

  isSuperAdmin(account: UserAccount | null | undefined): boolean {
    return Boolean(account && account.active && account.role === 'super_admin');
  }

  getEffectiveRolePermissions(role: 'user' | 'admin'): PermissionKey[] {
    const custom = this.state.rolePolicies[role];
    if (Array.isArray(custom)) {
      return sanitizeKeys(custom);
    }
    return [...DEFAULT_ROLE_PERMISSIONS[role]];
  }

  hasCustomUserPolicy(uid: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.state.userPolicies, uid);
  }

  getAllowedKeysForAccount(account: UserAccount | null | undefined): PermissionKey[] {
    let raw: PermissionKey[];
    if (!account) {
      raw = [...GUEST_DEFAULT_PERMISSIONS];
    } else if (!account.active) {
      raw = [];
    } else if (account.role === 'super_admin') {
      return [...ALL_PERMISSION_KEYS];
    } else if (Object.prototype.hasOwnProperty.call(this.state.userPolicies, account.uid)) {
      raw = sanitizeKeys(this.state.userPolicies[account.uid]);
    } else {
      raw = this.getEffectiveRolePermissions(account.role);
    }
    const isAdminOrSuper = Boolean(
      account &&
        account.active &&
        (account.role === 'admin' || account.role === 'super_admin')
    );
    const restrictedKeys = new Set(
      SETTING_PERMISSION_DEFINITIONS.filter(
        (d) => d.superAdminOnly || (d.adminOnly && !isAdminOrSuper)
      ).map((d) => d.key)
    );
    return raw.filter((k) => !restrictedKeys.has(k));
  }

  can(account: UserAccount | null | undefined, key: PermissionKey): boolean {
    if (this.isSuperAdmin(account)) {
      return true;
    }
    if (account && !account.active) {
      return false;
    }
    const def = SETTING_PERMISSION_DEFINITIONS.find((d) => d.key === key);
    if (def?.superAdminOnly) {
      return false;
    }
    if (
      def?.adminOnly &&
      (!account || (account.role !== 'admin' && account.role !== 'super_admin'))
    ) {
      return false;
    }
    const allowed = this.getAllowedKeysForAccount(account);
    return allowed.includes(key);
  }

  canSearchSettings(account: UserAccount | null | undefined): boolean {
    if (!account || !account.active) return false;
    if (account.role === 'super_admin') return true;
    if (account.role !== 'admin') return false;
    return this.can(account, 'settings.search');
  }

  assertPermission(
    account: UserAccount | null | undefined,
    key: PermissionKey,
    customMessage?: string
  ): void {
    if (!this.can(account, key)) {
      const def = SETTING_PERMISSION_DEFINITIONS.find((d) => d.key === key);
      throw new Error(
        customMessage || `ليس لديك صلاحية للوصول إلى «${def?.title || key}».`
      );
    }
  }

  getVisibleSettings(
    account: UserAccount | null | undefined,
    options?: { includeHidden?: boolean }
  ): SettingPermissionDefinition[] {
    return SETTING_PERMISSION_DEFINITIONS.filter((def) => {
      if (!options?.includeHidden && def.hiddenFromMenuList) return false;
      return this.can(account, def.key);
    });
  }

  searchSettings(
    account: UserAccount | null | undefined,
    query: string
  ): SettingPermissionDefinition[] {
    // Enforce role check via PermissionService, never rely on UI alone
    if (!this.canSearchSettings(account)) {
      return [];
    }
    const q = normalizeSearchArabic(query);
    if (!q) return [];
    const pool = this.getVisibleSettings(account, { includeHidden: false });
    return pool.filter((item) => {
      const haystack = normalizeSearchArabic(
        `${item.title} ${item.description} ${item.keywords}`
      );
      return haystack.includes(q);
    });
  }
}

export const PermissionService = new PermissionServiceImpl();
