"use client";
/** "Check for updates" in the header of the desktop app: what is new, then download and install. */
import { useEffect, useRef, useState } from "react";
import type { Locale } from "@/lib/i18n";
import { formatSize } from "@/lib/pdf/browser";

const text = {
  ar: {
    button: "ابحث عن تحديث", checking: "جارٍ البحث عن تحديث…", latest: "لديك أحدث إصدار.", current: "إصدارك الآن",
    found: "يتوفر إصدار جديد:", news: "التحسينات", download: "تنزيل التحديث", downloading: "جارٍ تنزيل التحديث…", cancel: "إلغاء", close: "إغلاق",
    ready: "اكتمل التنزيل.", install: "ثبّت وأعد التشغيل", restart: "سيُغلق ورقلي دقيقة ثم يفتح بالإصدار الجديد. احفظ عملك أولًا.",
    failed: "تعذّر الوصول إلى التحديث. تأكد من اتصالك بالإنترنت ثم حاول مجددًا.", retry: "حاول مجددًا", page: "صفحة الإصدارات",
    privacy: "يتصل ورقلي بموقع GitHub لهذا الغرض فقط، ولا يرسل أي شيء من ملفاتك.",
  },
  en: {
    button: "Check for updates", checking: "Checking for updates…", latest: "You have the latest version.", current: "Your version",
    found: "A new version is available:", news: "What's improved", download: "Download update", downloading: "Downloading the update…", cancel: "Cancel", close: "Close",
    ready: "Download complete.", install: "Install and restart", restart: "Warqly closes for about a minute, then opens in the new version. Save your work first.",
    failed: "Couldn't get the update. Check your internet connection, then try again.", retry: "Try again", page: "Releases page",
    privacy: "Warqly connects to GitHub only for this, and sends nothing from your files.",
  },
};

type Found = { version: string; size: number; notes: string[] };
type State = { kind: "checking" | "latest" | "failed" } | { kind: "found" | "ready"; found: Found } | { kind: "downloading"; found: Found; percent: number };

export function UpdateButton({ locale }: { locale: Locale }) {
  const L = text[locale];
  const [available, setAvailable] = useState(false); // only the desktop app can update itself
  const [state, setState] = useState<State>({ kind: "checking" });
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelled = useRef(false);
  useEffect(() => setAvailable(!!window.warqly?.update), []);
  if (!available) return null;
  const update = window.warqly!.update!; // called with no click event: one can't cross into the app, and the call would fail

  const check = async () => {
    setState({ kind: "checking" });
    try {
      const found = await update.check();
      setState(found ? { kind: "found", found } : { kind: "latest" });
    } catch {
      setState({ kind: "failed" });
    }
  };
  const open = () => {
    dialog.current!.showModal();
    if (state.kind !== "ready" && state.kind !== "downloading") check();
  };
  const download = async (found: Found) => {
    cancelled.current = false;
    setState({ kind: "downloading", found, percent: 0 });
    try {
      await update.download((percent) => setState({ kind: "downloading", found, percent }));
      setState({ kind: "ready", found });
    } catch {
      setState(cancelled.current ? { kind: "found", found } : { kind: "failed" });
    }
  };
  const found = "found" in state ? state.found : null;

  return (
    <>
      <button data-update onClick={open} className="rounded-[8px] px-3 py-1.5 text-sm text-muted hover:bg-sheet hover:text-ink">{L.button}</button>
      <dialog ref={dialog} aria-labelledby="update-title" className="sheet m-auto w-full max-w-md p-7 text-ink backdrop:bg-ink/30">
        <div aria-live="polite">
          <h2 id="update-title" className="text-xl font-bold">
            {state.kind === "checking" ? L.checking : state.kind === "latest" ? L.latest : state.kind === "failed" ? L.failed
              : state.kind === "downloading" ? L.downloading : state.kind === "ready" ? L.ready : <>{L.found} <bdi>{found!.version}</bdi></>}
          </h2>
          <p className="mt-1 text-sm text-muted">{L.current} <bdi>{window.warqly!.version}</bdi></p>
          {state.kind === "found" && found!.notes.length > 0 && (
            <>
              <h3 className="mt-5 text-sm font-semibold text-ink-soft">{L.news}</h3>
              <ul className="mt-2 max-h-64 list-disc space-y-1.5 overflow-y-auto overflow-x-hidden ps-5 text-[15px] leading-relaxed">
                {found!.notes.map((note, i) => <li key={i} dir="auto">{note}</li>)}
              </ul>
            </>
          )}
          {state.kind === "ready" && <p className="mt-4 leading-relaxed text-ink-soft">{L.restart}</p>}
        </div>
        {state.kind === "downloading" && (
          <div role="progressbar" aria-label={L.downloading} aria-valuenow={state.percent} aria-valuemin={0} aria-valuemax={100} className="mt-5 h-2 overflow-hidden rounded bg-rule">
            <div className="h-full bg-accent transition-[width]" style={{ width: `${state.percent}%` }} />
          </div>
        )}
        <div className="mt-6 flex flex-wrap items-center gap-3">
          {state.kind === "found" && <button data-update-download onClick={() => download(found!)} className="btn-primary">{L.download} <bdi dir="ltr" className="text-sm font-normal">{formatSize(found!.size)}</bdi></button>}
          {state.kind === "ready" && <button data-update-install onClick={() => update.install()} className="btn-primary">{L.install}</button>}
          {state.kind === "failed" && <button onClick={check} className="btn-primary">{L.retry}</button>}
          {state.kind === "downloading"
            ? <button onClick={() => { cancelled.current = true; update.cancel(); }} className="btn-quiet">{L.cancel}</button>
            : <button onClick={() => dialog.current!.close()} className="btn-quiet">{L.close}</button>}
          {state.kind === "failed" && <button onClick={() => update.openPage()} className="px-2 text-sm text-muted underline underline-offset-4 hover:text-ink">{L.page}</button>}
        </div>
        <p className="mt-5 text-xs leading-relaxed text-muted">{L.privacy}</p>
      </dialog>
    </>
  );
}
