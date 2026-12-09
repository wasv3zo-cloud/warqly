/**
 * One statically generated page per tool per locale (/ar/merge-pdf, /en/merge-pdf…),
 * each with its own title and description for search engines.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ToolIcon } from "@/components/ToolIcon";
import { RunsOnBadge } from "@/components/RunsOnBadge";
import { ToolWorkspace } from "@/components/ToolWorkspace";
import { getDict, locales, type Locale } from "@/lib/i18n";
import { getTool, tools } from "@/lib/tools";

type Params = Promise<{ locale: Locale; tool: string }>;

export function generateStaticParams() {
  return locales.flatMap((locale) => tools.map((tool) => ({ locale, tool: tool.slug })));
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale, tool: slug } = await params;
  const tool = getTool(slug);
  if (!tool) return {};
  const text = tool.text[locale];
  return {
    title: text.name,
    description: text.desc,
    alternates: { languages: Object.fromEntries(locales.map((l) => [l, `/${l}/${slug}`])) },
  };
}

export default async function ToolPage({ params }: { params: Params }) {
  const { locale, tool: slug } = await params;
  const tool = getTool(slug);
  if (!tool) notFound();
  const t = getDict(locale);
  const text = tool.text[locale];

  return (
    <div>
      <header className="mx-auto mb-10 flex max-w-6xl flex-wrap items-end justify-between gap-4">
        <div>
          <Link href={`/${locale}`} className="text-sm text-muted hover:text-ink">{t.allTools}</Link>
          <h1 className="mt-2 flex items-center gap-3 font-display text-4xl font-bold">
            <ToolIcon slug={tool.slug} className="h-9 w-9 text-accent" />
            {text.name}
          </h1>
          <p className="mt-2 max-w-[60ch] text-lg text-muted">{text.desc}</p>
        </div>
        <RunsOnBadge runsOn={tool.runsOn} t={t} />
      </header>
      <ToolWorkspace tool={tool} locale={locale} t={t} />
    </div>
  );
}
