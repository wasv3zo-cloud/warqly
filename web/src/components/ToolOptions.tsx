"use client";
/**
 * Per-tool option forms.
 *
 * `UiOptions` is what the form edits. For most tools it is passed to the
 * processor unchanged; the watermark form holds text, which `toProcessorOptions`
 * turns into a PNG just before running.
 */
import type { Dict, Locale } from "@/lib/i18n";
import { textToPng } from "@/lib/pdf/browser";
import type { ToolSlug } from "@/lib/tools";

export interface UiOptions {
  splitMode: "ranges" | "each";
  ranges: string;
  pages: string;
  angle: 90 | 180 | 270;
  pageSize: "fit" | "a4";
  margin: number;
  position: "bottom-center" | "bottom-left" | "bottom-right";
  start: number;
  format: "n" | "n-of-total";
  digits: "latin" | "arabic";
  clean: boolean;
  layout: "four" | "two-lines" | "three-lines";
  rtl: boolean;
  wmText: string;
  opacity: number;
  diagonal: boolean;
  level: "extreme" | "recommended" | "low";
  compressMode: "level" | "target";
  targetMb: number;
  password: string;
  confirm: string;
  ocrLang: "ara" | "eng" | "ara+eng";
  ocrMode: "auto" | "off";
  dpi: 96 | 150 | 300;
  imageFormat: "jpg" | "png";
  crop: { top: number; bottom: number; left: number; right: number };
  redactWords: string;
  redactEmails: boolean;
  redactPhones: boolean;
  redactIds: boolean;
  redactIbans: boolean;
  redactSkip: boolean;
}

export const defaultOptions = (locale: Locale): UiOptions => ({
  splitMode: "ranges",
  ranges: "",
  pages: "",
  angle: 90,
  pageSize: "a4",
  margin: 20,
  position: "bottom-center",
  start: 1,
  format: "n",
  digits: "latin",
  clean: false,
  layout: "four",
  rtl: locale === "ar",
  wmText: locale === "ar" ? "سري" : "CONFIDENTIAL",
  opacity: 0.2,
  diagonal: true,
  level: "recommended",
  compressMode: "level",
  targetMb: 2,
  password: "",
  confirm: "",
  ocrLang: "ara+eng",
  ocrMode: "auto",
  dpi: 150,
  imageFormat: "jpg",
  crop: { top: 10, bottom: 10, left: 10, right: 10 },
  redactWords: "",
  redactEmails: false,
  redactPhones: false,
  redactIds: false,
  redactIbans: false,
  redactSkip: false,
});

export async function toProcessorOptions(slug: ToolSlug, o: UiOptions): Promise<unknown> {
  switch (slug) {
    case "split-pdf": return { mode: o.splitMode, ranges: o.ranges };
    case "remove-pages":
    case "extract-pages": return { pages: o.pages };
    case "rotate-pdf": return { angle: o.angle };
    case "jpg-to-pdf": return { pageSize: o.pageSize, margin: o.margin, clean: o.clean };
    case "slides-handout": return { layout: o.layout, rtl: o.rtl };
    case "page-numbers": return {
      position: o.position, start: o.start, format: o.format,
      digits: o.digits === "arabic"
        ? await Promise.all([..."٠١٢٣٤٥٦٧٨٩/"].map((c) => textToPng(c, "#333333", '"IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif', "normal"))) : undefined,
    };
    case "watermark": return { png: await textToPng(o.wmText.trim() || "·"), opacity: o.opacity, diagonal: o.diagonal };
    case "compress-pdf": return o.compressMode === "target" ? { level: o.level, targetMb: o.targetMb } : { level: o.level };
    case "protect-pdf":
    case "unlock-pdf": return { password: o.password };
    case "ocr-pdf": return { lang: o.ocrLang };
    case "pdf-to-markdown":
    case "pdf-to-word": return { ocr: o.ocrMode, lang: o.ocrLang };
    case "pdf-to-jpg": return { dpi: o.dpi, format: o.imageFormat };
    case "crop-pdf": return o.crop;
    case "redact-pdf": return { words: o.redactWords, emails: o.redactEmails, phones: o.redactPhones, ids: o.redactIds, ibans: o.redactIbans, skipPictures: o.redactSkip };
    default: return {};
  }
}

/** True when the form is filled enough to run (e.g. split ranges not empty). */
export function optionsReady(slug: ToolSlug, o: UiOptions): boolean {
  if (slug === "split-pdf" && o.splitMode === "ranges") return o.ranges.trim() !== "";
  if (slug === "remove-pages" || slug === "extract-pages") return o.pages.trim() !== "";
  if (slug === "watermark") return o.wmText.trim() !== "";
  if (slug === "redact-pdf") return o.redactWords.trim() !== "" || o.redactEmails || o.redactPhones || o.redactIds || o.redactIbans;
  if (slug === "compress-pdf" && o.compressMode === "target") return Number.isFinite(o.targetMb) && o.targetMb > 0;
  if (slug === "protect-pdf") return o.password.length >= 4 && o.password === o.confirm;
  return true;
}

// ------------------------------------------------------------ form pieces --

const labels = {
  ar: {
    mode: "طريقة التقسيم", byRange: "حسب النطاقات", each: "كل صفحة في ملف", ranges: "النطاقات",
    pages: "الصفحات", angle: "زاوية التدوير", pageSize: "حجم الصفحة", fit: "بحجم الصورة", a4: "A4",
    margin: "الهامش", position: "الموضع", center: "الوسط", left: "اليسار", right: "اليمين",
    start: "يبدأ من", format: "الصيغة", n: "1", nOf: "1 / 10", text: "النص", opacity: "الشفافية",
    digits: "شكل الأرقام",
    paper: "صورة الورقة", asIs: "كما هي", cleaned: "نظّفها",
    paperHelp: "يزيل الظل ويبيّض الورقة ويصغّر الملف. إن بهت خط رصاص خفيف في المعاينة فأبقِ الصورة كما هي.",
    layout: "في كل صفحة", four: "4 شرائح", twoLines: "شريحتان مع سطور", threeLines: "3 شرائح مع سطور",
    layoutHelp: { four: "توفّر الورق.", "two-lines": "أوضح خط، وتحت كل شريحة سطور فارغة تكتب فيها بيدك.", "three-lines": "السطور الفارغة بجانب الشرائح، والخط أصغر." },
    order: "تبدأ القراءة", fromRight: "من اليمين", fromLeft: "من اليسار",
    diagonal: "مائل على الصفحة", none: "بلا", small: "صغير", large: "كبير",
    pictures: "الصفحات المصوّرة", tell: "نبّهني", skip: "تجاهلها",
    picturesHelp: "لا يستطيع التنقيح قراءة الصور. مرّر الملف على التعرّف الضوئي (OCR) أولًا إن كانت الكلمة قد تظهر فيها.",
    level: "مستوى الضغط", extreme: "أقصى ضغط", recommended: "موصى به", low: "جودة عالية",
    levelHelp: { extreme: "أصغر حجم، وجودة صور أقل.", recommended: "توازن جيد بين الحجم والجودة.", low: "ضغط خفيف وجودة طباعة." },
    compressBy: "طريقة الضغط", byLevel: "حسب المستوى", byTarget: "إلى حجم محدد",
    targetMb: "أقصى حجم للملف (ميجابايت)",
    targetHelp: "اكتب الحجم المسموح في منصة الجامعة أو البريد. نختار أوضح نسخة لا تتجاوزه، ويُطبَّق على كل ملف.",
    password: "كلمة المرور", confirm: "تأكيد كلمة المرور", pwHelp: "4 أحرف على الأقل.", mismatch: "كلمتا المرور غير متطابقتين.",
    unlockHelp: "اتركها فارغة إن كان الملف يُفتح دون كلمة مرور ويمنع النسخ أو الطباعة فقط.",
    docLang: "لغة المستند", ar: "العربية", en: "الإنجليزية", both: "العربية والإنجليزية",
    scanned: "الصفحات الممسوحة ضوئياً", ocrAuto: "تعرّف على نصها", ocrOff: "أبقِها صوراً",
    ocrHelp: "تُترك الصفحات التي فيها نص حقيقي كما هي، ويُستخرج النص من الصفحات المصوّرة فقط.",
    imageFormat: "نوع الصورة", imageHelp: "JPG أصغر حجماً ويناسب الصور. PNG أوضح للنصوص والرسوم، وحجمه أكبر غالباً.",
    dpi: "دقة الصور", dpiLow: "للشاشة", dpiMid: "عادية", dpiHigh: "للطباعة",
    extractHelp: "أرقام الصفحات المراد نسخها، مثال: 1, 3-5",
    cropHelp: "بالمليمتر، وتُطبَّق على كل الصفحات.", top: "أعلى", bottom: "أسفل",
    words: "كلمات أو عبارات", wordsHelp: "واحدة في كل سطر أو بينها فواصل.", alsoFind: "واحذف أيضاً كل:",
    emails: "عناوين البريد الإلكتروني", phones: "أرقام الجوال والهاتف", ids: "أرقام الهوية والإقامة", ibans: "أرقام الآيبان السعودية",
  },
  en: {
    mode: "Split mode", byRange: "By ranges", each: "Every page", ranges: "Ranges",
    pages: "Pages", angle: "Rotation", pageSize: "Page size", fit: "Fit image", a4: "A4",
    margin: "Margin", position: "Position", center: "Center", left: "Left", right: "Right",
    start: "Start at", format: "Format", n: "1", nOf: "1 / 10", text: "Text", opacity: "Opacity",
    digits: "Digits",
    paper: "Photographed paper", asIs: "As it is", cleaned: "Clean it",
    paperHelp: "Removes shadows, whitens the paper and makes the file smaller. If light pencil fades in the preview, keep the picture as it is.",
    layout: "On each page", four: "4 slides", twoLines: "2 slides with lines", threeLines: "3 slides with lines",
    layoutHelp: { four: "Saves paper.", "two-lines": "The largest text, with lines for notes under each slide.", "three-lines": "Lines beside the slides; the text is smaller." },
    order: "Reading starts", fromRight: "From the right", fromLeft: "From the left",
    diagonal: "Diagonal across page", none: "None", small: "Small", large: "Large",
    pictures: "Pages that are pictures", tell: "Tell me", skip: "Skip them",
    picturesHelp: "Redaction can't read pictures. Run OCR first if the word may stand in one.",
    level: "Compression", extreme: "Extreme", recommended: "Recommended", low: "High quality",
    levelHelp: { extreme: "Smallest file, lower image quality.", recommended: "Good balance of size and quality.", low: "Light compression, print quality." },
    compressBy: "Compress by", byLevel: "Level", byTarget: "Target size",
    targetMb: "Maximum file size (MB)",
    targetHelp: "Enter the upload limit of your course portal or email. You get the sharpest version under it, for each file.",
    password: "Password", confirm: "Confirm password", pwHelp: "At least 4 characters.", mismatch: "Passwords don't match.",
    unlockHelp: "Leave empty if the file opens without a password and only blocks copying or printing.",
    docLang: "Document language", ar: "Arabic", en: "English", both: "Arabic + English",
    scanned: "Scanned pages", ocrAuto: "Recognize text", ocrOff: "Keep as images",
    ocrHelp: "Pages with real text are kept as they are; only image pages are recognized.",
    imageFormat: "Image type", imageHelp: "JPG is smaller and suits photos. PNG is sharper for text and drawings, and usually larger.",
    dpi: "Image resolution", dpiLow: "Screen", dpiMid: "Standard", dpiHigh: "Print",
    extractHelp: "Pages to copy, e.g. 1, 3-5",
    cropHelp: "In millimetres, applied to every page.", top: "Top", bottom: "Bottom",
    words: "Words or phrases", wordsHelp: "One per line or separated by commas.", alsoFind: "Also remove every:",
    emails: "Email address", phones: "Phone number", ids: "National ID / iqama number", ibans: "Saudi IBAN",
  },
};

function Field({ label, children, help }: { label: string; children: React.ReactNode; help?: string }) {
  return (
    // A group, not a <label>: wrapping several buttons in one label would make
    // clicks on the caption press the first button and confuse screen readers.
    <div role="group" aria-label={label} className="space-y-1.5">
      <span className="block text-sm font-semibold text-ink-soft">{label}</span>
      {children}
      {help && <span className="block text-xs leading-relaxed text-muted">{help}</span>}
    </div>
  );
}

function Segmented<T extends string | number>({ value, onChange, items }: {
  value: T; onChange: (v: T) => void; items: { value: T; label: string }[];
}) {
  return (
    <div className="grid gap-1 rounded-[8px] bg-paper p-1 ring-1 ring-rule" style={{ gridTemplateColumns: `repeat(${items.length}, 1fr)` }}>
      {items.map((it) => (
        <button
          key={String(it.value)}
          type="button"
          onClick={() => onChange(it.value)}
          className={`rounded-[6px] px-2 py-2 text-sm transition-colors ${value === it.value ? "bg-sheet font-semibold text-accent shadow-sheet" : "text-muted hover:text-ink"}`}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

/** A sheet of the handout in small: numbered slides, and the lines beside or under them. */
function SheetIcon({ layout, rtl }: { layout: UiOptions["layout"]; rtl: boolean }) {
  const right = rtl ? 1 : 0;
  const slides = layout === "four" ? [0, 1, 2, 3].map((i) => [i % 2 === 0 ? right : 1 - right, i >> 1]).map(([c, r]) => [4 + c * 37, 5 + r * 26, 35, 22])
    : layout === "two-lines" ? [[14, 4, 52, 24], [14, 42, 52, 24]] : [0, 1, 2].map((i) => [rtl ? 38 : 13, 5 + i * 25, 29, 19]);
  const lines = layout === "two-lines" ? [32, 37, 70, 75].map((y) => [14, y, 66]) : layout === "three-lines" ? [0, 1, 2].flatMap((i) => [10, 16, 22].map((y) => [rtl ? 13 : 46, y + i * 25, rtl ? 34 : 67])) : [];
  const [w, h, x] = layout === "four" ? [80, 57, 0] : [62, 80, 9];
  return (
    <svg viewBox="0 0 80 80" className="h-[68px] w-[68px] shrink-0" aria-hidden>
      <g transform={`translate(0 ${(80 - h) / 2})`}>
        <rect x={x + 0.5} y={0.5} width={w - 1} height={h - 1} rx={2} className="fill-sheet stroke-rule" />
        {lines.map(([x1, y, x2]) => <path key={`${x1}-${y}`} d={`M${x1} ${y}H${x2}`} className="stroke-muted/60" strokeWidth={0.8} />)}
        {slides.map(([sx, sy, sw, sh], i) => (
          <g key={i}><rect x={sx} y={sy} width={sw} height={sh} rx={1.5} fill="#DCEBE5" />
            <text x={sx + sw / 2} y={sy + sh / 2 + 4} textAnchor="middle" className="fill-accent text-[12px] font-bold">{i + 1}</text></g>
        ))}
      </g>
    </svg>
  );
}

const input = "w-full rounded-[8px] bg-sheet px-3 py-2.5 text-sm ring-1 ring-rule focus:outline-none focus:ring-2 focus:ring-accent";

export function ToolOptions({ slug, value, onChange, locale, t }: {
  slug: ToolSlug; value: UiOptions; onChange: (v: UiOptions) => void; locale: Locale; t: Dict;
}) {
  const L = labels[locale];
  const set = <K extends keyof UiOptions>(key: K, v: UiOptions[K]) => onChange({ ...value, [key]: v });

  switch (slug) {
    case "split-pdf":
      return (
        <div className="space-y-4">
          <Field label={L.mode}>
            <Segmented value={value.splitMode} onChange={(v) => set("splitMode", v)}
              items={[{ value: "ranges", label: L.byRange }, { value: "each", label: L.each }]} />
          </Field>
          {value.splitMode === "ranges" && (
            <Field label={L.ranges} help={t.rangesHelp}>
              <input dir="ltr" className={input} value={value.ranges} onChange={(e) => set("ranges", e.target.value)} placeholder="1-3, 5" />
            </Field>
          )}
        </div>
      );
    case "remove-pages":
      return (
        <Field label={L.pages} help={t.pagesHelp}>
          <input dir="ltr" className={input} value={value.pages} onChange={(e) => set("pages", e.target.value)} placeholder="2, 4-6" />
        </Field>
      );
    case "extract-pages":
      return (
        <Field label={L.pages} help={L.extractHelp}>
          <input dir="ltr" className={input} value={value.pages} onChange={(e) => set("pages", e.target.value)} placeholder="1, 3-5" />
        </Field>
      );
    case "pdf-to-jpg":
      return (
        <div className="space-y-4">
          <Field label={L.imageFormat} help={L.imageHelp}>
            <Segmented value={value.imageFormat} onChange={(v) => set("imageFormat", v)}
              items={[{ value: "jpg", label: "JPG" }, { value: "png", label: "PNG" }]} />
          </Field>
          <Field label={L.dpi}>
            <Segmented value={value.dpi} onChange={(v) => set("dpi", v)}
              items={[{ value: 96, label: `${L.dpiLow} · 96` }, { value: 150, label: `${L.dpiMid} · 150` }, { value: 300, label: `${L.dpiHigh} · 300` }]} />
          </Field>
        </div>
      );
    case "rotate-pdf":
      return (
        <Field label={L.angle}>
          <Segmented value={value.angle} onChange={(v) => set("angle", v)}
            items={[{ value: 90, label: "90°" }, { value: 180, label: "180°" }, { value: 270, label: "270°" }]} />
        </Field>
      );
    case "jpg-to-pdf":
      return (
        <div className="space-y-4">
          <Field label={L.pageSize}>
            <Segmented value={value.pageSize} onChange={(v) => set("pageSize", v)}
              items={[{ value: "a4", label: L.a4 }, { value: "fit", label: L.fit }]} />
          </Field>
          <Field label={L.margin}>
            <Segmented value={value.margin} onChange={(v) => set("margin", v)}
              items={[{ value: 0, label: L.none }, { value: 20, label: L.small }, { value: 50, label: L.large }]} />
          </Field>
          <Field label={L.paper} help={L.paperHelp}>
            <Segmented value={value.clean ? "yes" : "no"} onChange={(v) => set("clean", v === "yes")}
              items={[{ value: "no", label: L.asIs }, { value: "yes", label: L.cleaned }]} />
          </Field>
        </div>
      );
    case "slides-handout":
      return (
        <div className="space-y-4">
          <Field label={L.layout}>
            <div className="grid gap-2">
              {([["four", L.four], ["two-lines", L.twoLines], ["three-lines", L.threeLines]] as const).map(([layout, label]) => (
                <button key={layout} type="button" aria-pressed={value.layout === layout} onClick={() => set("layout", layout)}
                  className={`flex items-center gap-4 rounded-[8px] px-3 py-2.5 text-start ring-inset ${value.layout === layout ? "bg-marker-wash ring-2 ring-accent" : "bg-sheet ring-1 ring-rule hover:bg-paper"}`}>
                  <SheetIcon layout={layout} rtl={value.rtl} />
                  <span><span className="block font-bold">{label}</span><span className="block text-xs leading-relaxed text-muted">{L.layoutHelp[layout]}</span></span>
                </button>
              ))}
            </div>
          </Field>
          {value.layout !== "two-lines" && (
            <Field label={L.order}>
              <Segmented value={value.rtl ? "right" : "left"} onChange={(v) => set("rtl", v === "right")}
                items={[{ value: "right", label: L.fromRight }, { value: "left", label: L.fromLeft }]} />
            </Field>
          )}
        </div>
      );
    case "page-numbers":
      return (
        <div className="space-y-4">
          <Field label={L.position}>
            <Segmented value={value.position} onChange={(v) => set("position", v)}
              items={[{ value: "bottom-right", label: L.right }, { value: "bottom-center", label: L.center }, { value: "bottom-left", label: L.left }]} />
          </Field>
          <Field label={L.start}>
            <input type="number" min={1} className={input} value={value.start}
              onChange={(e) => set("start", Math.max(1, Number(e.target.value) || 1))} />
          </Field>
          <Field label={L.format}>
            <Segmented value={value.format} onChange={(v) => set("format", v)}
              items={[{ value: "n", label: L.n }, { value: "n-of-total", label: L.nOf }]} />
          </Field>
          <Field label={L.digits}>
            <Segmented value={value.digits} onChange={(v) => set("digits", v)}
              items={[{ value: "latin", label: "123" }, { value: "arabic", label: "١٢٣" }]} />
          </Field>
        </div>
      );
    case "watermark":
      return (
        <div className="space-y-4">
          <Field label={L.text}>
            <input className={input} value={value.wmText} onChange={(e) => set("wmText", e.target.value)} maxLength={40} />
          </Field>
          <Field label={`${L.opacity}: ${Math.round(value.opacity * 100)}%`}>
            <input type="range" min={0.05} max={0.6} step={0.05} value={value.opacity}
              onChange={(e) => set("opacity", Number(e.target.value))} className="w-full accent-[#0F6B55]" />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={value.diagonal} onChange={(e) => set("diagonal", e.target.checked)} className="accent-[#0F6B55]" />
            {L.diagonal}
          </label>
        </div>
      );
    case "crop-pdf":
      return (
        <Field label={L.margin} help={L.cropHelp}>
          <div className="grid grid-cols-2 gap-3">
            {(["top", "bottom", "right", "left"] as const).map((side) => (
              <label key={side} className="text-xs text-muted">
                {L[side]}
                <input type="number" min={0} max={100} dir="ltr" className={input} value={value.crop[side]}
                  onChange={(e) => set("crop", { ...value.crop, [side]: Math.max(0, Number(e.target.value) || 0) })} />
              </label>
            ))}
          </div>
        </Field>
      );
    case "redact-pdf":
      return (
        <div className="space-y-4">
          <Field label={L.words} help={L.wordsHelp}>
            <textarea rows={3} dir="auto" className={input} value={value.redactWords} onChange={(e) => set("redactWords", e.target.value)} />
          </Field>
          <fieldset className="space-y-2 text-sm">
            <legend className="mb-1 font-semibold text-ink-soft">{L.alsoFind}</legend>
            {(["redactEmails", "redactPhones", "redactIds", "redactIbans"] as const).map((k, i) => (
              <label key={k} className="flex items-center gap-2">
                <input type="checkbox" checked={value[k]} onChange={(e) => set(k, e.target.checked)} className="accent-[#0F6B55]" />
                {[L.emails, L.phones, L.ids, L.ibans][i]}
              </label>
            ))}
          </fieldset>
          <Field label={L.pictures} help={L.picturesHelp}>
            <Segmented value={value.redactSkip ? "skip" : "tell"} onChange={(v) => set("redactSkip", v === "skip")}
              items={[{ value: "tell", label: L.tell }, { value: "skip", label: L.skip }]} />
          </Field>
        </div>
      );
    case "compress-pdf":
      return (
        <div className="space-y-4">
          <Field label={L.compressBy}>
            <Segmented value={value.compressMode} onChange={(v) => set("compressMode", v)}
              items={[{ value: "level", label: L.byLevel }, { value: "target", label: L.byTarget }]} />
          </Field>
          {value.compressMode === "level" ? (
            <Field label={L.level} help={L.levelHelp[value.level]}>
              <Segmented value={value.level} onChange={(v) => set("level", v)}
                items={[{ value: "extreme", label: L.extreme }, { value: "recommended", label: L.recommended }, { value: "low", label: L.low }]} />
            </Field>
          ) : (
            <Field label={L.targetMb} help={L.targetHelp}>
              <div className="space-y-2">
                <input type="number" min={0.1} max={2000} step={0.1} dir="ltr" inputMode="decimal" aria-label={L.targetMb}
                  className={input} value={Number.isFinite(value.targetMb) ? value.targetMb : ""}
                  onChange={(e) => set("targetMb", e.target.valueAsNumber)} />
                <Segmented value={value.targetMb} onChange={(v) => set("targetMb", v)}
                  items={[1, 2, 5, 10].map((mb) => ({ value: mb, label: `${mb} MB` }))} />
              </div>
            </Field>
          )}
        </div>
      );
    case "protect-pdf":
      return (
        <div className="space-y-4">
          <Field label={L.password} help={L.pwHelp}>
            <input type="password" autoComplete="new-password" dir="ltr" className={input}
              value={value.password} onChange={(e) => set("password", e.target.value)} />
          </Field>
          <Field label={L.confirm}>
            <input type="password" autoComplete="new-password" dir="ltr" className={input}
              value={value.confirm} onChange={(e) => set("confirm", e.target.value)} />
          </Field>
          {value.confirm && value.password !== value.confirm && <p className="text-sm text-danger">{L.mismatch}</p>}
        </div>
      );
    case "unlock-pdf":
      return (
        <Field label={L.password} help={L.unlockHelp}>
          <input type="password" autoComplete="off" dir="ltr" className={input}
            value={value.password} onChange={(e) => set("password", e.target.value)} />
        </Field>
      );
    case "ocr-pdf":
      return (
        <div className="space-y-4">
          <Field label={L.docLang}>
            <Segmented value={value.ocrLang} onChange={(v) => set("ocrLang", v)}
              items={[{ value: "ara", label: L.ar }, { value: "ara+eng", label: L.both }, { value: "eng", label: L.en }]} />
          </Field>
          <p className="text-xs leading-relaxed text-muted">{L.ocrHelp}</p>
        </div>
      );
    case "pdf-to-markdown":
    case "pdf-to-word":
      return (
        <div className="space-y-4">
          <Field label={L.scanned}>
            <Segmented value={value.ocrMode} onChange={(v) => set("ocrMode", v)}
              items={[{ value: "auto", label: L.ocrAuto }, { value: "off", label: L.ocrOff }]} />
          </Field>
          {value.ocrMode === "auto" && (
            <Field label={L.docLang}>
              <Segmented value={value.ocrLang} onChange={(v) => set("ocrLang", v)}
                items={[{ value: "ara", label: L.ar }, { value: "ara+eng", label: L.both }, { value: "eng", label: L.en }]} />
            </Field>
          )}
        </div>
      );
    default:
      return null;
  }
}
