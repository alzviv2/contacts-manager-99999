# contacts-manager-2

تطبيق لإدارة جهات الاتصال، يعمل على الويب (PWA) وعلى أندرويد عبر Capacitor، ويعتمد على Firebase (Firestore) للمزامنة.

## المميزات

- إدارة جهات الاتصال: بحث ذكي، تكرارات، بحث واستبدال، استيراد وتصدير.
- العمل دون اتصال مع مزامنة لاحقة.
- إدارة الحسابات والمشرفين والدعوات.
- تطبيق أندرويد عبر Capacitor.

## المتطلبات

- Node.js 20 أو أحدث
- npm
- مشروع Firebase مُعدّ (Firestore + Authentication)

## التشغيل محليًا

```bash
npm install
cp .env.example .env
npm run dev
```

## المتغيرات البيئية

| المتغير | الوصف |
|---|---|
| `APP_URL` | عنوان التطبيق الرسمي (https) المستخدم في إعادة التوجيه إلى HTTPS. اتركه فارغًا أثناء التطوير. |
| `CSP_ENFORCE` | عند `true` يُرسل `Content-Security-Policy` الفعلي بدل `Report-Only`. اختبره قبل تفعيله لأن Vite قد يحتاج `unsafe-eval` في وضع التطوير. |

## الأوامر

| الأمر | الوظيفة |
|---|---|
| `npm run dev` | تشغيل وضع التطوير |
| `npm run build` | بناء نسخة الإنتاج |
| `npm start` | بناء الخادم وتشغيله |
| `npm run lint` | فحص الأنواع وESLint |
| `npm test` | تشغيل الاختبارات |

## إعداد المشرفين الأعلين

قبل نشر `firestore.rules`، أنشئ المستند `public_config/admins` في Firebase Console بحقل `emails` (قائمة نصوص بأحرف صغيرة) يحتوي بريد المشرفين. التفاصيل في [docs/admins_migration.md](docs/admins_migration.md).

## الأمان والتوثيق

- [security_spec.md](security_spec.md): مواصفات الأمان
- [docs/security_audit.md](docs/security_audit.md): مطابقة المواصفات مع القواعد
- [docs/security_fixes.md](docs/security_fixes.md): ما نُفّذ وما تُرك عمدًا

## بناء تطبيق أندرويد

```bash
npm run build
npx cap sync android
npx cap open android
```

## ملاحظات

- لا ترفع ملف `.env` ولا مفاتيح Firebase السرية إلى المستودع.
- حد الطلبات في الخادم محلي في الذاكرة، ويحتاج Redis أو تخزينًا مشتركًا إن تعددت النسخ.
