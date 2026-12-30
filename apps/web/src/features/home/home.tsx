import type { Lang } from "@peru-ruc-lookup/i18n";
import { homeTexts } from "@peru-ruc-lookup/i18n/web/home";

export function Home({ lang }: { lang: Lang }) {
  const texts = homeTexts[lang];
  return (
    <div className="flex flex-col gap-1">
      <h1 className="text-xl font-semibold tracking-tight">{texts.title}</h1>
      <p className="text-sm text-muted-foreground">{texts.description}</p>
    </div>
  );
}
