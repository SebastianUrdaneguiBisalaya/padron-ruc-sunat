import type { Lang } from "@peru-ruc-lookup/i18n";
import { homeTexts } from "@peru-ruc-lookup/i18n/web/home";

export function Home({ lang }: { lang: Lang }) {
  const texts = homeTexts[lang];
  return (
    <main className="grid min-h-dvh place-content-center gap-2 p-6 text-center">
      <h1 className="text-2xl font-semibold">{texts.title}</h1>
      <p className="text-muted-foreground">{texts.description}</p>
    </main>
  );
}
