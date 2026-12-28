"use client";
/** Page grid for "Organize pages": drag to reorder, rotate or delete each page. */
import { useEffect, useState } from "react";
import type { Dict } from "@/lib/i18n";
import { pdfPageImages } from "@/lib/pdf/browser";
import type { OrganizeOptions } from "@/lib/pdf/processors";

interface Page { index: number; rotate: number; url: string }

export function PageOrganizer({ bytes, onChange, t }: { bytes: ArrayBuffer; onChange: (o: OrganizeOptions) => void; t: Dict }) {
  const [pages, setPages] = useState<Page[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);

  useEffect(() => {
    // Every page, however many: one that isn't listed here would be missing from the result.
    pdfPageImages(bytes, 150, Infinity).then((imgs) => setPages(imgs.map((img, index) => ({ index, rotate: 0, url: img.url }))),
      (err) => setFailed(err.code));
  }, [bytes]);
  useEffect(() => { if (pages) onChange({ pages: pages.map(({ index, rotate }) => ({ index, rotate })) }); }, [pages, onChange]);

  if (failed) return <p role="alert" className="sheet p-6 text-danger">{failed === "encrypted" ? t.encrypted : t.wrongType}</p>;
  if (!pages) return <p className="text-muted">{t.processing}</p>;
  const update = (fn: (p: Page[]) => Page[]) => setPages((p) => fn(p!));
  const btn = "grid h-7 w-7 place-items-center rounded hover:bg-paper";

  return (
    <ul className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-4 md:grid-cols-5">
      {pages.map((p, i) => (
        <li key={p.index} draggable
          onDragStart={() => setDragFrom(i)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation(); // not a file drop for the workspace
            if (dragFrom === null || dragFrom === i) return;
            update((list) => { const next = [...list]; next.splice(i, 0, next.splice(dragFrom, 1)[0]); return next; });
            setDragFrom(null);
          }}
          className={`cursor-grab ${dragFrom === i ? "opacity-40" : ""}`}>
          <div className="sheet flex aspect-[3/4] items-center justify-center overflow-hidden p-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.url} alt="" draggable={false} className="max-h-full max-w-full object-contain transition-transform"
              style={{ transform: `rotate(${p.rotate}deg)` }} />
          </div>
          <div className="mt-1 flex items-center justify-between text-xs text-muted">
            <span>{p.index + 1}</span>
            <span className="flex">
              <button aria-label={t.rotatePage} className={btn}
                onClick={() => update((l) => l.map((x, j) => j === i ? { ...x, rotate: (x.rotate + 90) % 360 } : x))}>
                <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
                  <path d="M12.5 8a4.5 4.5 0 1 1-1.4-3.3 M11.5 2.5v2.5H9" />
                </svg>
              </button>
              <button aria-label={t.remove} className={`${btn} hover:text-danger`}
                onClick={() => update((l) => l.filter((_, j) => j !== i))}>
                <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
                  <path d="M4 4l8 8M12 4l-8 8" />
                </svg>
              </button>
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
