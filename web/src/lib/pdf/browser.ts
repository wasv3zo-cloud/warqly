/**
 * Browser-only helpers: thumbnails, text-to-PNG rendering, downloads and the
 * hand-off of a result file to the next tool.
 */
"use client";

import type { UiOptions } from "@/components/ToolOptions";
import { ToolError } from "./client";

/** Renders the first page of a PDF to a small data URL using PDF.js. */
export async function pdfThumbnail(bytes: ArrayBuffer, width = 160): Promise<string | null> {
  try {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: width / base.width });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvasContext: canvas.getContext("2d")!, viewport }).promise;
    const url = canvas.toDataURL("image/jpeg", 0.7);
    await doc.destroy();
    return url;
  } catch {
    return null; // encrypted or damaged: the card simply shows an icon
  }
}

/** What changing this PDF would undo: its owner's limits on copying or printing, and a digital signature. */
export async function pdfCautions(bytes: ArrayBuffer): Promise<("limited" | "signed")[]> {
  try {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
    const limited = (await doc.getPermissions()) !== null;
    const fields = Object.values((await doc.getFieldObjects()) ?? {}).flat() as { type?: string; value?: unknown }[];
    await doc.destroy();
    return [...(limited ? ["limited" as const] : []), ...(fields.some((f) => f.type === "signature") ? ["signed" as const] : [])];
  } catch {
    return []; // locked or damaged: the tool itself says so
  }
}

export interface PageImage { url: string; ratio: number }

/** Opens a PDF to draw its pages one by one. Throws the reason it can't. */
export async function openPages(bytes: ArrayBuffer) {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise
    .catch((err) => { throw new ToolError(err?.name === "PasswordException" ? "encrypted" : "wrongType"); });
  return {
    count: doc.numPages,
    async draw(index: number, width: number): Promise<PageImage> {
      const page = await doc.getPage(index + 1);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width / base.width });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: canvas.getContext("2d")!, viewport }).promise;
      return { url: canvas.toDataURL("image/jpeg", 0.75), ratio: base.height / base.width };
    },
    close: () => doc.destroy(),
  };
}

/** Every page as a small picture, for the organizer. */
export async function pdfPageImages(bytes: ArrayBuffer, width: number): Promise<PageImage[]> {
  const pdf = await openPages(bytes);
  const out: PageImage[] = [];
  for (let n = 0; n < pdf.count; n++) out.push(await pdf.draw(n, width));
  await pdf.close();
  return out;
}

/** Any image file (JPG/PNG) → PNG bytes, since pdf-lib only needs one embed path. */
export async function imageToPng(file: Blob): Promise<{ png: ArrayBuffer; ratio: number }> {
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0);
  const blob: Blob = await new Promise((res) => canvas.toBlob((b) => res(b!), "image/png"));
  return { png: await blob.arrayBuffer(), ratio: bmp.height / bmp.width };
}

/**
 * Draws watermark text onto a transparent canvas and returns PNG bytes.
 * The browser's text engine handles Arabic shaping and bidi, which pdf-lib's
 * standard fonts cannot do — so the PDF receives a ready-made image instead.
 */
export async function textToPng(text: string, color = "#c0262d",
  family = `"Segoe UI", Tahoma, "Noto Sans Arabic", Arial, sans-serif`, weight = "bold"): Promise<ArrayBuffer> {
  const fontSize = 160;
  const font = `${weight} ${fontSize}px ${family}`;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  ctx.font = font;
  const width = Math.ceil(ctx.measureText(text).width) + 40;
  canvas.width = Math.max(width, 10);
  canvas.height = Math.ceil(fontSize * 1.4);

  ctx.font = font; // resizing the canvas resets its state
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.direction = /[؀-ۿ]/.test(text) ? "rtl" : "ltr";
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);

  const blob: Blob = await new Promise((res) => canvas.toBlob((b) => res(b!), "image/png"));
  return blob.arrayBuffer();
}

/** Pictures of a form's text values, for `fillForm`. */
export async function drawFieldTexts(values: Record<string, string | boolean>): Promise<Record<string, ArrayBuffer[]>> {
  const texts = Object.entries(values).filter((e): e is [string, string] => typeof e[1] === "string" && e[1].trim() !== "");
  return Object.fromEntries(await Promise.all(texts.map(async ([name, text]) =>
    [name, await Promise.all(text.split("\n").map((line) => textToPng(line, "#111111", undefined, "normal")))] as const)));
}

export function downloadBytes(bytes: Uint8Array, name: string) {
  const type = name.endsWith(".zip") ? "application/zip"
    : name.endsWith(".docx") ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    : name.endsWith(".xlsx") ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    : name.endsWith(".md") ? "text/markdown;charset=utf-8"
    : name.endsWith(".jpg") ? "image/jpeg"
    : name.endsWith(".png") ? "image/png"
    : name.endsWith(".pptx") ? "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    : "application/pdf";
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/*
 * Hand-off: when the user picks a "next tool" on the result screen, the output
 * (or the files dropped on the home page) are parked here in memory and picked up by the next tool page after client-side
 * navigation. Nothing is written to disk or storage.
 */
interface Handoff { files: File[]; options?: Partial<UiOptions>; run?: boolean }
let handoff: Handoff = { files: [] };
const sources = new WeakMap<File, File>(); // a result made here → the user's own file it came from

/** The result as a file for the next tool, remembering whose folder it belongs in. */
export function resultFile(bytes: Uint8Array, name: string, from: File): File {
  const file = new File([bytes as Uint8Array<ArrayBuffer>], name, { type: "application/pdf" });
  sources.set(file, sourceOf(from));
  return file;
}
export const sourceOf = (file: File) => sources.get(file) ?? file;

/** Desktop: files that came from the quick menu. */
export async function takeGiven(): Promise<File[]> {
  const files = (await window.warqly?.takeFiles?.()) ?? [];
  return files.map((f) => new File([f.bytes as Uint8Array<ArrayBuffer>], f.name, { type: /\.pdf$/i.test(f.name) ? "application/pdf" : "" }));
}

/** The file that waits on the desk until it is used once. */
export const SAMPLES = ["تجربة ورقلي.pdf", "Warqly sample.pdf"];

/** `how`: options already chosen, and whether they are enough to start. */
export function setHandoff(files: File | File[], how: Omit<Handoff, "files"> = {}) {
  handoff = { files: Array.isArray(files) ? files : [files], ...how };
}

export function takeHandoff(): Handoff {
  const taken = handoff;
  handoff = { files: [] };
  return taken;
}
