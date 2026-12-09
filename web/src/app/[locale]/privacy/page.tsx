import type { Metadata } from "next";
import { getDict, type Locale } from "@/lib/i18n";

export async function generateMetadata({ params }: { params: Promise<{ locale: Locale }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: getDict(locale).privacyTitle };
}

export default async function Privacy({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  const t = getDict(locale);
  return (
    <article className="sheet mx-auto max-w-2xl px-8 py-10">
      <h1 className="mb-6 font-display text-3xl font-bold">{t.privacyTitle}</h1>
      <div className="max-w-[62ch] space-y-4 leading-loose text-ink-soft">
        {t.privacyBody.map((p) => <p key={p}>{p}</p>)}
      </div>
    </article>
  );
}
