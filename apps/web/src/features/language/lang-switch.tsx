"use client";

import { langNames } from "@peru-ruc-lookup/i18n";
import { Button } from "@peru-ruc-lookup/ui/components/button";

import { useLang, useSetLang } from "@/providers/lang-provider";

/** Changes to the other language. */
export function LangSwitch() {
  const lang = useLang();
  const setLang = useSetLang();
  const next = lang === "en" ? "es" : "en";
  return (
    <Button variant="ghost" lang={next} onClick={() => setLang(next)}>
      {langNames[next]}
    </Button>
  );
}
