<p align="center"><img src="docs/banner.png" alt="ورقلي — أدوات PDF عربية أولًا، على جهازك دون إنترنت" width="100%"></p>

<p align="center">
  <img alt="Windows 10 / 11" src="https://img.shields.io/badge/Windows-10%20%7C%2011-0F6B55">
  <img alt="الإصدار 1.6.3" src="https://img.shields.io/badge/version-1.6.3-0F6B55">
  <img alt="27 أداة" src="https://img.shields.io/badge/tools-27-F2C14E">
  <a href="LICENSE"><img alt="AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-5B6B65"></a>
</p>

<div dir="rtl">

**ورقلي** تطبيق لويندوز يجمع 27 أداة لملفات PDF. صُمّم للعربية أولًا، ويعمل كله على جهازك: لا حساب، ولا رفع ملفات، ولا إنترنت.

## العربية سليمة بعد التحويل

يعيد ورقلي بناء النص العربي من الحروف المرسومة في الصفحة، فيبقى ترتيب الكلمات والتشكيل واللام ألف صحيحًا، ومعها الجداول والألوان والترويسة والتذييل. (خط النستعليق غير مدعوم بعد.)

<img src="docs/pdf-to-word.png" alt="تقرير عربي قبل التحويل إلى Word وبعده" width="100%">

## من الزر الأيمن مباشرة

اضغط بالزر الأيمن على ملف PDF أو Word أو PowerPoint أو Excel، واختر «ورقلي». تفتح قائمة دائرية فيها ما يناسب ملفك فقط، ويُحفظ الناتج بجانب الأصل. وتفتحها أيضًا أيقونة ورقلي بجانب الساعة أو الاختصار <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>W</kbd>.

<img src="docs/menu.png" alt="القائمة الدائرية لخدمات PDF" width="70%">

## الأدوات

| ترتيب وتحرير | تحويل | تحسين وحماية |
|---|---|---|
| دمج وتقسيم | PDF ⇄ Word | ضغط |
| حذف الصفحات واستخراجها وترتيبها | PDF ⇄ Excel | حماية وفك القفل |
| تدوير وقص | PDF ⇄ PowerPoint | تعرّف ضوئي على النص (OCR) |
| ترقيم وعلامة مائية | PDF ⇄ صور | توقيع |
| تعديل وتعبئة النماذج | HTML إلى PDF، وPDF/A | تنقيح ومقارنة وإصلاح |

> تحويل ملفات Office إلى PDF يستخدم Microsoft Office المثبّت على الجهاز، أو [LibreOffice](https://www.libreoffice.org) المجاني.

<img src="docs/home.png" alt="الشاشة الرئيسة" width="100%">

## الخصوصية

- تُعالَج الملفات على جهازك، وتُحذف النسخ المؤقتة تلقائيًا.
- المحرّك المحلي لا يقبل أي طلب دون مفتاح سري يتغيّر مع كل تشغيل.
- لا يتصل التطبيق بالإنترنت، ومتصفحه الداخلي ممنوع من ذلك.

## للمطورين

| المجلد | المحتوى |
|---|---|
| `web/` | الواجهة: Next.js بتصدير ثابت، والأدوات التي تعمل داخل الصفحة |
| `api/` | محرّك المعالجة: FastAPI مع PyMuPDF وpikepdf وGhostscript وTesseract |
| `desktop/` | غلاف Electron والقائمة الدائرية وشاشة البداية والمثبّت `warqly.nsi` |
| `e2e/` | تشغيل الأدوات كلها في التطبيق الحقيقي وفحص محتوى النواتج |

</div>

```bash
cd api && pip install -r requirements.txt && python -m pytest
cd web && npm install && npm run export
ELECTRON=<path> xvfb-run node e2e/tools.cjs && python3 e2e/check.py && ELECTRON=<path> xvfb-run node e2e/quick.cjs
```

<div dir="rtl">

بيئة تشغيل ويندوز (Python وTesseract وGhostscript) ليست في المستودع بعد، لذلك لا يُبنى المثبّت منه وحده حتى الآن.

الترخيص: [AGPL-3.0](LICENSE).

</div>
