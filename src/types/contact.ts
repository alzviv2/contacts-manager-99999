export type UserRole = 'user' | 'admin' | 'super_admin';

export interface UserAccount {
  uid: string;
  email: string;
  displayName: string;
  username?: string;
  role: UserRole;
  active: boolean;
  createdBy?: string;
  createdAt: number;
  updatedAt: number;
}

export interface AccountInvite {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  createdBy: string;
  createdAt: number;
}

export interface ContactSocialLinks {
  email?: string;
  whatsapp?: string;
  facebook?: string;
  instagram?: string;
}

export interface ContactCustomField {
  label: string;
  value: string;
}

export interface Contact {
  id: string;
  name: string;
  batchNumber: string;
  country: string;
  governorate: string;
  district: string;
  subDistrict: string;
  village: string;
  street: string;
  block?: string;
  social?: ContactSocialLinks;
  customFields?: ContactCustomField[];
  phones: string[];
  normalizedPhones: string[];
  version: number;
  createdBy: string;
  updatedBy: string;
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
}

export interface TrashContact extends Contact {
  deletedBy: string;
  deletedByName: string;
  deletedAt: number;
  batchId?: string;
  deleteReason?: string;
  previousState?: Contact;
}

export type ChangeRequestType = 'create' | 'update' | 'delete';
type ChangeRequestStatus = 'pending' | 'approved' | 'rejected';

export interface ChangeRequestProposedData {
  name: string;
  batchNumber: string;
  country?: string;
  governorate: string;
  district: string;
  subDistrict?: string;
  village: string;
  street: string;
  block?: string;
  social?: ContactSocialLinks;
  customFields?: ContactCustomField[];
  phones: string[];
  normalizedPhones: string[];
}

export interface ChangeRequest {
  id: string;
  requestType: ChangeRequestType;
  targetContactId: string;
  targetVersion?: number;
  proposedData: ChangeRequestProposedData;
  previousData?: ChangeRequestProposedData;
  previousSummary?: string;
  reason?: string;
  requesterUid: string;
  requesterName: string;
  requesterEmail: string;
  status: ChangeRequestStatus;
  reviewNote?: string;
  reviewedBy?: string;
  reviewedByName?: string;
  reviewedAt?: number;
  appliedContactId?: string;
  createdAt: number;
  updatedAt: number;
}

export type AuditAction =
  | 'create'
  | 'update'
  | 'delete'
  | 'restore'
  | 'permanent_delete'
  | 'trash_empty'
  | 'audit_clear'
  | 'change_requests_clear'
  | 'duplicate_merge'
  | 'import'
  | 'export'
  | 'backup_create'
  | 'backup_restore'
  | 'geo_backup_create'
  | 'geo_backup_restore'
  | 'geo_manage'
  | 'geo_import'
  | 'geo_review_approve'
  | 'geo_review_correct'
  | 'geo_review_skip'
  | 'geo_trash'
  | 'geo_restore'
  | 'geo_permanent_delete'
  | 'geo_trash_empty'
  | 'geo_merge'
  | 'account_update'
  | 'user_approve'
  | 'user_reject'
  | 'request_submit'
  | 'approve'
  | 'reject'
  | 'revert'
  | 'document_upload'
  | 'document_delete'
  | 'app_update_publish'
  | 'app_update_deactivate';

export interface GeoAuditRevertData {
  mode: 'delete_created' | 'restore_node';
  nodeId: string;
  reviewId?: string;
  previousNode?: GeoLocationNode;
}

export interface AuditLog {
  id: string;
  action: AuditAction;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  actorRole: UserRole;
  targetId?: string;
  targetName?: string;
  requestId?: string;
  operationType?: ChangeRequestType;
  requesterUid?: string;
  requesterName?: string;
  requesterEmail?: string;
  decision?: ChangeRequestStatus;
  reviewNote?: string;
  beforeData?: ChangeRequestProposedData;
  afterData?: ChangeRequestProposedData;
  originalValue?: string;
  approvedValue?: string;
  geoRevertData?: GeoAuditRevertData;
  details: string;
  timestamp: number;
}

export interface DistrictEntry {
  id: string;
  country?: string;
  governorate: string;
  name: string;
  entryType?: 'district' | 'governorate';
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
}

export type GeoLocationLevel =
  | 'governorate'
  | 'district'
  | 'sub_district'
  | 'village'
  | 'street'
  | 'block';

export interface GeoLocationNode {
  id: string;
  level: GeoLocationLevel;
  name: string;
  normalizedName: string;
  parentId: string;
  country?: string;
  governorateName: string;
  districtName?: string;
  subDistrictName?: string;
  villageName?: string;
  streetName?: string;
  originalSamples?: string[];
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
}

export interface BackupMetadata {
  id: string;
  name: string;
  kind: 'manual' | 'auto';
  contactCount: number;
  chunkCount: number;
  sizeBytes: number;
  checksum: string;
  createdBy: string;
  createdByName: string;
  createdAt: number;
}

export interface BackupChunk {
  id: string;
  index: number;
  contacts: Contact[];
}

export interface AppSetting {
  id: string;
  autoBackupEnabled: boolean;
  frequency: 'daily' | 'weekly' | 'monthly';
  retentionCount: number;
  lastAutoBackupAt?: string;
  updatedBy: string;
  updatedAt: number;
}

export type AppUpdateSource = 'google_drive' | 'github';
export type AppUpdateType = 'optional' | 'mandatory';

export interface AppUpdateConfig {
  id: 'app_update' | string;
  versionName: string;
  versionCode: number;
  apkUrl: string;
  downloadUrl?: string;
  source?: AppUpdateSource;
  sha256: string;
  changelog: string;
  releasedAt: number;
  updateType: AppUpdateType;
  minSupportedVersionCode: number;
  isActive: boolean;
  dataBundleUrl?: string;
  dataBundleSha256?: string;
  dataBundleVersion?: number;
  updatedBy: string;
  updatedByName: string;
  updatedAt: number;
}

export interface AppUpdateEvaluation {
  hasUpdate: boolean;
  isMandatory: boolean;
  isDismissed: boolean;
  shouldShowNotice: boolean;
  reason: string;
}

export type ThemeGroupId = 'light' | 'dark';

export type ThemeId =
  // Forest (2)
  | 'forest'
  | 'forest_summer'
  | 'forest_royal_blue'
  // Ocean (1)
  | 'ocean'
  // Light (3)
  | 'light_stained_glass'
  | 'light_paper'
  | 'light'
  // Cherry (4)
  | 'cherry_berry_red'
  | 'cherry_sunset_pink'
  | 'cherry_pastel'
  | 'cherry_lavender'
  // Sunset (5)
  | 'sunset_sunrise'
  | 'sunset_autumn'
  | 'sunset_gold'
  | 'sunset_arabian'
  | 'sunset_coffee'
  // Dark (7)
  | 'dark_volcanic'
  | 'dark_desert_night'
  | 'dark_lightning'
  | 'dark_royal'
  | 'dark'
  | 'dark_neon'
  | 'dark_moon';

export type ContactViewMode = 'detailed' | 'classic';

export interface DisplayPreferences {
  fontSize: number;
  cardDensity: 'compact' | 'comfortable' | 'spacious';
  viewMode: ContactViewMode;
  sortOrder: 'asc' | 'desc' | 'recent';
  filterBatch: string;
  filterCountry: string;
  filterGovernorate: string;
  filterDistrict: string;
  filterSubDistrict: string;
  theme: ThemeId;
  showResultsBar: boolean;
  showCountBadge: boolean;
  showCountInSearch: boolean;
}

export interface PendingMutation {
  id: string;
  type: 'create' | 'update' | 'district_create' | 'geo_upsert';
  targetId: string;
  payload: Partial<Contact> & Record<string, unknown>;
  baseVersion: number;
  createdAt: number;
  retryCount: number;
}

export interface UndoEntry {
  contactId: string;
  previousContact: Contact;
  timestamp: number;
}

export interface UserNotification {
  id: string;
  userId: string;
  requestId: string;
  requestType: ChangeRequestType;
  targetName: string;
  decision: 'approved' | 'rejected';
  reviewNote?: string;
  reviewedBy: string;
  reviewedByName: string;
  read: boolean;
  createdAt: number;
  readAt?: number;
}

