"use client";
/**
 * Runtime environment: website or desktop app.
 *
 * The desktop app (Electron) injects `window.warqly` through its preload
 * script with the address of the API it started on this computer. Its copy of the
 * site is built by `npm run export`, so even the first paint says files stay here.
 */

export type ResultAction = "open" | "show" | "saveAs";

interface DesktopBridge {
  desktop: true;
  apiUrl: string;
  version: string;
  /** The small lists of `store.ts`, as JSON text. */
  load?: (name: string) => Promise<string>;
  save?: (name: string, json: string) => Promise<void>;
  /** Each of these uses the internet only when called, which is only when the user presses a button. */
  update?: {
    /** null = this is the latest version. */
    check: () => Promise<{ version: string; size: number; notes: string[] } | null>;
    download: (onPercent: (percent: number) => void) => Promise<void>;
    cancel: () => void;
    /** Closes the app, installs what was downloaded and opens the new version. */
    install: () => void;
    openPage: () => void;
  };
  takeFiles?: () => Promise<{ name: string; bytes: Uint8Array }[]>;
  /**
   * Saves a result (beside `source`, never over another file, or where the user says) and opens or shows it.
   * Without bytes it works on the last file saved. Resolves to its path; null = cancelled, or no longer there.
   */
  result?: (action: ResultAction, source: File, name: string, bytes?: Uint8Array) => Promise<string | null>;
}

declare global {
  interface Window {
    warqly?: DesktopBridge;
  }
}

export function isDesktop(): boolean {
  return process.env.NEXT_PUBLIC_DESKTOP === "1";
}

export function apiUrl(): string {
  if (typeof window !== "undefined" && window.warqly?.apiUrl) return window.warqly.apiUrl;
  return process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
}
