# دليل جهات الاتصال (contacts-manager)

تطبيق دليل جهات الاتصال للدفعتين 40 و41، مع إدارة البيانات الجغرافية والمزامنة عبر Firebase.

## المكوّنات

- **الويب** (`src/`، `server.ts`، `vite.config.ts`): واجهة React + TypeScript + Tailwind، مع خادم Express.
- **تطبيق أندرويد** (`android/`): تطبيق أصلي بـ Jetpack Compose، معرّف الحزمة `com.contacts.manager`.
- **الاختبارات** (`tests/`): اختبارات Node.js للتحقق من المنطق.

## التشغيل المحلي (الويب)

```bash
npm install
npm run dev
