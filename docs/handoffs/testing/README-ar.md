# حالة بيئة testing

آخر تحديث: 3 ديسمبر 2026 بتوقيت الرياض. أوقات الإيصالات JSON بتوقيت UTC.

استكمال مراجعة الدمج وإصلاحات تفضيلات الإشعارات وRLS موثق في [مراجعة main](../2026-12-03-main-integration-review-ar.md). الترحيل الجديد مطبق على 55522 وVPS testing، ليصبح العدد 214؛ أعيد تشغيل القاعدة المحلية لهذه الاختبارات. أحدث نتيجة لهذه الجولة: 153 اختبار إشعارات و3 اختبارات ميزانية حيّة ناجحة، وTypeScript/ESLint وحزم Android/iOS ناجحة. فحص 01:14 الرياض أكد صحة API الإنتاج وtesting، واستمرار العزل، و2445 MiB رام متاحة. الجهاز وpush الحقيقي ما زالا غير متحققين.

فحص pgTAP الشامل اللاحق نجح: 2069 تأكيدًا في 75 ملفًا على قاعدة نظيفة مستقلة؛ و133 اختبار تقارير بعد إصلاح انقضاء الرصيد. نجح دخول مدير testing من المتصفح. شارة البيئة كانت «غير محددة»؛ التصحيح اجتاز 34 اختبار إعدادات/ترجمة/shell وTypeScript وESLint وبناء الصورة الجديدة. صورة `masarifi-testing-admin:20261203-environment-label` جاهزة محليًا ولم تُفعّل على VPS بعد؛ انتظار موافقة الوصول SSH المؤقت لنقلها. أُوقفت الحاوية المحلية 55522 مرة أخرى بعد اكتمال الاختبارات، مع حفظ قواعدها. Metro testing باقٍ على 8098، وبناء Expo ما زال IN_QUEUE.

## المنجز فعليًا

- العمل في `D:/Masarifi-testing` على `codex/testing-environment`؛ مصدر ت٥ وت٦ هو `a672cef3` مع إصلاح العامل أدناه. لم يحصل push أو دمج أو نشر للمتاجر.
- أُوقفت 22 حاوية قديمة إجمالًا: 4 واجهات داشبورد، ثم 3 APIs غير موجّهة، ثم 15 واجهة staging وافق المستخدم على استبدالها. لم تُحذف الحاويات أو صورها أو بياناتها، ويمكن الرجوع إليها. روابط staging القديمة المرتبطة بالخدمات المتوقفة لم تعد واجهات اختبار صالحة.
- الرام المتاحة ارتفعت من 1430 MiB قبل الدفعات إلى 3783 MiB بعد التنظيف. بعد تشغيل testing واستقرار فاحص الفيروسات كانت نحو 2440 MiB في إيصال 3 ديسمبر. القياسات لحظية، ولا يوجد قياس CPU قبل/بعد يصلح لإثبات نسبة توفير ثابتة.
- احتُفظ بعمّال الإنتاج والخدمات المشتركة، ومنها `masarifi-staging-clamav-1` رغم اسمها. قواعد الاستعادة القديمة الصغيرة محفوظة؛ إذ لا يكفي `docker start` لإعادتها بأمان. المساحة الحرة 59 GiB، ولم يُنفّذ prune.
- سبع خدمات testing تعمل: API، worker، PostgreSQL، storage، admin، ClamAV، Mailpit. الشبكات والبيانات والمفاتيح مستقلة. قاعدة جديدة من 213 migration والـreference seed، من دون نسخ بيانات عملاء الإنتاج.
- [API testing](https://api.testing.masarifiratibi.com/health/ready) أعاد 200، و[داشبورد testing](https://admin.testing.masarifiratibi.com/) يعيد التوجيه للدخول على Clerk testing. شهادة HTTPS مستقلة باسم `masarifi-testing`.
- Clerk جديد اسمه `testing`، app `app_3MvZRM9Wx54qTDaMy8Pl4KMFjQ2`، instance `ins_3MvZRQTDZBWxOjRy2sj6f0vnMdJ`، domain `trusty-possum-8961.clerk.accounts.dev`. المفاتيح الخاصة خارج Git ولم تُعرض.
- حساب الإدارة الذي حدده المستخدم أُنشئ وأُسنِد إليه super-admin بإجراء bootstrap الرسمي مرة واحدة. الحساب التجريبي العادي منفصل. التحقق الفعلي: `/api/v1/me` أعاد 200 للحسابين؛ `/api/v1/admin/access/me` أعاد 200 للمالك و403 للحساب العادي. جلسات الفحص المؤقتة أُلغيت، ودور bootstrap المؤقت حُذف.
- إعداد جلسة Clerk هو `{"role":"authenticated"}`. صلاحية الإدارة تُحسم في قاعدة testing، وليست في هذا claim.
- Webhook testing مستقل على `/webhooks/clerk`؛ وصلت أحداث `user.updated` حقيقية من Clerk واتعالجت في القاعدة. ظهرت محاولات مرفوضة قبل تركيب التوقيع الفعلي؛ لا تُحسب نجاحًا. الإيصال يسجل الأحداث المعالجة.
- وصل بريد SMTP تجريبي فعلي إلى Mailpit عبر STARTTLS موثّق. الصندوق داخل شبكة البيانات المعزولة، بلا forwarding خارجي. هذا إثبات التقاط داخلي، وليس وصولًا إلى Gmail.
- مشروع Expo مستقل `masarifi-testing` ومعرفه `78f95826-2901-4e4d-abcc-c479c8595d18`. مشروع Firebase مستقل `masarifi-testing`، رقم `21826298797`، على Spark المجانية بلا Analytics أو Gemini.
- هوية Android/iOS الجديدة `com.masarifi.mobile.testing`، scheme `masarifi-testing`، الاسم «نسخة الاختبار». إعداد Firebase الإنتاج وExpo الإنتاج محفوظان في مساراتهما الأصلية. OTA غير مفعّل للاختبار.
- صُحّح رابط رجوع Google ليفتح `masarifi-testing://sso-callback`، وصُحّح استقبال الرابط في Router وتنظيف معاملاته. اختبار الانحدار فشل قبل الإصلاح ونجح بعده. هذه الإضافة ومسار إتمام حذف الحساب أتيا بعد رفع بناء development client إلى Expo؛ يُحمّلان من Metro الحالي، ولا يُنسبان لحزمة JavaScript ثابتة داخل APK المرفوع.
- بعد موافقة المستخدم، أُنشئ حساب `testing-expo-fcm@masarifi-testing.iam.gserviceaccount.com` بدور Firebase Cloud Messaging API Admin داخل testing فقط. أكد EAS ربط مفتاحه بـ`com.masarifi.mobile.testing` كـFCM V1 داخل مشروع Expo testing؛ المفتاح خارج Git ولم يُعرض. هذا يثبت إعداد الإرسال، ولا يثبت وصول push للجهاز.

## حدود العزل والموارد

العزل بين الخدمات والهوية والبيانات والملفات والشبكات. نفس VPS ونواة النظام وDocker وNginx مشتركة؛ هذه ليست آلة افتراضية ثانية. لذلك group `masarifi-testing.slice` محدود بـMemoryHigh=2304M وMemoryMax=3G وCPUQuota=75% (0.75 نواة من نواتين)، مع حدود إضافية لكل حاوية وسجلات محدودة الحجم. لا تُجرى اختبارات ضغط غير محدودة على هذا الخادم.

قاعدة testing بلا منفذ منشور. اتصالات API/worker لها logins مستقلة غير superuser وغير bypass-RLS، وTLS verify-full. التخزين وSMTP لهما CA خاص بالاختبار، والتحقق من الشهادات مفعّل. API/Admin منشوران محليًا على 3200/3201 ويخرجان عبر HTTPS؛ لا تعرّض قاعدة البيانات أو صندوق البريد للإنترنت. منفذ Mailpit 3202 المكتوب في compose لا يعمل فعليًا مع الشبكة الداخلية الحالية؛ فحص الصندوق يتم من الخادم عبر عنوان الحاوية الداخلي وبمصادقة.

## الملفات التشغيلية

- `/opt/masarifi-testing/compose.yml` و`.env`: صور التشغيل الخاصة بـtesting.
- `/etc/masarifi/testing/`: env والأسرار والشهادات الخاصة. لا تستخدم `docker inspect` لطباعة env ولا تنسخ هذه الملفات للتقارير.
- `/srv/masarifi-testing/`: postgres، files، clamav، mail، acme.
- `/etc/nginx/sites-available/masarifi-testing.conf`: نطاقا testing فقط. بصمات ملفات Nginx السابقة محفوظة ومقارنتها نجحت.
- `ops/testing/verify-runtime.py`: فحص قراءة للعزل والصحة والموارد دون طباعة أسرار.
- تجديد leaf certificates الداخلي يوميًا بواسطة `masarifi-testing-tls.timer`، يبدأ التجديد عند بقاء أقل من 21 يومًا. تم تثبيت السكربت وتشغيله؛ الشهادات لا تحتاج تجديدًا حاليًا. CA نفسه مدته سنة، ويلزم تدويره بخطة قبل انتهائه؛ السكربت يرفض التجديد عندما تقل صلاحية CA عن 100 يوم.
- Let's Encrypt يستخدم certbot وdeploy hook خاصًا بشهادة testing لاختبار Nginx ثم reload. شهادته الحالية تنتهي 2 مارس 2027. لم تُنفّذ محاكاة تجديد حقيقية بعد.
- لا تشغّل الحاوية المتوقفة `masarifi-testing-db-bootstrap` مع قاعدة testing الحالية؛ تستخدم نفس مجلد بيانات testing.

إيقاف testing فقط عند الحاجة:

```sh
docker compose --project-directory /opt/masarifi-testing stop
```

إعادتها بنفس الصور والإعدادات:

```sh
docker compose --project-directory /opt/masarifi-testing up -d
```

لا تستخدم `down -v` أو `docker system prune`. ملفات provisioning الخاصة بالدورة الأولى ليست سكربت إعادة ضبط قابلاً للتشغيل عشوائيًا على قاعدة حية.

## إصلاح اكتُشف بالتشغيل

العامل كان يفشل في claim مرفقات الدعم لأن `masarifi_worker` ليس له USAGE على `extensions`. تغير الاستدعاء إلى `pg_catalog.gen_random_uuid()`؛ لم تُوسّع صلاحيات العامل. أُضيف اختبار حي يثبت غياب صلاحية extensions، وصحة claim، ومنع claim المزدوج، ورفض fencing token الخاطئ وقبول الصحيح. أضيف تعريف TypeScript لحقل `budget_threshold` المستخدم بالفعل.

الصورة الحالية للـAPI/worker/storage: `masarifi-testing-backend:20261202-attachment-fix`، image ID `sha256:e016fc383786f7229499c01f4f7e31db1e1f05068307b6e6b4154475027ab8d9`. صورة الإدارة `masarifi-testing-admin:20261202`، image ID `sha256:78f42c7da0f0972b7c3f7af6dc9cdda62c9133a71c057cf30f76c04b81550503`. هذه صور مبنية من نسخة العمل وليست إصدار إنتاج مؤهلاً أو منشورًا.

## أدلة التحقق والمتبقي

- 15 اختبار إعدادات الإدارة ناجح وTypeScript للإدارة ناجح.
- 12 اختبار دعم حي ناجح على قاعدة محلية مؤقتة 55522 بعد استخدام دور مشغل الاختبارات الصحيح `supabase_admin`. محاولة التشغيل بدور postgres فشلت في صلاحيات تهيئة الاختبارات؛ لم تكن فشلًا في خادم testing، ولم تُوسّع صلاحيات runtime لعلاجها.
- 21 اختبار سياسات بناء/Firebase و73 اختبار runtime للموبايل ناجحة، بما فيها توجيه إتمام حذف الحساب إلى API testing. TypeScript والفحص المحدد بـESLint للموبايل ناجحان.
- 96 اختبار تسجيل الدخول وروابط الرجوع ودخول iOS Shortcuts ناجحة بعد إضافة scheme الاختبار؛ TypeScript وESLint للملفات المتأثرة ناجحان.
- فحص SQL لعتبات الميزانية والنقل والتجاهل والتعارض نجح على قاعدة testing المنشورة نفسها، ببيانات اصطناعية داخل transaction انتهت بـROLLBACK. كذلك أعاد مسار تفضيلات الإشعارات HTTP 200 للحسابين بجلسات Clerk testing حقيقية أُلغيت بعد الفحص. هذا تحقق خادم، وليس مشاهدة UI أو push.
- export Android وiOS نجحا مرة أخرى بعد إصلاح روابط الدخول. هذا تحقق حزم JavaScript، وليس اختبارًا على جهاز iPhone أو توقيعًا لتطبيق Apple.
- بناء Android التجريبي `61c1153f-13e5-4328-a096-9611a28b060b` على مشروع Expo الجديد قيد الانتظار. ملف testing الحالي development client يحتاج Metro عند التشغيل.
- صفحة Expo أكدت `Free Tier Queue` بلا وقت انتهاء ظاهر؛ لا يوجد APK جاهز للتثبيت بعد. التعديلات محفوظة محليًا في `92d12223`، ولم تُرفع إلى GitHub.
- لم يُثبت بعد UI داخل الداشبورد بعد تسجيل المالك من المتصفح، ولا APK على Redmi، ولا push حقيقي، ولا رحلات ت٥/ت٦ على الجهاز. هذه الحدود تمنع وصف كل شيء بأنه مكتمل أو جاهز للدمج.
- لا توجد مفاتيح AI/voice خارجية مستقلة مهيأة؛ لم تُنقل مفاتيح الإنتاج. اختبارات هذه الخدمات الخارجية تحتاج موارد testing مستقلة.
- Apple signing/APNs testing لم يُجهّزا بعد.
- الالتقاط التلقائي للمحتوى المالي في Android محصور حاليًا بالحزمتين الأصليتين في `supportsFinancialContentCapture`؛ وiOS Bank SMS يشترط API الإنتاج. لا تعتبر هذه المسارات مؤهلة لـtesting، ولا تُوجّهها للإنتاج لتجاوز القيد. فحص ت٥/ت٦ يستخدم إدخالات اختبارية يدوية.

تشغيل Metro من نسخة العمل: `cd D:/Masarifi-testing/apps/mobile` ثم `node scripts/testing-local.mjs start`. يستخدم المنفذ 8098 ويفرض API ومفتاح Clerk العام الخاصين بـtesting مع `EXPO_NO_DOTENV=1`. يحتاج Redmi إلى `adb -s f66a40694eca reverse tcp:8098 tcp:8098` ثم فتح development client الخاص بـtesting. لا تثبّت APK على `com.masarifi.mobile`؛ هذه حزمة التطبيق الأصلية.

بعد فحوص الخادم أزيلت قواعد SSH المؤقتة الخاصة بهذه المهمة فقط، وأوقفت مؤقتات إزالتها. قواعد الوصول الدائمة محفوظة. قاعدة الاختبارات المحلية `supabase_db_masarifi-testing-baseline` على 55522 أُوقفت بعد الاختبارات؛ بياناتها محفوظة، ولم تتغير قاعدة 55422 السابقة. خدمات testing السبع على الـVPS ما زالت تعمل.

قرارات ت٥/ت٦ الثلاثة المعلّقة لم تتغير: hideBalances، توقيت/إيميل الملخص الأسبوعي، وكتابة GET category-alerts.

الإيصالات: [آخر تشغيل وعزل](2026-12-03-runtime-receipt.json)، [تشغيل سابق](2026-12-02-runtime-receipt.json)، [3 APIs](2026-12-02-cleanup-apis-receipt.json)، [15 واجهة staging](2026-12-02-staging-retired-receipt.json). المستندات المؤرخة السابقة تحفظ الحالة التاريخية قبل الاستكمال؛ هذه الصفحة هي الحالة الحالية.
