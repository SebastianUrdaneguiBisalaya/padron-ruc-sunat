import { can, includesRole } from "@peru-ruc-lookup/auth/roles";

import { createSchema, expiry } from "@/features/keys/schemas";
import { list, ownersOf, stateOf } from "@/features/keys/server";
import { getApi } from "@/lib/api";
import { getAuth } from "@/lib/auth";
import { route, RouteError } from "@/lib/route";
import { timeZone } from "@/lib/time-zone";

export const GET = route("platform:use", async ({ member, request }) => {
  const { items, total } = await list(member, request, (options) =>
    getApi().listUsage({ ...options, timezone: timeZone }, request.signal),
  );
  return { items: items.map((row) => Object.assign(row, { state: stateOf(row.key) })), total };
});

export const POST = route("platform:use", async ({ member, request }) => {
  const { name, scope, owner: assigned, limit, expires } = createSchema.parse(await request.json());
  const owner = can(member.role, "keys:manage-all") ? assigned : member.id;
  if (assigned && assigned !== owner) throw new RouteError("forbidden");
  const { team } = await getAuth();
  return team.exclusive(owner || member.id, async () => {
    // A role change or removal may have completed while this request waited.
    const people = ownersOf(team);
    const actor = people.find((person) => person.id === member.id);
    if (
      !actor ||
      !includesRole(actor.role, scope) ||
      (owner !== member.id && !can(actor.role, "keys:manage-all"))
    )
      throw new RouteError("forbidden");
    if (owner) {
      const person = people.find((candidate) => candidate.id === owner);
      if (!person) throw new RouteError("not_found");
      if (!includesRole(person.role, scope)) throw new RouteError("forbidden");
    }
    const { secret } = await getApi().createKey(name, scope, {
      ...(owner && { owner }),
      ...(limit && { requestsPerMinute: Number(limit) }),
      ...(expires && { expiresAt: expiry(expires) }),
    });
    return { secret };
  });
});
