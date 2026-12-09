"use client";
/**
 * One page at a time, with images placed on top: signatures (draw, type, upload)
 * for "Sign PDF", text and images for "Edit PDF". Drag to move, corner to resize.
 * Text becomes a PNG through the browser, so Arabic is shaped correctly.
 */
import { useEffect, useRef, useState } from "react";
import type { Dict, Locale } from "@/lib/i18n";
import { imageToPng, pdfPageImages, textToPng } from "@/lib/pdf/browser";
import type { StampOptions } from "@/lib/pdf/processors";

interface Placed { id: string; page: number; x: number; y: number; w: number; h: number; png: ArrayBuffer; url: string }

const text = {
  ar: {
    draw: "ارسم", type: "اكتب", upload: "صورة", addText: "نص", clear: "مسح", use: "استخدم التوقيع",
    name: "اكتب اسمك", textPh: "اكتب النص", add: "أضف", page: "صفحة", hint: "اسحب العنصر لتحريكه، واسحب زاويته لتغيير حجمه.",
  },
  en: {
    draw: "Draw", type: "Type", upload: "Image", addText: "Text", clear: "Clear", use: "Use signature",
    name: "Type your name", textPh: "Type the text", add: "Add", page: "Page", hint: "Drag an item to move it, drag its corner to resize.",
  },
};
const COLORS = ["#16231F", "#1d4ed8", "#c0262d"];
const SCRIPT = `"Segoe Script", "Brush Script MT", "Lucida Handwriting", cursive`;

export function PageStamper({ bytes, mode, locale, onChange, t }: {
  bytes: ArrayBuffer; mode: "sign" | "edit"; locale: Locale; onChange: (o: StampOptions) => void; t: Dict;
}) {
  const L = text[locale];
  const [pages, setPages] = useState<{ url: string; ratio: number }[] | null>(null);
  const [current, setCurrent] = useState(0);
  const [items, setItems] = useState<Placed[]>([]);
  const [panel, setPanel] = useState<"draw" | "type" | "text" | null>(mode === "sign" ? "draw" : "text");
  const [typed, setTyped] = useState("");
  const [color, setColor] = useState(COLORS[mode === "sign" ? 1 : 0]);
  const boxRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { pdfPageImages(bytes, 900).then(setPages); }, [bytes]);
  useEffect(() => { onChange({ stamps: items.map(({ page, x, y, w, h, png }) => ({ page, x, y, w, h, png })) }); }, [items, onChange]);

  const place = (png: ArrayBuffer, ratio: number) => {
    const pageRatio = pages![current].ratio;
    const w = 0.3;
    const h = Math.min(0.9, (w * ratio) / pageRatio);
    const url = URL.createObjectURL(new Blob([png], { type: "image/png" }));
    setItems((l) => [...l, { id: crypto.randomUUID(), page: current, x: 0.35, y: 0.45, w, h, png, url }]);
  };
  const placeText = async (value: string, family?: string, weight = "normal") => {
    if (!value.trim()) return;
    const png = await textToPng(value.trim(), color, family, weight);
    const { ratio } = await imageToPng(new Blob([png]));
    place(png, ratio);
    setTyped("");
  };

  /** Pointer drag for both moving (mode "move") and resizing from the corner ("size"). */
  const drag = (e: React.PointerEvent, id: string, kind: "move" | "size") => {
    e.preventDefault();
    e.stopPropagation();
    const box = boxRef.current!.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY };
    const orig = items.find((i) => i.id === id)!;
    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - start.x) / box.width;
      const dy = (ev.clientY - start.y) / box.height;
      setItems((l) => l.map((it) => {
        if (it.id !== id) return it;
        if (kind === "move") {
          return { ...it, x: Math.min(1 - it.w, Math.max(0, orig.x + dx)), y: Math.min(1 - it.h, Math.max(0, orig.y + dy)) };
        }
        const w = Math.min(1 - orig.x, Math.max(0.03, orig.w + dx));
        return { ...it, w, h: (orig.h * w) / orig.w }; // keep the aspect ratio
      }));
    };
    const onUp = () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  if (!pages) return <p className="text-muted">{t.processing}</p>;
  const tab = (id: typeof panel, label: string) => (
    <button onClick={() => setPanel(id)} className={`rounded-[6px] px-3 py-1.5 text-sm ${panel === id ? "bg-sheet font-semibold text-accent shadow-sheet" : "text-muted hover:text-ink"}`}>{label}</button>
  );
  const inputCls = "min-w-0 flex-1 rounded-[8px] bg-sheet px-3 py-2 text-sm ring-1 ring-rule focus:outline-none focus:ring-2 focus:ring-accent";

  return (
    <div>
      <input ref={fileRef} type="file" hidden accept="image/png,image/jpeg"
        onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { const r = await imageToPng(f); place(r.png, r.ratio); } }} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex gap-1 rounded-[8px] bg-paper p-1 ring-1 ring-rule">
          {mode === "sign" ? <>{tab("draw", L.draw)}{tab("type", L.type)}</> : tab("text", L.addText)}
          <button onClick={() => fileRef.current?.click()} className="rounded-[6px] px-3 py-1.5 text-sm text-muted hover:text-ink">{L.upload}</button>
        </div>
        <span className="flex gap-1">
          {COLORS.map((c) => (
            <button key={c} aria-label={c} onClick={() => setColor(c)} className={`h-6 w-6 rounded-full ring-2 ${color === c ? "ring-marker" : "ring-transparent"}`} style={{ background: c }} />
          ))}
        </span>
      </div>

      {panel === "draw" && <SignaturePad color={color} label={{ clear: L.clear, use: L.use }} onUse={(png, ratio) => place(png, ratio)} />}
      {(panel === "type" || panel === "text") && (
        <div className="mb-4 flex gap-2">
          <input dir="auto" className={inputCls} value={typed} placeholder={panel === "type" ? L.name : L.textPh}
            style={panel === "type" ? { fontFamily: SCRIPT } : undefined} onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") placeText(typed, panel === "type" ? SCRIPT : undefined); }} />
          <button className="btn-quiet py-2" onClick={() => placeText(typed, panel === "type" ? SCRIPT : undefined)}>{L.add}</button>
        </div>
      )}

      <p className="mb-2 text-xs text-muted">{L.hint}</p>
      <div ref={boxRef} className="sheet relative mx-auto w-full max-w-[640px] touch-none select-none overflow-hidden"
        style={{ aspectRatio: `1 / ${pages[current].ratio}` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={pages[current].url} alt="" draggable={false} className="absolute inset-0 h-full w-full" />
        {items.filter((it) => it.page === current).map((it) => (
          <div key={it.id} onPointerDown={(e) => drag(e, it.id, "move")}
            className="group absolute cursor-move outline-dashed outline-1 outline-accent/60 hover:outline-accent"
            style={{ left: `${it.x * 100}%`, top: `${it.y * 100}%`, width: `${it.w * 100}%`, height: `${it.h * 100}%` }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={it.url} alt="" draggable={false} className="h-full w-full" />
            <button aria-label={t.remove} onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setItems((l) => l.filter((x) => x.id !== it.id))}
              className="absolute -end-3 -top-3 grid h-6 w-6 place-items-center rounded-full bg-danger text-xs text-white">×</button>
            <span onPointerDown={(e) => drag(e, it.id, "size")}
              className="absolute -bottom-1.5 -right-1.5 h-3.5 w-3.5 cursor-nwse-resize rounded-sm bg-accent" />
          </div>
        ))}
      </div>
      {pages.length > 1 && (
        <div className="mt-3 flex items-center justify-center gap-3 text-sm">
          <button className="btn-quiet px-3 py-1.5" disabled={current === 0} onClick={() => setCurrent((c) => c - 1)}>‹</button>
          <span dir="ltr">{L.page} {current + 1} / {pages.length}</span>
          <button className="btn-quiet px-3 py-1.5" disabled={current === pages.length - 1} onClick={() => setCurrent((c) => c + 1)}>›</button>
        </div>
      )}
    </div>
  );
}

function SignaturePad({ color, label, onUse }: { color: string; label: { clear: string; use: string }; onUse: (png: ArrayBuffer, ratio: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const pos = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return [((e.clientX - r.left) * ref.current!.width) / r.width, ((e.clientY - r.top) * ref.current!.height) / r.height];
  };
  const use = async () => {
    const blob: Blob = await new Promise((res) => ref.current!.toBlob((b) => res(b!), "image/png"));
    onUse(await blob.arrayBuffer(), ref.current!.height / ref.current!.width);
  };
  return (
    <div className="mb-4">
      <canvas ref={ref} width={600} height={200} className="w-full max-w-[600px] touch-none rounded-[6px] bg-sheet ring-1 ring-rule"
        onPointerDown={(e) => {
          drawing.current = true;
          const c = ref.current!.getContext("2d")!;
          c.strokeStyle = color; c.lineWidth = 4; c.lineCap = "round"; c.lineJoin = "round";
          c.beginPath(); c.moveTo(...(pos(e) as [number, number]));
        }}
        onPointerMove={(e) => { if (!drawing.current) return; const c = ref.current!.getContext("2d")!; c.lineTo(...(pos(e) as [number, number])); c.stroke(); }}
        onPointerUp={() => { drawing.current = false; }}
        onPointerLeave={() => { drawing.current = false; }} />
      <div className="mt-2 flex gap-2">
        <button className="btn-primary py-2" onClick={use}>{label.use}</button>
        <button className="btn-quiet py-2" onClick={() => ref.current!.getContext("2d")!.clearRect(0, 0, 600, 200)}>{label.clear}</button>
      </div>
    </div>
  );
}
