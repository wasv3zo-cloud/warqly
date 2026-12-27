/** Home page: headline + drop target, shortcuts by Office format, then every tool in three groups. */
import Link from "next/link";
import { HomeDesk } from "@/components/HomeDesk";
import { ToolIcon } from "@/components/ToolIcon";
import { getDict, type Locale } from "@/lib/i18n";
import { tools, type Category, type ToolSlug } from "@/lib/tools";

const groups: { id: string; ar: string; en: string; categories: Category[] }[] = [
  { id: "arrange", ar: "ترتيب وتحرير", en: "Arrange and edit", categories: ["organize", "edit"] },
  { id: "convert", ar: "تحويل", en: "Convert", categories: ["convert"] },
  { id: "protect", ar: "تحسين وحماية", en: "Improve and protect", categories: ["optimize", "security"] },
];

// Students usually start from the file they have, so each Office format gets its own section
// with both directions. Office → PDF is one tool for all three formats.
const formats: { id: string; name: string; links: { slug: ToolSlug; ar: string; en: string }[] }[] = [
  { id: "word", name: "Word", links: [
    { slug: "pdf-to-word", ar: "PDF إلى Word", en: "PDF to Word" },
    { slug: "office-to-pdf", ar: "Word إلى PDF", en: "Word to PDF" },
  ] },
  { id: "powerpoint", name: "PowerPoint", links: [
    { slug: "pdf-to-pptx", ar: "PDF إلى PowerPoint", en: "PDF to PowerPoint" },
    { slug: "office-to-pdf", ar: "PowerPoint إلى PDF", en: "PowerPoint to PDF" },
  ] },
  { id: "excel", name: "Excel", links: [
    { slug: "pdf-to-excel", ar: "PDF إلى Excel", en: "PDF to Excel" },
    { slug: "office-to-pdf", ar: "Excel إلى PDF", en: "Excel to PDF" },
  ] },
];

export default async function Home({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const t = getDict(locale);
  return (
    <div className="mx-auto max-w-6xl">
      <section className="grid items-center gap-10 pb-10 md:grid-cols-[1.15fr_1fr]">
        <div>
          <h1 className="font-display text-hero font-bold text-ink">{t.tagline}</h1>
          <p className="mt-5 max-w-[34ch] text-lg leading-[1.9] text-muted">{t.heroSub}</p>
        </div>
        <HomeDesk locale={locale} />
      </section>
      <section aria-labelledby="formats" className="pb-7">
        <h2 id="formats" className="sr-only">{locale === "ar" ? "خدمات Word وPowerPoint وExcel" : "Word, PowerPoint and Excel"}</h2>
        <ul className="grid gap-4 sm:grid-cols-3">
          {formats.map((f) => (
            <li key={f.id} className="sheet px-5 py-4">
              <h3 className="text-lg font-semibold text-ink-soft">
                {locale === "ar" ? `خدمات ${f.name}` : `${f.name} tools`}
              </h3>
              <ul className="mt-2">
                {f.links.map((l) => (
                  <li key={l.en}>
                    <Link href={`/${locale}/${l.slug}`} className="group -mx-2 flex items-center gap-3 rounded-[8px] px-2 py-2 hover:bg-paper">
                      <ToolIcon slug={l.slug} className="h-5 w-5 shrink-0 text-accent" />
                      <span className="marker font-medium" dir="auto">{l[locale]}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>
      <div className="grid gap-x-12 gap-y-10 md:grid-cols-3">
        {groups.map((g) => (
          <section key={g.id} aria-labelledby={`g-${g.id}`}>
            <h2 id={`g-${g.id}`} className="border-b border-rule pb-2 text-xl font-semibold text-ink-soft">{g[locale]}</h2>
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
