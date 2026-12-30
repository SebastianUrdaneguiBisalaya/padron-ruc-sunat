import { inputSchema } from "@/features/syncs/schemas";
import { getApi } from "@/lib/api";
import { route } from "@/lib/route";
export const GET = route("platform:use", ({ request }) => getApi().getSyncSchedule(request.signal));
export const PATCH = route("registry:schedule", async ({ request }) => {
  const { expression, timezone } = inputSchema.parse(await request.json());
  return getApi().updateSyncSchedule(expression, timezone, request.signal);
});
