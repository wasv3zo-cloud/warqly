/**
 * Sends visitors without a locale prefix to the right language:
 * Arabic by default, English when the browser prefers it.
 */
import { NextResponse, type NextRequest } from "next/server";
import { defaultLocale, isLocale } from "@/lib/i18n";

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const first = pathname.split("/")[1] ?? "";
  if (isLocale(first)) return NextResponse.next();

  const accept = request.headers.get("accept-language") ?? "";
  const locale = /^\s*en/i.test(accept) ? "en" : defaultLocale;
  return NextResponse.redirect(new URL(`/${locale}${pathname === "/" ? "" : pathname}`, request.url));
}

export const config = {
  // Skip Next internals and static files (anything with a dot).
  matcher: ["/((?!_next|.*\\..*).*)"],
};
