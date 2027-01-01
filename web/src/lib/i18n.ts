/**
 * Minimal i18n layer.
 *
 * Each locale lives under its own URL prefix (/ar, /en) so search engines index
 * every tool page in every language. Strings are plain typed objects: adding a
 * key to `ar` without adding it to `en` is a compile error.
 */

export const locales = ["ar", "en"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "ar";

export function isLocale(value: string): value is Locale {
  return (locales as readonly string[]).includes(value);
}

export const dir = (locale: Locale) => (locale === "ar" ? "rtl" : "ltr");

const ar = {
  brand: "ورقلي",
  tagline: "ملفاتك، على مكتبك.",
  heroHint: "ضع ملفك على الكومة، ونقترح لك ما يناسبه.",
  heroSub: "ادمج وقسّم واضغط وحوّل، واستخرج النص العربي من الصفحات الممسوحة. كل ذلك على جهازك.",
  searchPlaceholder: "ابحث عن أداة…",
  noResults: "لا توجد أداة بهذا الاسم.",
  categories: {
    all: "الكل",
    organize: "تنظيم",
    optimize: "تحسين",
    convert: "تحويل",
    edit: "تحرير",
    security: "حماية",
  },
  localBadge: "يعمل على جهازك — لا يُرفع ملفك",
  serverBadge: "يُعالَج على خادم آمن ويُحذف تلقائياً خلال ساعة",
  uploading: "جارٍ الرفع…",
  queued: "في الانتظار…",
  targetMissed: "لم يصل الملف إلى {size}؛ هذه أصغر نسخة ممكنة. جرّب تقسيمه أو حذف صفحات منه.",
  deleteNow: "حذف الملفات من الخادم الآن",
  deleted: "حُذفت ملفاتك من الخادم.",
  dropTitle: "اسحب الملفات وأفلتها هنا",
  dropOr: "أو",
  choose: "اختر ملفات",
  addMore: "إضافة ملفات",
  remove: "إزالة",
  moveUp: "تحريك للأعلى",
  moveDown: "تحريك للأسفل",
  options: "الخيارات",
  processing: "جارٍ المعالجة…",
  allTools: "كل الأدوات",
  rotatePage: "تدوير الصفحة",
  noFields: "لا يحتوي هذا الملف على حقول نموذج قابلة للتعبئة.",
  done: "ملفك جاهز.",
  stamp: "جاهز",
  trialNext: "جرّب أيضًا: انقر أي ملف PDF بالزر الأيمن في ويندوز واختر «ورقلي».",
  lighter: "ملفك أخفّ بنسبة {n}",
  lighterMany: "ملفاتك أخفّ بنسبة {n}",
  from: "من",
  to: "إلى",
  orderHint: "اسحب الملفات لترتيبها، أو استعمل الأسهم تحت كل ملف. ستُدمج بالترتيب الظاهر من اليمين إلى اليسار.",
  download: "تنزيل",
  openFile: "فتح الملف",
  showInFolder: "عرض في المجلد",
  saveAs: "حفظ باسم",
  willSave: "يُحفظ بجانب ملفك الأصلي، ولا يستبدل أي ملف.",
  savedAt: "حُفظ في مجلد",
  unreadable: "تعذّرت قراءة الملف. تأكد أنه في مكانه وغير مفتوح في برنامج آخر.",
  saveFailed: "تعذّر حفظ الملف. اختر «حفظ باسم» ومكانًا آخر.",
  startOver: "البدء من جديد",
  nextTools: "تابع على الملف نفسه",
  errorTitle: "تعذّرت المعالجة",
  wrongType: "الملف تالف، أو نوعه غير مدعوم لهذه الأداة.",
  needMore: "هذه الأداة تحتاج ملفين على الأقل.",
  encrypted: "الملف محمي بكلمة مرور. افتح قفله أولاً.",
  rangesHelp: "مثال: 1-3, 5, 8-10",
  pagesHelp: "أرقام الصفحات المراد حذفها، مثال: 2, 4-6",
  invalidRanges: "صيغة الصفحات غير صحيحة.",
  wrongPassword: "كلمة المرور غير صحيحة.",
  tooLarge: "حجم الملف أكبر من الحد المسموح لهذه الأداة.",
  tooManyFiles: "عدد الملفات أكبر من المسموح لهذه الأداة.",
  timeout: "استغرقت المعالجة وقتاً أطول من المسموح. جرّب ملفاً أصغر.",
  convertFailed: "تعذّر تحويل الملف. تأكد أنه سليم وغير محمي بكلمة مرور.",
  toolUnavailable: "هذه الأداة غير متاحة على الخادم حالياً.",
  needsLibreOffice: "تحتاج هذه الأداة Microsoft Office، أو برنامج LibreOffice المجاني من libreoffice.org. ثبّت أحدهما ثم حاول مجدداً.",
  serverDown: "تعذّر الاتصال بالخادم. تأكد من تشغيله ثم حاول مجدداً.",
  tooManyPages: "عدد صفحات الملف أكبر من المسموح لهذه الأداة.",
  ocrLanguageMissing: "حزمة اللغة المطلوبة غير مثبّتة مع Tesseract على الخادم.",
  noText: "لم نجد في الملف نصاً أو جداول. إن كان ممسوحاً ضوئياً فشغّل عليه أداة OCR أولاً.",
  someNotFound: "بعض الكلمات التي كتبتها غير موجودة في الملف، فلم يُحجب شيء. راجع إملاءها أو احذفها من القائمة.",
  picturePages: "في الملف صفحات مصوّرة لا يستطيع التنقيح قراءتها، وقد تظهر فيها الكلمة نفسها، فلم يُحجب شيء. مرّر الملف على التعرّف الضوئي (OCR) أولًا، أو اختر «تجاهلها».",
  nothingFound: "لم نجد في الملف شيئاً مما اخترته، فلم يُحجب شيء.",
  cancel: "إلغاء",
  limited: "قيّد صاحب هذا الملف النسخ أو الطباعة أو التعديل. النسخة الناتجة قد لا تحمل هذه القيود، والأصل لا يتغيّر.",
  signed: "في هذا الملف خانة توقيع رقمي. إن كان موقّعًا فلن يبقى التوقيع صالحًا في النسخة الناتجة، والأصل لا يتغيّر.",
  footer: "ملفاتك تبقى ملفاتك.",
  privacy: "الخصوصية",
  language: "English",
  privacyTitle: "كيف نتعامل مع ملفاتك",
  privacyBody: [
    "الأدوات التي تحمل شارة «يعمل على جهازك» تعالج الملف داخل متصفحك بالكامل. لا يُرسل الملف إلى أي خادم، ويختفي من الذاكرة عند إغلاق الصفحة.",
    "لا نستخدم ملفات تعريف ارتباط للتتبع، ولا نبيع أي بيانات.",
    "الأدوات التي تحتاج خادماً (مثل الضغط والتحويل من Office) ستُوضَّح بشارة مختلفة، وتُحذف ملفاتها تلقائياً خلال ساعة.",
  ],
};

type Dict = typeof ar;

const en: Dict = {
  brand: "Warqly",
  tagline: "Your files, on your desk.",
  heroHint: "Put your file on the stack and we suggest what suits it.",
  heroSub: "Merge, split, compress and convert — and pull Arabic text out of scanned pages. All on your own computer.",
  searchPlaceholder: "Search tools…",
  noResults: "No tool matches that name.",
  categories: { all: "All", organize: "Organize", optimize: "Optimize", convert: "Convert", edit: "Edit", security: "Security" },
  localBadge: "Runs on your device — never uploaded",
  serverBadge: "Processed on a secure server, deleted automatically within an hour",
  uploading: "Uploading…",
  queued: "Waiting…",
  targetMissed: "The file couldn't get under {size}; this is the smallest version possible. Try splitting it or removing pages.",
  deleteNow: "Delete my files from the server now",
  deleted: "Your files were deleted from the server.",
  dropTitle: "Drag and drop files here",
  dropOr: "or",
  choose: "Choose files",
  addMore: "Add files",
  remove: "Remove",
  moveUp: "Move up",
  moveDown: "Move down",
  options: "Options",
  processing: "Processing…",
  allTools: "All tools",
  rotatePage: "Rotate page",
  noFields: "This file has no fillable form fields.",
  done: "Your file is ready.",
  stamp: "Done",
  trialNext: "Try this too: right-click any PDF in Windows and choose Warqly.",
  lighter: "Your file is {n} lighter",
  lighterMany: "Your files are {n} lighter",
  from: "From",
  to: "to",
  orderHint: "Drag the files into order, or use the arrows under each one. They are merged as shown, left to right.",
  download: "Download",
  openFile: "Open file",
  showInFolder: "Show in folder",
  saveAs: "Save as",
  willSave: "It is saved beside your original and never replaces a file.",
  savedAt: "Saved to folder",
  unreadable: "The file couldn't be read. Check that it is still there and not open in another program.",
  saveFailed: "The file couldn't be saved. Choose “Save as” and another place.",
  startOver: "Start over",
  nextTools: "Keep working on your file",
  errorTitle: "Processing failed",
  wrongType: "The file is damaged, or this tool doesn't support its type.",
  needMore: "This tool needs at least two files.",
  encrypted: "This file is password-protected. Unlock it first.",
  rangesHelp: "Example: 1-3, 5, 8-10",
  pagesHelp: "Pages to delete, e.g. 2, 4-6",
  invalidRanges: "Invalid page format.",
  wrongPassword: "Wrong password.",
  tooLarge: "This file is larger than this tool allows.",
  tooManyFiles: "Too many files for this tool.",
  timeout: "Processing took too long. Try a smaller file.",
  convertFailed: "The file couldn't be converted. Make sure it isn't damaged or password-protected.",
  toolUnavailable: "This tool isn't available on the server right now.",
  needsLibreOffice: "This tool needs Microsoft Office, or the free LibreOffice from libreoffice.org. Install either one, then try again.",
  serverDown: "Couldn't reach the server. Make sure it's running, then try again.",
  tooManyPages: "This file has more pages than this tool allows.",
  ocrLanguageMissing: "The required language pack isn't installed with Tesseract on the server.",
  noText: "No text or tables were found. If the file is scanned, run OCR on it first.",
  someNotFound: "Some of the words you typed aren\'t in this file, so nothing was redacted. Check their spelling or remove them.",
  picturePages: "Some pages are pictures that redaction can't read, and the same word may stand there, so nothing was redacted. Run OCR first, or choose “Skip them”.",
  nothingFound: "None of what you chose is in this file, so nothing was redacted.",
  cancel: "Cancel",
  limited: "This file's owner limited copying, printing or editing. The new copy may not carry those limits; the original doesn't change.",
  signed: "This file has a digital signature field. If it is signed, the signature won't stay valid in the new copy; the original doesn't change.",
  footer: "Your files stay yours.",
  privacy: "Privacy",
  language: "العربية",
  privacyTitle: "How we handle your files",
  privacyBody: [
    "Tools marked “Runs on your device” process the file entirely inside your browser. It is never sent to a server and disappears from memory when you close the page.",
    "We use no tracking cookies and sell no data.",
    "Tools that need a server (such as compression and Office conversion) will carry a different badge, and their files are deleted automatically within an hour.",
  ],
};

const dictionaries: Record<Locale, Dict> = { ar, en };

const desktopBuild = process.env.NEXT_PUBLIC_DESKTOP === "1";  // set by `npm run export`

/** The desktop app's own words where the website speaks of a server: there is none. */
const onDesktop: Record<Locale, Partial<Dict>> = {
  ar: {
    serverBadge: ar.localBadge,
    toolUnavailable: "هذه الأداة غير متاحة على هذا الجهاز.",
    serverDown: "توقّف محرّك المعالجة. أعد تشغيل التطبيق ثم حاول مجدداً.",
    ocrLanguageMissing: "حزمة اللغة المطلوبة غير مثبّتة مع Tesseract.",
    privacyBody: [
      "تعمل أدوات ورقلي كلها على جهازك. لا يُرسل ملفك إلى أي خادم، ولا يتصل التطبيق بالإنترنت من نفسه.",
      "لا اتصال إلا إذا ضغطت «ابحث عن تحديث»: يسأل التطبيق موقع GitHub عن آخر إصدار، وينزّله إن طلبت. يرى GitHub عنوان جهازك على الإنترنت كأي موقع تزوره، ولا يُرسل إليه شيء من ملفاتك ولا أسماؤها.",
      "يحفظ التطبيق نسخاً مؤقتة من ملفاتك على جهازك أثناء العمل، ويحذفها بعد 15 دقيقة، أو عند اختيار «خروج» من أيقونته بجانب الساعة.",
      "لا حساب، ولا إعلانات، ولا تتبّع.",
    ],
  },
  en: {
    serverBadge: en.localBadge,
    toolUnavailable: "This tool isn't available on this computer.",
    serverDown: "The processing engine stopped. Restart the app, then try again.",
    ocrLanguageMissing: "The required language pack isn't installed with Tesseract.",
    privacyBody: [
      "All of Warqly's tools run on your computer. Your file is never sent to a server, and the app never connects to the internet by itself.",
      "The only connection is when you press “Check for updates”: the app asks GitHub for the latest version, and downloads it if you choose to. GitHub sees your internet address, as any site you visit does; nothing from your files, not even their names, is sent.",
      "While it works, the app keeps temporary copies of your files on your computer. It deletes them after 15 minutes, or when you choose Quit from its icon by the clock.",
      "No account, no ads, no tracking.",
    ],
  },
};

export function getDict(locale: Locale): Dict {
  return desktopBuild ? { ...dictionaries[locale], ...onDesktop[locale] } : dictionaries[locale];
}

export type { Dict };
