"use client";
/**
 * Runtime environment: website or desktop app.
 *
 * The desktop app (Electron) injects `window.warqly` through its preload
 * script with the address of the API it started on this computer. The same
 * build of the site therefore works online and offline.
 */

interface DesktopBridge {
  desktop: true;
  apiUrl: string;
  version: string;
  takeFiles?: () => Promise<{ name: string; bytes: Uint8Array }[]>;
}

declare global {
  interface Window {
    warqly?: DesktopBridge;
  }
}

export function isDesktop(): boolean {
  return typeof window !== "undefined" && window.warqly?.desktop === true;
}

export function apiUrl(): string {
  if (typeof window !== "undefined" && window.warqly?.apiUrl) return window.warqly.apiUrl;
  return process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
}
