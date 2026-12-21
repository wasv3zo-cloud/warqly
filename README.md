# Warqly · ورقلي

**أدوات PDF عربية أولًا، تعمل على جهازك دون إنترنت.**
Offline, Arabic-first PDF toolkit for Windows: a desktop app (Electron) around a local
processing engine (FastAPI + PyMuPDF/pikepdf/Ghostscript/Tesseract) and a Next.js interface.

## الأدوات (27)
- **ترتيب وتحرير:** دمج، تقسيم، حذف/استخراج/ترتيب الصفحات، تدوير، ترقيم، علامة مائية، تعديل، قص، تعبئة النماذج
- **تحويل:** صور ↔ PDF، Office إلى PDF، PDF إلى Word / Excel / PowerPoint / JPG / PDF/A، HTML إلى PDF
- **تحسين وحماية:** ضغط، حماية، فك القفل، OCR (عربي/إنجليزي)، إصلاح، توقيع، تنقيح، مقارنة ملفين

## في سطح المكتب
- قائمة دائرية بجانب الساعة: انقر لفتح أداة، أو أفلت ملفًا لمعالجته فورًا
- «ورقة» في الزر الأيمن على ملفات PDF وOffice تفتح القائمة نفسها بما يناسب الملف
- لا اتصال خارجيًا: المحرّك محلي بمفتاح سري، والتطبيق ممنوع من الوصول إلى الإنترنت

## البنية
| المجلد | المحتوى |
|---|---|
| `web/` | الواجهة (Next.js، تصدير ثابت) والأدوات التي تعمل في المتصفح (pdf-lib) |
| `api/` | محرّك المعالجة (FastAPI) والأدوات الثقيلة والاختبارات |
| `desktop/` | غلاف Electron، القائمة الدائرية، `waraqa.nsi` للمثبّت، `pack_asar.py` |

## التشغيل للتطوير
```bash
cd api && pip install -r requirements.txt && python -m pytest
cd web && npm install && npm run export
# كل الأدوات في التطبيق الحقيقي، ثم فحص محتوى النواتج (على Linux)
ELECTRON=<path> xvfb-run node e2e/tools.cjs && python3 e2e/check.py && ELECTRON=<path> xvfb-run node e2e/quick.cjs
```

الترخيص: [AGPL-3.0](LICENSE).

> المستودع خاص حتى اكتمال المشروع.
