import { expect, test } from "bun:test";

import { loadConfig } from "../src/config.ts";

test("applies defaults", () => {
  expect(loadConfig({})).toEqual({
    port: 3000,
    apiUrl: "http://127.0.0.1:8080",
    allowedHosts: ["localhost", "127.0.0.1"],
  });
});

test("rejects an invalid port", () => {
  expect(() => loadConfig({ PORT: "abc" })).toThrow();
});

test("rejects an API_URL that is not an HTTP address", () => {
  for (const url of ["", "api:8080", "ftp://api"]) {
    expect(() => loadConfig({ API_URL: url })).toThrow();
  }
  expect(loadConfig({ API_URL: "https://api.test/padron" }).apiUrl).toBe("https://api.test/padron");
});
