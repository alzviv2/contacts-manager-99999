# تقرير التعديلات الأمنية والتهيئة

## أولاً: ما تم تنفيذه
1. **نقل قائمة المشرفين الأعلين إلى مستند مركزي (`public_config/admins`)**:
   - إنشاء `src/config/superAdmins.ts` متضمناً الإيميلين الافتراضيين للتهيئة الأولى فقط (`w713330880@gmail.com` و`ww713330880@gmail.com`) ودالة `isBootstrapSuperAdmin(email)`.
   - تحديث `src/firebase.ts` و`src/services/firestoreService.ts` للاعتماد على `src/config/superAdmins.ts` وإزالة أي قوائم مكتوبة يدوياً.
   - تحديث `firestore.rules` (دالة `isSuperAdminBootstrap()` بالسطور 31–36 وشرط منع دعوات المشرفين الأعلين بالسطور 630–634) لقراءة `get(/databases/$(database)/documents/public_config/admins).data.emails` مع فحص `exists(...)` مسبقاً لإرجاع `false` بأمان عند عدم وجود المستند.
   - إضافة قواعد `public_config/admins` في `firestore.rules` (السطور 534–550، 987، 993–998) لقراءة وكتابة المشرف الأعلى فقط، والتحقق من كون `emails` قائمة نصوص غير فارغة (`1..50`)، وحماية تمنع إزالة آخر مشرف أعلى أو حذف المستند، مع إبقاء قاعدة الرفض الافتراضي دون تغيير.
   - **قيد موثّق في القواعد**: نظراً لعدم توفر الحلقات التكرارية (loops) على القوائم في لغة قواعد Firestore، تتحقق القاعدة من نوع وحجم العنصر الأول (`emails[0] is string`) ومن الحجم الكلي للقائمة، ولا يمكنها فرض كون كل العناصر بعد الفهرس `[0]` نصوصاً أو بأحرف صغيرة داخل القاعدة نفسها؛ لذا يجب حفظ الإيميلات بأحرف صغيرة عند الإدخال في التطبيق أو Firebase Console.
   - تحديث `security_spec.md` وإنشاء `docs/admins_migration.md` و`tests/superAdmins.test.ts` و`docs/security_audit.md`.

2. **توحيد مفتاح الدعوة (`account_invites`)**:
   - إضافة دالة `normalizeInviteKey(email)` في `src/services/firestoreService.ts` واستخدامها في جميع مواضع بناء مفتاح `account_invites` (مع ربط `sanitizeEmailInviteId` بها).
   - رفض الإيميلات التي تحتوي مسافات في البداية أو النهاية داخل `createAccountInvite` برسالة عربية واضحة.
   - **تحقق التطابق مع `firestore.rules`**: الدالة `inviteKeyFromEmail()` في `firestore.rules` (السطور 42–44) تنفذ `request.auth.token.email.lower().replace('[^a-z0-9]', '_')`، وهو **يطابق** `normalizeInviteKey` في الواجهة لأي بريد إلكتروني بدون مسافات طرفية (وهو ما يفرضه رفض المسافات الطرفية عند إنشاء الدعوة وتطبيع Firebase Auth).
   - إضافة `tests/inviteKeyParity.test.ts` للتحقق من الحالات المطلوبة.

3. **سياسة أمان المتصفح وإعادة التوجيه وحد الطلبات في `server.ts`**:
   - الإبقاء على `Content-Security-Policy-Report-Only` افتراضياً، مع إضافة المتغير البيئي الاختياري `CSP_ENFORCE` لتفعيل `Content-Security-Policy` وإزالة `'unsafe-eval'` عند ضبطه إلى `'true'`، مع توثيق تعليق حول حاجة ذلك للاختبار بسبب Vite، وإبقاء `'unsafe-inline'` مع ملاحظة أنه يتطلب `nonce` أو `hash`.
   - استبدال ترويسة `host` في إعادة التوجيه إلى HTTPS بالتحقق من `APP_URL` فقط، وإلغاء إعادة التوجيه مع تسجيل تحذير عند بدء التشغيل في وضع الإنتاج إن لم يكن `APP_URL` مضبوطاً، وتحديث `.env.example` بشرح قصير.
   - الإبقاء على `apiHits` كما هي مع إضافة تعليق يوضح أنها حماية محدودة في الذاكرة تُصفَّر عند إعادة التشغيل وتحتاج تخزيناً مشتركاً مثل Redis عند تعدد نسخ الخادم.

4. **أمر التشغيل و`lint` وحزم `TypeScript`**:
   - تحديث `"start"` في `package.json` لبناء `server.ts` إلى `server.js` عبر `esbuild` ثم تشغيل `node server.js`.
   - تحديث `"lint"` إلى `tsc --noEmit && eslint src`.
   - **ملاحظة التوافق**: الإصدار `"^7.0.2"` من `typescript` موجود فعلاً في npm، لكنه **غير متوافق** مع `typescript-eslint` المطلوبة لتدقيق ملفات `src` عبر ESLint لأن متطلبها `>=4.8.4 <6.1.0`؛ لذلك تم تثبيت `typescript@^5.9.3` مع `typescript-eslint` و`@eslint/js` و`eslint-plugin-react-hooks` وتحديث `eslint.config.js`.

5. **حذف الملفات غير المستخدمة وإعداد Firebase**:
   - حذف مجلد لقطات التطوير `android/app/src/main/assets/public/assets/aistudio/`.
   - حذف `src/hooks/useKeyboardAwareModal.ts` بعد التحقق من عدم استيراده في أي ملف وعدم اعتماد الحل الموحد للوحة المفاتيح عليه.
   - حذف `firebase-blueprint.json` بعد التحقق من عدم الإشارة إليه برمجياً.
   - **تذكير Firebase**: لم تُنشر قواعد `firestore.rules` ولم تُعدّل أي بيئة فعلية؛ قبل نشر القواعد لاحقاً يجب **أولاً** إنشاء المستند `public_config/admins` في Firebase Console ثم نشر `firestore.rules` وتفعيلها.

## ثانياً: ما تُرك عمداً ولماذا
- **`android-native-backup` و`metadata.json` و`bun.lock` و`security_spec.md`**: تُركت جميعها عمداً بناءً على طلب عدم حذفها ولارتباطها بالبنية والمرجعية والتوثيق.
- **`ExampleUnitTest.java` و`ExampleInstrumentedTest.java`**: ملفات اختبارات افتراضية من قالب Android/Capacitor تُركت عمداً الآن، ويمكن حذفها لاحقاً دون تأثير على التطبيق.
- **نشر `firestore.rules` وتعديل البيئة الفعلية**: تُركا عمداً لتجهيز الملفات فقط، ولتفادي كسر صلاحيات التأسيس قبل إنشاء مستند `public_config/admins` يدوياً في Firestore.
- **إبقاء `'unsafe-inline'` في CSP**: تُرك عمداً لأن إزالته تتطلب توليد `nonce` لكل طلب أو `hash` للنصوص المضمنة.
- **إبقاء تنفيذ `apiHits` في الذاكرة**: تُرك عمداً وفق الطلب مع توثيق قيوده في التعليق البرمجي.
- **عدم تعديل `firestore.rules` في البند 2 أو البند 10**: التزمنا بنص الطلب في إبقاء القواعد دون تغيير إضافي وتوثيق الفروقات في `docs/security_audit.md` فقط.
