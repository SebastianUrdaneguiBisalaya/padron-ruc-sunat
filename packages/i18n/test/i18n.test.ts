import { expect, test } from "bun:test";

import { defineTexts, formatDate, formatNumber, plural, preferredLang } from "../src/index.ts";

test("preferredLang follows the weights of the browser", () => {
  const cases: [string | null, string][] = [
    [null, "en"],
    ["", "en"],
    ["es-PE,es;q=0.9,en;q=0.8", "es"],
    ["en;q=0.5, ES-419;q=0.9", "es"],
    ["fr-FR,fr;q=0.9,es;q=0.4", "es"],
    ["es;q=0,en;q=0.1", "en"],
    ["es;q=wrong", "en"],
    ["fr", "en"],
    ["*", "en"],
  ];
  for (const [header, lang] of cases) expect(preferredLang(header)).toBe(lang as "en");
});

test("numbers and dates follow the language and the time zone", () => {
  expect(formatNumber("en", 18608610)).toBe("18,608,610");
  expect(formatNumber("es", 0.5)).toBe("0.5");

  // 02:30 UTC is still the day before in Lima.
  const date = "2026-12-30T02:30:00Z";
  expect(formatDate("en", date, { timeZone: "America/Lima" })).toBe("Dec 29, 2026");
  expect(formatDate("en", date, { timeZone: "UTC" })).toBe("Dec 30, 2026");
  expect(formatDate("es", date, { timeZone: "America/Lima" })).toContain("29 dic");
  expect(formatDate("es", date, { timeZone: "America/Lima", time: true })).toContain("9:30");
});

test("plural agrees with the count", () => {
  const words = { one: "consulta", other: "consultas" };
  expect([0, 1, 2, 1_000_000].map((count) => plural("es", count, words))).toEqual([
    "consultas",
    "consulta",
    "consultas",
    "consultas",
  ]);
});

test("texts are checked by the compiler", () => {
  const texts = defineTexts({
    en: { hello: (name: string) => `Hello, ${name}` },
    es: { hello: (name: string) => `Hola, ${name}` },
  });
  expect(texts.es.hello("Ana")).toBe("Hola, Ana");

  // Never called: `make typecheck` fails if one of these mistakes stops being an error.
  const mistakes = () => {
    // @ts-expect-error a language is missing
    defineTexts({ en: { save: "Save" } });
    // @ts-expect-error a key is missing in Spanish
    defineTexts({ en: { save: "Save", close: "Close" }, es: { save: "Guardar" } });
    // @ts-expect-error a key is misspelled in Spanish
    defineTexts({ en: { save: "Save" }, es: { save: "Guardar", sav: "Guardar" } });
    // @ts-expect-error the value has another type in Spanish
    defineTexts({ en: { n: (n: number) => `${n}` }, es: { n: (n: string) => n } });
    // @ts-expect-error the key does not exist
    void texts.en.helo;
    // @ts-expect-error the value is missing
    texts.en.hello();
  };
  expect(mistakes).toBeFunction();
});
