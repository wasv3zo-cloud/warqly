"use client";
/**
 * Workflows: several tools run one after another on the same files.
 *
 * Word files and pictures become PDFs first. A step that joins files (merge) gets them all;
 * every other step runs on each file by itself. Several results come back as one ZIP.
 */
import { defaultOptions, optionsReady, toProcessorOptions, type UiOptions } from "@/components/ToolOptions";
import { deleteServerTask, runServerTool } from "./api";
import type { Locale } from "./i18n";
import { runInWorker, ToolError } from "./pdf/client";
import { getTool, type ToolSlug } from "./tools";

export interface Step { id: string; slug: ToolSlug; options: UiOptions }
export interface SavedWorkflow { name: string; steps: { slug: ToolSlug; options: Partial<UiOptions> }[] }

/** Give back a PDF, so another step can follow. */
export const MIDDLE: ToolSlug[] = ["merge-pdf", "unlock-pdf", "repair-pdf", "rotate-pdf", "crop-pdf", "remove-pages", "extract-pages",
  "ocr-pdf", "redact-pdf", "watermark", "page-numbers", "compress-pdf"];
/** Nothing can follow these: they give another format, several files, or a locked one. */
export const LAST: ToolSlug[] = ["protect-pdf", "split-pdf", "pdf-to-word", "pdf-to-excel", "pdf-to-pptx", "pdf-to-jpg", "pdf-to-markdown", "pdf-to-pdfa"];

export const newStep = (slug: ToolSlug, locale: Locale, options: Partial<UiOptions> = {}): Step =>
  ({ id: crypto.randomUUID(), slug, options: { ...defaultOptions(locale), ...options } });

export const workflowReady = (steps: Step[]) => steps.length > 0 && steps.every((s) => optionsReady(s.slug, s.options));

const extension = (name: string) => name.match(/\.[^.]+$/)?.[0].toLowerCase() ?? "";
const stem = (name: string) => name.replace(/\.[^.]+$/, "");

async function runOne(slug: ToolSlug, files: File[], opts: unknown, signal: AbortSignal): Promise<File> {
  let out: { name: string; bytes: Uint8Array };
  if (getTool(slug)!.runsOn === "server") {
    const res = await runServerTool(slug, files, opts, signal, () => {});
    deleteServerTask(res.taskId).catch(() => {}); // only the last result is kept, and it is in memory
    out = res;
  } else {
    const inputs = await Promise.all(files.map(async (f) => ({ name: f.name, type: f.type, bytes: await f.arrayBuffer() })));
    out = await runInWorker(slug, inputs, opts, `${slug}.zip`);
  }
  if (signal.aborted) throw new ToolError("cancelled");
  // The file keeps its own name all the way, instead of collecting a suffix per step.
  const name = slug === "merge-pdf" ? out.name : stem(files[0].name) + extension(out.name);
  return new File([out.bytes as Uint8Array<ArrayBuffer>], name, { type: extension(name) === ".pdf" ? "application/pdf" : "" });
}

export async function runWorkflow(files: File[], steps: Step[], signal: AbortSignal, onStep: (index: number) => void) {
  onStep(-1);
  let current: File[] = [];
  for (const f of files) {
    const ext = extension(f.name);
    current.push(ext === ".pdf" ? f
      : /^\.(jpe?g|png)$/.test(ext) ? await runOne("jpg-to-pdf", [f], { pageSize: "a4", margin: 20 }, signal)
      : await runOne("office-to-pdf", [f], {}, signal));
  }
  for (const [i, step] of steps.entries()) {
    onStep(i);
    const opts = await toProcessorOptions(step.slug, step.options);
    if (step.slug === "merge-pdf") {
      if (current.length > 1) current = [await runOne(step.slug, current, opts, signal)];
      continue;
    }
    const next: File[] = [];
    for (const f of current) next.push(await runOne(step.slug, [f], opts, signal));
    current = next;
  }

  if (current.length === 1) {
    const [f] = current;
    return { name: `${stem(f.name)}_workflow${extension(f.name)}`, bytes: new Uint8Array(await f.arrayBuffer()) };
  }
  const zip = new (await import("jszip")).default();
  current.forEach((f, i) => {
    const taken = current.findIndex((other) => other.name === f.name) < i;
    zip.file(taken ? `${stem(f.name)} (${i + 1})${extension(f.name)}` : f.name, f.arrayBuffer());
  });
  return { name: "workflow.zip", bytes: await zip.generateAsync({ type: "uint8array" }) };
}

// ------------------------------------------------------- saved workflows --

const KEY = "warqly-workflows";

export async function loadWorkflows(): Promise<SavedWorkflow[]> {
  try {
    const text = window.warqly?.loadWorkflows ? await window.warqly.loadWorkflows() : localStorage.getItem(KEY);
    const list: unknown = JSON.parse(text || "[]");
    if (!Array.isArray(list)) return [];
    // A tool this version doesn't know is dropped rather than breaking the page.
    return (list as SavedWorkflow[]).filter((w) => typeof w?.name === "string" && Array.isArray(w.steps))
      .map((w) => ({ name: w.name, steps: w.steps.filter((s) => MIDDLE.includes(s?.slug) || LAST.includes(s?.slug)) }));
  } catch {
    return [];
  }
}

/** Passwords and the words to redact are never written to disk; the user types them again. */
export function toSaved(name: string, steps: Step[]): SavedWorkflow {
  return { name, steps: steps.map(({ slug, options }) => ({ slug, options: { ...options, password: "", confirm: "", redactWords: "" } })) };
}

export async function saveWorkflows(list: SavedWorkflow[]): Promise<void> {
  const text = JSON.stringify(list);
  if (window.warqly?.saveWorkflows) await window.warqly.saveWorkflows(text);
  else localStorage.setItem(KEY, text);
}
