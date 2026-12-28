"use client";
/**
 * Top of the home page: the headline beside a stack of sheets. Files dropped on it turn it into
 * one sentence that says what will be done with them; the marked words can be changed.
 */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { getDict, type Locale } from "@/lib/i18n";
import { SAMPLES, setHandoff, takeGiven } from "@/lib/pdf/browser";
import { runsAtOnce, sentencesFor } from "@/lib/sentence";
import { loadList, saveList } from "@/lib/store";
import { extensionsOf, tools } from "@/lib/tools";

const text = {
  ar: {
    drop: "ضع ملفك هنا", pick: "أو اختره", run: "نفّذ", next: "تابع", enter: "أو اضغط", or: "أو", again: "ملفات أخرى",
    verb: "ماذا تريد أن تفعل", choice: "كيف", change: "تغيير الملفات", none: "لا توجد أداة تقبل هذا النوع من الملفات.",
    trial: "هذا ملف تجريبي: اضغط Enter وشاهد النتيجة، أو ضع ملفك هنا.",
  },
  en: {
    drop: "Drop your files here", pick: "or choose them", run: "Do it", next: "Continue", enter: "or press", or: "or", again: "Other files",
    verb: "What to do", choice: "How", change: "Change files", none: "No tool accepts this kind of file.",
    trial: "This is a sample file: press Enter to see the result, or drop your own here.",
  },
};

const accept = [...new Set(tools.flatMap(extensionsOf))].join(",");
const mark = "relative inline-block max-w-full text-ellipsis whitespace-nowrap rounded-[4px] bg-marker-wash px-3 align-baseline font-bold overflow-x-clip leading-[1.45] hover:bg-marker focus-within:bg-marker focus-within:outline focus-within:outline-[3px] focus-within:outline-ink";

/** A marked word that opens a list: the list is the system's own, laid unseen over the word. */
function Slot({ label, options, value, onChange }: { label: string; options: string[]; value: number; onChange: (i: number) => void }) {
  return (
    <span className={mark}>
      {options[value]}
      <select aria-label={label} value={value} onChange={(e) => onChange(Number(e.target.value))}
        className="absolute inset-0 h-full w-full cursor-pointer text-base font-normal opacity-0">
        {options.map((o, i) => <option key={o} value={i}>{o}</option>)}
      </select>
    </span>
  );
}

export function HomeDesk({ locale }: { locale: Locale }) {
  const L = text[locale], t = getDict(locale);
  const router = useRouter();
  const [over, setOver] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [verb, setVerb] = useState(0);
  const [choice, setChoice] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const used = () => { saveList("seen", ["sample"]).catch(() => {}); };
  const take = (list: File[]) => {
    if (!list.length) return;
    used();
    setFiles(list); setChoice(0);
    // Several files are usually to be merged.
    setVerb(list.length > 1 ? Math.max(0, sentencesFor(list, locale).findIndex((s) => s.choices[0].slug === "merge-pdf")) : 0);
  };
  useEffect(() => {
    (async () => {
      const given = await takeGiven(); // "All tools…" in the quick menu
      if (given.length) return take(given);
      // Until the desk is used once, a sample file shows what it does.
      if (!window.warqly?.load || (await loadList("seen")).includes("sample")) return;
      const sample = await fetch("/sample.pdf").then((r) => (r.ok ? r.blob() : null)).catch(() => null);
      if (!sample) return;
      setFiles((now) => (now.length ? now : [new File([sample], SAMPLES[locale === "ar" ? 0 : 1], { type: "application/pdf" })]));
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once

  const sentences = files.length ? sentencesFor(files, locale) : [];
  const said = sentences[verb], chosen = said?.choices[choice];
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    used();
    setHandoff(files, { options: chosen.options, run: runsAtOnce(chosen, files.length, locale) });
    router.push(`/${locale}/${chosen.slug}`);
  };
  const say = (i: number) => { setVerb(i); setChoice(0); };

  return (
    <section onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); take(Array.from(e.dataTransfer.files)); }}
      className="flex min-h-[236px] items-center justify-between gap-10 pb-7">
      <input ref={inputRef} type="file" hidden multiple accept={accept}
        onChange={(e) => { take(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
      {files.length === 0 ? (
        <>
          <div>
            <h1 className="font-display text-hero font-bold">{t.tagline}</h1>
            <p className="mt-3 text-lg text-muted">{t.heroHint}</p>
          </div>
          <button onClick={() => inputRef.current?.click()} data-over={over}
            className="stack relative me-12 ms-4 h-[196px] w-[166px] shrink-0 text-center">
            <span className="sheet absolute inset-0" aria-hidden />
            <span className="sheet absolute inset-0" aria-hidden />
            <span className="sheet absolute inset-0 flex flex-col items-center justify-center gap-2.5 px-3">
              <svg viewBox="0 0 24 24" className="h-9 w-9 text-accent" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M12 15V5 M8 9l4-4 4 4 M5 15v3.5h14V15" />
              </svg>
              <span className="font-semibold">{L.drop}</span>
              <span className="text-sm text-accent underline underline-offset-4">{L.pick}</span>
            </span>
          </button>
        </>
      ) : !said ? (
        <p className="text-xl">{L.none} <button onClick={() => setFiles([])} className="text-accent underline underline-offset-4">{L.again}</button></p>
      ) : (
        <form onSubmit={go} data-sentence className="w-full" aria-live="polite">
          <h1 className="text-[clamp(1.9rem,3.6vw,2.9rem)] font-semibold leading-[1.8]">
            <Slot label={L.verb} options={sentences.map((s) => s.verb)} value={verb} onChange={say} />{" "}{said.before}{" "}
            <button type="button" aria-label={L.change} title={files.map((f) => f.name).join("\n")} onClick={() => inputRef.current?.click()} className={mark}>
              <bdi>{said.files}</bdi>
            </button>{" "}{said.after}{" "}
            {said.choices.length > 1
              ? <Slot label={L.choice} options={said.choices.map((c) => c.label)} value={choice} onChange={setChoice} />
              : chosen.label}
          </h1>
          {SAMPLES.includes(files[0].name) && <p className="mt-2 text-muted">{L.trial}</p>}
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
            <button autoFocus key={files.map((f) => f.name).join()} data-go className="btn-primary px-10 text-lg">{runsAtOnce(chosen, files.length, locale) ? L.run : L.next}</button>
            <span className="text-sm text-muted">{L.enter} <kbd className="font-sans font-semibold text-ink">Enter</kbd></span>
            <span className="ms-auto flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted">{L.or}</span>
              {sentences.slice(0, 5).map((s, i) => i !== verb && (
                <button type="button" key={s.verb} onClick={() => say(i)} className="sheet px-4 py-2 font-medium hover:bg-marker-wash">{s.verb}</button>
              ))}
              <button type="button" onClick={() => setFiles([])} className="px-2 py-2 text-muted underline underline-offset-4 hover:text-ink">{L.again}</button>
            </span>
          </div>
        </form>
      )}
    </section>
  );
}
