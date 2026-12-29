import type {
  ChangeRequest,
  ChangeRequestType,
  Contact,
  UserAccount,
} from '../types/contact';
import { PermissionService } from './permissionService';

export interface AuthSessionContext {
  isSignedIn: boolean;
  uid?: string | null;
  emailVerified?: boolean;
}

export interface PolicyCheckResult {
  allowed: boolean;
  reason?: string;
}

export function isAdminOrSuperAdmin(
  account: UserAccount | null | undefined
): account is UserAccount {
  return Boolean(
    account &&
      account.active === true &&
      (account.role === 'admin' || account.role === 'super_admin')
  );
}

export function canReviewChangeRequests(
  account: UserAccount | null | undefined,
  authContext?: AuthSessionContext
): PolicyCheckResult {
  if (!account) {
    return {
      allowed: false,
      reason: 'مراجعة طلبات التعديل مخصصة للمشرفين والمدير الرئيسي فقط؛ الزائر لا يملك صلاحية المراجعة.',
    };
  }
  if (!account.active) {
    return {
      allowed: false,
      reason: 'هذا الحساب غير مفعّل ولا يمكنه مراجعة طلبات التعديل.',
    };
  }
  if (account.role !== 'admin' && account.role !== 'super_admin') {
    return {
      allowed: false,
      reason: 'مراجعة طلبات التعديل مقتصرة على المشرفين والمدير الرئيسي فقط.',
    };
  }
  if (authContext) {
    if (!authContext.isSignedIn || !authContext.uid) {
      return {
        allowed: false,
        reason: 'يجب تسجيل الدخول بحساب مخوّل لمراجعة طلبات التعديل.',
      };
    }
    if (authContext.uid !== account.uid) {
      return {
        allowed: false,
        reason: 'تعارض في هوية الجلسة؛ يرجى إعادة تسجيل الدخول.',
      };
    }
    if (authContext.emailVerified !== true) {
      return {
        allowed: false,
        reason: 'يجب توثيق البريد الإلكتروني للمشرف قبل مراجعة الطلبات.',
      };
    }
  }
  if (!PermissionService.can(account, 'settings.change_requests')) {
    return {
      allowed: false,
      reason: 'ليس لديك صلاحية للوصول إلى «طلبات التعديل».',
    };
  }
  return { allowed: true };
}

export function canDecideChangeRequest(
  actor: UserAccount | null | undefined,
  req: Pick<ChangeRequest, 'id' | 'status' | 'requestType' | 'targetContactId' | 'requesterUid' | 'proposedData'> | null | undefined,
  decision: 'approved' | 'rejected' | string,
  authContext?: AuthSessionContext
): PolicyCheckResult {
  const reviewAccess = canReviewChangeRequests(actor, authContext);
  if (!reviewAccess.allowed) {
    return reviewAccess;
  }

  if (decision !== 'approved' && decision !== 'rejected') {
    return {
      allowed: false,
      reason: 'قرار المراجعة غير صالح.',
    };
  }

  if (!req || typeof req.id !== 'string' || !req.id.trim()) {
    return {
      allowed: false,
      reason: 'بيانات طلب التعديل غير مكتملة.',
    };
  }

  if (req.status !== 'pending') {
    return {
      allowed: false,
      reason: 'تمت مراجعة هذا الطلب مسبقاً ولا يمكن تعديل قراره.',
    };
  }

  if (
    req.requestType !== 'create' &&
    req.requestType !== 'update' &&
    req.requestType !== 'delete'
  ) {
    return {
      allowed: false,
      reason: 'نوع طلب التعديل غير مدعوم.',
    };
  }

  if (decision === 'approved') {
    if (
      (req.requestType === 'update' || req.requestType === 'delete') &&
      (!req.targetContactId || !req.targetContactId.trim())
    ) {
      return {
        allowed: false,
        reason: 'معرّف جهة الاتصال المستهدفة مفقود في الطلب.',
      };
    }
    if (
      (req.requestType === 'create' || req.requestType === 'update') &&
      !String(req.proposedData?.name || '').trim()
    ) {
      return {
        allowed: false,
        reason: 'الاسم المقترح مطلوب لاعتماد طلب التعديل.',
      };
    }
  }

  return { allowed: true };
}

export function canDirectWriteContact(
  account: UserAccount | null | undefined,
  authContext?: AuthSessionContext
): PolicyCheckResult {
  if (!account) {
    return {
      allowed: false,
      reason: 'لا يملك الزائر صلاحية التعديل المباشر؛ يجب إرسال التعديل كطلب مراجعة.',
    };
  }
  if (!account.active) {
    return {
      allowed: false,
      reason: 'هذا الحساب غير مفعّل ولا يمكنه تنفيذ التعديل المباشر.',
    };
  }
  if (account.role !== 'admin' && account.role !== 'super_admin') {
    return {
      allowed: false,
      reason: 'لا يملك هذا الحساب صلاحية الحفظ المباشر؛ يتم إرسال التعديل كطلب مراجعة.',
    };
  }
  if (authContext) {
    if (!authContext.isSignedIn || !authContext.uid || authContext.uid !== account.uid) {
      return {
        allowed: false,
        reason: 'تتطلب عملية الحفظ المباشر جلسة مصادقة نشطة ومطابقة.',
      };
    }
    if (authContext.emailVerified !== true) {
      return {
        allowed: false,
        reason: 'يجب توثيق البريد الإلكتروني قبل إجراء تعديل مباشر.',
      };
    }
  }
  return { allowed: true };
}

export function canSubmitUserChangeRequest(
  account: UserAccount | null | undefined,
  requestType: ChangeRequestType,
  targetContactId: string,
  proposedName: string,
  authContext?: AuthSessionContext
): PolicyCheckResult {
  if (!account) {
    return {
      allowed: false,
      reason: 'يجب تسجيل الدخول لإرسال هذا الطلب للمراجعة.',
    };
  }
  if (!account.active) {
    return {
      allowed: false,
      reason: 'هذا الحساب غير مفعّل ولا يمكنه إرسال طلبات.',
    };
  }
  if (authContext) {
    if (!authContext.isSignedIn || !authContext.uid) {
      return {
        allowed: false,
        reason: 'يجب تسجيل الدخول لإرسال الطلب للمراجعة.',
      };
    }
    if (authContext.uid !== account.uid) {
      return {
        allowed: false,
        reason: 'تعارض في هوية الجلسة؛ يرجى إعادة تسجيل الدخول.',
      };
    }
    if (authContext.emailVerified !== true) {
      return {
        allowed: false,
        reason: 'يجب توثيق البريد الإلكتروني قبل إرسال الطلب للمراجعة.',
      };
    }
  }
  if (requestType !== 'create' && requestType !== 'update' && requestType !== 'delete') {
    return {
      allowed: false,
      reason: 'نوع الطلب غير صالح.',
    };
  }
  if (requestType !== 'create' && !String(targetContactId || '').trim()) {
    return {
      allowed: false,
      reason: 'معرّف جهة الاتصال المستهدفة مطلوب لهذا الطلب.',
    };
  }
  if (!String(proposedName || '').trim()) {
    return {
      allowed: false,
      reason: 'يرجى إدخال الاسم قبل إرسال الطلب.',
    };
  }
  return { allowed: true };
}

export function canSubmitGuestChangeRequest(
  contact: Pick<Contact, 'id' | 'deleted' | 'version'> | null | undefined,
  requestType: ChangeRequestType,
  proposedName: string,
  authContext?: AuthSessionContext
): PolicyCheckResult {
  if (authContext?.isSignedIn) {
    return {
      allowed: false,
      reason: 'مسار طلب الزائر مخصص للزوار غير المسجلين فقط.',
    };
  }
  if (requestType !== 'update') {
    return {
      allowed: false,
      reason: 'يُسمح للزائر بإرسال طلب تعديل لجهة اتصال قائمة فقط.',
    };
  }
  if (!contact || typeof contact.id !== 'string' || !contact.id.trim()) {
    return {
      allowed: false,
      reason: 'جهة الاتصال المستهدفة غير صالحة.',
    };
  }
  if (contact.deleted === true) {
    return {
      allowed: false,
      reason: 'لا يمكن إرسال طلب تعديل لجهة اتصال محذوفة.',
    };
  }
  if (typeof contact.version !== 'number' || contact.version < 1) {
    return {
      allowed: false,
      reason: 'بيانات نسخة جهة الاتصال غير صالحة، يرجى تحديث الدليل.',
    };
  }
  if (!String(proposedName || '').trim()) {
    return {
      allowed: false,
      reason: 'يرجى إدخال الاسم قبل إرسال طلب التعديل.',
    };
  }
  return { allowed: true };
}

export function assertCanReviewChangeRequests(
  account: UserAccount | null | undefined,
  authContext?: AuthSessionContext
): void {
  const res = canReviewChangeRequests(account, authContext);
  if (!res.allowed) {
    throw new Error(res.reason || 'غير مصرح بمراجعة طلبات التعديل.');
  }
}

export function assertCanDecideChangeRequest(
  actor: UserAccount | null | undefined,
  req: Pick<ChangeRequest, 'id' | 'status' | 'requestType' | 'targetContactId' | 'requesterUid' | 'proposedData'> | null | undefined,
  decision: 'approved' | 'rejected' | string,
  authContext?: AuthSessionContext
): void {
  const res = canDecideChangeRequest(actor, req, decision, authContext);
  if (!res.allowed) {
    throw new Error(res.reason || 'غير مصرح باعتماد أو رفض طلبات التعديل.');
  }
}

export function assertCanDirectWriteContact(
  account: UserAccount | null | undefined,
  authContext?: AuthSessionContext
): void {
  const res = canDirectWriteContact(account, authContext);
  if (!res.allowed) {
    throw new Error(res.reason || 'لا يملك هذا الحساب صلاحية التعديل المباشر.');
  }
}

export function assertCanSubmitUserChangeRequest(
  account: UserAccount | null | undefined,
  requestType: ChangeRequestType,
  targetContactId: string,
  proposedName: string,
  authContext?: AuthSessionContext
): void {
  const res = canSubmitUserChangeRequest(
    account,
    requestType,
    targetContactId,
    proposedName,
    authContext
  );
  if (!res.allowed) {
    throw new Error(res.reason || 'تعذر إرسال طلب التعديل.');
  }
}

export function assertCanSubmitGuestChangeRequest(
  contact: Pick<Contact, 'id' | 'deleted' | 'version'> | null | undefined,
  requestType: ChangeRequestType,
  proposedName: string,
  authContext?: AuthSessionContext
): void {
  const res = canSubmitGuestChangeRequest(contact, requestType, proposedName, authContext);
  if (!res.allowed) {
    throw new Error(res.reason || 'تعذر إرسال طلب التعديل للزائر.');
  }
}
