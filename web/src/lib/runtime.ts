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
  /** Saved workflows, as JSON text; the page's own storage is lost because its port changes on every start. */
  loadWorkflows?: () => Promise<string>;
  saveWorkflows?: (json: string) => Promise<void>;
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
