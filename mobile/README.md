# هيبة الصحراء — حزمة iOS

هذه حاوية iOS فعلية بملفات اللعبة المضمّنة محليًا، مبنية باستخدام Capacitor **9.0.0**. لا تفتح موقع Vercel عند التشغيل، ولا تحمل `server.url` أو رمز دخول أو مفتاح توقيع. محرك اللعبة ما زال Three.js/WebGL داخل WKWebView؛ وجود تطبيق مستقل لا يثبت تحسن الأداء.

## إعداد وبناء المصدر

تحتاج Node.js 24 أو أحدث. نفّذ من جذر المستودع:

```sh
npm --prefix game ci
npm --prefix game run build
npm --prefix mobile ci
npm --prefix mobile run ios:sync
npm --prefix mobile run verify
```

يبني أمر `game` المصدر مرة واحدة. `ios:sync` يولّد أيقونة التطبيق من أصلها المحفوظ في المستودع، ويتحقق من البناء، وينسخ حزمة اللعب إلى `mobile/www` ثم إلى مشروع iOS. يمنع التغليف الأصول الناقصة والروابط الخارجية في بيان الأصول، ويستبعد تسجيلات المراجعة وملفات إعداد الاستضافة. تبقى الملفات الناتجة خارج Git؛ يُعاد توليدها من المصدر عند كل بناء.

تتضمن الحزمة تراخيص اللعبة الأصلية و`NATIVE_THIRD_PARTY_NOTICES.txt` لترخيص Capacitor المرفق.

لربط ختم البناء بالالتزام في CI، مرّر `GIT_COMMIT_SHA` إلى بناء اللعبة وأوامر التغليف. إذا وُجد المتغير، يرفض التغليف ختمًا مختلفًا. يُكتب فهرس الملفات وبصماتها في `mobile/artifacts/pack-report.json`.

## المشروع الأصلي

- المشروع: `mobile/ios/App/App.xcodeproj`.
- الـscheme المشترك: `App`، والمنتج `App.app`.
- الحزم الأصلية عبر Swift Package Manager من `mobile/node_modules/@capacitor/ios`؛ لا يلزم CocoaPods.
- الحد الأدنى المستهدف iOS 16؛ بناء Capacitor 9 يحتاج Xcode 27 أو أحدث على macOS.
- معرّف التطبيق المبدئي: `com.salmmmmz.haybatalsahra`. لا يمثل حجزًا في حساب Apple. ثبّته قبل أول توزيع؛ تغييره لاحقًا ينشئ تطبيقًا ومخزن حفظ منفصلين.
- أصل التخزين المحلي ثابت: `capacitor://localhost`. لا تغير hostname أو scheme ولا تمسح بيانات WKWebView عند التحديث.
- الآيفون يعمل أفقيًا في الاتجاهين. يُطلب إخفاء شريط الحالة ومؤشر الشاشة الرئيسية أثناء اللعب؛ ظهور مؤشرات النظام النهائي بيد iOS. مساحات الأمان داخل اللعبة محفوظة.

## بناء محاكي بلا توقيع

على macOS/Xcode، بعد أوامر التجهيز أعلاه:

```sh
xcodebuild -project mobile/ios/App/App.xcodeproj -scheme App \
  -configuration Debug -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath mobile/.build/simulator \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO build
```

الناتج `mobile/.build/simulator/Build/Products/Debug-iphonesimulator/App.app` خاص بالمحاكي؛ **ليس ملفًا يمكن تثبيته على آيفون المالك**. لا يحاول هذا المسار توقيع التطبيق أو نشره أو إرساله إلى TestFlight.

## ما يلزم قبل تسليم TestFlight

حساب Apple Developer يملكه المالك، ومعرّف تطبيق مسجل، وسجل App Store Connect، وشهادة وملف تهيئة أو توقيع تلقائي في بيئة macOS مصرح بها. تُدار بيانات التوقيع في خدمة البناء الآمنة؛ لا توضع في المصدر. يلزم بناء Release لأجهزة iPhone، ثم أرشفته وتوقيعه ورفعه واختباره عبر TestFlight.

التحديثات تُثبت من TestFlight، ولا يؤدي تحديث موقع الويب إلى تحديث ملفات التطبيق المثبت. قبل مواصلة التقدم داخل التطبيق انقل رمز حفظ القصة ورمز حفظ العالم كلًا على حدة من مكان الحفظ السابق. لا يفترض هذا المشروع وجود نقل تلقائي من Safari.

## الأيقونة والفحص

أيقونة iOS بحجم 1024×1024، RGB بلا قناة شفافية، مشتقة من `app/public/favicon.png` الأصلي غير المكمّم إلى لوحة ألوان. الأصل الحالي 192×192؛ رفع المقاس يحقق متطلب الحزمة ويحافظ على الرسم، ولا يضيف تفاصيل فنية جديدة. يمكن إعادة إنتاجها بأمر `npm --prefix mobile run icon` بعد تجهيز حزم `game`.

`verify` يفحص الحزمة المنسوخة، وتطابق كل ملفات اللعب بين `www` والمشروع الأصلي، وبيان الأصول، والأيقونة والاتجاه والـscheme. نجاحه لا يثبت بناء Xcode أو توقيعًا أو تثبيتًا أو جودة الصوت والأداء على جهاز فعلي.

المراجع الرسمية: [تجهيز Capacitor](https://capacitorjs.com/docs/getting-started/environment-setup)، [iOS](https://capacitorjs.com/docs/ios)، [TestFlight](https://developer.apple.com/testflight/).
