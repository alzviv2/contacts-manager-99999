/**
 * Default bootstrap super_admin emails used ONLY for initial setup
 * before/while `public_config/admins` is provisioned in Firestore.
 * Do not add runtime business logic here.
 */
export const DEFAULT_SUPER_ADMIN_EMAILS: readonly string[] = [
  'w713330880@gmail.com',
  'ww713330880@gmail.com',
];

/**
 * Returns true if the given email belongs to the initial bootstrap super_admin list.
 */
export function isBootstrapSuperAdmin(email: string | null | undefined): boolean {
  if (!email) return false;
  return DEFAULT_SUPER_ADMIN_EMAILS.includes(email.trim().toLowerCase());
}
