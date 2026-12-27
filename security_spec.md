# Security Specification & Hardened Rules Audit

## 1. Data Invariants
1. **Three-Tier Authenticated Role Architecture (`user`, `admin`, `super_admin`) — No Guest Mode**:
   - Guest access (`role: 'guest'` and unauthenticated reads via `public_config/guest_access`) is permanently removed and locked (`allow read, write: if false;` on `public_config`).
   - New self-registered uninvited users (username + email + password) default strictly to `role: 'user'`, `active: false` and cannot read directory collections (`contacts`, `districts`, `geo_locations`) until approved by a `super_admin`.
   - Invited verified accounts or bootstrap `super_admin` (المشرفون الأعلون المعرّفون في `public_config/admins`) resolve automatically per invite/bootstrap rules.
2. **Role Hierarchy & Self-Escalation Prevention**:
   - `super_admin` (المشرفون الأعلون المعرّفون في `public_config/admins`، أو أي حساب معيّن بدور `super_admin`) has full control across all user approvals, role assignments, backups, permanent trash deletion/emptying, and `audit_logs` clearing.
   - `admin` manages directory content, restores from `trash`/`geo_trash`, and reviews `change_requests`; cannot approve users, empty trash, permanently delete from trash, clear `audit_logs`, or access backups.
   - `user` (once `active: true`) reads directory collections and submits `create`/`update`/`delete` `change_requests` restricted strictly to `requesterUid == request.auth.uid`.
   - **تعديل قائمة المشرفين الأعلين (`public_config/admins`)**: يتم التغيير من داخل التطبيق أو مباشرة في Firestore من قبل المشرف الأعلى (`isSuperAdmin()` فقط للقراءة والكتابة، مع حماية تمنع إزالة آخر مشرف أعلى من القائمة أو حذف المستند).
3. **Trash, Wipe Prohibition & Immutable Admin Audit**:
   - Full system wipe (`wipeAllContactsAndGeoData`) is removed from codebase and forbidden by design.
   - Permanent deletion from `trash` and `geo_trash` and clearing `audit_logs` are strictly restricted to `isSuperAdmin()`, while `admin` may perform atomic `restore` via `existsAfter`.
   - Sensitive `super_admin` actions (`trash_empty`, `audit_clear`, `user_approve`, `user_reject`, `account_update`) are immutably recorded in `admin_audit_logs/{logId}` (`allow update, delete: if false`).
4. **4-Field Hierarchical Address (`أمانة العاصمة` Street Slot)**:
   - Standard governorates use 4 address levels: Governorate, District, Sub-district/Area, Village/Neighborhood.
   - Only `أمانة العاصمة` replaces slot 3 (`العزلة / المنطقة`) with `الشارع`; legacy `block` fields remain untouched in storage if historical but are excluded from UI, forms, imports, and exports.

5. **Centralized App Update Metadata (`public_config/app_update`) & Super Admins Registry (`public_config/admins`)**:
   - Only the single document `public_config/app_update` supports public `get` reads (so all app clients and authenticated users receive release notifications, mandatory version checks, APK URL, and SHA-256 checksum).
   - `public_config/admins` supports single-doc `get`, `create`, and `update` strictly by `isSuperAdmin()`, with `emails` validated as a non-empty list and protection against removing the last `super_admin` (document deletion stays denied).
   - Collection listing (`allow list`) and all other `public_config/*` document IDs remain permanently denied (`false`).
   - Creating, updating, or deleting `public_config/app_update` is restricted strictly to `isSuperAdmin()`, validated with HTTPS `apkUrl`, 64-char hex `sha256`, `versionCode >= 1`, `minSupportedVersionCode`, `updateType in ['optional', 'mandatory']`, and `updatedAt == request.time`.
   - Directory collections (`contacts`, `districts`, `geo_locations`, `users`) NEVER permit unauthenticated reads (`isActiveUser()` remains enforced).

## 2. Adversarial Scenarios (Must Return PERMISSION_DENIED)
1. **Unauthenticated Directory Read**: Calling `getDocs(contacts)` or `getDoc(public_config/guest_access)` unauthenticated -> DENIED.
2. **Unapproved Pending User Directory Read**: Self-registered user with `active: false` reading `contacts` or submitting `change_requests` -> DENIED.
3. **Self-Registration Escalation**: Creating `users/{uid}` without invite as `active: true` or `role: 'admin'|'super_admin'` -> DENIED.
4. **Non-SuperAdmin Trash Empty / Permanent Delete / Audit Clear**: Regular `admin` or `user` deleting from `trash` without `existsAfter(.../contacts/{id})` or deleting `audit_logs` -> DENIED.
5. **Immutable Admin Audit Tampering**: Any user (including `super_admin`) calling `updateDoc` or `deleteDoc` on `admin_audit_logs/{id}` -> DENIED.
6. **Non-Admin Direct Directory Write**: `user` attempting direct `setDoc`/`updateDoc`/`deleteDoc` on `contacts`, `geo_locations`, `districts`, or `trash` -> DENIED.
7. **Unauthorized App Update Publish**: Regular `user` or `admin` writing to `public_config/app_update` -> DENIED.
8. **Insecure / Malformed App Update Payload**: `super_admin` attempting to write non-HTTPS `apkUrl` (`http://...`) or invalid `sha256` checksum or `minSupportedVersionCode > versionCode` -> DENIED.
9. **Public Config Enumeration / Unauthorized Doc Read**: Any client calling `getDocs(collection(db, 'public_config'))` or `getDoc(public_config/other_doc)` -> DENIED.
10. **Visitor Local Browsing vs Cloud Isolation**: Unauthenticated visitors can browse locally cached directory data on-device, while all Firestore reads/writes and protected operations (`add`, `edit`, `delete`, `export`, `import`, `geo_manage`, `admin`) remain strictly gated behind verified active user accounts (`isActiveUser()` / `isAdminOrAbove()` / `isSuperAdmin()`).
11. **Bounded Dynamic Custom Fields (`customFields`)**: `customFields` is validated on `contacts`, `trash`, and `change_requests` (`size <= 50`, `{ label: string 1..120, value: string 0..500 }`, `hasOnly(['label', 'value'])`).


