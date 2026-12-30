"use client";

import type { Lang } from "@peru-ruc-lookup/i18n";
import { createContext, use } from "react";
import type { ReactNode } from "react";

const LangContext = createContext<Lang | null>(null);

/** Gives client components the language that the server used for the page. */
export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <LangContext value={lang}>{children}</LangContext>;
}

export function useLang(): Lang {
  const lang = use(LangContext);
  if (!lang) throw new Error("useLang needs a LangProvider");
  return lang;
}
