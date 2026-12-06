# Backend منصة أكاديمية جيل جديد

هذه طبقة Backend أولية بين `platform.html` وقاعدة MySQL. تحتوي على مخطط علائقي وواجهات آمنة للإنجازات ورسائل أولياء الأمور والطلاب والتقارير والحضور.

## التشغيل المحلي

1. ثبّت Node.js 20+ وMySQL 8+.
2. أنشئ قاعدة البيانات:

```bash
mysql -u root -p < sql/schema.sql
```

3. انسخ ملف البيئة:

```bash
cp .env.example .env
```

4. عدّل `.env` وضع بيانات MySQL و`JWT_SECRET` عشوائيًا طويلًا.
5. ثبّت الحزم وشغّل الخادم:

```bash
npm install
npm run dev
```

6. اختبر الاتصال:

```text
GET http://localhost:4000/api/health
```

## الخطوة التالية

ينبغي إنشاء مستخدم مدير أولًا، ثم تعديل وظائف الواجهة الحالية مثل `getAchievementsData` و`saveAchievementsData` لتستعمل API بدل `localStorage`. لا تضع بيانات MySQL أو `JWT_SECRET` داخل `platform.html`.
