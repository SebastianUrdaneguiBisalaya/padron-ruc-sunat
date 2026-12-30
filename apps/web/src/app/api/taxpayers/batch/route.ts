import { batchSchema } from "@/features/bulk/schemas";
import { getApi } from "@/lib/api";
import { route } from "@/lib/route";

/** Looks up a part of a list. It is a POST because the list does not fit in the address. */
export const POST = route("platform:use", async ({ request }) => {
  const { rucs } = batchSchema.parse(await request.json());
  return { results: await getApi().lookupMany(rucs, request.signal) };
});
