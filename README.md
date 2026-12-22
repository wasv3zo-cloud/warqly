<p align="center"><img src="docs/banner.png" alt="ورقلي: أدوات PDF عربية أولًا، على جهازك. 27 أداة، دون إنترنت، دون حساب" width="100%"></p>

<p align="center">
  <img alt="Windows 10 / 11" src="https://img.shields.io/badge/Windows-10%20%7C%2011-0F6B55?style=flat-square">
  <img alt="الإصدار 1.6.3" src="https://img.shields.io/badge/version-1.6.3-0F6B55?style=flat-square">
  <img alt="يعمل دون إنترنت" src="https://img.shields.io/badge/offline-100%25-F2C14E?style=flat-square">
  <a href="LICENSE"><img alt="الترخيص AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-5B6B65?style=flat-square"></a>
</p>

<p align="center" dir="rtl">
  <a href="#demo">شاهده يعمل</a> ·
  <a href="#arabic">العربية</a> ·
  <a href="#tools">الأدوات</a> ·
  <a href="#privacy">الخصوصية</a> ·
  <a href="#install">التثبيت</a> ·
  <a href="#dev">للمطورين</a> ·
  <a href="#english">English</a>
</p>

<div dir="rtl">

**ورقلي** تطبيق لويندوز يجمع 27 أداة لملفات PDF في مكان واحد. صُمّم للعربية أولًا، ويعمل كله على جهازك.

<h2 id="demo">من الزر الأيمن مباشرة</h2>

اضغط بالزر الأيمن على ملف PDF أو Word أو PowerPoint أو Excel واختر «ورقلي». تفتح قائمة دائرية فيها ما يناسب ملفك فقط، ويُحفظ الناتج بجانب الأصل.

<img src="docs/demo.gif" alt="عرض متحرك: الزر الأيمن على ملف PDF، ثم اختيار ضغط من القائمة الدائرية، فيصغر الملف من نحو 1 MB إلى 93 KB" width="100%">

وتفتح القائمة أيضًا من أيقونة ورقلي بجانب الساعة، أو بالاختصار <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>W</kbd>.

<h2 id="arabic">العربية سليمة بعد التحويل</h2>

يعيد ورقلي بناء النص العربي من الحروف المرسومة في الصفحة، فيبقى ترتيب الكلمات والتشكيل واللام ألف صحيحًا، ومعها الجداول والألوان والترويسة والتذييل.

<img src="docs/pdf-to-word.png" alt="تقرير عربي بصيغة PDF، وبجانبه الملف نفسه بعد تحويله إلى Word: النص والجدول والألوان كما هي" width="100%">

<h2 id="tools">27 أداة</h2>

| المجموعة | الأدوات |
|---|---|
| **ترتيب** | دمج · تقسيم · حذف الصفحات · استخراج الصفحات · ترتيب الصفحات |
| **تحرير** | تدوير · ترقيم الصفحات · علامة مائية · تعديل · قص · تعبئة النماذج |
| **تحويل** | من PDF إلى Word وExcel وPowerPoint وJPG وPDF/A<br>إلى PDF من Word وExcel وPowerPoint والصور وHTML |
| **تحسين** | ضغط · تعرّف ضوئي على النص (OCR) · إصلاح · مقارنة ملفين |
| **حماية** | كلمة مرور · فك القفل · توقيع · تنقيح |

<img src="docs/home.png" alt="الشاشة الرئيسة لتطبيق ورقلي" width="100%">

<h2 id="privacy">الخصوصية</h2>

<img src="docs/privacy.png" alt="ملفاتك لا تغادر جهازك: دون إنترنت، ودون حساب" width="100%">

- تُعالَج الملفات على جهازك، وتُحذف النسخ المؤقتة تلقائيًا.
- لا يتصل التطبيق بالإنترنت، ومتصفحه الداخلي ممنوع من ذلك.
- لا يقبل المحرّك المحلي أي طلب دون مفتاح سري يتغيّر مع كل تشغيل.

<h2 id="install">التثبيت</h2>

> [!NOTE]
> لم يُنشر المثبّت للعموم بعد. سيظهر في صفحة [الإصدارات](../../releases) عند إطلاقه.

1. نزّل `Warqly-Setup` من صفحة الإصدارات وشغّله. لا يحتاج صلاحيات المسؤول.
2. إن كان لديك إصدار سابق، فسيحذفه المثبّت ويُبقي إعداداتك.

**قبل أن تبدأ**

- المثبّت غير موقّع رقميًا بعد، لذلك قد يعرض ويندوز تحذيرًا عند تشغيله.
- تحويل ملفات Office إلى PDF يستخدم Microsoft Office المثبّت على جهازك، أو [LibreOffice](https://www.libreoffice.org) المجاني.
- خط النستعليق غير مدعوم بعد في التحويل إلى Word.

<h2 id="dev">للمطورين</h2>

| المجلد | المحتوى |
|---|---|
| `web` | الواجهة: Next.js بتصدير ثابت، والأدوات التي تعمل داخل الصفحة |
| `api` | محرّك المعالجة: FastAPI مع PyMuPDF وpikepdf وGhostscript وTesseract |
| `desktop` | غلاف Electron والقائمة الدائرية وشاشة البداية والمثبّت `warqly.nsi` |
| `e2e` | تشغيل الأدوات كلها في التطبيق الحقيقي وفحص محتوى النواتج |

</div>

```bash
cd api && pip install -r requirements.txt && python -m pytest
cd web && npm install && npm run export
ELECTRON=<path> xvfb-run node e2e/tools.cjs && python3 e2e/check.py && ELECTRON=<path> xvfb-run node e2e/quick.cjs
```

<div dir="rtl">

بيئة تشغيل ويندوز (Python وTesseract وGhostscript) ليست في المستودع بعد، لذلك لا يُبنى المثبّت منه وحده حتى الآن.

</div>

<h2 id="english">English</h2>

**Warqly** is an offline PDF toolkit for Windows 10 and 11, built Arabic-first, with an English interface too. It has 27 tools: merge, split, compress, sign, redact, OCR, and conversion to and from Word, Excel and PowerPoint. PDF to Word keeps Arabic word order, diacritics, tables and colours. Right-click a file to open the tools that fit it; the result is saved next to the original. Files never leave your computer, and there is no account.

<p align="center"><a href="LICENSE">AGPL-3.0</a></p>
