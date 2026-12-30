import { idSchema, usagePeriod } from "@/features/keys/schemas";
import { checkOwner } from "@/features/keys/server";
import { getApi } from "@/lib/api";
import { getAuth } from "@/lib/auth";
import { route, RouteError } from "@/lib/route";
import { timeZone } from "@/lib/time-zone";

export const GET = route<{ id: string }>("platform:use", async ({ member, params, request }) => {
  const period = usagePeriod(new URL(request.url).searchParams);
  const detail = await getApi().keyUsage(
    idSchema.parse(params.id),
    { ...period, timezone: timeZone },
    request.signal,
  );
  checkOwner(member, detail.key);
  return detail;
});

export const DELETE = route<{ id: string }>("platform:use", async ({ member, params, request }) => {
  const id = idSchema.parse(params.id);
  const api = getApi();
  const key = (await api.listKeys(request.signal)).find((item) => item.id === id);
  if (!key) throw new RouteError("not_found");
  checkOwner(member, key);
  const auth = await getAuth();
  await auth.team.exclusive(key.owner ?? member.id, async () => {
    const current = await auth.member(request.headers);
    if (!current) throw new RouteError("forbidden");
    checkOwner(current, key);
    await api.revokeKey(id);
  });
});
