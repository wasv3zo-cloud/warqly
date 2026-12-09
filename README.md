# ورقة (Waraqa) — منصة أدوات PDF

| المرحلة | الحالة |
|---|---|
| 1. الواجهة و7 أدوات تعمل في المتصفح | ✅ |
| 2. الخلفية و4 أدوات تعمل على الخادم | ✅ |
| 3. OCR بالعربية وPDF إلى Word | ✅ |

**أدوات المتصفح (لا يُرفع الملف):** دمج، تقسيم، حذف صفحات، تدوير، صور إلى PDF، ترقيم، علامة مائية.
**أدوات الخادم (تُحذف الملفات خلال ساعة):** ضغط PDF، Office إلى PDF، حماية بكلمة مرور، فك القفل، التعرف الضوئي (OCR)، PDF إلى Word.

---

## تطبيق سطح المكتب (يعمل دون إنترنت)

الواجهة نفسها داخل تطبيق Electron، ومعها محرّك المعالجة (Python) وTesseract وGhostscript، فكل الأدوات تعمل على الجهاز دون اتصال. أداة Office إلى PDF تستخدم LibreOffice إن كان مثبّتاً.

### بناء المثبّت (مرة واحدة، على ويندوز)

1. ثبّت على جهاز البناء: Python، وNode.js، وTesseract (مع العربية)، وGhostscript 64-bit.
2. انقر نقراً مزدوجاً على **`build-windows.bat`**.
3. الناتج: `desktop\dist\Waraqa-Setup-1.0.0.exe` — هذا ما توزّعه؛ من يثبّته لا يحتاج شيئاً آخر.

### كيف يعمل التطبيق

```
desktop/src/main.js      يختار منفذين محليين، يعرض الواجهة من web/out، يشغّل محرّك المعالجة ويوقفه عند الإغلاق
desktop/src/preload.js   يخبر الواجهة أنها داخل التطبيق وبعنوان المحرّك (window.waraqa)
api/desktop_entry.py     نقطة تشغيل المحرّك المجمّع؛ يتوقف تلقائياً إن أُغلق التطبيق أو تعطّل
api/waraqa-api.spec      وصفة PyInstaller لتجميع المحرّك
```

كل شيء يستمع على `127.0.0.1` فقط، والملفات المؤقتة تُحذف عند كل تشغيل وبعد 15 دقيقة.

> **الترخيص:** التطبيق يوزّع Ghostscript وPyMuPDF (رخصة AGPL)، لذا يُوزَّع التطبيق نفسه بـAGPL-3.0 مع إتاحة شيفرته المصدرية.

---

## التشغيل على ويندوز للتطوير

1. ثبّت **Python** من python.org (فعّل خيار *Add to PATH*) و**Node.js LTS** من nodejs.org.
2. انقر نقراً مزدوجاً على **`start-windows.bat`**.
   - أول مرة يثبّت كل شيء (بضع دقائق)، ثم يفتح نافذتين: الخادم والموقع.
   - يفتح المتصفح على `http://localhost:3000/ar`.
3. للإيقاف: أغلق النافذتين.

### برامج إضافية لأداتين فقط

| الأداة | تحتاج | التنزيل |
|---|---|---|
| ضغط PDF | Ghostscript | ghostscript.com → *Ghostscript AGPL Release* (64-bit) |
| Office إلى PDF | LibreOffice | libreoffice.org |
| OCR (ونص الصفحات الممسوحة في PDF إلى Word) | Tesseract | github.com/UB-Mannheim/tesseract/wiki — عند التثبيت افتح *Additional language data* وفعّل **Arabic** |

أداة PDF إلى Word تعمل بدون Tesseract أيضاً؛ الصفحات الممسوحة تُدرج حينها صوراً.

ثبّتهما بالإعدادات الافتراضية ثم أعد تشغيل نافذة الخادم؛ يكتشفهما تلقائياً.
الحماية وفك القفل لا تحتاجان شيئاً. لمعرفة الأدوات المتاحة على جهازك افتح `http://localhost:8000/health`.

---

## التشغيل الكامل بـDocker (للإنتاج)

```bash
docker compose up --build        # http://localhost:3000
```

يشغّل: الموقع، الخادم، عامل Celery، PostgreSQL، Redis، MinIO. غيّر كلمات المرور في `docker-compose.yml` قبل النشر.

---

## البنية

```
api/                         الخلفية (Python / FastAPI)
├─ app/main.py               مسارات الـAPI
├─ app/processing.py         تنفيذ المهمة: تنزيل المدخلات ← تشغيل الأداة ← حفظ الناتج
├─ app/tools/                أداة لكل ملف: compress, office, security, ocr, pdf_to_word
│  └─ arabic_text.py         إعادة بناء السطر العربي من مواضع الحروف (ترتيب، لام-ألف، أرقام)
├─ app/storage.py            قرص محلي أو MinIO/S3 بالواجهة نفسها
├─ app/db.py                 جداول tasks و task_files
├─ app/cleanup.py            حذف المهام المنتهية
├─ app/worker.py             عامل Celery (في Docker فقط)
└─ tests/                    اختبارات pytest
web/                         الواجهة (Next.js) — انظر التفاصيل أدناه
e2e/                         اختبارات المتصفح الشاملة (Playwright)
```

### وضعان للتشغيل بالكود نفسه

| | الوضع الخفيف (افتراضي) | وضع الإنتاج (Docker) |
|---|---|---|
| قاعدة البيانات | SQLite | PostgreSQL |
| الملفات | مجلد `api/data` | MinIO |
| المعالجة | خيوط داخل الخادم | عمّال Celery عبر Redis |

يتحدد الوضع بمتغيرات البيئة (`DATABASE_URL`, `STORAGE`, `REDIS_URL`) — انظر `api/app/config.py`.

### رحلة الملف في أدوات الخادم

1. `POST /tasks` — إنشاء مهمة، ورقمها العشوائي هو مفتاح الوصول إليها.
2. `POST /tasks/{id}/files` — رفع الملف (يُفحص النوع والحجم ومحتوى PDF الفعلي).
3. `POST /tasks/{id}/process` — بدء المعالجة بالخيارات.
4. `GET /tasks/{id}` — متابعة الحالة.
5. `GET /tasks/{id}/download` — تنزيل الناتج.
6. `DELETE /tasks/{id}` — حذف فوري، وإلا يُحذف تلقائياً بعد ساعة.

### إضافة أداة خادم جديدة

1. ملف في `api/app/tools/` يعرّف `ServerTool` (الامتدادات، الحدود، الخيارات، دالة التنفيذ).
2. سجّله في `api/app/tools/__init__.py`.
3. أضف مدخلاً بـ`runsOn: "server"` في `web/src/lib/tools.ts`، وخياراته في `ToolOptions.tsx` إن وجدت.

---

## الاختبارات

```bash
cd api && pip install -r requirements-dev.txt && pytest          # 11 اختباراً
cd e2e && node mk.mjs && node run.cjs && node server.cjs && node arabic.cjs
xvfb-run node desktop.cjs   # يشغّل تطبيق سطح المكتب ويجرّب 4 أدوات           # عبر المتصفح، تحتاج الخادم والموقع شغّالين
```
