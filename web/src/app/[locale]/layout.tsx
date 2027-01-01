/**
 * Root layout per locale: sets `lang`/`dir` on <html>, header and footer.
 * There is no app/layout.tsx — each locale is its own root so the document
 * direction is correct on the very first byte of HTML.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppVersion } from "@/components/AppVersion";
import { SearchTools } from "@/components/SearchTools";
import { UpdateButton } from "@/components/UpdateButton";
import { dir, getDict, isLocale, locales, type Locale } from "@/lib/i18n";
// Bundled fonts: no network request, so they work offline in the desktop app.
import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/500.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import "@fontsource/ibm-plex-sans-arabic/700.css";
import "@fontsource/reem-kufi/700.css";
import "../globals.css";

export function generateStaticParams() {
  return locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  const t = getDict(locale);
  return {
    title: { default: `${t.brand} — ${t.tagline}`, template: `%s | ${t.brand}` },
    description: t.heroSub,
    icons: { icon: "/icon.svg" },
  };
}

export default async function LocaleLayout({ children, params }: {
  children: React.ReactNode; params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const t = getDict(locale);
  const other: Locale = locale === "ar" ? "en" : "ar";

  return (
    <html lang={locale} dir={dir(locale)}>
      <body className="flex min-h-screen flex-col">
        <header>
          <nav className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
            <Link href={`/${locale}`} className="flex items-center gap-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element -- a small local SVG, nothing to optimise */}
              <img src="/icon.svg" alt="" className="h-9 w-9" />
              <span className="font-display text-2xl font-bold tracking-tight">{t.brand}</span>
            </Link>
            <span className="flex items-center gap-3">
              <SearchTools locale={locale} />
              <UpdateButton locale={locale} />
              <Link href={`/${other}`} className="rounded-[8px] px-3 py-1.5 text-sm text-muted hover:bg-sheet hover:text-ink">
                {t.language}
              </Link>
            </span>
          </nav>
        </header>

        <main className="flex-1 overflow-x-clip px-5 pb-20 pt-4">{children}</main>

        <footer className="border-t border-rule">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-5 py-6 text-sm text-muted">
            <span>{t.footer}</span>
            <span className="flex gap-4">
              <AppVersion />
              <Link href={`/${locale}/privacy`} className="hover:text-ink">{t.privacy}</Link>
            </span>
          </div>
        </footer>
      </body>
    </html>
  );
}
