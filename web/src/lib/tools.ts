/**
 * Tool registry — the single source of truth for every tool on the site.
 *
 * The home grid, each tool page, its SEO metadata, the accepted file types and
 * the "next step" suggestions are all derived from this list. Adding a tool
 * means adding an entry here plus a processor in `lib/pdf/processors.ts`.
 */
import type { Locale } from "./i18n";

export type Category = "organize" | "optimize" | "convert" | "edit" | "security";

export type ToolSlug =
  | "merge-pdf"
  | "split-pdf"
  | "remove-pages"
  | "extract-pages"
  | "rotate-pdf"
  | "jpg-to-pdf"
  | "page-numbers"
  | "watermark"
  | "compress-pdf"
  | "office-to-pdf"
  | "protect-pdf"
  | "unlock-pdf"
  | "ocr-pdf"
  | "pdf-to-word"
  | "pdf-to-jpg"
  | "pdf-to-excel"
  | "repair-pdf"
  | "organize-pdf"
  | "sign-pdf"
  | "edit-pdf"
  | "crop-pdf"
  | "fill-form"
  | "redact-pdf"
  | "compare-pdf"
  | "pdf-to-pptx"
  | "pdf-to-pdfa"
  | "html-to-pdf"
  | "pdf-to-markdown"
  | "create-form"
  | "slides-handout"
  | "workflow";

interface ToolText {
  name: string;
  desc: string;
  action: string; // label of the main button, named after the verb
}

export interface Tool {
  slug: ToolSlug;
  category: Category;
  accept: string; // value for <input accept>
  multiple: boolean; // accepts several files
  minFiles: number;
  runsOn: "client" | "server"; // server tools go through the API (see lib/api.ts)
  next: ToolSlug[]; // suggested follow-up tools on the result screen
  text: Record<Locale, ToolText>;
}

const PDF = "application/pdf,.pdf";
const IMAGES = "image/jpeg,image/png,.jpg,.jpeg,.png,.heic,.heif";
const OFFICE = ".doc,.docx,.odt,.rtf,.ppt,.pptx,.odp,.xls,.xlsx,.ods";

export const tools: Tool[] = [
  {
    slug: "workflow",
    category: "organize",
    accept: `${PDF},${IMAGES},${OFFICE}`,
    multiple: true,
    minFiles: 1,
    runsOn: "server",
    next: [],
    text: {
      ar: { name: "سير العمل", desc: "نفّذ عدة أدوات متتالية بضغطة واحدة، واحفظ الخطوات لتعيد استخدامها.", action: "تنفيذ الخطوات" },
      en: { name: "Workflow", desc: "Run several tools in a row with one click, and save the steps to use again.", action: "Run the steps" },
    },
  },
  {
    slug: "merge-pdf",
    category: "organize",
    accept: PDF,
    multiple: true,
    minFiles: 2,
    runsOn: "client",
    next: ["page-numbers", "watermark", "split-pdf"],
    text: {
      ar: { name: "دمج PDF", desc: "اجمع عدة ملفات PDF في ملف واحد بالترتيب الذي تختاره.", action: "دمج الملفات" },
      en: { name: "Merge PDF", desc: "Combine several PDFs into one, in the order you choose.", action: "Merge files" },
    },
  },
  {
    slug: "split-pdf",
    category: "organize",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "client",
    next: ["merge-pdf", "rotate-pdf"],
    text: {
      ar: { name: "تقسيم PDF", desc: "استخرج نطاقات من الصفحات أو افصل كل صفحة في ملف مستقل.", action: "تقسيم الملف" },
      en: { name: "Split PDF", desc: "Extract page ranges or save every page as its own file.", action: "Split file" },
    },
  },
  {
    slug: "remove-pages",
    category: "organize",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "client",
    next: ["page-numbers", "merge-pdf"],
    text: {
      ar: { name: "حذف الصفحات", desc: "احذف الصفحات التي لا تحتاجها من ملفك.", action: "حذف الصفحات" },
      en: { name: "Remove pages", desc: "Delete the pages you don't need from your file.", action: "Remove pages" },
    },
  },
  {
    slug: "extract-pages",
    category: "organize",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "client",
    next: ["merge-pdf", "page-numbers"],
    text: {
      ar: { name: "استخراج الصفحات", desc: "انسخ الصفحات التي تختارها إلى ملف PDF جديد.", action: "استخراج الصفحات" },
      en: { name: "Extract pages", desc: "Copy the pages you choose into a new PDF.", action: "Extract pages" },
    },
  },
  {
    slug: "rotate-pdf",
    category: "edit",
    accept: PDF,
    multiple: true,
    minFiles: 1,
    runsOn: "client",
    next: ["merge-pdf", "page-numbers"],
    text: {
      ar: { name: "تدوير PDF", desc: "دوّر صفحات ملفاتك بالزاوية التي تريدها.", action: "تدوير الصفحات" },
      en: { name: "Rotate PDF", desc: "Rotate the pages of your files by any right angle.", action: "Rotate pages" },
    },
  },
  {
    slug: "jpg-to-pdf",
    category: "convert",
    accept: IMAGES,
    multiple: true,
    minFiles: 1,
    runsOn: "server",
    next: ["merge-pdf", "page-numbers"],
    text: {
      ar: { name: "صور إلى PDF", desc: "حوّل صور JPG وPNG وصور الآيفون إلى ملف PDF واحد، ونظّف صورة الورقة من الظل.", action: "تحويل إلى PDF" },
      en: { name: "Images to PDF", desc: "Turn JPG, PNG and iPhone photos into a single PDF, and clear the shadows from photographed paper.", action: "Convert to PDF" },
    },
  },
  {
    slug: "slides-handout",
    category: "organize",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "server",
    next: ["compress-pdf", "page-numbers"],
    text: {
      ar: { name: "ملزمة السلايدات", desc: "ضع عدة شرائح في الصفحة للطباعة والمذاكرة، من اليمين إلى اليسار، مع سطور للملاحظات.", action: "إنشاء الملزمة" },
      en: { name: "Slide handout", desc: "Put several slides on a page to print and study, with lines for notes.", action: "Make the handout" },
    },
  },
  {
    slug: "page-numbers",
    category: "edit",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "client",
    next: ["watermark", "merge-pdf"],
    text: {
      ar: { name: "ترقيم الصفحات", desc: "أضف أرقام الصفحات بالموضع والبداية التي تحددها.", action: "إضافة الترقيم" },
      en: { name: "Page numbers", desc: "Add page numbers with your choice of position and start.", action: "Add numbers" },
    },
  },
  {
    slug: "watermark",
    category: "edit",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "client",
    next: ["page-numbers", "merge-pdf"],
    text: {
      ar: { name: "علامة مائية", desc: "اطبع نصاً شفافاً فوق صفحاتك، بالعربية أو الإنجليزية.", action: "إضافة العلامة" },
      en: { name: "Watermark", desc: "Stamp translucent text over your pages, in any language.", action: "Add watermark" },
    },
  },
  {
    slug: "compress-pdf",
    category: "optimize",
    accept: PDF,
    multiple: true,
    minFiles: 1,
    runsOn: "server",
    next: ["merge-pdf", "protect-pdf"],
    text: {
      ar: { name: "ضغط PDF", desc: "قلّل حجم الملف مع الحفاظ على جودة مناسبة للقراءة والمشاركة.", action: "ضغط الملف" },
      en: { name: "Compress PDF", desc: "Shrink your file while keeping it sharp enough to read and share.", action: "Compress" },
    },
  },
  {
    slug: "office-to-pdf",
    category: "convert",
    accept: OFFICE,
    multiple: false,
    minFiles: 1,
    runsOn: "server",
    next: ["merge-pdf", "compress-pdf", "protect-pdf"],
    text: {
      ar: { name: "Office إلى PDF", desc: "حوّل ملفات Word وPowerPoint وExcel إلى PDF.", action: "تحويل إلى PDF" },
      en: { name: "Office to PDF", desc: "Convert Word, PowerPoint and Excel files to PDF.", action: "Convert to PDF" },
    },
  },
  {
    slug: "protect-pdf",
    category: "security",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "server",
    next: [],
    text: {
      ar: { name: "حماية PDF", desc: "أضف كلمة مرور بتشفير AES-256 تمنع فتح الملف دونها.", action: "حماية الملف" },
      en: { name: "Protect PDF", desc: "Add a password with AES-256 encryption.", action: "Protect" },
    },
  },
  {
    slug: "unlock-pdf",
    category: "security",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "server",
    next: ["merge-pdf", "compress-pdf", "split-pdf"],
    text: {
      ar: { name: "فك قفل PDF", desc: "أزل كلمة المرور من ملف تعرف كلمة مروره.", action: "فك القفل" },
      en: { name: "Unlock PDF", desc: "Remove the password from a file you can open.", action: "Unlock" },
    },
  },
  {
    slug: "pdf-to-word",
    category: "convert",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "server",
    next: [],
    text: {
      ar: { name: "PDF إلى Word", desc: "حوّل PDF إلى ملف Word قابل للتعديل، مع الحفاظ على اتجاه النص العربي والجداول.", action: "تحويل إلى Word" },
      en: { name: "PDF to Word", desc: "Turn a PDF into an editable Word file, keeping Arabic right-to-left text and tables.", action: "Convert to Word" },
    },
  },
  {
    slug: "ocr-pdf",
    category: "optimize",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "server",
    next: ["pdf-to-word", "compress-pdf"],
    text: {
      ar: { name: "التعرف الضوئي (OCR)", desc: "اجعل الملفات الممسوحة ضوئياً قابلة للبحث والنسخ، بالعربية والإنجليزية.", action: "التعرف على النص" },
      en: { name: "OCR PDF", desc: "Make scanned PDFs searchable and copyable, in Arabic and English.", action: "Recognize text" },
    },
  },
  {
    slug: "pdf-to-jpg",
    category: "convert",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "server",
    next: [],
    text: {
      ar: { name: "PDF إلى JPG أو PNG", desc: "حوّل كل صفحة إلى صورة JPG أو PNG بالدقة التي تختارها.", action: "تحويل إلى صور" },
      en: { name: "PDF to JPG or PNG", desc: "Turn every page into a JPG or PNG image at the resolution you choose.", action: "Convert to images" },
    },
  },
  {
    slug: "pdf-to-excel",
    category: "convert",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "server",
    next: [],
    text: {
      ar: { name: "PDF إلى Excel", desc: "انقل جداول ملفك إلى Excel، والأرقام أرقامٌ يمكن جمعها.", action: "تحويل إلى Excel" },
      en: { name: "PDF to Excel", desc: "Move your file's tables into Excel, with numbers you can sum.", action: "Convert to Excel" },
    },
  },
  {
    slug: "repair-pdf",
    category: "optimize",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "server",
    next: ["compress-pdf", "merge-pdf"],
    text: {
      ar: { name: "إصلاح PDF", desc: "أعد بناء ملف تالف لا يفتح أو يفتح ناقصاً.", action: "إصلاح الملف" },
      en: { name: "Repair PDF", desc: "Rebuild a damaged file that won't open or opens incomplete.", action: "Repair" },
    },
  },
  {
    slug: "organize-pdf",
    category: "organize",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "client",
    next: ["page-numbers", "compress-pdf"],
    text: {
      ar: { name: "ترتيب الصفحات", desc: "اسحب الصفحات لترتيبها، ودوّر ما تشاء منها أو احذفه.", action: "حفظ الترتيب" },
      en: { name: "Organize pages", desc: "Drag pages into order, and rotate or delete any of them.", action: "Save order" },
    },
  },
  {
    slug: "sign-pdf",
    category: "security",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "client",
    next: ["protect-pdf", "merge-pdf"],
    text: {
      ar: { name: "توقيع PDF", desc: "ارسم توقيعك أو اكتبه أو ارفع صورته، ثم ضعه حيث تريد.", action: "توقيع الملف" },
      en: { name: "Sign PDF", desc: "Draw, type or upload your signature, then place it where you want.", action: "Sign" },
    },
  },
  {
    slug: "edit-pdf",
    category: "edit",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "client",
    next: ["sign-pdf", "compress-pdf"],
    text: {
      ar: { name: "تعديل PDF", desc: "أضف نصاً أو صوراً فوق صفحاتك، بالعربية أو الإنجليزية.", action: "حفظ التعديلات" },
      en: { name: "Edit PDF", desc: "Add text or images on top of your pages, in Arabic or English.", action: "Save changes" },
    },
  },
  {
    slug: "crop-pdf",
    category: "edit",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "client",
    next: ["compress-pdf", "merge-pdf"],
    text: {
      ar: { name: "قص PDF", desc: "اقطع الهوامش الزائدة من كل الصفحات.", action: "قص الصفحات" },
      en: { name: "Crop PDF", desc: "Trim the extra margins from every page.", action: "Crop" },
    },
  },
  {
    slug: "fill-form",
    category: "edit",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "client",
    next: ["sign-pdf", "protect-pdf"],
    text: {
      ar: { name: "تعبئة النماذج", desc: "املأ حقول نموذج PDF واحفظه.", action: "حفظ النموذج" },
      en: { name: "Fill form", desc: "Fill in the fields of a PDF form and save it.", action: "Save form" },
    },
  },
  {
    slug: "create-form",
    category: "edit",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "client",
    next: ["fill-form", "protect-pdf"],
    text: {
      ar: { name: "إنشاء نموذج", desc: "أضف حقول نص ومربعات اختيار وقوائم إلى ملفك ليعبّئها غيرك.", action: "حفظ النموذج" },
      en: { name: "Create form", desc: "Add text fields, checkboxes and lists for others to fill in.", action: "Save form" },
    },
  },
  {
    slug: "redact-pdf",
    category: "security",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "server",
    next: ["protect-pdf", "compress-pdf"],
    text: {
      ar: { name: "تنقيح PDF", desc: "احذف الكلمات والأرقام الحساسة نهائياً، لا تغطيتها فقط.", action: "تنقيح الملف" },
      en: { name: "Redact PDF", desc: "Permanently remove sensitive words and numbers, not just cover them.", action: "Redact" },
    },
  },
  {
    slug: "compare-pdf",
    category: "optimize",
    accept: PDF,
    multiple: true,
    minFiles: 2,
    runsOn: "server",
    next: [],
    text: {
      ar: { name: "مقارنة ملفين", desc: "ضع نسختين جنباً إلى جنب؛ المحذوف بالأحمر والمضاف بالأخضر.", action: "مقارنة" },
      en: { name: "Compare PDF", desc: "Two versions side by side: removed text in red, added in green.", action: "Compare" },
    },
  },
  {
    slug: "pdf-to-pptx",
    category: "convert",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "server",
    next: [],
    text: {
      ar: { name: "PDF إلى PowerPoint", desc: "حوّل كل صفحة إلى شريحة.", action: "تحويل إلى PowerPoint" },
      en: { name: "PDF to PowerPoint", desc: "Turn every page into a slide.", action: "Convert to PowerPoint" },
    },
  },
  {
    slug: "pdf-to-pdfa",
    category: "convert",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "server",
    next: [],
    text: {
      ar: { name: "PDF إلى PDF/A", desc: "احفظ ملفك بصيغة الأرشفة طويلة المدى.", action: "تحويل إلى PDF/A" },
      en: { name: "PDF to PDF/A", desc: "Save your file in the long-term archiving format.", action: "Convert to PDF/A" },
    },
  },
  {
    slug: "pdf-to-markdown",
    category: "convert",
    accept: PDF,
    multiple: false,
    minFiles: 1,
    runsOn: "server",
    next: [],
    text: {
      ar: { name: "PDF إلى Markdown", desc: "استخرج النص بعناوينه وقوائمه وجداوله في ملف نصي بسيط. لا تُنقل الصور.", action: "تحويل إلى Markdown" },
      en: { name: "PDF to Markdown", desc: "Get the text with its headings, lists and tables as a simple text file. Pictures are left out.", action: "Convert to Markdown" },
    },
  },
  {
    slug: "html-to-pdf",
    category: "convert",
    accept: ".html,.htm",
    multiple: false,
    minFiles: 1,
    runsOn: "server",
    next: ["compress-pdf", "merge-pdf"],
    text: {
      ar: { name: "HTML إلى PDF", desc: "حوّل صفحة HTML محفوظة إلى ملف PDF.", action: "تحويل إلى PDF" },
      en: { name: "HTML to PDF", desc: "Turn a saved HTML page into a PDF.", action: "Convert to PDF" },
    },
  },
];

/** Lower-case extensions accepted by a tool, derived from its `accept` string. */
export function extensionsOf(tool: Tool): string[] {
  return tool.accept.split(",").filter((x) => x.startsWith(".")).map((x) => x.toLowerCase());
}

export function getTool(slug: string): Tool | undefined {
  return tools.find((t) => t.slug === slug);
}
