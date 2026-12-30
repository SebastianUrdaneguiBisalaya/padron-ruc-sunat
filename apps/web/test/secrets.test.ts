import { Glob } from "bun";
import { expect, test } from "bun:test";
import path from "node:path";

const src = path.join(import.meta.dirname, "../src");

test("the code for the browser has neither the owner key nor the SDK that uses it", async () => {
  const files = [...new Glob("**/*.{ts,tsx}").scanSync({ cwd: src, absolute: true })];
  const sources = await Promise.all(files.map((file) => Bun.file(file).text()));
  const entrypoints = files.filter((_, index) => sources[index]?.startsWith('"use client"'));
  expect(entrypoints.length).toBeGreaterThan(10);

  const { outputs } = await Bun.build({
    entrypoints,
    target: "browser",
    metafile: true,
    external: ["react", "react-dom", "next"],
    plugins: [
      {
        name: "server-only",
        setup(build) {
          build.onResolve({ filter: /^server-only$/ }, ({ importer }) => {
            throw new Error(`${importer} is only for the server`);
          });
        },
      },
    ],
  });
  const code = (await Promise.all(outputs.map((output) => output.text()))).join("\n");
  expect(code).toContain("/taxpayers");
  for (const secret of ["API_ADMIN_KEY", "WEB_AUTH_SECRET", "/v1/ruc", "Bearer "]) {
    expect(code.includes(secret)).toBe(false);
  }
});
