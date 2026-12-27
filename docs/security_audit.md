# تدقيق تطابق `security_spec.md` مع `firestore.rules`

تاريخ التدقيق: بعد تنفيذ البند 1 (نقل المشرفين الأعلين إلى `public_config/admins`).  
هذا التقرير للقراءة والتوثيق فقط، دون تعديل أي قاعدة في `firestore.rules`.

| # | البند في `security_spec.md` | الحالة | رقم السطر في `firestore.rules` | الملاحظة والتفصيل الفعلي |
|---|---|---|---|---|
| 1.1.أ | إزالة وضع الزائر ومنع `public_config/guest_access` (`allow read, write: if false`) | مطابق | 6–8، 985–999 | أي مستند غير `app_update` و`admins` داخل `public_config` مرفوض كلياً عبر القاعدة الافتراضية و`allow list: if false` |
| 1.1.ب | تسجيل المستخدم الجديد غير المدعو يدخل بـ `active: false` ولا يقرأ الدليل حتى موافقة `super_admin` | غير مطابق | 599–603، 651–652، 808–809 | السطر 602 يسمح للمستخدم الجديد بإنشاء حسابه بـ `active == true`، كما أن السطور 651–652 و808–809 تسمح بالقراءة عبر `isSignedIn()` وليس `isActiveUser()`، ولا توجد قاعدة خاصة لمجموعة `geo_locations` |
| 1.1.ج | الحسابات المدعوة الموثقة أو `super_admin` المعرّفون في `public_config/admins` تُحل تلقائياً | مطابق | 31–36، 42–48، 599–603 | `isSuperAdminBootstrap()` تقرأ `public_config/admins.data.emails` مع `exists()`، والدعوات تقرأ `account_invites` عبر `invitePath()` |
| 1.2.أ | صلاحيات `super_admin` الكاملة (المستخدمون، النسخ الاحتياطية، الحذف النهائي، مسح `audit_logs`) | مطابق | 66–68، 586–621، 761–794، 905–949 | جميع هذه العمليات مقيدة بـ `isSuperAdmin()` في مواضعها الفعلية |
| 1.2.ب | صلاحيات `admin` (إدارة الدليل، الاستعادة من السلة، مراجعة الطلبات دون صلاحيات `super_admin`) | مطابق | 62–64، 653–674، 712–743، 761–780 | الاستعادة مشروطة بـ `existsAfter(...)`، والعمليات الحساسة تظل لـ `isSuperAdmin()` |
| 1.2.ج | صلاحيات `user` النشط (قراءة الدليل وتقديم `change_requests` مقيدة بـ `requesterUid == request.auth.uid`) | غير مطابق جزئياً | 651–652، 679–711 | قراءة `contacts` و`districts` مفتوحة لـ `isSignedIn()` دون شرط `active == true`، بينما `change_requests` مقيدة بـ `isActiveUser()` و`requesterUid` (مع استثناء طلبات التعديل للزوار بالسطور 683–691) |
| 1.2.د | تعديل `public_config/admins` من قبل `super_admin` فقط مع منع إزالة آخر مشرف وحذف المستند | مطابق | 534–550، 987، 993–999 | القراءة والإنشاء والتحديث مقيدة بـ `isSuperAdmin()`، مع `retainsAtLeastOneSuperAdmin()` وغياب `allow delete` لـ `admins` |
| 1.3.أ | منع المسح الشامل (`wipeAllContactsAndGeoData`) من التصميم | غير محدد | — | هذا قيد على مستوى كود التطبيق والخدمات وليس قاعدة في `firestore.rules` |
| 1.3.ب | الحذف النهائي من `trash` و`geo_trash` ومسح `audit_logs` لـ `isSuperAdmin()` فقط مقابل الاستعادة الذرية للـ `admin` | مطابق | 761–764، 776–779، 793 | الاستعادة للـ `admin` مشروطة بـ `existsAfter(...)` والحذف النهائي لـ `isSuperAdmin()` فقط |
| 1.3.ج | عدم قابلية تعديل أو حذف `admin_audit_logs` (`allow update, delete: if false`) | مطابق | 797–804 | السطر 803 يفرض `allow update, delete: if false;` |
| 1.4 | بنية العنوان من 4 حقول واستبدال الخانة الثالثة في «أمانة العاصمة» بالشارع | غير محدد | 146–168 | القواعد تتحقق من أنواع وأطوال حقول العنوان فقط، أما منطق تبديل الخانات فيخص واجهة التطبيق |
| 1.5.أ | `public_config/app_update` متاح للـ `get` العام فقط | مطابق | 986 | `allow get: if configId == 'app_update';` |
| 1.5.ب | `public_config/admins` متاح للـ `get` والإنشاء والتحديث لـ `isSuperAdmin()` فقط مع منع حذف المستند | مطابق | 534–550، 987، 993–998 | مطابق بالكامل (ملاحظة: لا يمكن في القواعد فرض الأحرف الصغيرة على كل عنصر بعد الفهرس `[0]`) |
| 1.5.ج | منع `allow list` وباقي مستندات `public_config/*` | مطابق | 988، 985–999 | `allow list: if false;` وباقي المعرّفات مرفوضة |
| 1.5.د | التحقق من `public_config/app_update` (`apkUrl` HTTPS، `sha256` من 64 محرفاً، `versionCode`، `updatedAt == request.time`) | غير مطابق جزئياً | 511–532، 989–992، 998 | القاعدة تتحقق من `downloadUrl` (إلزامي HTTPS) وتجعل `apkUrl` اختيارياً، كما لا تشترط `updatedAt == request.time` في `create` صراحةً؟ بلى السطر 992 يشترط `incoming().updatedAt == request.time`؛ الاختلاف فقط أن الرابط الأساسي الإلزامي هو `downloadUrl` بينما `apkUrl` اختياري |
| 1.5.هـ | عدم سماح مجموعات الدليل بالقراءة غير الموثقة واشتراط `isActiveUser()` | غير مطابق جزئياً | 651–652، 808–809، 586 | القراءة غير الموثقة ممنوعة تماماً (`isSignedIn()` مطلوبة)، لكن `contacts` و`districts` تقبل `isSignedIn()` دون اشتراط `isActiveUser()`، و`geo_locations` غير معرّفة بقاعدة مستقلة فتُرفض كلياً |
| 2.1 | رفض القراءة غير المصادقة لـ `contacts` و`public_config/guest_access` | مطابق | 6–8، 651–652، 985–987 | كلاهما يعيد `PERMISSION_DENIED` للمستخدم غير المصادق |
| 2.2 | رفض المستخدم المعلّق (`active: false`) من قراءة `contacts` أو إرسال `change_requests` | غير مطابق جزئياً | 651–652، 694 | إرسال `change_requests` كمستخدم مسجل مرفوض لـ `active: false` (`isActiveUser()`)، لكن قراءة `contacts` بالسطرين 651–652 تعتمد على `isSignedIn()` فقط |
| 2.3 | رفض تصعيد الدور عند إنشاء `users/{uid}` بدون دعوة إلى `active: true` أو `admin`/`super_admin` | غير مطابق جزئياً | 599–603 | تصعيد الدور إلى `admin` أو `super_admin` مرفوض (السطر 602)، لكن `active == true` مسموح به للحسابات الجديدة ذاتياً |
| 2.4 | رفض تفريغ السلة أو الحذف النهائي أو مسح السجل لغير `super_admin` | مطابق | 761–764، 776–779، 793 | جميعها محمية بـ `isSuperAdmin()` أو `existsAfter` للاستعادة |
| 2.5 | رفض تعديل أو حذف `admin_audit_logs` لأي مستخدم بما فيهم `super_admin` | مطابق | 803 | `allow update, delete: if false;` |
| 2.6 | رفض الكتابة المباشرة لغير المشرفين على `contacts` و`districts` و`trash` | مطابق | 653–673، 756–764، 810–823 | مقيدة بـ `isAdminOrAbove()` أو `isSuperAdmin()` (مع خضوع `geo_locations` للرفض الكلي بالسطر 6–8) |
| 2.7 | رفض نشر تحديث التطبيق لغير `super_admin` | مطابق | 989–992، 998 | مقيد بـ `isSuperAdmin()` |
| 2.8 | رفض بيانات تحديث تطبيق غير صالحة (`http://` أو `sha256` غير صالح أو `minSupportedVersionCode > versionCode`) | مطابق | 497–522 | `isValidApkDownloadUrl` و`isValidSha256Hex` و`minSupportedVersionCode <= versionCode` مفعّلة |
| 2.9 | رفض سرد `public_config` أو قراءة أي مستند غير مصرح داخله | مطابق | 985–988 | `allow list: if false;` ولا يُسمح بالـ `get` إلا لـ `app_update` (ولـ `admins` لـ `super_admin` فقط) |
| 2.10 | عزل التصفح المحلي للزائر ومنع وصوله السحابي لـ Firestore | غير مطابق جزئياً | 6–8، 651–652، 683–691، 986 | قراءة المجموعات والكتابة المباشرة مقيدة، باستثناء استثناءين صريحين: قراءة `public_config/app_update` (سطر 986) وإنشاء طلب تعديل `change_requests` للزائر (`request.auth == null` بالسطور 683–691) |
| 2.11 | التحقق من حدود الحقول الإضافية `customFields` (`size <= 50`، `{label, value}`) | مطابق | 115–125، 159، 184، 211 | `isValidCustomFields` مفروضة في `isValidContact` و`isValidTrashContact` و`isValidProposedContact` |
