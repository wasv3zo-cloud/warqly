"use client";
/** "Your file is ready": the result as a stamped sheet, beside what can be done with it. */
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Dict, Locale } from "@/lib/i18n";
import { deleteServerTask } from "@/lib/api";
import { isDesktop, type ResultAction } from "@/lib/runtime";
import { downloadBytes, formatSize, pdfThumbnail, resultFile, SAMPLES, setHandoff, sourceOf } from "@/lib/pdf/browser";
import { countPagesInWorker } from "@/lib/pdf/client";
import { getTool, type Tool } from "@/lib/tools";
import { FileName } from "./FileName";
import { ToolIcon } from "./ToolIcon";

export interface Result {
  name: string;
  bytes: Uint8Array;
  inputSize: number;
  taskId?: string; // set for server tools, so the user can delete the server copy
}

export function pageCount(n: number, locale: Locale): string {
  if (locale === "en") return n === 1 ? "1 page" : `${n} pages`;
  if (n === 1) return "صفحة واحدة";
  if (n === 2) return "صفحتان";
  return `${n} ${n % 100 >= 3 && n % 100 <= 10 ? "صفحات" : "صفحة"}`;
}

export function ResultCard({ tool, output, from, targetMb, locale, t, onReset }: {
  tool: Tool; output: Result; from: File; targetMb: number | null; locale: Locale; t: Dict; onReset: () => void;
}) {
  const [deleted, setDeleted] = useState(false);
  const [saved, setSaved] = useState<{ path?: string; failed?: boolean }>({}); // the result on this computer
  const [thumb, setThumb] = useState<string | null>(null);
  const [pages, setPages] = useState<number | null>(null);
  const size = output.bytes.byteLength;
  const isPdf = output.name.endsWith(".pdf"), kind = output.name.split(".").pop()!.toUpperCase();
  const less = tool.slug === "compress-pdf" && output.inputSize > size ? Math.round((1 - size / output.inputSize) * 100) : 0;
  const [file, folder] = (saved.path ?? "").split(/[\\/]/).reverse();

  useEffect(() => {
    if (!isPdf) return;
    const bytes = output.bytes.buffer as ArrayBuffer;
    pdfThumbnail(bytes, 560).then(setThumb);
    countPagesInWorker(bytes).then(setPages);
  }, [isPdf, output]);

  /** Open, show or save the result; the first two save it beside the original, once. */
  const act = async (action: ResultAction) => {
    const bridge = window.warqly?.result;
    if (!bridge) return downloadBytes(output.bytes, output.name);
    const source = sourceOf(from);
    try {
      let path = action !== "saveAs" && saved.path ? await bridge(action, source, output.name) : null;
      path ??= await bridge(action, source, output.name, output.bytes);
      if (path) setSaved({ path });
    } catch {
      setSaved({ failed: true });
    }
  };
  const [before, after] = (kind === "ZIP" ? t.lighterMany : t.lighter).split("{n}");

  return (
    <section data-result className="mx-auto flex max-w-5xl flex-wrap items-center justify-center gap-x-20 gap-y-12 pt-2" aria-live="polite">
      <div className="relative h-[360px] w-[262px] shrink-0">
        <span className="sheet absolute inset-0 rotate-[4deg]" aria-hidden />
        <div className="sheet absolute inset-0 grid rotate-[-2deg] place-items-center overflow-hidden shadow-lift">
          {thumb
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={thumb} alt="" className="max-h-full max-w-full object-contain" />
            : <span className="flex flex-col items-center gap-3 text-xl font-bold text-ink-soft"><ToolIcon slug={tool.slug} className="h-14 w-14 text-accent" />{kind}</span>}
        </div>
        <span aria-hidden className="stamp absolute -end-9 bottom-7 grid h-[112px] w-[112px] place-items-center rounded-full border-4 border-double border-accent bg-sheet/90 font-display text-[28px] font-bold text-accent">{t.stamp}</span>
      </div>
      <div className="w-full max-w-[520px]">
        <h2 className="text-4xl font-bold leading-snug">
          {less > 0 ? <>{before}<span className="bg-[linear-gradient(#F2C14E,#F2C14E)] bg-[length:100%_36%] bg-[position:0_84%] bg-no-repeat tabular-nums">{less}%</span>{after}</> : t.done}
        </h2>
        <p className="mt-2 text-lg tabular-nums text-muted">
          {less > 0 && <>{t.from} <bdi dir="ltr">{formatSize(output.inputSize)}</bdi> {t.to} </>}<bdi dir="ltr">{formatSize(size)}</bdi>
          {pages ? <> — {pageCount(pages, locale)}</> : null}
        </p>
        {targetMb !== null && isPdf && size > targetMb * 1024 * 1024 && (
          <p className="mt-3 text-sm text-danger">{t.targetMissed.replace("{size}", `${targetMb} MB`)}</p>
        )}
        {SAMPLES.includes(sourceOf(from).name) && isDesktop() && <p className="mt-3 inline-block rounded-[6px] bg-marker-wash px-3 py-1.5 text-[15px]">{t.trialNext}</p>}
        <div className="mt-6 flex flex-wrap gap-3">
          <button onClick={() => act("open")} className="btn-primary px-8 text-lg">{isDesktop() ? t.openFile : t.download}</button>
          {isDesktop() && (
            <>
              <button onClick={() => act("show")} className="btn-quiet bg-sheet">{t.showInFolder}</button>
              <button onClick={() => act("saveAs")} className="btn-quiet bg-sheet">{t.saveAs}</button>
            </>
          )}
        </div>
        <p className={`mt-4 text-sm ${saved.failed ? "text-danger" : "text-muted"}`}>
          {saved.failed ? t.saveFailed : saved.path
            ? <>{t.savedAt} <bdi className="text-ink" title={saved.path}>{folder}</bdi>: <FileName name={file!} className="text-ink" /></>
            : <>{isDesktop() && t.willSave} <FileName name={output.name} className="text-ink" /></>}
        </p>
        {output.taskId && !isDesktop() && (
          <p className="mt-3 text-sm">
            {deleted
              ? <span className="text-accent">{t.deleted}</span>
              : <button onClick={() => deleteServerTask(output.taskId!).then(() => setDeleted(true)).catch(() => {})}
                  className="text-muted underline underline-offset-4 hover:text-danger">{t.deleteNow}</button>}
          </p>
        )}
        <div className="mt-6 border-t border-rule pt-5">
          {isPdf && tool.next.length > 0 && <h3 className="mb-3 text-[15px] font-semibold text-muted">{t.nextTools}</h3>}
          <div className="flex flex-wrap items-center gap-3">
            {isPdf && tool.next.map((slug) => (
              <Link key={slug} href={`/${locale}/${slug}`} onClick={() => setHandoff(resultFile(output.bytes, output.name, from))}
                className="group sheet flex h-12 items-center gap-2.5 px-4 font-semibold transition-transform duration-200 hover:-translate-y-0.5">
                <ToolIcon slug={slug} className="h-5 w-5 shrink-0 text-accent" /><span className="marker">{getTool(slug)!.text[locale].name}</span>
              </Link>
            ))}
            <button onClick={onReset} className="px-2 py-2 text-sm text-muted underline underline-offset-4 hover:text-ink">{t.startOver}</button>
          </div>
        </div>
      </div>
    </section>
  );
}
