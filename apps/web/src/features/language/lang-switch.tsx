"use client";

import { langNames, langs } from "@peru-ruc-lookup/i18n";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import { parseAsStringLiteral, useQueryState } from "nuqs";

import { useLang } from "@/providers/lang-provider";

// The server renders the texts, so a change has to reach it.
const langParser = parseAsStringLiteral(langs).withOptions({ shallow: false });

/** Changes to the other language and keeps the rest of the URL. */
export function LangSwitch() {
  const lang = useLang();
  const [, setLang] = useQueryState("lang", langParser);
  const next = lang === "en" ? "es" : "en";
  return (
    <Button variant="ghost" lang={next} onClick={() => setLang(next)}>
      {langNames[next]}
    </Button>
  );
}
