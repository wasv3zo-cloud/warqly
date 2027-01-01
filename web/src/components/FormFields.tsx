"use client";
/** Lists a PDF form's fields as inputs for "Fill form". */
import { useEffect, useState } from "react";
import { PDFCheckBox, PDFDocument, PDFDropdown, PDFRadioGroup, PDFTextField } from "pdf-lib";
import type { Dict } from "@/lib/i18n";
import { ToolError, withoutLimits } from "@/lib/pdf/client";
import type { FormOptions } from "@/lib/pdf/processors";

type Field =
  | { name: string; kind: "text"; value: string; multiline: boolean }
  | { name: string; kind: "check"; value: boolean }
  | { name: string; kind: "choice"; value: string; options: string[] };

export function FormFields({ bytes, onChange, t }: { bytes: ArrayBuffer; onChange: (o: FormOptions) => void; t: Dict }) {
  const [fields, setFields] = useState<Field[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    const stop = new AbortController();
    PDFDocument.load(bytes.slice(0)).catch(async (err) => {
      if (!String(err).toLowerCase().includes("encrypt")) throw new ToolError("wrongType");
      return PDFDocument.load((await withoutLimits({ name: "a.pdf", type: "application/pdf", bytes }, stop.signal)).bytes);
    }).then((doc) => {
      const list: Field[] = [];
      for (const f of doc.getForm().getFields()) {
        const name = f.getName();
        if (f instanceof PDFTextField) list.push({ name, kind: "text", value: f.getText() ?? "", multiline: f.isMultiline() });
        else if (f instanceof PDFCheckBox) list.push({ name, kind: "check", value: f.isChecked() });
        else if (f instanceof PDFDropdown) list.push({ name, kind: "choice", value: f.getSelected()[0] ?? "", options: f.getOptions() });
        else if (f instanceof PDFRadioGroup) list.push({ name, kind: "choice", value: f.getSelected() ?? "", options: f.getOptions() });
      }
      if (!stop.signal.aborted) setFields(list);
    }).catch((err) => { if (!stop.signal.aborted) setFailed(err.code ?? "wrongType"); });
    return () => stop.abort();
  }, [bytes]);
  useEffect(() => { if (fields) onChange({ values: Object.fromEntries(fields.map((f) => [f.name, f.value])) }); }, [fields, onChange]);

  if (failed) return <p role="alert" className="sheet p-6 text-danger">{failed === "encrypted" ? t.encrypted : failed === "serverDown" ? t.serverDown : t.wrongType}</p>;
  if (!fields) return <p className="text-muted">{t.processing}</p>;
  if (fields.length === 0) return <p className="sheet p-6 text-ink-soft">{t.noFields}</p>;

  const set = (i: number, value: string | boolean) => setFields((l) => l!.map((f, j) => (j === i ? ({ ...f, value } as Field) : f)));
  const cls = "w-full rounded-[8px] bg-sheet px-3 py-2.5 text-sm ring-1 ring-rule focus:outline-none focus:ring-2 focus:ring-accent";

  return (
    <div className="sheet grid gap-4 p-6 sm:grid-cols-2">
      {fields.map((f, i) => (
        <label key={f.name} className="block text-sm">
          <span className="mb-1 block font-semibold text-ink-soft" dir="auto">{f.name}</span>
          {f.kind === "text" && (f.multiline
            ? <textarea dir="auto" rows={3} className={cls} value={f.value} onChange={(e) => set(i, e.target.value)} />
            : <input dir="auto" className={cls} value={f.value} onChange={(e) => set(i, e.target.value)} />)}
          {f.kind === "check" && <input type="checkbox" checked={f.value} onChange={(e) => set(i, e.target.checked)} className="h-5 w-5 accent-[#0F6B55]" />}
          {f.kind === "choice" && (
            <select className={cls} value={f.value} onChange={(e) => set(i, e.target.value)}>
              <option value="" />
              {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          )}
        </label>
      ))}
    </div>
  );
}
