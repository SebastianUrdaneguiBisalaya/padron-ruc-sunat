# Translations

Languages, types and formats that the web platform and the landing page share, and the texts of the
web platform in English and Spanish. It has no dependencies: the compiler finds the missing texts.

```ts
import { defineTexts, formatNumber, plural } from "@peru-ruc-lookup/i18n";

export const keysTexts = defineTexts({
  en: {
    title: "API keys",
    count: (n: number) => `${formatNumber("en", n)} ${plural("en", n, { one: "key", other: "keys" })}`,
  },
  es: {
    title: "Claves de API",
    count: (n: number) =>
      `${formatNumber("es", n)} ${plural("es", n, { one: "clave", other: "claves" })}`,
  },
});

keysTexts[lang].count(3);
```

| Path | Content |
| --- | --- |
| `src/lang.ts` | Languages, and how to choose one from the browser |
| `src/texts.ts` | `defineTexts`: English sets the keys and values that Spanish must have |
| `src/format.ts` | Numbers, dates and plurals of each language |
| `src/web` | Texts of `apps/web`, one file per feature |
