import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeInviteKey } from '../src/services/firestoreService';

test('normalizeInviteKey formats user@example.com consistently', () => {
  assert.equal(normalizeInviteKey('user@example.com'), 'user_example_com');
});

test('normalizeInviteKey formats first.last2@mail.co.uk consistently', () => {
  assert.equal(normalizeInviteKey('first.last2@mail.co.uk'), 'first_last2_mail_co_uk');
});

test('normalizeInviteKey lowercases User.Name@Gmail.COM consistently', () => {
  assert.equal(normalizeInviteKey('User.Name@Gmail.COM'), 'user_name_gmail_com');
});

test('normalizeInviteKey handles long email addresses deterministically', () => {
  const longEmail =
    'very.long.developer.account+invites2026@sub-domain.contacts-directory.example.co.uk';
  assert.equal(
    normalizeInviteKey(longEmail),
    'very_long_developer_account_invites2026_sub_domain_contacts_directory_example_co_uk'
  );
});
