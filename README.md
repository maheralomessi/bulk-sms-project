# تطبيق الإرسال الجماعي للرسائل النصية 📱

تطبيق React Native / Expo لإرسال رسائل SMS إلى جهات الاتصال على دفعات (٨٠٠ جهة اتصال لكل دفعة) بدون تكرار، مع تصفية حسب الدولة.

## المميزات
- ✅ قراءة جهات الاتصال من الجهاز
- ✅ تصفية حسب ١٩ دولة (اليمن، السعودية، الإمارات، مصر، …)
- ✅ إرسال رسالة واحدة لدفعة ٨٠٠ جهة اتصال عبر تطبيق الرسائل في الجهاز
- ✅ شريط تقدم + Bento إحصائيات + إعادة تعيين
- ✅ حفظ التقدم محلياً (AsyncStorage) بدون تكرار بين الدفعات
- ✅ واجهة عربية RTL أنيقة

## البنية
```
/
├── frontend/              # تطبيق Expo / React Native
│   ├── app/
│   │   ├── index.tsx      # شاشة التطبيق الوحيدة
│   │   └── _layout.tsx
│   ├── app.json           # إعدادات Expo + أذونات Android/iOS
│   ├── eas.json           # إعدادات EAS Build
│   ├── package.json
│   └── .env               # EXPO_PACKAGER_HOSTNAME, EXPO_PUBLIC_BACKEND_URL
├── backend/               # FastAPI (غير مستخدم حالياً لهذا التطبيق)
├── .github/workflows/
│   └── build-android.yml  # GitHub Actions لبناء APK تلقائياً
└── README.md
```

---

## 🚀 طرق الحصول على APK

### الطريقة ١: GitHub Actions تلقائياً (موصى به)

هذه الطريقة تبني APK تلقائياً عند دفع الكود لـ GitHub.

#### خطوات الإعداد (مرة واحدة فقط)

1. **ادفع المشروع إلى GitHub** عبر زر "Save to Github" في واجهة Emergent.

2. **احصل على Expo Access Token:**
   - افتح: https://expo.dev/settings/access-tokens
   - اضغط **Create token** → سمِّه مثلاً `github-actions`
   - انسخ التوكن (يظهر مرة واحدة فقط).

3. **أضف التوكن كـ Secret في مستودع GitHub:**
   - افتح الريبو → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**
   - **Name:** `EXPO_TOKEN`
   - **Value:** الصق التوكن الذي نسخته

4. **شغّل البناء:**
   - من تبويب **Actions** في الريبو → اختر **Build Android APK** → اضغط **Run workflow**
   - أو ادفع أي تعديل على مجلد `frontend/` وسيبدأ البناء تلقائياً

5. **حمّل APK:**
   - بعد انتهاء الـ workflow، افتح: https://expo.dev → مشاريعي → `bulk-sms-app` → **Builds**
   - اضغط **Download** على آخر build.

---

### الطريقة ٢: محلياً على جهازك

#### المتطلبات
- Node.js 20+
- Yarn
- حساب Expo مجاني

#### خطوات
```bash
# 1) استنسخ الريبو
git clone <your-github-repo-url>
cd <repo>/frontend

# 2) ثبّت الحزم
yarn install

# 3) سجّل الدخول لحسابك على Expo
npx eas login

# 4) اربط المشروع (أول مرة فقط)
npx eas init

# 5) ابنِ APK
npx eas build --platform android --profile preview
```

بعد ~١٠ دقائق ستحصل على رابط تحميل APK مباشر.

---

### الطريقة ٣: بناء محلي كامل (بدون Expo Cloud)

إذا كان لديك Android Studio + Android SDK مثبّت:
```bash
cd frontend
yarn install
npx expo prebuild --platform android
cd android
./gradlew assembleRelease
```
ملف APK سيكون في: `android/app/build/outputs/apk/release/app-release.apk`

---

## التثبيت على الهاتف
1. انقل ملف APK إلى هاتف أندرويد.
2. افتحه وسيطلب منك السماح بالتثبيت من مصادر غير معروفة — فعّل الخيار.
3. بعد التثبيت شغّل التطبيق واسمح بأذونات جهات الاتصال + الرسائل.

## الطور التطويري (Expo Go)
لتجربة سريعة بدون بناء:
```bash
cd frontend
yarn install
yarn start
```
امسح QR من تطبيق **Expo Go** على هاتفك.

---

## الرخصة والحقوق
تصميم وبرمجة: **المهندس / ماهر العميسي**
📱 واتساب: +967 777 763 642
