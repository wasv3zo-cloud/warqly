/** Home page: headline + drop target (or a sentence about the dropped files), pinned tools, then every tool in three drawers. */
import { HomeDesk } from "@/components/HomeDesk";
import { HomeTools } from "@/components/HomeTools";
import type { Locale } from "@/lib/i18n";

export default async function Home({ params }: { params: Promise<{ locale: Locale }> }) {
  const { locale } = await params;
  return (
    <div className="mx-auto max-w-6xl">
      <HomeDesk locale={locale} />
      <HomeTools locale={locale} />
    </div>
  );
}
