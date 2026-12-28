/**
 * PDF processors — pure functions with no DOM or React dependency.
 *
 * Each processor takes the input files as bytes plus its own options and
 * returns one or more output files. They run inside a Web Worker
 * (see `workers/pdf.worker.ts`) so heavy files never freeze the page, and
 * being pure makes them trivial to unit-test in Node.
 */
import {
  componentsToColor, concatTransformationMatrix, degrees, drawObject, drawRectangle, PDFCheckBox, PDFDocument, PDFDropdown, PDFHexString, PDFName, type PDFPage,
  PDFRadioGroup, PDFTextField,
  popGraphicsState, pushGraphicsState, rgb, StandardFonts, TextAlignment,
} from "pdf-lib";
import { parsePageSet, parseRangeGroups } from "./ranges";

export interface InputFile {
  name: string;
  type: string;
  bytes: ArrayBuffer;
}

export interface OutputFile {
  name: string;
  bytes: Uint8Array;
}

/** Thrown for problems the user can fix; `code` maps to a translated message. */
export class UserError extends Error {
  constructor(public code: "needMore" | "invalidRanges" | "encrypted" | "wrongType") {
    super(code);
  }
}

// ---------------------------------------------------------------- options --

export interface SplitOptions { mode: "ranges" | "each"; ranges: string }
export interface RemoveOptions { pages: string }
export interface RotateOptions { angle: 90 | 180 | 270 }
export interface ImagesOptions { pageSize: "fit" | "a4"; margin: number }
export interface NumbersOptions {
  position: "bottom-center" | "bottom-left" | "bottom-right";
  start: number;
  format: "n" | "n-of-total";
}
export interface WatermarkOptions {
  /** Text pre-rendered to a transparent PNG on the main thread (canvas shapes Arabic correctly). */
  png: ArrayBuffer;
  opacity: number;
  diagonal: boolean;
}

/** Page order after the organizer: original index and extra rotation, in output order. */
export interface OrganizeOptions { pages: { index: number; rotate: number }[] }
/** An image placed on a page; position and size are fractions of the page (0–1, origin top-left). */
export interface Stamp { page: number; x: number; y: number; w: number; h: number; png: ArrayBuffer }
export interface StampOptions { stamps: Stamp[] }
/** Margins to trim, in millimetres. */
export interface CropOptions { top: number; bottom: number; left: number; right: number }
export interface FormOptions {
  values: Record<string, string | boolean>;
  /** Each text value drawn as PNGs, one per line (see `drawFieldTexts`). */
  pictures?: Record<string, ArrayBuffer[]>;
}

/** A new form field; position and size are fractions of the page, like `Stamp`. */
export interface NewField { page: number; x: number; y: number; w: number; h: number; kind: "text" | "check" | "choice"; name: string; options: string[] }
export interface CreateFormOptions { fields: NewField[] }
export const formReady = (fields: NewField[]) =>
  fields.length > 0 && fields.every((f) => f.name.trim() !== "" && (f.kind !== "choice" || f.options.length > 0));

export type ToolOptions = {
  "create-form": CreateFormOptions;
  "organize-pdf": OrganizeOptions;
  "sign-pdf": StampOptions;
  "edit-pdf": StampOptions;
  "crop-pdf": CropOptions;
  "fill-form": FormOptions;
  "merge-pdf": Record<string, never>;
  "split-pdf": SplitOptions;
  "remove-pages": RemoveOptions;
  "extract-pages": RemoveOptions;
  "rotate-pdf": RotateOptions;
  "jpg-to-pdf": ImagesOptions;
  "page-numbers": NumbersOptions;
  watermark: WatermarkOptions;
};

// ---------------------------------------------------------------- helpers --

const baseName = (name: string) => name.replace(/\.[^.]+$/, "");

async function load(file: InputFile): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(file.bytes);
  } catch (err) {
    if (String(err).toLowerCase().includes("encrypt")) throw new UserError("encrypted");
    throw new UserError("wrongType");
  }
}

async function copyPages(src: PDFDocument, indexes: number[]): Promise<Uint8Array> {
  const out = await PDFDocument.create();
  const pages = await out.copyPages(src, indexes);
  pages.forEach((p) => out.addPage(p));
  return out.save();
}

// ------------------------------------------------------------- processors --

async function merge(files: InputFile[]): Promise<OutputFile[]> {
  if (files.length < 2) throw new UserError("needMore");
  const out = await PDFDocument.create();
  for (const file of files) {
    const src = await load(file);
    const pages = await out.copyPages(src, src.getPageIndices());
    pages.forEach((p) => out.addPage(p));
  }
  return [{ name: "merged.pdf", bytes: await out.save() }];
}

async function split([file]: InputFile[], opts: SplitOptions): Promise<OutputFile[]> {
  const src = await load(file);
  const count = src.getPageCount();
  const stem = baseName(file.name);

  let groups: number[][];
  if (opts.mode === "each") {
    groups = src.getPageIndices().map((i) => [i]);
  } else {
    try {
      groups = parseRangeGroups(opts.ranges, count);
    } catch {
      throw new UserError("invalidRanges");
    }
  }

  const outputs: OutputFile[] = [];
  for (const group of groups) {
    const first = group[0] + 1;
    const last = group[group.length - 1] + 1;
    const label = first === last ? `${first}` : `${first}-${last}`;
    outputs.push({ name: `${stem}_${label}.pdf`, bytes: await copyPages(src, group) });
  }
  return outputs;
}

async function removePages([file]: InputFile[], opts: RemoveOptions): Promise<OutputFile[]> {
  const src = await load(file);
  let toRemove: number[];
  try {
    toRemove = parsePageSet(opts.pages, src.getPageCount());
  } catch {
    throw new UserError("invalidRanges");
  }
  const keep = src.getPageIndices().filter((i) => !toRemove.includes(i));
  if (keep.length === 0) throw new UserError("invalidRanges"); // cannot delete every page
  return [{ name: `${baseName(file.name)}_edited.pdf`, bytes: await copyPages(src, keep) }];
}

async function extractPages([file]: InputFile[], opts: RemoveOptions): Promise<OutputFile[]> {
  const src = await load(file);
  let pages: number[];
  try {
    pages = parsePageSet(opts.pages, src.getPageCount());
  } catch {
    throw new UserError("invalidRanges");
  }
  return [{ name: `${baseName(file.name)}_extracted.pdf`, bytes: await copyPages(src, pages) }];
}

async function organize([file]: InputFile[], opts: OrganizeOptions): Promise<OutputFile[]> {
  const src = await load(file);
  if (opts.pages.length === 0) throw new UserError("invalidRanges"); // every page was deleted
  const out = await PDFDocument.create();
  const pages = await out.copyPages(src, opts.pages.map((p) => p.index));
  pages.forEach((page, i) => {
    page.setRotation(degrees((page.getRotation().angle + opts.pages[i].rotate) % 360));
    out.addPage(page);
  });
  return [{ name: `${baseName(file.name)}_organized.pdf`, bytes: await out.save() }];
}

/** Where a box placed in the editor goes on the PDF page. */
function placeOn(page: PDFPage, s: { x: number; y: number; w: number; h: number }) {
  const { width: W, height: H } = page.getSize();
  const r = ((page.getRotation().angle % 360) + 360) % 360;
  // The editor shows the page as displayed (rotated); map that box back to unrotated PDF space.
  const [dw, dh] = r % 180 ? [H, W] : [W, H];
  const toPdf = (u: number, v: number): [number, number] =>
    r === 90 ? [v, u] : r === 180 ? [W - u, v] : r === 270 ? [W - v, H - u] : [u, H - v];
  const [x, y] = toPdf(s.x * dw, (s.y + s.h) * dh); // the box's displayed bottom-left corner
  // Drawn counter-clockwise by the page rotation, so it reads upright once the viewer rotates the page.
  return { x, y, width: s.w * dw, height: s.h * dh, rotate: degrees(r) };
}

async function stamp([file]: InputFile[], opts: StampOptions, suffix: string): Promise<OutputFile[]> {
  const doc = await load(file);
  if (opts.stamps.length === 0) throw new UserError("needMore");
  for (const s of opts.stamps) {
    const page = doc.getPage(s.page);
    page.drawImage(await doc.embedPng(s.png), placeOn(page, s));
  }
  return [{ name: `${baseName(file.name)}_${suffix}.pdf`, bytes: await doc.save() }];
}

async function crop([file]: InputFile[], opts: CropOptions): Promise<OutputFile[]> {
  const doc = await load(file);
  const mm = 72 / 25.4;
  for (const page of doc.getPages()) {
    const box = page.getCropBox();
    const w = box.width - (opts.left + opts.right) * mm;
    const h = box.height - (opts.top + opts.bottom) * mm;
    if (w < 20 || h < 20) throw new UserError("invalidRanges"); // margins larger than the page
    page.setCropBox(box.x + opts.left * mm, box.y + opts.bottom * mm, w, h);
  }
  return [{ name: `${baseName(file.name)}_cropped.pdf`, bytes: await doc.save() }];
}

async function createForm([file]: InputFile[], opts: CreateFormOptions): Promise<OutputFile[]> {
  const doc = await load(file);
  const form = doc.getForm();
  const taken = new Set(form.getFields().map((f) => f.getName()));
  const look = { borderWidth: 1, borderColor: rgb(0.55, 0.6, 0.58), backgroundColor: undefined };
  for (const f of opts.fields) {
    const label = f.name.trim();
    const base = label.replace(/\./g, " ").trim() || "field"; // a dot in a field's name means a parent field
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base} ${n}`;
    taken.add(name);
    const page = doc.getPage(f.page);
    const at = { ...placeOn(page, f), ...look };
    const rtl = /[\u0600-\u06FF]/.test(label);
    let field: PDFTextField | PDFCheckBox | PDFDropdown;
    if (f.kind === "check") {
      field = form.createCheckBox(name);
      field.addToPage(page, at);
    } else if (f.kind === "choice") {
      field = form.createDropdown(name);
      field.addOptions(f.options);
      field.addToPage(page, at);
      field.setFontSize(Math.min(12, at.height * 0.6));
    } else {
      field = form.createTextField(name);
      if (rtl) field.setAlignment(TextAlignment.Right);
      if (at.height > 40) field.enableMultiline();
      field.addToPage(page, at);
      field.setFontSize(Math.min(12, at.height * 0.6));
    }
    field.acroField.dict.set(PDFName.of("TU"), PDFHexString.fromText(label)); // read out by screen readers
  }
  return [{ name: `${baseName(file.name)}_form.pdf`, bytes: await doc.save() }];
}

async function fillForm([file]: InputFile[], opts: FormOptions): Promise<OutputFile[]> {
  const doc = await load(file);
  const form = doc.getForm();
  for (const field of form.getFields()) {
    const v = opts.values[field.getName()];
    if (v === undefined) continue;
    if (field instanceof PDFTextField) field.setText(String(v));
    else if (field instanceof PDFCheckBox) { if (v) field.check(); else field.uncheck(); field.defaultUpdateAppearances(); }
    else if (field instanceof PDFDropdown || field instanceof PDFRadioGroup) { if (v) field.select(String(v)); }
    if (field instanceof PDFRadioGroup) field.defaultUpdateAppearances();

    // pdf-lib cannot shape Arabic, so each text is drawn from a picture the browser made of it.
    // The field keeps its real value and stays editable; every viewer shows it the same way.
    if (!(field instanceof PDFTextField || field instanceof PDFDropdown)) continue;
    const lines = await Promise.all((opts.pictures?.[field.getName()] ?? []).map((png) => doc.embedPng(png)));
    const rtl = /[\u0600-\u06FF]/.test(String(v));
    for (const widget of field.acroField.getWidgets()) {
      const rect = widget.getRectangle();
      const style = widget.getAppearanceCharacteristics();
      const turn = style?.getRotation() ?? 0; // the field of a rotated page is drawn upright, then turned
      const [width, height] = turn % 180 ? [rect.height, rect.width] : [rect.width, rect.height];
      const [cos, sin] = [Math.round(Math.cos((turn * Math.PI) / 180)), Math.round(Math.sin((turn * Math.PI) / 180))];
      const lineHeight = Math.min(17, height); // 12pt text
      const total = lineHeight * lines.length;
      let y = lines.length > 1 || height > 40 ? height - 2 : (height + total) / 2;
      const ops = lines.flatMap((img, i) => {
        const w = Math.min((img.width / img.height) * lineHeight, width - 4);
        y -= lineHeight;
        return [pushGraphicsState(), concatTransformationMatrix(w, 0, 0, lineHeight, rtl ? width - w - 2 : 2, y), drawObject(`Line${i}`), popGraphicsState()];
      });
      const border = componentsToColor(style?.getBorderColor());
      const line = widget.getBorderStyle()?.getWidth() ?? 1;
      if (border && line > 0) {
        ops.unshift(...drawRectangle({
          x: line / 2, y: line / 2, width: width - line, height: height - line, borderWidth: line, borderColor: border, color: undefined,
          rotate: degrees(0), xSkew: degrees(0), ySkew: degrees(0),
        }));
      }
      const look = doc.context.formXObject(ops, {
        BBox: [0, 0, width, height],
        Matrix: [cos, sin, -sin, cos, 0, 0],
        Resources: { XObject: Object.fromEntries(lines.map((img, i) => [`Line${i}`, img.ref])) },
      });
      widget.setNormalAppearance(doc.context.register(look));
    }
  }
  form.acroForm.dict.delete(PDFName.of("NeedAppearances")); // or viewers would redraw the fields their own way
  return [{ name: `${baseName(file.name)}_filled.pdf`, bytes: await doc.save({ updateFieldAppearances: false }) }];
}

async function rotate(files: InputFile[], opts: RotateOptions): Promise<OutputFile[]> {
  const outputs: OutputFile[] = [];
  for (const file of files) {
    const doc = await load(file);
    for (const page of doc.getPages()) {
      // Add to the existing rotation instead of overwriting it.
      page.setRotation(degrees((page.getRotation().angle + opts.angle) % 360));
    }
    outputs.push({ name: `${baseName(file.name)}_rotated.pdf`, bytes: await doc.save() });
  }
  return outputs;
}

const A4: [number, number] = [595.28, 841.89];

/** How far clockwise a photo must turn to stand upright: phones store it lying down, with a note (EXIF tag 0x0112). */
function photoTurn(bytes: ArrayBuffer): 0 | 90 | 180 | 270 {
  const view = new DataView(bytes);
  try {
    for (let at = 2; view.getUint8(at) === 0xff && view.getUint8(at + 1) !== 0xda; at += 2 + view.getUint16(at + 2)) {
      if (view.getUint8(at + 1) !== 0xe1 || view.getUint32(at + 4) !== 0x45786966) continue; // "Exif"
      const tiff = at + 10;
      const little = view.getUint16(tiff) === 0x4949;
      const list = tiff + view.getUint32(tiff + 4, little);
      for (let i = 0; i < view.getUint16(list, little); i++) {
        const entry = list + 2 + i * 12;
        // shortcut: the mirrored values (2, 4, 5, 7) are left as they are; add them if some camera app writes them
        if (view.getUint16(entry, little) === 0x0112) return ({ 3: 180, 6: 90, 8: 270 } as const)[view.getUint16(entry + 8, little)] ?? 0;
      }
    }
  } catch {} // cut short: no note to read
  return 0;
}

async function imagesToPdf(files: InputFile[], opts: ImagesOptions): Promise<OutputFile[]> {
  const doc = await PDFDocument.create();
  for (const file of files) {
    const isPng = file.type === "image/png" || file.name.toLowerCase().endsWith(".png");
    let image;
    try {
      image = isPng ? await doc.embedPng(file.bytes) : await doc.embedJpg(file.bytes);
    } catch {
      throw new UserError("wrongType");
    }

    const turn = isPng ? 0 : photoTurn(file.bytes);
    const [iw, ih] = turn % 180 ? [image.height, image.width] : [image.width, image.height]; // as it is seen
    const m = opts.margin;
    // Landscape images get a landscape A4 page.
    const [w, h] = opts.pageSize === "fit" ? [iw + m * 2, ih + m * 2] : iw > ih ? [A4[1], A4[0]] : A4;
    const scale = Math.min((w - m * 2) / iw, (h - m * 2) / ih, 1);
    const [dw, dh] = [iw * scale, ih * scale];
    const [x, y] = [(w - dw) / 2, (h - dh) / 2];
    doc.addPage([w, h]).drawImage(image, {
      // pdf-lib turns a picture round its lower left corner, so that corner moves
      x: turn >= 180 ? x + dw : x,
      y: turn === 90 || turn === 180 ? y + dh : y,
      width: image.width * scale, height: image.height * scale, rotate: degrees(-turn),
    });
  }
  return [{ name: "images.pdf", bytes: await doc.save() }];
}

async function pageNumbers([file]: InputFile[], opts: NumbersOptions): Promise<OutputFile[]> {
  const doc = await load(file);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const total = pages.length + opts.start - 1;
  const size = 11;

  pages.forEach((page, i) => {
    const n = i + opts.start;
    const label = opts.format === "n" ? `${n}` : `${n} / ${total}`;
    const textWidth = font.widthOfTextAtSize(label, size);
    const { width } = page.getSize();
    const margin = 28;
    const x =
      opts.position === "bottom-left" ? margin
      : opts.position === "bottom-right" ? width - margin - textWidth
      : (width - textWidth) / 2;
    page.drawText(label, { x, y: margin, size, font, color: rgb(0.2, 0.2, 0.2) });
  });

  return [{ name: `${baseName(file.name)}_numbered.pdf`, bytes: await doc.save() }];
}

async function watermark([file]: InputFile[], opts: WatermarkOptions): Promise<OutputFile[]> {
  const doc = await load(file);
  const image = await doc.embedPng(opts.png);

  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    // Scale the stamp to ~70% of the page width, keeping its aspect ratio.
    const w = width * 0.7;
    const h = (image.height / image.width) * w;
    const angle = opts.diagonal ? Math.atan2(height, width) : 0;

    // pdf-lib rotates around the image's bottom-left corner, so offset the
    // origin to keep the rotated stamp centered on the page.
    const cx = width / 2;
    const cy = height / 2;
    const x = cx - (w / 2) * Math.cos(angle) + (h / 2) * Math.sin(angle);
    const y = cy - (w / 2) * Math.sin(angle) - (h / 2) * Math.cos(angle);

    page.drawImage(image, {
      x, y, width: w, height: h,
      rotate: degrees((angle * 180) / Math.PI),
      opacity: opts.opacity,
    });
  }
  return [{ name: `${baseName(file.name)}_watermarked.pdf`, bytes: await doc.save() }];
}

// --------------------------------------------------------------- dispatch --

/** Tools that run in the browser; server tools are handled by the API instead. */
export type ClientSlug = keyof ToolOptions;

type Processor<S extends ClientSlug> = (files: InputFile[], opts: ToolOptions[S]) => Promise<OutputFile[]>;

const processors: { [S in ClientSlug]: Processor<S> } = {
  "merge-pdf": merge,
  "split-pdf": split,
  "remove-pages": removePages,
  "extract-pages": extractPages,
  "organize-pdf": organize,
  "sign-pdf": (f: InputFile[], o: StampOptions) => stamp(f, o, "signed"),
  "edit-pdf": (f: InputFile[], o: StampOptions) => stamp(f, o, "edited"),
  "crop-pdf": crop,
  "fill-form": fillForm,
  "create-form": createForm,
  "rotate-pdf": rotate,
  "jpg-to-pdf": imagesToPdf,
  "page-numbers": pageNumbers,
  watermark,
};

export function runTool<S extends ClientSlug>(slug: S, files: InputFile[], opts: ToolOptions[S]) {
  return processors[slug](files, opts);
}

/** Page count, used for the file cards. Returns null for non-PDFs or unreadable files. */
export async function countPages(bytes: ArrayBuffer): Promise<number | null> {
  try {
    return (await PDFDocument.load(bytes, { ignoreEncryption: true })).getPageCount();
  } catch {
    return null;
  }
}
