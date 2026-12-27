import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_SUPER_ADMIN_EMAILS,
  isBootstrapSuperAdmin,
} from '../src/config/superAdmins';

test('DEFAULT_SUPER_ADMIN_EMAILS matches expected initial bootstrap accounts', () => {
  assert.deepEqual([...DEFAULT_SUPER_ADMIN_EMAILS], [
    'w713330880@gmail.com',
    'ww713330880@gmail.com',
  ]);
});

test('isBootstrapSuperAdmin matches default emails case-insensitively and trims whitespace', () => {
  assert.equal(isBootstrapSuperAdmin('w713330880@gmail.com'), true);
  assert.equal(isBootstrapSuperAdmin('ww713330880@gmail.com'), true);
  assert.equal(isBootstrapSuperAdmin('  W713330880@GMAIL.COM '), true);
  assert.equal(isBootstrapSuperAdmin('WW713330880@Gmail.Com'), true);
});

test('isBootstrapSuperAdmin rejects non-bootstrap emails and empty values', () => {
  assert.equal(isBootstrapSuperAdmin('user@example.com'), false);
  assert.equal(isBootstrapSuperAdmin('w713330880@yahoo.com'), false);
  assert.equal(isBootstrapSuperAdmin(''), false);
  assert.equal(isBootstrapSuperAdmin(null), false);
  assert.equal(isBootstrapSuperAdmin(undefined), false);
});
