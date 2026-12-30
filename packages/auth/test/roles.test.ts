import { expect, test } from "bun:test";

import { can, roles } from "../src/roles.ts";
import type { Permission } from "../src/roles.ts";

const allowed: Record<Permission, string[]> = {
  "platform:use": ["read", "write", "admin"],
  "registry:sync": ["write", "admin"],
  "registry:schedule": ["write", "admin"],
  "team:manage": ["admin"],
  "keys:manage-all": ["admin"],
};

test.each(Object.entries(allowed))("%s", (permission, expected) => {
  expect(roles.filter((role) => can(role, permission as Permission))).toEqual(expected as never);
});
