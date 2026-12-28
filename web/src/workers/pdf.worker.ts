/// <reference lib="webworker" />
/**
 * Web Worker that runs the PDF processors off the main thread.
 *
 * Protocol: the page posts a `WorkerRequest`, the worker answers with a
 * `WorkerResponse` carrying the same `id`. Several outputs are bundled into a
 * single ZIP so the user always downloads exactly one file.
 */
import JSZip from "jszip";
import { countPages, distinct, runTool, UserError, type ClientSlug, type InputFile, type OutputFile } from "@/lib/pdf/processors";
import type { ToolSlug } from "@/lib/tools";

export type WorkerRequest =
  | { id: number; kind: "run"; slug: ToolSlug; files: InputFile[]; opts: unknown; zipName: string }
  | { id: number; kind: "count"; bytes: ArrayBuffer };

export type WorkerResponse =
  | { id: number; ok: true; file?: OutputFile; pages?: number | null }
  | { id: number; ok: false; code: string };

async function bundle(outputs: OutputFile[], zipName: string): Promise<OutputFile> {
  if (outputs.length === 1) return outputs[0];
  const zip = new JSZip();
  const names = distinct(outputs.map((o) => o.name));
  outputs.forEach((o, i) => zip.file(names[i], o.bytes));
  return { name: zipName, bytes: await zip.generateAsync({ type: "uint8array" }) };
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  try {
    if (req.kind === "count") {
      const pages = await countPages(req.bytes);
      self.postMessage({ id: req.id, ok: true, pages } satisfies WorkerResponse);
      return;
    }
    // `opts` is validated by the UI that built it; the cast keeps the dispatch generic.
    const outputs = await runTool(req.slug as ClientSlug, req.files, req.opts as never);
    const file = await bundle(outputs, req.zipName);
    self.postMessage({ id: req.id, ok: true, file } satisfies WorkerResponse, [file.bytes.buffer]);
  } catch (err) {
    const code = err instanceof UserError ? err.code : "unknown";
    if (!(err instanceof UserError)) console.error(err);
    self.postMessage({ id: req.id, ok: false, code } satisfies WorkerResponse);
  }
};
