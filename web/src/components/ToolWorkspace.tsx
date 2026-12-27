"use client";
/**
 * The shared tool page body: drop zone → file list + options → processing → result.
 *
 * Every tool uses this one component; what differs per tool comes from the
 * registry entry (`Tool`) and the options form.
 */
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Dict, Locale } from "@/lib/i18n";
import { deleteServerTask, runServerTool, type Progress } from "@/lib/api";
import { isDesktop, type ResultAction } from "@/lib/runtime";
import { countPagesInWorker, runInWorker, ToolError } from "@/lib/pdf/client";
import { formReady, type CreateFormOptions, type FormOptions } from "@/lib/pdf/processors";
import { downloadBytes, drawFieldTexts, formatSize, pdfThumbnail, resultFile, setHandoff, sourceOf, takeGiven, takeHandoff } from "@/lib/pdf/browser";
import { extensionsOf, getTool, type Tool } from "@/lib/tools";
import { FileName } from "./FileName";
import { FormFields } from "./FormFields";
import { PageOrganizer } from "./PageOrganizer";
import { runWorkflow, workflowReady, type Step } from "@/lib/workflow";
import { PageStamper } from "./PageStamper";
import { ToolIcon } from "./ToolIcon";
import { WorkflowSteps } from "./WorkflowSteps";
import { defaultOptions, optionsReady, toProcessorOptions, ToolOptions, type UiOptions } from "./ToolOptions";

interface Item {
  id: string;
  file: File;
  bytes: ArrayBuffer;
  pages: number | null;
  thumb: string | null;
}

interface Result {
  name: string;
  bytes: Uint8Array;
  inputSize: number;
  taskId?: string; // set for server tools, so the user can delete the server copy
}

type Stage =
  | { kind: "edit" }
  | { kind: "processing"; progress?: Progress; step?: string }
  | { kind: "done"; output: Result }
  | { kind: "error"; code: string; step?: string };

const isPdf = (f: File) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf");
const isImage = (f: File) => /^image\/(jpeg|png)$/.test(f.type) || /\.(jpe?g|png)$/i.test(f.name);

function pageCount(n: number, locale: Locale): string {
  if (locale === "en") return n === 1 ? "1 page" : `${n} pages`;
  if (n === 1) return "صفحة واحدة";
  if (n === 2) return "صفحتان";
  return `${n} ${n % 100 >= 3 && n % 100 <= 10 ? "صفحات" : "صفحة"}`;
}

export function ToolWorkspace({ tool, locale, t }: { tool: Tool; locale: Locale; t: Dict }) {
  const [items, setItems] = useState<Item[]>([]);
  // Interactive tools (organize, sign, edit, forms) build their processor options directly.
  const [editorOpts, setEditorOpts] = useState<unknown>(null);
  const editor = ["organize-pdf", "sign-pdf", "edit-pdf", "fill-form", "create-form"].includes(tool.slug);
  const [steps, setSteps] = useState<Step[]>([]); // workflow only
  const [options, setOptions] = useState<UiOptions>(() => defaultOptions(locale));
  const [stage, setStage] = useState<Stage>({ kind: "edit" });
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const text = tool.text[locale];

  const [deleted, setDeleted] = useState(false);
  const [saved, setSaved] = useState<{ path?: string; failed?: boolean }>({}); // the result on this computer
  const [held, setHeld] = useState<number | null>(null); // the card being dragged…
  const [gap, setGap] = useState<number | null>(null);   // …and the gap it would land in

  const acceptsFile = useCallback(
    (f: File) => extensionsOf(tool).some((ext) => f.name.toLowerCase().endsWith(ext)),
    [tool],
  );

  /** Reads files, then fills in page counts and thumbnails as they become ready. */
  const addFiles = useCallback(async (list: FileList | File[]) => {
    const incoming = Array.from(list);
    const valid = incoming.filter(acceptsFile);
    setNotice(valid.length < incoming.length ? t.wrongType : null);
    if (valid.length === 0) return;

    const chosen = tool.multiple ? valid : valid.slice(0, 1);
    let fresh: Item[];
    try {
      fresh = await Promise.all(
        chosen.map(async (file) => ({
          id: crypto.randomUUID(), file, bytes: await file.arrayBuffer(), pages: null, thumb: null,
        })),
      );
    } catch {
      return setNotice(t.unreadable); // moved, or held by another program
    }
    setItems((prev) => (tool.multiple ? [...prev, ...fresh] : fresh));
    setStage({ kind: "edit" });

    for (const item of fresh) {
      const update = (patch: Partial<Item>) =>
        setItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, ...patch } : it)));
      if (isPdf(item.file)) {
        countPagesInWorker(item.bytes).then((pages) => update({ pages }));
        pdfThumbnail(item.bytes).then((thumb) => update({ thumb }));
      } else if (isImage(item.file)) {
        update({ thumb: URL.createObjectURL(item.file) });
      } // Office documents keep the tool icon as their thumbnail.
    }
  }, [acceptsFile, t.unreadable, t.wrongType, tool.multiple]);

  // Pick up a result handed over from the previous tool.
  useEffect(() => {
    const handed = takeHandoff();
    if (handed.length) addFiles(handed);
    // Desktop: files dropped on the tray menu arrive here.
    takeGiven().then((files) => { if (files.length) addFiles(files); });
  }, [addFiles]);

  /** Moves a file to the gap before position `to` (as counted before the move). */
  const place = (from: number, to: number) =>
    setItems((prev) => {
      const next = [...prev];
      next.splice(to > from ? to - 1 : to, 0, ...next.splice(from, 1));
      return next;
    });
  const move = (index: number, delta: number) => place(index, delta > 0 ? index + 2 : index - 1);

  const run = async () => {
    setStage({ kind: "processing" });
    setDeleted(false);
    setSaved({});
    let step: string | undefined; // the workflow step being run, named in progress and errors
    try {
      let opts = editor ? editorOpts : await toProcessorOptions(tool.slug, options);
      if (tool.slug === "fill-form") {
        const form = editorOpts as FormOptions;
        opts = { ...form, pictures: await drawFieldTexts(form.values) };
      }
      const inputSize = items.reduce((sum, it) => sum + it.file.size, 0);
      let output: Result;
      if (tool.slug === "workflow") {
        abortRef.current = new AbortController();
        output = { inputSize, ...(await runWorkflow(items.map((it) => it.file), steps, abortRef.current.signal, (i) => {
          step = i < 0 ? undefined : `${i + 1}/${steps.length} — ${getTool(steps[i].slug)!.text[locale].name}`;
          setStage({ kind: "processing", step });
        })) };
      } else if (tool.runsOn === "server") {
        abortRef.current = new AbortController();
        output = await runServerTool(tool.slug, items.map((it) => it.file), opts, abortRef.current.signal,
          (progress) => setStage({ kind: "processing", progress }));
      } else {
        const inputs = items.map((it) => ({ name: it.file.name, type: it.file.type, bytes: it.bytes }));
        output = { ...(await runInWorker(tool.slug, inputs, opts, `${tool.slug}.zip`)), inputSize };
      }
      setStage({ kind: "done", output });
    } catch (err) {
      if (abortRef.current?.signal.aborted) return setStage({ kind: "edit" });
      setStage({ kind: "error", code: err instanceof ToolError ? err.code : "unknown", step });
    }
  };

  /** Open, show or save the result; the first two save it beside the original, once. */
  const act = async (action: ResultAction, output: Result) => {
    const bridge = window.warqly?.result;
    if (!bridge) return downloadBytes(output.bytes, output.name);
    const source = sourceOf(items[0].file);
    try {
      let path = action !== "saveAs" && saved.path ? await bridge(action, source, output.name) : null;
      path ??= await bridge(action, source, output.name, output.bytes);
      if (path) setSaved({ path });
    } catch {
      setSaved({ failed: true });
    }
  };

  const reset = () => {
    setItems([]);
    setEditorOpts(null);
    setStage({ kind: "edit" });
    setNotice(null);
  };

  const errorMessages: Record<string, string> = {
    needMore: t.needMore, invalidRanges: t.invalidRanges, encrypted: t.encrypted, wrongType: t.wrongType,
    wrongPassword: t.wrongPassword, tooLarge: t.tooLarge, tooManyFiles: t.tooManyFiles, timeout: t.timeout,
    convertFailed: t.convertFailed, toolUnavailable: t.toolUnavailable, serverDown: t.serverDown,
    tooManyPages: t.tooManyPages, ocrLanguageMissing: t.ocrLanguageMissing, noText: t.noText, someNotFound: t.someNotFound,
    nothingFound: t.nothingFound,
  };
  const errorMessage = (code: string) =>
    code === "toolUnavailable" && ["office-to-pdf", "workflow"].includes(tool.slug) && isDesktop()
      ? t.needsLibreOffice
      : errorMessages[code] ?? t.errorTitle;

  // One bad file stops them all, so name it: a PDF that got no thumbnail is locked or damaged.
  const suspects = (code: string) => items.length > 1 && ["encrypted", "wrongType"].includes(code)
    ? items.filter((it) => isPdf(it.file) && !it.thumb).map((it) => it.file.name) : [];

  const progressLabel = (p?: Progress) =>
    !p ? t.processing
    : p.phase === "uploading" ? `${t.uploading} ${p.percent}%`
    : p.phase === "queued" ? t.queued
    : t.processing;

  // ------------------------------------------------------------- result --
  if (stage.kind === "done") {
    const { output } = stage;
    const canHandOff = output.name.endsWith(".pdf");
    const [file, folder] = (saved.path ?? "").split(/[\\/]/).reverse();
    const less = output.inputSize > output.bytes.byteLength
      ? Math.round((1 - output.bytes.byteLength / output.inputSize) * 100) : 0;
    return (
      <section className="sheet mx-auto max-w-2xl px-6 py-10 text-center sm:px-10" aria-live="polite">
        <svg viewBox="0 0 48 48" className="mx-auto h-14 w-14 text-accent" fill="none" stroke="currentColor"
          strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="24" cy="24" r="20" />
          <path d="M15 24.5l6 6 12-13" />
        </svg>
        <h2 className="mt-4 text-3xl font-bold">{t.done}</h2>
        <p className="mt-2 text-muted"><FileName name={output.name} /> — <bdi dir="ltr">{formatSize(output.bytes.byteLength)}</bdi></p>
        {tool.slug === "compress-pdf" && options.compressMode === "target" && output.name.endsWith(".pdf")
          && output.bytes.byteLength > options.targetMb * 1024 * 1024 && (
          <p className="mx-auto mt-4 max-w-md text-sm text-danger">{t.targetMissed.replace("{size}", `${options.targetMb} MB`)}</p>
        )}
        {tool.slug === "compress-pdf" && less > 0 && (
          <p className="mt-4 inline-block bg-marker-wash px-3 py-1 font-semibold">
            {t.saved} {less}%{" "}
            <span className="ms-1 font-normal text-muted" dir="ltr">
              ({formatSize(output.inputSize)} → {formatSize(output.bytes.byteLength)})
            </span>
          </p>
        )}
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button onClick={() => act("open", output)} className="btn-primary px-10 text-lg">{isDesktop() ? t.openFile : t.download}</button>
          {isDesktop() && (
            <>
              <button onClick={() => act("show", output)} className="btn-quiet">{t.showInFolder}</button>
              <button onClick={() => act("saveAs", output)} className="btn-quiet">{t.saveAs}</button>
            </>
          )}
        </div>
        {isDesktop() && (
          <p className={`mt-4 text-sm ${saved.failed ? "text-danger" : "text-muted"}`}>
            {saved.failed ? t.saveFailed : saved.path
              ? <>{t.savedAt} <bdi className="text-ink" title={saved.path}>{folder}</bdi>: <FileName name={file!} className="text-ink" /></>
              : t.willSave}
          </p>
        )}
        <button onClick={reset} className="mt-5 text-sm text-muted underline underline-offset-4 hover:text-ink">{t.startOver}</button>

        {output.taskId && !isDesktop() && (
          <p className="mt-5 text-sm">
            {deleted
              ? <span className="text-accent">{t.deleted}</span>
              : <button onClick={() => deleteServerTask(output.taskId!).then(() => setDeleted(true)).catch(() => {})}
                  className="text-muted underline underline-offset-4 hover:text-danger">{t.deleteNow}</button>}
          </p>
        )}

        {canHandOff && tool.next.length > 0 && (
          <div className="mt-10 border-t border-rule pt-6 text-start">
            <h3 className="mb-2 text-lg font-semibold text-ink-soft">{t.nextTools}</h3>
            <ul className="grid gap-1 sm:grid-cols-2">
              {tool.next.map((slug) => (
                <li key={slug}>
                  <Link href={`/${locale}/${slug}`}
                    onClick={() => setHandoff(resultFile(output.bytes, output.name, items[0].file))}
                    className="group flex items-center gap-3 rounded-[8px] px-2 py-2.5 hover:bg-paper">
                    <ToolIcon slug={slug} className="h-5 w-5 shrink-0 text-accent" />
                    <span className="marker">{getTool(slug)!.text[locale].name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    );
  }

  // -------------------------------------------------------- empty state --
  const picker = (
    <input ref={inputRef} type="file" hidden accept={tool.accept} multiple={tool.multiple}
      onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} />
  );

  const dropHandlers = {
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); if (held === null) setDragging(true); },
    onDragLeave: () => setDragging(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      if (held === null) addFiles(e.dataTransfer.files);
      else if (gap !== null) place(held, gap);
    },
  };

  if (items.length === 0) {
    return (
      <section {...dropHandlers}
        className={`sheet mx-auto flex max-w-2xl flex-col items-center px-6 py-14 text-center transition-shadow ${dragging ? "shadow-lift ring-2 ring-accent" : ""}`}>
        {picker}
        <ToolIcon slug={tool.slug} className="h-14 w-14 text-accent" />
        <button onClick={() => inputRef.current?.click()} className="btn-primary mt-6 px-10 text-lg">{t.choose}</button>
        <p className="mt-3 text-muted">{t.dropOr} {t.dropTitle}</p>
        {notice && <p className="mt-4 text-sm text-danger">{notice}</p>}
      </section>
    );
  }

  // ------------------------------------------------------ editing state --
  const busy = stage.kind === "processing";
  const sortable = tool.multiple && items.length > 1 && !busy;
  const enough = items.length >= tool.minFiles;
  const editorReady = !editor || (editorOpts !== null
    && !("stamps" in (editorOpts as object) && (editorOpts as { stamps: unknown[] }).stamps.length === 0)
    && !("fields" in (editorOpts as object) && !formReady((editorOpts as CreateFormOptions).fields))
    && !("pages" in (editorOpts as object) && (editorOpts as { pages: unknown[] }).pages.length === 0));
  const ready = enough && (tool.slug === "workflow" ? workflowReady(steps) : optionsReady(tool.slug, options)) && editorReady && !busy;
  const uploadPercent = stage.kind === "processing" && stage.progress?.phase === "uploading" ? stage.progress.percent : null;
  const iconBtn = "grid h-7 w-7 place-items-center rounded hover:bg-sheet";
  const arrow = (d: string) => (
    <svg viewBox="0 0 16 16" className="h-4 w-4 rtl:rotate-180" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
      <path d={d} />
    </svg>
  );

  return (
    <section {...(editor ? {} : dropHandlers)} aria-busy={busy} className="mx-auto grid max-w-6xl gap-8 lg:grid-cols-[1fr_340px]">
      {picker}
      <div className={`rounded-[10px] p-1 transition-shadow ${dragging ? "ring-2 ring-accent" : ""}`}>
        {editor ? (
          tool.slug === "organize-pdf" ? <PageOrganizer bytes={items[0].bytes} onChange={setEditorOpts} t={t} />
          : tool.slug === "fill-form" ? <FormFields bytes={items[0].bytes} onChange={setEditorOpts} t={t} />
          : <PageStamper bytes={items[0].bytes} mode={tool.slug === "sign-pdf" ? "sign" : tool.slug === "create-form" ? "form" : "edit"} locale={locale} onChange={setEditorOpts} t={t} />
        ) : (
        <ul className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4">
          {items.map((it, i) => (
            <li key={it.id} className={`relative ${sortable ? "cursor-grab" : ""}`} draggable={sortable}
              onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; setHeld(i); }}
              onDragEnd={() => { setHeld(null); setGap(null); }}
              onDragOver={(e) => {
                if (held === null) return;
                const box = e.currentTarget.getBoundingClientRect();
                const after = (e.clientX < box.left + box.width / 2) === (locale === "ar"); // Arabic runs right to left
                setGap(after ? i + 1 : i);
              }}>
              {held !== null && gap !== null && gap !== held && gap !== held + 1 && (gap === i || (gap === i + 1 && i === items.length - 1)) && (
                <span data-gap aria-hidden className={`absolute bottom-12 top-0 z-10 w-1 rounded-full bg-accent ${gap === i ? "-start-3" : "-end-3"}`} />
              )}
              <div className={`sheet relative flex aspect-[3/4] transition-shadow ${held === i ? "opacity-60 shadow-lift" : ""} items-center justify-center overflow-hidden p-2`}>
                {it.thumb
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={it.thumb} alt="" draggable={false} className="max-h-full max-w-full object-contain" />
                  : <ToolIcon slug={tool.slug} className="h-10 w-10 text-rule" />}
                {tool.multiple && items.length > 1 && (
                  <span className="absolute start-2 top-2 grid h-6 min-w-6 place-items-center rounded-full bg-ink px-1.5 text-xs font-semibold text-white">{i + 1}</span>
                )}
              </div>
              <p className="mt-2 text-sm font-medium"><FileName name={it.file.name} /></p>
              <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted">
                <span>
                  <bdi dir="ltr">{formatSize(it.file.size)}</bdi>
                  {it.pages != null && <> — {pageCount(it.pages, locale)}</>}
                </span>
                <span className="flex items-center">
                  {tool.multiple && items.length > 1 && (
                    <>
                      <button aria-label={t.moveUp} onClick={() => move(i, -1)} disabled={i === 0}
                        className={`${iconBtn} disabled:opacity-30`}>{arrow("M10 3.5L5.5 8l4.5 4.5")}</button>
                      <button aria-label={t.moveDown} onClick={() => move(i, 1)} disabled={i === items.length - 1}
                        className={`${iconBtn} disabled:opacity-30`}>{arrow("M6 3.5l4.5 4.5L6 12.5")}</button>
                    </>
                  )}
                  <button aria-label={t.remove} onClick={() => setItems((p) => p.filter((x) => x.id !== it.id))}
                    className={`${iconBtn} hover:text-danger`}>
                    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
                      <path d="M4 4l8 8M12 4l-8 8" />
                    </svg>
                  </button>
                </span>
              </div>
            </li>
          ))}
          {tool.multiple && (
            <li>
              <button onClick={() => inputRef.current?.click()}
                className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-2 rounded-[6px] border border-dashed border-muted/50 text-muted hover:border-accent hover:text-accent">
                <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span className="text-sm">{t.addMore}</span>
              </button>
            </li>
          )}
        </ul>
        )}
        {notice && <p className="mt-4 text-sm text-danger">{notice}</p>}
      </div>

      <aside className="sheet flex flex-col p-6 lg:sticky lg:top-6 lg:self-start">
        {(editor || ["merge-pdf", "office-to-pdf", "pdf-to-excel", "repair-pdf", "compare-pdf", "pdf-to-pptx", "pdf-to-pdfa", "html-to-pdf"].includes(tool.slug)) ? (
          <p className="leading-relaxed text-ink-soft">{tool.slug === "merge-pdf" ? t.orderHint : text.desc}</p>
        ) : (
          <>
            <h2 className="border-b border-rule pb-3 text-xl font-semibold">{t.options}</h2>
            <div className="pt-5">
              {tool.slug === "workflow"
                ? <WorkflowSteps steps={steps} onChange={setSteps} locale={locale} t={t} />
                : <ToolOptions slug={tool.slug} value={options} onChange={setOptions} locale={locale} t={t} />}
            </div>
          </>
        )}
        {!enough && <p className="mt-5 text-sm text-ink-soft">{t.needMore}</p>}
        {stage.kind === "error" && (
          <p role="alert" className="mt-5 border-s-[3px] border-danger bg-danger/5 px-3 py-2 text-sm text-danger">{stage.step && <bdi className="block font-semibold">{stage.step}</bdi>}{errorMessage(stage.code)}
            {suspects(stage.code).map((name) => <span key={name} className="block font-semibold"><FileName name={name} /></span>)}</p>
        )}
        <button data-run disabled={!ready} onClick={run} className="btn-primary mt-6 w-full py-3.5 text-lg">
          {busy ? stage.step ?? progressLabel(stage.progress) : text.action}
        </button>
        {busy && tool.runsOn === "server" && (
          <>
            <div className="mt-3 h-1 overflow-hidden rounded bg-rule" aria-hidden>
              {uploadPercent !== null
                ? <div className="h-full bg-accent transition-[width]" style={{ width: `${uploadPercent}%` }} />
                : <div className="h-full w-2/5 animate-slide rounded bg-accent" />}
            </div>
            <button data-cancel onClick={() => abortRef.current?.abort()} className="btn-quiet mt-4 w-full">{t.cancel}</button>
          </>
        )}
      </aside>
    </section>
  );
}
