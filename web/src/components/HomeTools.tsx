"use client";
/** Below the headline: the tools kept within reach as cards, then all of them in three drawers. */
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Locale } from "@/lib/i18n";
import { loadList, saveList } from "@/lib/store";
import { getTool, tools, type Category, type ToolSlug } from "@/lib/tools";
import { ToolIcon } from "./ToolIcon";

const text = {
  ar: { near: "في متناول يدك", pin: "تثبيت", unpin: "إزالة من المثبتة", groups: "مجموعات الأدوات" },
  en: { near: "Within reach", pin: "Pin", unpin: "Unpin", groups: "Tool groups" },
};
const drawers: { ar: string; en: string; tint: string; categories: Category[] }[] = [
  { ar: "ترتيب وتحرير", en: "Arrange and edit", tint: "bg-[#DDE8E2]", categories: ["organize", "edit"] },
  { ar: "تحويل", en: "Convert", tint: "bg-[#DFE4E1]", categories: ["convert"] },
  { ar: "تحسين وحماية", en: "Improve and protect", tint: "bg-[#FBF1D6]", categories: ["optimize", "security"] },
];
const FIRST: ToolSlug[] = ["compress-pdf", "merge-pdf", "pdf-to-word", "sign-pdf", "workflow"];

export function HomeTools({ locale }: { locale: Locale }) {
  const L = text[locale];
  const [open, setOpen] = useState(0);
  const [pins, setPins] = useState<ToolSlug[] | null>(null); // null until read, so the cards don't change under the pointer
  useEffect(() => {
    loadList("pins").then((list) => {
      const known = (list as ToolSlug[]).filter((s) => getTool(s));
      setPins(known.length ? known : FIRST);
    });
  }, []);
  const toggle = (slug: ToolSlug) => {
    const next = pins!.includes(slug) ? pins!.filter((s) => s !== slug) : [...pins!, slug];
    setPins(next);
    saveList("pins", next).catch(() => {}); // not saved: the cards still change until the app closes
  };

  return (
    <>
      <section aria-labelledby="near" className={pins ? "" : "invisible"}>
        <h2 id="near" className="text-[15px] font-semibold text-muted">{L.near}</h2>
        <ul data-pins className="mt-2.5 grid min-h-[60px] grid-cols-3 gap-3.5 lg:grid-cols-5">
          {(pins ?? FIRST).map((slug) => (
            <li key={slug}>
              <Link href={`/${locale}/${slug}`} className="group sheet flex h-[60px] items-center gap-3 px-4 font-semibold transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-lift">
                <ToolIcon slug={slug} className="h-6 w-6 shrink-0 text-accent" />
                <span className="marker truncate">{getTool(slug)!.text[locale].name}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <div role="group" aria-label={L.groups} className="mt-8 flex gap-1.5">
        {drawers.map((d, i) => (
          <button key={d.en} aria-pressed={i === open} onClick={() => setOpen(i)}
            className={`h-11 rounded-t-[10px] px-5 ${i === open ? "bg-sheet font-bold" : `${d.tint} font-medium hover:bg-sheet`}`}>
            {d[locale]} <span className="text-[13px] font-normal tabular-nums text-ink-soft">{tools.filter((tool) => d.categories.includes(tool.category)).length}</span>
          </button>
        ))}
      </div>
      {/* The open drawer is a sheet as wide as the window, down to the footer. */}
      <div className="-mb-20 ms-[calc(50%-50vw)] me-[calc(50%-50vw)] min-h-[330px] bg-sheet px-5 pb-10 pt-5 shadow-[0_-10px_30px_-18px_rgba(22,35,31,.25)]">
        <ul className="mx-auto grid max-w-6xl grid-cols-2 gap-x-5 gap-y-1 md:grid-cols-3 lg:grid-cols-4">
          {tools.filter((tool) => drawers[open].categories.includes(tool.category)).map((tool) => {
            const pinned = pins?.includes(tool.slug);
            return (
              <li key={tool.slug} className="group/row flex items-center">
                <Link href={`/${locale}/${tool.slug}`} title={tool.text[locale].desc} className="group flex h-[64px] min-w-0 flex-1 items-center gap-3 font-medium">
                  <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-[10px] ${drawers[open].tint}`}><ToolIcon slug={tool.slug} className="h-6 w-6 text-accent" /></span>
                  <span className="marker truncate">{tool.text[locale].name}</span>
                </Link>
                <button aria-pressed={pinned} aria-label={`${pinned ? L.unpin : L.pin}: ${tool.text[locale].name}`} title={pinned ? L.unpin : L.pin} onClick={() => toggle(tool.slug)}
                  className={`grid h-9 w-9 shrink-0 place-items-center rounded-[8px] hover:bg-paper focus-visible:opacity-100 group-hover/row:opacity-100 ${pinned ? "text-accent" : "text-muted opacity-0"}`}>
                  <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill={pinned ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" aria-hidden>
                    <path d="M9 4h6l-1 6 3 3H7l3-3z M12 13v7" />
                  </svg>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}
