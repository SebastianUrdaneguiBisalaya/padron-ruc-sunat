"use client";

import { langs } from "@peru-ruc-lookup/i18n";
import type { Lang } from "@peru-ruc-lookup/i18n";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { createContext, use } from "react";
import type { ReactNode } from "react";

const LangContext = createContext<Lang | null>(null);

// The server renders the texts, so a change has to reach it.
const langParser = parseAsStringLiteral(langs).withOptions({ shallow: false });

/** Gives client components the language that the server used for the page. */
export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <LangContext value={lang}>{children}</LangContext>;
}

export function useLang(): Lang {
  const lang = use(LangContext);
  if (!lang) throw new Error("useLang needs a LangProvider");
  return lang;
}

/** Changes the language and keeps the rest of the URL. */
export function useSetLang() {
  const [, setLang] = useQueryState("lang", langParser);
  return setLang;
}
