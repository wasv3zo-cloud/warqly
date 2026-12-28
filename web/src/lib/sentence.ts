/**
 * "اضغط ملف تقرير حتى يصير أخفّ": every tool as one sentence the user can change word by word.
 * A verb covers one or more tools; its last word (the choice) picks the tool and its options.
 */
import { defaultOptions, optionsReady, type UiOptions } from "@/components/ToolOptions";
import type { Locale } from "./i18n";
import { extensionsOf, getTool, type ToolSlug } from "./tools";

export interface Choice { slug: ToolSlug; label: string; options: Partial<UiOptions> }
export interface Sentence { verb: string; before: string; files: string; after: string; choices: Choice[] }

type Words = [verb: string, before: string, after?: string, afterMany?: string];
type Row = { ar: Words; en: Words; to: [slug: ToolSlug, ar?: string, en?: string, options?: Partial<UiOptions>][] };

// `before` stands between the verb and one file's name. No choice words = nothing to choose.
const ROWS: Row[] = [
  { ar: ["اضغط", "ملف", "حتى يصير", "حتى تصير"], en: ["Compress", "", "until it is", "until they are"], to: [
    ["compress-pdf", "أخفّ مع جودة جيدة", "lighter with good quality", { level: "recommended" }],
    ["compress-pdf", "أصغر ما يمكن", "as small as possible", { level: "extreme" }],
    ["compress-pdf", "أخفّ بجودة الطباعة", "lighter at print quality", { level: "low" }],
    ["compress-pdf", "أقل من 5 ميجابايت", "under 5 MB", { compressMode: "target", targetMb: 5 }],
    ["compress-pdf", "أقل من 2 ميجابايت", "under 2 MB", { compressMode: "target", targetMb: 2 }]] },
  { ar: ["ادمج", "ملف", "مع ملفات أخرى", "في ملف واحد"], en: ["Merge", "", "with other files", "into one file"], to: [["merge-pdf"]] },
  { ar: ["حوّل", "ملف", "إلى"], en: ["Convert", "", "to"], to: [
    ["pdf-to-word", "Word", "Word"], ["pdf-to-excel", "Excel", "Excel"], ["pdf-to-pptx", "PowerPoint", "PowerPoint"],
    ["pdf-to-jpg", "صور JPG", "JPG images", { imageFormat: "jpg" }], ["pdf-to-jpg", "صور PNG", "PNG images", { imageFormat: "png" }],
    ["pdf-to-markdown", "Markdown", "Markdown"], ["pdf-to-pdfa", "PDF/A للأرشفة", "PDF/A for archiving"],
    ["office-to-pdf", "PDF", "PDF"], ["jpg-to-pdf", "PDF", "PDF"],
    ["jpg-to-pdf", "PDF بعد تنظيف صورة الورقة", "PDF with the paper cleaned", { clean: true }], ["html-to-pdf", "PDF", "PDF"]] },
  { ar: ["قسّم", "ملف", "إلى"], en: ["Split", "", "into"], to: [
    ["split-pdf", "ملف لكل صفحة", "one file per page", { splitMode: "each" }], ["split-pdf", "أجزاء أحددها", "parts I choose", { splitMode: "ranges" }]] },
  { ar: ["وقّع", "ملف"], en: ["Sign", ""], to: [["sign-pdf"]] },
  { ar: ["اجعل", "ملف", "قابلًا للبحث، ولغته"], en: ["Make", "", "searchable, in"], to: [
    ["ocr-pdf", "العربية والإنجليزية", "Arabic and English", { ocrLang: "ara+eng" }], ["ocr-pdf", "العربية", "Arabic", { ocrLang: "ara" }],
    ["ocr-pdf", "الإنجليزية", "English", { ocrLang: "eng" }]] },
  { ar: ["احمِ", "ملف", "بكلمة مرور"], en: ["Protect", "", "with a password"], to: [["protect-pdf"]] },
  { ar: ["افتح قفل", "ملف"], en: ["Unlock", ""], to: [["unlock-pdf"]] },
  { ar: ["دوّر صفحات", "ملف", "إلى"], en: ["Rotate the pages of", "", "to the"], to: [
    ["rotate-pdf", "اليمين", "right", { angle: 90 }], ["rotate-pdf", "اليسار", "left", { angle: 270 }], ["rotate-pdf", "الجهة المعاكسة", "other way up", { angle: 180 }]] },
  { ar: ["رقّم صفحات", "ملف", "والرقم في"], en: ["Number the pages of", "", "with the number"], to: [
    ["page-numbers", "الوسط", "in the centre", { position: "bottom-center" }], ["page-numbers", "اليمين", "on the right", { position: "bottom-right" }],
    ["page-numbers", "اليسار", "on the left", { position: "bottom-left" }],
    ["page-numbers", "الوسط بأرقام ٠١٢٣", "in the centre, as ٠١٢٣", { position: "bottom-center", digits: "arabic" }]] },
  { ar: ["اصنع ملزمة من", "ملف", "في كل صفحة منها"], en: ["Make a handout of", "", "with"], to: [
    ["slides-handout", "4 شرائح", "4 slides a page", { layout: "four" }], ["slides-handout", "شريحتان مع سطور", "2 slides a page and lines", { layout: "two-lines" }],
    ["slides-handout", "3 شرائح مع سطور", "3 slides a page and lines", { layout: "three-lines" }]] },
  { ar: ["رتّب صفحات", "ملف"], en: ["Reorder the pages of", ""], to: [["organize-pdf"]] },
  { ar: ["احذف صفحات من", "ملف"], en: ["Remove pages from", ""], to: [["remove-pages"]] },
  { ar: ["استخرج صفحات من", "ملف"], en: ["Extract pages from", ""], to: [["extract-pages"]] },
  { ar: ["اكتب على", "ملف"], en: ["Write on", ""], to: [["edit-pdf"]] },
  { ar: ["ضع علامة مائية على", "ملف"], en: ["Put a watermark on", ""], to: [["watermark"]] },
  { ar: ["قُصّ هوامش", "ملف"], en: ["Crop the margins of", ""], to: [["crop-pdf"]] },
  { ar: ["نقّح", "ملف", "من الكلمات الحساسة"], en: ["Redact", "", "of sensitive words"], to: [["redact-pdf"]] },
  { ar: ["قارن", "ملف", "بنسخة أخرى", "أحدهما بالآخر"], en: ["Compare", "", "with another version", "with each other"], to: [["compare-pdf"]] },
  { ar: ["عبّئ نموذج", ""], en: ["Fill in the form", ""], to: [["fill-form"]] },
  { ar: ["أنشئ نموذجًا من", "ملف"], en: ["Make a form from", ""], to: [["create-form"]] },
  { ar: ["أصلح", "ملف"], en: ["Repair", ""], to: [["repair-pdf"]] },
  { ar: ["أصلح النص المكسور في", "ملف"], en: ["Repair text that won't copy in", ""], to: [["ocr-pdf", "", "", { repairText: true }]] },
  { ar: ["نفّذ عدة خطوات على", "ملف"], en: ["Run several steps on", ""], to: [["workflow"]] },
];

const COUNT = ["", "", "", "الثلاثة", "الأربعة", "الخمسة", "الستة", "السبعة", "الثمانية", "التسعة", "العشرة"];

/** What can be said about these files, the most used first. */
export function sentencesFor(files: File[], locale: Locale): Sentence[] {
  const many = files.length > 1;
  const accepts = (slug: ToolSlug) => {
    const tool = getTool(slug)!;
    return (tool.multiple || !many) && files.every((f) => extensionsOf(tool).some((ext) => f.name.toLowerCase().endsWith(ext)));
  };
  const these = locale === "en" ? `these ${files.length} files`
    : files.length === 2 ? "هذين الملفين" : `هذه الملفات ${COUNT[files.length] ?? `(${files.length})`}`;
  return ROWS.map((row) => {
    const [verb, before, after = "", afterMany = after] = row[locale];
    return {
      verb, before: many ? "" : before, after: many ? afterMany : after,
      files: many ? these : files[0].name.replace(/\.[^.]+$/, ""),
      choices: row.to.filter(([slug]) => accepts(slug)).map(([slug, ar = "", en = "", options = {}]) => ({ slug, options, label: locale === "ar" ? ar : en })),
    };
  }).filter((s) => s.choices.length);
}

const BY_HAND: ToolSlug[] = ["workflow", "organize-pdf", "sign-pdf", "edit-pdf", "fill-form", "create-form", "watermark", "crop-pdf", "unlock-pdf"];

/** The sentence says all the tool needs. Otherwise its page opens with the files, for the user to finish. */
export const runsAtOnce = ({ slug, options }: Choice, files: number, locale: Locale) =>
  !BY_HAND.includes(slug) && files >= getTool(slug)!.minFiles && optionsReady(slug, { ...defaultOptions(locale), ...options });
