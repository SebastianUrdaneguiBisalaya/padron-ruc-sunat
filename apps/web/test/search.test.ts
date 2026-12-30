import { expect, test } from "bun:test";

import { searchSchema } from "../src/features/taxpayers/schemas.ts";
import { conditionTone, statusTone } from "../src/features/taxpayers/tones.ts";

test("a search is a RUC or a name", () => {
  const accepted = [
    "",
    "20999900011",
    " 20999900011 ",
    "ejemplo sac",
    "3M",
    "2001",
    "a".repeat(100),
  ];
  const rejected = ["2099990001", "209999000111", "12345678", "a".repeat(101)];
  expect(accepted.filter((text) => !searchSchema.safeParse(text).success)).toEqual([]);
  expect(rejected.filter((text) => searchSchema.safeParse(text).success)).toEqual([]);
});

test("the values that SUNAT cuts have a colour, and the unknown ones are neutral", () => {
  expect(statusTone("ACTIVO")).toBe("success");
  expect(statusTone("BAJA PROV. POR OFICI")).toBe("problem");
  expect(statusTone("SUSPENSION TEMPORAL")).toBe("warning");
  expect(statusTone("OTRO")).toBe("neutral");
  expect(conditionTone("HABIDO")).toBe("neutral");
  expect(conditionTone("NO HABIDO")).toBe("problem");
  expect(conditionTone("NO HALLADO SE MUDO D")).toBe("warning");
});
