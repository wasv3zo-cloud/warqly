"use client";
/** Pictures of what a tool will make, drawn by the tool itself, so they can't differ from the result. */
import { useEffect, useState } from "react";
import { deleteServerTask, runServerTool } from "@/lib/api";
import type { Locale } from "@/lib/i18n";
import { formatSize, pdfThumbnail } from "@/lib/pdf/browser";
import type { ToolSlug } from "@/lib/tools";

/** Runs a tool on one file and returns the first page of the result. */
export async function enginePicture(slug: ToolSlug, file: File, options: object, width: number, signal: AbortSignal) {
  const out = await runServerTool(slug, [file], options, signal, () => {});
  deleteServerTask(out.taskId).catch(() => {});
  const size = out.bytes.byteLength; // before PDF.js takes the bytes
  return { url: await pdfThumbnail(out.bytes.buffer as ArrayBuffer, width), size };
}

function usePicture(slug: ToolSlug, file: File, options: object, width: number) {
  const [picture, setPicture] = useState<{ url: string | null; size: number } | null>(null);
  const key = JSON.stringify(options);
  useEffect(() => {
    const stop = new AbortController();
    enginePicture(slug, file, JSON.parse(key), width, stop.signal)
      .then((p) => { if (!stop.signal.aborted) setPicture(p); })
      .catch(() => {}); // running the tool will say what is wrong
    return () => stop.abort();
  }, [slug, file, key, width]);
  return picture;
}

const text = {
  ar: {
    before: "قبل", after: "بعد", slide: "اسحب الخط لترى الفرق", one: "هذه الصورة:", from: "من", to: "إلى", sheet: "الورقة الأولى كما ستُطبع",
    slides: (n: number) => (n === 1 ? "شريحة واحدة" : n === 2 ? "شريحتان" : `${n} ${n % 100 >= 3 && n % 100 <= 10 ? "شرائح" : "شريحة"}`),
    sheets: (n: number) => (n === 1 ? "ورقة واحدة" : n === 2 ? "ورقتين" : `${n} ${n % 100 >= 3 && n % 100 <= 10 ? "ورقات" : "ورقة"}`), on: "في",
  },
  en: {
    before: "Before", after: "After", slide: "Drag the line to compare", one: "This picture:", from: "from", to: "to", sheet: "The first sheet as it will print",
    slides: (n: number) => `${n} slide${n === 1 ? "" : "s"}`, sheets: (n: number) => `${n} sheet${n === 1 ? "" : "s"}`, on: "on",
  },
};
const marked = "bg-[linear-gradient(#F2C14E,#F2C14E)] bg-[length:100%_36%] bg-[0_84%] bg-no-repeat font-bold";

/** One photo of a page, before and after cleaning, with a line to drag between the two. */
export function CleanCompare({ file, locale }: { file: File; locale: Locale }) {
  const L = text[locale];
  const [at, setAt] = useState(50);
  const before = usePicture("jpg-to-pdf", file, { pageSize: "fit", margin: 0, clean: false }, 900);
  const after = usePicture("jpg-to-pdf", file, { pageSize: "fit", margin: 0, clean: true }, 900);
  const tag = "pointer-events-none absolute top-4 rounded-full bg-ink px-4 py-1 text-sm font-semibold text-white";
  if (!before?.url || !after?.url) return <div className="sheet mx-auto mb-8 h-[520px] w-[390px] animate-pulse" aria-busy />;
  return (
    <figure data-compare className="mb-8 flex flex-col items-center gap-3">
      <div className="relative overflow-hidden rounded-[6px] shadow-lift">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={after.url} alt={L.after} className="block max-h-[540px] max-w-full" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={before.url} alt={L.before} className="absolute inset-0 h-full w-full" style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }} />
        <span className={`${tag} left-4`}>{L.before}</span><span className={`${tag} right-4`}>{L.after}</span>
        <span aria-hidden className="pointer-events-none absolute inset-y-0 w-[3px] -translate-x-1/2 bg-accent" style={{ left: `${at}%` }}>
          <span className="absolute left-1/2 top-1/2 grid h-11 w-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-accent text-white shadow-lift">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round"><path d="M9 7l-5 5 5 5 M15 7l5 5-5 5" /></svg>
          </span>
        </span>
        <input type="range" min={0} max={100} value={at} dir="ltr" aria-label={L.slide} onChange={(e) => setAt(Number(e.target.value))}
          className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0" />
      </div>
      <figcaption className="text-sm text-muted">{L.slide}.{after.size < before.size && <> {L.one} {L.from} <bdi dir="ltr">{formatSize(before.size)}</bdi> {L.to} <bdi dir="ltr" className={`text-ink ${marked}`}>{formatSize(after.size)}</bdi></>}</figcaption>
    </figure>
  );
}

/** The first sheet of a handout, and how much paper it takes. */
export function HandoutSheet({ file, pages, options, locale }: { file: File; pages: number | null; options: { layout: string; rtl: boolean }; locale: Locale }) {
  const L = text[locale];
  const sheet = usePicture("slides-handout", file, { ...options, preview: true }, 1100);
  const each = { four: 4, "two-lines": 2, "three-lines": 3 }[options.layout]!;
  return (
    <figure data-sheet className="flex flex-col items-center gap-4">
      {/* above the sheet, so it is seen without scrolling */}
      {pages !== null && <figcaption><b>{L.slides(pages)}</b> {L.on} <span className={marked}>{L.sheets(Math.ceil(pages / each))}</span></figcaption>}
      {sheet?.url
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={sheet.url} alt={L.sheet} className="block max-h-[560px] max-w-full rounded-[3px] shadow-lift" />
        : <div className="sheet h-[440px] w-full max-w-[620px] animate-pulse" aria-busy />}
    </figure>
  );
}
