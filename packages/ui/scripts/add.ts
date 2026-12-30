// Adds shadcn/ui components to this package: `make ui-add button input`.
import { $ } from "bun";
import path from "node:path";

const root = path.join(import.meta.dirname, "../../..");
const names = process.argv.slice(2);

if (names.length === 0 || names.some((name) => !/^[a-z][a-z0-9-]*$/.test(name))) {
  console.error("Usage: make ui-add <component> [<component>...]");
  console.error("Example: make ui-add button input");
  console.error("Components: https://ui.shadcn.com/docs/components");
  process.exit(1);
}

// The CLI only works from an application. Its components.json points to this package.
await $`bunx --bun shadcn@4.24.1 add ${names}`.cwd(path.join(root, "apps/web"));
await moveVersionsToCatalog();
await $`bun install`.cwd(root);
await $`bunx oxlint --fix packages/ui`.cwd(root).nothrow();
await $`bunx oxfmt packages/ui`.cwd(root);

/** The CLI writes versions in the package, but they only live in the root catalog. */
async function moveVersionsToCatalog() {
  const rootFile = Bun.file(path.join(root, "package.json"));
  const file = Bun.file(path.join(root, "packages/ui/package.json"));
  const rootManifest = await rootFile.json();
  const manifest = await file.json();
  const catalog: Record<string, string> = rootManifest.workspaces.catalog;
  for (const group of ["dependencies", "devDependencies"]) {
    for (const [name, version] of Object.entries<string>(manifest[group] ?? {})) {
      if (/^(catalog|workspace):/.test(version)) continue;
      catalog[name] ??= version.replace(/^[\^~]/, "");
      manifest[group][name] = "catalog:";
    }
  }
  const sorted: Record<string, string> = {};
  for (const name of Object.keys(catalog).toSorted()) sorted[name] = catalog[name] ?? "";
  rootManifest.workspaces.catalog = sorted;
  await rootFile.write(JSON.stringify(rootManifest, null, 2) + "\n");
  await file.write(JSON.stringify(manifest, null, 2) + "\n");
}
