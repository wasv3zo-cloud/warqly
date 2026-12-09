/** Home page: headline + drop target, then every tool in three groups. */
import Link from "next/link";
import { HomeDesk } from "@/components/HomeDesk";
import { ToolIcon } from "@/components/ToolIcon";
import { getDict, type Locale } from "@/lib/i18n";
import { tools, type Category } from "@/lib/tools";

const groups: { id: string; ar: string; en: string; categories: Category[] }[] = [
  { id: "arrange", ar: "ترتيب وتحرير", en: "Arrange and edit", categories: ["organize", "edit"] },
  { id: "convert", ar: "تحويل", en: "Convert", categories: ["convert"] },
  { id: "protect", ar: "تحسين وحماية", en: "Improve and protect", categories: ["optimize", "security"] },
];

export default async function Home({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const t = getDict(locale);
  return (
    <div className="mx-auto max-w-6xl">
      <section className="grid items-center gap-10 pb-16 pt-6 md:grid-cols-[1.15fr_1fr]">
        <div>
          <h1 className="font-display text-hero font-bold text-ink">{t.tagline}</h1>
          <p className="mt-5 max-w-[34ch] text-lg leading-[1.9] text-muted">{t.heroSub}</p>
        </div>
        <HomeDesk locale={locale} />
      </section>
      <div className="grid gap-x-12 gap-y-10 md:grid-cols-3">
        {groups.map((g) => (
          <section key={g.id} aria-labelledby={`g-${g.id}`}>
            <h2 id={`g-${g.id}`} className="border-b border-rule pb-3 font-display text-xl text-ink-soft">{g[locale]}</h2>
            <ul className="mt-2">
              {tools.filter((tool) => g.categories.includes(tool.category)).map((tool) => (
                <li key={tool.slug}>
                  <Link href={`/${locale}/${tool.slug}`} className="group -mx-2 flex gap-3 rounded-[8px] px-2 py-3 hover:bg-sheet">
                    <ToolIcon slug={tool.slug} className="mt-0.5 h-6 w-6 shrink-0 text-accent" />
                    <span>
                      <span className="marker font-semibold">{tool.text[locale].name}</span>
                      <span className="mt-0.5 block text-sm leading-relaxed text-muted">{tool.text[locale].desc}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
