/**
 * Browser-only helpers: thumbnails, text-to-PNG rendering, downloads and the
 * hand-off of a result file to the next tool.
 */
"use client";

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

/**
 * Draws watermark text onto a transparent canvas and returns PNG bytes.
 * The browser's text engine handles Arabic shaping and bidi, which pdf-lib's
 * standard fonts cannot do — so the PDF receives a ready-made image instead.
 */
export async function textToPng(text: string, color = "#c0262d"): Promise<ArrayBuffer> {
  const fontSize = 160;
  const font = `bold ${fontSize}px "Segoe UI", Tahoma, "Noto Sans Arabic", Arial, sans-serif`;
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

export function downloadBytes(bytes: Uint8Array, name: string) {
  const type = name.endsWith(".zip") ? "application/zip"
    : name.endsWith(".docx") ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    : name.endsWith(".xlsx") ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    : name.endsWith(".jpg") ? "image/jpeg"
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
let handoff: File[] = [];

export function setHandoff(files: File | File[]) {
  handoff = Array.isArray(files) ? files : [files];
}

export function takeHandoff(): File[] {
  const files = handoff;
  handoff = [];
  return files;
}
