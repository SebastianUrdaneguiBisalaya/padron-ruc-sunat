import { Glob } from "bun";
import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

const app = fileURLToPath(new URL("../src/app/", import.meta.url));

/** Pages and routes that people without a session can open. */
const open = new Set([
  "[lang]/sign-in/page.tsx",
  // Only says that the page does not exist.
  "[lang]/[...path]/page.tsx",
  "api/auth/[...all]/route.ts",
]);

/** A page calls `requireMember` and a route is made with `route`. Both check the permission. */
const protection = /await requireMember\(|= route[(<]/;

test("every page and route asks for a session, except the sign-in and the 404", async () => {
  const files = [...new Glob("**/{page.tsx,route.ts}").scanSync(app)];
  expect(files).toContain("[lang]/(platform)/page.tsx");
  const sources = await Promise.all(files.map((file) => Bun.file(app + file).text()));
  const unprotected = files.filter((_, index) => !protection.test(sources[index] ?? ""));
  expect(new Set(unprotected)).toEqual(open);
});
