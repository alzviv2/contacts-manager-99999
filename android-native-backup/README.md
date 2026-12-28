# تطبيق Android لإدارة جهات الاتصال (`com.contacts.manager`)

## إعدادات Firebase المشتركة مع موقع الإدارة
التطبيق مهيأ للاتصال بنفس مشروع Firebase وقاعدة Cloud Firestore التي يستخدمها موقع الإدارة:
- **Project ID**: `project-a3c2c595-3db7-415a-ac8`
- **Firestore Database ID**: `ai-studio-contactsmanager2-f5b37a25-8a84-43f4-b7d2-83d1f9b5668d`
- **Application ID (Package Name)**: `com.contacts.manager`
- **Web Client ID**: `551232159671-1c2rk7u43vsot9u5nheml20mf2aqteri.apps.googleusercontent.com`

## خطوات الربط والبناء المحلي (Android Studio / Gradle)
1. افتح لوحة تحكم Firebase للمشروع `project-a3c2c595-3db7-415a-ac8` → **Project Settings** → **Your apps**.
2. تأكد من تسجيل تطبيق Android بمعرّف الحزمة **`com.contacts.manager`** وأضف بصمة **SHA-1** الخاصة بشهادة التوقيع (`./gradlew signingReport`).
3. نزّل ملف `google-services.json` الخاص بالحزمة `com.contacts.manager` وضعه في المسار:
   `android/app/google-services.json`
4. فعّل طريقتي تسجيل الدخول في **Firebase Console → Authentication → Sign-in method**:
   - **Email/Password**
   - **Google**
5. لبناء النسخة النهائية المضغوطة (R8 + Resource Shrinking):
   - `./gradlew assembleRelease` (أو `./gradlew assembleDebug` للاختبار السريع)
   - `adb install -r app/build/outputs/apk/release/app-release.apk`

## المزايا المنفذة
- شاشة بداية بيضاء أنيقة بشارة `#E2ECE9` وعنوان `#004D46`.
- واجهة عربية RTL بالكامل تدعم تسجيل الدخول بالبريد وكلمة المرور + Google + استعادة كلمة المرور.
- فهرسة وفرز افتراضي للدفعة 41 أولاً ثم 40، مع 3 خيارات ترتيب بنظام الراديو وشريط أحرف أبجدي عربي وإنجليزي شرطي.
- 6 سمات بصرية (Light / Dark / Sunny / Sunset / Ocean / Forest) ببطاقات متمددة وخيار التباين.
- شجرة مواقع جغرافية من 6 مستويات (المحافظة ← المديرية ← العزلة ← القرية ← الشارع ← المربع) مع حقول تواصل اختيارية.
- مشاركة مباشرة عبر واتساب / واتساب الأعمال فقط دون شاشة اختيار النظام، وتصدير بـ 8 صيغ (`XLSX, CSV, VCF, HTML, TXT, RTF, DOC, DOCX`).
- طابور طلبات تعديل وإضافة البيانات (`change_requests`) للمستخدمين، وموافقة/رفض المشرفين.
- لا يطلب أذونات `READ_CONTACTS` أو `WRITE_CONTACTS` ولا يحتوي على WebView أو إعلانات أو `material-icons-extended`.
