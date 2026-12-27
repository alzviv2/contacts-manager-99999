# دليل ترحيل قائمة المشرفين الأعلين (`public_config/admins`)

يوضّح هذا الدليل الترتيب الآمن للانتقال من القائمة المكتوبة داخل `firestore.rules` إلى المستند المركزي `public_config/admins` في Firestore دون انقطاع صلاحيات المشرف الأعلى.

## الترتيب الآمن للتنفيذ (يجب الالتزام به حرفياً)

### الخطوة 1: إنشاء المستند `public_config/admins` يدوياً في Firebase Console **أولاً**
قبل نشر قواعد `firestore.rules` الجديدة، افتح **Firebase Console → Firestore Database** وأنشئ المستند التالي:

- **Collection ID**: `public_config`
- **Document ID**: `admins`
- **الحقل المطلوب**:
  - اسم الحقل: `emails`
  - النوع: `array` (قائمة من عناصر `string` بأحرف صغيرة فقط)
  - القيم:
    1. `w713330880@gmail.com`
    2. `ww713330880@gmail.com`

> **ملاحظة مهمة**: احرص على إدخال جميع عناوين البريد الإلكتروني بأحرف صغيرة (`lowercase`) وبدون مسافات، لأن القواعد تقارن مع `request.auth.token.email.lower()`.

### الخطوة 2: نشر قواعد الأمان (`firestore.rules`) **ثانياً**
بعد التأكد من وجود المستند `public_config/admins` واحتوائه على حقل `emails` الصحيح:
1. راجع `firestore.rules` وتأكد من خلوها من أي أخطاء.
2. انشر القواعد إلى المشروع في Firebase Console أو عبر أداة النشر المعتمدة.

## لماذا هذا الترتيب إلزامي؟
- القواعد الجديدة تتحقق من وجود المستند عبر `exists(/databases/$(database)/documents/public_config/admins)` ثم تقرأ `emails`.
- إذا نُشرت القواعد قبل إنشاء المستند، فستُعيد الدالة `isSuperAdminBootstrap()` القيمة `false` مؤقتاً لأي حساب مشرف أعلى جديد لم يُنشأ ملفه في `users/{uid}` بعد.
- بعد الترحيل، تظل قراءة وكتابة `public_config/admins` محصورةً بالمشرف الأعلى (`isSuperAdmin()`) فقط، مع منع إفراغ القائمة أو حذف المستند.
