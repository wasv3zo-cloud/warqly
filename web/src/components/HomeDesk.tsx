"use client";
/**
 * Home-page drop target: a small stack of sheets. Drop any files on it and it
 * lists only the tools that accept all of them; picking one hands the files over.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "@/lib/i18n";
import { setHandoff, takeGiven } from "@/lib/pdf/browser";
import { extensionsOf, tools } from "@/lib/tools";
import { FileName } from "./FileName";
import { ToolIcon } from "./ToolIcon";

const text = {
  ar: {
    drop: "أفلت ملفاتك هنا", or: "أو", pick: "اختر من جهازك", kinds: "PDF، صور، Word، PowerPoint، Excel",
    ask: (n: number) => n === 1 ? "ماذا تريد أن تفعل بهذا الملف؟" : n === 2 ? "ماذا تريد أن تفعل بهذين الملفين؟" : `ماذا تريد أن تفعل بهذه الملفات (${n})؟`,
    none: "لا توجد أداة تقبل هذا النوع من الملفات.", again: "اختيار ملفات أخرى",
  },
  en: {
    drop: "Drop your files here", or: "or", pick: "choose from your computer", kinds: "PDF, images, Word, PowerPoint, Excel",
    ask: (n: number) => n === 1 ? "What would you like to do with this file?" : `What would you like to do with these ${n} files?`,
    none: "No tool accepts this kind of file.", again: "Choose other files",
  },
};

const accept = [...new Set(tools.flatMap(extensionsOf))].join(",");

export function HomeDesk({ locale }: { locale: Locale }) {
  const L = text[locale];
  const [over, setOver] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { takeGiven().then((given) => { if (given.length) setFiles(given); }); }, []); // "All tools…" in the quick menu
  const take = (list: FileList | null) => { if (list?.length) setFiles(Array.from(list)); };

  if (files.length) {
    const fits = tools
      .filter((tool) => files.every((f) => extensionsOf(tool).some((ext) => f.name.toLowerCase().endsWith(ext)))
        && (tool.multiple || files.length === 1))
      .sort((a, b) => Number(b.minFiles > 1) - Number(a.minFiles > 1)); // merge first when several files
    return (
      <div className="sheet p-6 sm:p-8" aria-live="polite">
        <p className="text-2xl font-semibold">{L.ask(files.length)}</p>
        <p className="mt-1 flex flex-wrap gap-x-4 text-sm text-muted">
          {files.slice(0, 6).map((f, i) => <FileName key={i} name={f.name} />)}{files.length > 6 && <span>…</span>}
        </p>
        {fits.length === 0 ? (
          <p className="mt-6 text-danger">{L.none}</p>
        ) : (
          <ul className="mt-6 grid gap-1 sm:grid-cols-2">
            {fits.map((tool) => (
              <li key={tool.slug}>
                <Link href={`/${locale}/${tool.slug}`} onClick={() => setHandoff(files)}
                  className="group flex items-center gap-3 rounded-[8px] px-3 py-2.5 hover:bg-paper">
                  <ToolIcon slug={tool.slug} className="h-6 w-6 shrink-0 text-accent" />
                  <span className="marker font-medium">{tool.text[locale].name}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <button onClick={() => setFiles([])} className="mt-6 text-sm text-muted underline underline-offset-4 hover:text-ink">{L.again}</button>
      </div>
    );
  }

  return (
    <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); }}
      className="flex flex-col items-center pt-4">
      <input ref={inputRef} type="file" hidden multiple accept={accept} onChange={(e) => take(e.target.files)} />
      <div className="stack relative h-[240px] w-[194px]" data-over={over}>
        <span className="sheet absolute inset-0 rotate-[-4deg]" aria-hidden />
        <span className="sheet absolute inset-0 rotate-[3deg]" aria-hidden />
        <span className="sheet absolute inset-0 flex">
          <button onClick={() => inputRef.current?.click()}
            className="flex flex-1 flex-col items-center justify-center gap-3 rounded-[6px] px-5 text-center">
            <svg viewBox="0 0 24 24" className="h-9 w-9 text-accent" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" aria-hidden>
              <path d="M12 15V5 M8 9l4-4 4 4 M5 15v3.5h14V15" />
            </svg>
            <span className="text-lg font-semibold leading-snug">{L.drop}</span>
            <span className="text-sm text-muted">{L.or} <span className="text-accent underline underline-offset-4">{L.pick}</span></span>
          </button>
        </span>
      </div>
      <p className="mt-6 text-sm text-muted">{L.kinds}</p>
    </div>
  );
}
