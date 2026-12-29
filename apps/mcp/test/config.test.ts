import { expect, test } from "bun:test";

import { loadConfig } from "../src/config.ts";

test("applies defaults", () => {
  expect(loadConfig({})).toEqual({ port: 3000, allowedHosts: ["localhost", "127.0.0.1"] });
});

test("rejects an invalid port", () => {
  expect(() => loadConfig({ PORT: "abc" })).toThrow();
});
