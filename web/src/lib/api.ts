"use client";
/**
 * Client for the Warqly API (server-side tools).
 *
 * Runs the full task flow — create, upload, process, poll, download — and
 * reports progress so the UI can show "uploading 40%" then "processing".
 * Errors carry the API's error code, which the UI translates.
 */
import { ToolError } from "./pdf/client";
import { apiUrl } from "./runtime";
import type { ToolSlug } from "./tools";

export type Progress =
  | { phase: "uploading"; percent: number }
  | { phase: "queued" }
  | { phase: "processing" };

export interface ServerResult {
  taskId: string;
  name: string;
  bytes: Uint8Array;
  inputSize: number;
}

interface TaskState {
  id: string;
  status: "created" | "queued" | "processing" | "done" | "failed";
  error: string | null;
  input_size: number;
  output_name: string | null;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${apiUrl()}${path}`, init);
  } catch {
    throw new ToolError("serverDown");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ToolError(typeof body.detail === "string" ? body.detail : "unknown");
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

/** Upload with XMLHttpRequest: fetch() cannot report upload progress. */
function upload(taskId: string, files: File[], signal: AbortSignal, onPercent: (p: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    files.forEach((f) => form.append("files", f, f.name));
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${apiUrl()}/tasks/${taskId}/files`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onPercent(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      if (xhr.status < 300) return resolve();
      let code = "unknown";
      try { code = JSON.parse(xhr.responseText).detail ?? code; } catch { /* keep default */ }
      reject(new ToolError(code));
    };
    xhr.onerror = () => reject(new ToolError("serverDown"));
    xhr.onabort = () => reject(new ToolError("cancelled"));
    signal.addEventListener("abort", () => xhr.abort());
    xhr.send(form);
  });
}

const sleep = (ms: number, signal: AbortSignal) => new Promise((r) => {
  setTimeout(r, ms);
  signal.addEventListener("abort", r, { once: true });
});

export async function runServerTool(
  slug: ToolSlug,
  files: File[],
  options: unknown,
  signal: AbortSignal,
  onProgress: (p: Progress) => void,
): Promise<ServerResult> {
  const task = await call<TaskState>("/tasks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tool: slug }),
  });

  // The engine drops a deleted task's result.
  signal.addEventListener("abort", () => void deleteServerTask(task.id).catch(() => {}));
  onProgress({ phase: "uploading", percent: 0 });
  await upload(task.id, files, signal, (percent) => onProgress({ phase: "uploading", percent }));

  await call(`/tasks/${task.id}/process`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(options ?? {}),
  });

  // Poll quickly at first, then back off: most tasks finish within seconds.
  let state: TaskState;
  for (let delay = 300; ; delay = Math.min(delay * 1.5, 2000)) {
    if (signal.aborted) throw new ToolError("cancelled");
    state = await call<TaskState>(`/tasks/${task.id}`);
    if (state.status === "done") break;
    if (state.status === "failed") throw new ToolError(state.error ?? "unknown");
    onProgress({ phase: state.status === "processing" ? "processing" : "queued" });
    await sleep(delay, signal);
  }

  let res: Response;
  try {
    res = await fetch(`${apiUrl()}/tasks/${task.id}/download`);
  } catch {
    throw new ToolError("serverDown");
  }
  if (!res.ok) throw new ToolError("unknown");
  return {
    taskId: task.id,
    name: state.output_name ?? "result.pdf",
    bytes: new Uint8Array(await res.arrayBuffer()),
    inputSize: state.input_size,
  };
}

export function deleteServerTask(taskId: string): Promise<void> {
  return call(`/tasks/${taskId}`, { method: "DELETE" });
}
