import Link from "next/link";

import { langs } from "@/shared/i18n";
import type { Lang, Localized } from "@/shared/i18n";

const names: Localized<string> = { es: "Español", en: "English" };

export function LanguageSwitch({ lang, label }: { lang: Lang; label: string }) {
  return (
    <nav aria-label={label} className="flex text-sm">
      {langs.map((option) => (
        <Link
          key={option}
          href={`/?lang=${option}`}
          hrefLang={option}
          lang={option}
          aria-label={names[option]}
          aria-current={option === lang ? "true" : undefined}
          // Keep the reader where they are when only the language changes.
          scroll={false}
          prefetch={false}
          className="flex h-11 items-center px-2 text-mute uppercase underline-offset-6 hover:text-ink aria-current:text-ink aria-current:underline"
        >
          {option}
        </Link>
      ))}
    </nav>
  );
}
