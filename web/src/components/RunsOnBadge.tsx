"use client";
/**
 * "Where does my file go?" badge.
 * On the website, server tools upload the file; in the desktop app every tool
 * runs on the user's computer, so all tools get the local badge.
 */
import { useEffect, useState } from "react";
import type { Dict } from "@/lib/i18n";
import { isDesktop } from "@/lib/runtime";

export function RunsOnBadge({ runsOn, t }: { runsOn: "client" | "server"; t: Dict }) {
  // Decided after mount so the pre-rendered HTML and the first client render match.
  const [desktop, setDesktop] = useState(false);
  useEffect(() => setDesktop(isDesktop()), []);
  const local = runsOn === "client" || desktop;
  return (
    <p className={`inline-flex items-center gap-2 text-sm ${local ? "text-accent" : "text-ink-soft"}`}>
      <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden>
        <path d={local ? "M2.5 11.5h11 M4 11.5V4.5h8v7 M6.5 13.5h3" : "M4.5 12.5h7a2.5 2.5 0 0 0 .3-5A3.5 3.5 0 0 0 5 6.6a3 3 0 0 0-.5 5.9z"} />
      </svg>
      {local ? t.localBadge : t.serverBadge}
    </p>
  );
}
