/**
 * Promise-based wrapper around the PDF Web Worker.
 *
 * The worker is created lazily on first use and shared by every tool on the
 * page. Each call gets a unique id so concurrent requests (e.g. counting pages
 * of several files at once) resolve to the right caller.
 */
"use client";

import type { WorkerRequest, WorkerResponse } from "@/workers/pdf.worker";
import type { InputFile, OutputFile } from "./processors";
import type { ToolSlug } from "../tools";

type Pending = { resolve: (r: WorkerResponse) => void };

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("../../workers/pdf.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      pending.get(e.data.id)?.resolve(e.data);
      pending.delete(e.data.id);
    };
    worker.onerror = () => { // it died, most likely out of memory: say so instead of waiting for ever
      worker?.terminate();
      worker = null;
      for (const [id, { resolve }] of pending) resolve({ id, ok: false, code: "unknown" });
      pending.clear();
    };
  }
  return worker;
}

// Distributive Omit so each member of the request union keeps its own fields.
type RequestBody = WorkerRequest extends infer R ? (R extends WorkerRequest ? Omit<R, "id"> : never) : never;

function send(req: RequestBody, transfer: Transferable[] = []): Promise<WorkerResponse> {
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, { resolve });
    getWorker().postMessage({ ...req, id }, transfer);
  });
}

export class ToolError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

export async function runInWorker(
  slug: ToolSlug,
  files: InputFile[],
  opts: unknown,
  zipName: string,
): Promise<OutputFile> {
  // Copy the buffers so the originals stay usable if the user runs the tool again.
  const copies = files.map((f) => ({ ...f, bytes: f.bytes.slice(0) }));
  const res = await send({ kind: "run", slug, files: copies, opts, zipName }, copies.map((f) => f.bytes));
  if (!res.ok) throw new ToolError(res.code);
  return res.file!;
}

export async function countPagesInWorker(bytes: ArrayBuffer): Promise<number | null> {
  const copy = bytes.slice(0);
  const res = await send({ kind: "count", bytes: copy }, [copy]);
  return res.ok ? (res.pages ?? null) : null;
}
