import assert from 'node:assert/strict';
import { FIRESTORE_QUOTA_ERROR_AR } from '../src/firebase.ts';
import {
  evaluatePasswordStrength,
  formatProfileLoadError,
  isCredentialRejectionError,
  isExpiredOrInvalidActionCodeError,
  isValidAuthEmailFormat,
  mapFirebaseAuthError,
  normalizeAuthEmail,
  validatePasswordInput,
  validateUsernameFormat,
} from '../src/services/authHelpers.ts';

// 1. Email normalization removes invisible directional characters & normalizes case/whitespace
{
  assert.equal(normalizeAuthEmail(' \u200FAdmin.User@Gmail.COM\u200E '), 'admin.user@gmail.com');
  assert.equal(isValidAuthEmailFormat('ww713330880@gmail.com'), true);
  assert.equal(isValidAuthEmailFormat(' \u202Auser@domain.co\u202C '), true);
  assert.equal(isValidAuthEmailFormat('invalid-email'), false);
  assert.equal(isValidAuthEmailFormat('user@localhost'), false);
  assert.equal(isValidAuthEmailFormat('user @gmail.com'), false);
}

// 2. Firestore Quota Limit Exceeded must NEVER be reported as wrong password
{
  const quotaMsg = mapFirebaseAuthError({
    code: 'resource-exhausted',
    message: 'Quota limit exceeded.',
  });
  assert.equal(quotaMsg, FIRESTORE_QUOTA_ERROR_AR);
  assert.ok(!quotaMsg.includes('كلمة المرور'));

  const quotaFromError = mapFirebaseAuthError(new Error('Free daily read units exhausted'));
  assert.equal(quotaFromError, FIRESTORE_QUOTA_ERROR_AR);

  const profileQuota = formatProfileLoadError(new Error(FIRESTORE_QUOTA_ERROR_AR));
  assert.equal(profileQuota, FIRESTORE_QUOTA_ERROR_AR);
  assert.ok(!profileQuota.includes('كلمة المرور'));
}

// 3. Wrapped FirestoreErrorInfo JSON must NEVER be shown as wrong password or raw JSON
{
  const wrappedProfileErr = new Error(
    JSON.stringify({
      error: 'Missing or insufficient permissions.',
      operationType: 'write',
      path: 'users/uid123',
    })
  );
  const authMapped = mapFirebaseAuthError(wrappedProfileErr);
  const profileMapped = formatProfileLoadError(wrappedProfileErr);
  assert.ok(!authMapped.includes('{'));
  assert.ok(!authMapped.includes('كلمة المرور غير صحيحة'));
  assert.ok(!profileMapped.includes('{'));
  assert.ok(profileMapped.includes('تم التحقق من هويتك'));
}

// 4. Auth errors accurately distinguish invalid-credential (Google/invite vs wrong password), disabled, operation-not-allowed, network
{
  const invalidCred = mapFirebaseAuthError({ code: 'auth/invalid-credential' });
  assert.ok(invalidCred.includes('Google'));
  assert.ok(invalidCred.includes('نسيت كلمة المرور'));

  const wrongPw = mapFirebaseAuthError({ code: 'auth/wrong-password' });
  assert.ok(wrongPw.includes('كلمة المرور غير صحيحة'));

  const notAllowed = mapFirebaseAuthError({ code: 'auth/operation-not-allowed' });
  assert.ok(notAllowed.includes('غير مفعّل'));

  const disabled = mapFirebaseAuthError({ code: 'auth/user-disabled' });
  assert.ok(disabled.includes('تعطيل'));

  const diffCred = mapFirebaseAuthError({ code: 'auth/account-exists-with-different-credential' });
  assert.ok(diffCred.includes('Google'));
}

// 5. Failed-attempt lockout triggers ONLY on credential rejection errors
{
  assert.equal(isCredentialRejectionError({ code: 'auth/invalid-credential' }), true);
  assert.equal(isCredentialRejectionError({ code: 'auth/wrong-password' }), true);
  assert.equal(isCredentialRejectionError({ code: 'auth/user-not-found' }), true);
  assert.equal(isCredentialRejectionError({ code: 'auth/network-request-failed' }), false);
  assert.equal(isCredentialRejectionError({ code: 'auth/operation-not-allowed' }), false);
  assert.equal(isCredentialRejectionError({ code: 'resource-exhausted' }), false);
}

// 6. Username validation: English letters and digits only, no Arabic, no spaces, 2-30 chars
{
  const ok1 = validateUsernameFormat('Ahmed2025');
  assert.equal(ok1.valid, true);
  assert.equal(ok1.username, 'Ahmed2025');
  assert.equal(ok1.key, 'ahmed2025');

  const ok2 = validateUsernameFormat('  user99 ');
  assert.equal(ok2.valid, true);
  assert.equal(ok2.username, 'user99');

  assert.equal(validateUsernameFormat('').valid, false);
  assert.equal(validateUsernameFormat('a').valid, false);
  assert.equal(validateUsernameFormat('ahmed ali').valid, false);
  assert.equal(validateUsernameFormat('أحمد2025').valid, false);
  assert.equal(validateUsernameFormat('user_name').valid, false);
  assert.equal(validateUsernameFormat('user@1').valid, false);
  assert.equal(validateUsernameFormat('a'.repeat(31)).valid, false);
}

// 7. Password validation: minimum 6 chars, accepts letters, digits, or symbols with no suffix
{
  assert.notEqual(validatePasswordInput(''), null);
  assert.notEqual(validatePasswordInput('12345'), null);
  assert.equal(validatePasswordInput('123456'), null);
  assert.equal(validatePasswordInput('aB3!@#'), null);
  assert.equal(validatePasswordInput('!@#$%^'), null);
}

// 8. Password strength indicator & expired/invalid action code detection
{
  assert.equal(evaluatePasswordStrength('').score, 0);
  assert.equal(evaluatePasswordStrength('12345').score, 1);
  assert.equal(evaluatePasswordStrength('123456').score, 2);
  assert.equal(evaluatePasswordStrength('Ahmed2025').score, 3);
  assert.equal(evaluatePasswordStrength('Ahmed!2025#').score, 4);

  assert.equal(isExpiredOrInvalidActionCodeError({ code: 'auth/expired-action-code' }), true);
  assert.equal(isExpiredOrInvalidActionCodeError({ code: 'auth/invalid-action-code' }), true);
  assert.equal(isExpiredOrInvalidActionCodeError({ code: 'auth/network-request-failed' }), false);

  const expiredMsg = mapFirebaseAuthError({ code: 'auth/expired-action-code' });
  assert.ok(expiredMsg.includes('انتهت صلاحية'));
}

console.log('ALL AUTH FLOW TESTS PASSED!');
