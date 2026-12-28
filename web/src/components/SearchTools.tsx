"use client";
/** Ctrl+K from anywhere: type two or three letters of a tool's name, Enter opens it. */
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "@/lib/i18n";
import { tools, type ToolSlug } from "@/lib/tools";
import { ToolIcon } from "./ToolIcon";

const text = {
  ar: { open: "ابحث عن أداة", hint: "مثل: ضغط، وورد، توقيع", none: "لا توجد أداة بهذا الاسم." },
  en: { open: "Find a tool", hint: "Like: compress, Word, sign", none: "No tool has that name." },
};

// Written the way people type: no hamza, no vowel marks, ة as ه, ى as ي.
const plain = (s: string) => s.toLowerCase().replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
const SPOKEN: Partial<Record<ToolSlug, string>> = {
  "pdf-to-word": "وورد", "pdf-to-excel": "اكسل", "pdf-to-pptx": "بوربوينت عرض", "office-to-pdf": "وورد اكسل بوربوينت word excel powerpoint", "ocr-pdf": "نص صورة مسح نسخ مكسور", "slides-handout": "شرائح سلايد مذاكرة طباعة slides", "jpg-to-pdf": "ايفون جوال heic iphone",
};
const entries = tools.map((tool) => ({
  tool,
  name: plain(`${tool.text.ar.name} ${tool.text.en.name} ${SPOKEN[tool.slug] ?? ""}`),
  all: plain(`${tool.text.ar.desc} ${tool.text.en.desc}`),
}));

function find(query: string) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const named = entries.filter((e) => words.every((w) => e.name.includes(w)))
    .sort((a, b) => a.name.length - b.name.length); // the closest name first
  return [...named, ...entries.filter((e) => !named.includes(e) && words.every((w) => `${e.name} ${e.all}`.includes(w)))].slice(0, 7).map((e) => e.tool);
}

export function SearchTools({ locale }: { locale: Locale }) {
  const L = text[locale];
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const show = () => { setQuery(""); setAt(0); if (!dialog.current?.open) dialog.current?.showModal(); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyK") { e.preventDefault(); show(); } // by place, so it works on an Arabic keyboard too
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const found = find(query);
  const open = (slug: ToolSlug) => { dialog.current?.close(); router.push(`/${locale}/${slug}`); };

  return (
    <>
      <button onClick={show} className="flex h-11 items-center gap-6 rounded-[10px] bg-sheet px-4 text-sm text-muted ring-1 ring-rule hover:text-ink">
        {L.open} <kbd dir="ltr" className="rounded bg-paper px-2 py-0.5 font-sans text-xs font-semibold">Ctrl K</kbd>
      </button>
      <dialog ref={dialog} aria-label={L.open} onClick={(e) => { if (e.target === dialog.current) dialog.current.close(); }}
        className="mt-[12vh] w-[min(560px,92vw)] rounded-[10px] bg-sheet p-0 text-ink shadow-lift backdrop:bg-ink/30">
        <form className="p-4" onSubmit={(e) => { e.preventDefault(); if (found[at]) open(found[at].slug); }}>
          <input autoFocus aria-label={L.open} placeholder={L.hint} value={query} onChange={(e) => { setQuery(e.target.value); setAt(0); }}
            onKeyDown={(e) => {
              const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
              if (step && found.length) { e.preventDefault(); setAt((at + step + found.length) % found.length); }
            }}
            className="w-full rounded-[8px] bg-paper px-4 py-3 text-lg placeholder:text-muted" />
          <ul className="mt-3">
            {found.map((tool, i) => (
              <li key={tool.slug}>
                <button type="button" onClick={() => open(tool.slug)} onMouseEnter={() => setAt(i)}
                  className={`flex w-full items-center gap-3 rounded-[8px] px-3 py-2.5 text-start font-medium ${i === at ? "bg-marker-wash" : ""}`}>
                  <ToolIcon slug={tool.slug} className="h-5 w-5 shrink-0 text-accent" />{tool.text[locale].name}
                </button>
              </li>
            ))}
            {found.length === 0 && <li className="px-3 py-2.5 text-muted">{L.none}</li>}
          </ul>
        </form>
      </dialog>
    </>
  );
}
