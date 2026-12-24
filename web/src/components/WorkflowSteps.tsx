"use client";
/** Builds a workflow: an ordered list of tools with their options, which can be saved by name. */
import { useEffect, useState } from "react";
import type { Dict, Locale } from "@/lib/i18n";
import { getTool, type ToolSlug } from "@/lib/tools";
import { LAST, loadWorkflows, MIDDLE, newStep, saveWorkflows, toSaved, type SavedWorkflow, type Step } from "@/lib/workflow";
import { ToolIcon } from "./ToolIcon";
import { ToolOptions } from "./ToolOptions";

const text = {
  ar: {
    steps: "الخطوات", empty: "أضف الخطوات بالترتيب الذي تريده، وستُنفَّذ كلها بضغطة واحدة.", add: "أضف خطوة…",
    middle: "خطوات", last: "خطوة أخيرة", saved: "المحفوظة", name: "اسم سير العمل", save: "حفظ", del: "حذف",
    convert: "تُحوَّل ملفات Office والصور إلى PDF أولاً.", secret: "لا تُحفظ كلمات المرور ولا الكلمات المراد تنقيحها.",
    saveFailed: "تعذّر الحفظ.",
  },
  en: {
    steps: "Steps", empty: "Add steps in the order you want; they all run with one click.", add: "Add a step…",
    middle: "Steps", last: "Last step", saved: "Saved", name: "Workflow name", save: "Save", del: "Delete",
    convert: "Office files and pictures become PDFs first.", secret: "Passwords and words to redact are not saved.",
    saveFailed: "Couldn't save.",
  },
};
const box = "min-w-0 rounded-[8px] bg-sheet px-3 py-2.5 text-sm ring-1 ring-rule focus:outline-none focus:ring-2 focus:ring-accent";

export function WorkflowSteps({ steps, onChange, locale, t }: {
  steps: Step[]; onChange: (s: Step[]) => void; locale: Locale; t: Dict;
}) {
  const L = text[locale];
  const [saved, setSaved] = useState<SavedWorkflow[]>([]);
  const [name, setName] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => { loadWorkflows().then(setSaved); }, []);

  const store = (list: SavedWorkflow[]) => {
    setFailed(false);
    saveWorkflows(list).then(() => setSaved(list), () => setFailed(true));
  };
  const closed = steps.length > 0 && LAST.includes(steps[steps.length - 1].slug);
  const add = (slug: ToolSlug) => {
    const step = newStep(slug, locale);
    onChange(closed ? [...steps.slice(0, -1), step, steps[steps.length - 1]] : [...steps, step]); // the last step stays last
  };
  const canMove = (i: number, to: number) => to >= 0 && to < steps.length && !LAST.includes(steps[i].slug) && !LAST.includes(steps[to].slug);
  const swap = (i: number, to: number) => { const next = [...steps]; [next[i], next[to]] = [next[to], next[i]]; onChange(next); };
  const label = (slug: ToolSlug) => getTool(slug)!.text[locale].name;
  const small = "grid h-7 w-7 place-items-center rounded text-muted hover:bg-paper disabled:opacity-30";

  return (
    <div className="space-y-5">
      {saved.length > 0 && (
        <div role="group" aria-label={L.saved}>
          <span className="mb-1.5 block text-sm font-semibold text-ink-soft">{L.saved}</span>
          <ul className="flex flex-wrap gap-2">
            {saved.map((w) => (
              <li key={w.name} className="flex items-center rounded-[8px] bg-paper text-sm ring-1 ring-rule">
                <button className="px-3 py-1.5 hover:text-accent" dir="auto"
                  onClick={() => { setName(w.name); onChange(w.steps.map((s) => newStep(s.slug, locale, s.options))); }}>{w.name}</button>
                <button aria-label={`${L.del} ${w.name}`} onClick={() => store(saved.filter((x) => x.name !== w.name))}
                  className="px-2 py-1.5 text-muted hover:text-danger">×</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {steps.length === 0 ? <p className="text-sm leading-relaxed text-muted">{L.empty}</p> : (
        <ol className="space-y-3">
          {steps.map((s, i) => (
            <li key={s.id} className="rounded-[8px] p-3 ring-1 ring-rule">
              <div className="flex items-center gap-2">
                <span className="grid h-6 min-w-6 place-items-center rounded-full bg-ink px-1.5 text-xs font-semibold text-white">{i + 1}</span>
                <ToolIcon slug={s.slug} className="h-5 w-5 shrink-0 text-accent" />
                <span className="flex-1 text-sm font-semibold">{label(s.slug)}</span>
                <button aria-label={t.moveUp} disabled={!canMove(i, i - 1)} onClick={() => swap(i, i - 1)} className={small}>↑</button>
                <button aria-label={t.moveDown} disabled={!canMove(i, i + 1)} onClick={() => swap(i, i + 1)} className={small}>↓</button>
                <button aria-label={t.remove} onClick={() => onChange(steps.filter((x) => x.id !== s.id))} className={`${small} hover:text-danger`}>×</button>
              </div>
              <div className="mt-3 empty:hidden">
                <ToolOptions slug={s.slug} value={s.options} locale={locale} t={t}
                  onChange={(options) => onChange(steps.map((x) => (x.id === s.id ? { ...x, options } : x)))} />
              </div>
            </li>
          ))}
        </ol>
      )}

      <select data-add-step aria-label={L.add} value="" className={`${box} w-full`} onChange={(e) => add(e.target.value as ToolSlug)}>
        <option value="" disabled>{L.add}</option>
        <optgroup label={L.middle}>{MIDDLE.map((s) => <option key={s} value={s}>{label(s)}</option>)}</optgroup>
        {!closed && <optgroup label={L.last}>{LAST.map((s) => <option key={s} value={s}>{label(s)}</option>)}</optgroup>}
      </select>
      <p className="text-xs leading-relaxed text-muted">{L.convert}</p>

      {steps.length > 0 && (
        <div className="border-t border-rule pt-4">
          <form className="flex gap-2" onSubmit={(e) => {
            e.preventDefault();
            const clean = name.trim();
            if (clean) store([...saved.filter((w) => w.name !== clean), toSaved(clean, steps)]);
          }}>
            <input data-workflow-name dir="auto" maxLength={40} className={`${box} flex-1`} value={name} placeholder={L.name} aria-label={L.name}
              onChange={(e) => setName(e.target.value)} />
            <button className="btn-quiet py-2" disabled={!name.trim()}>{L.save}</button>
          </form>
          <p className={`mt-2 text-xs ${failed ? "text-danger" : "text-muted"}`}>{failed ? L.saveFailed : L.secret}</p>
        </div>
      )}
    </div>
  );
}
