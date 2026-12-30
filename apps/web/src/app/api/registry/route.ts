import { NotFoundError } from "peru-ruc-lookup";

import { getApi } from "@/lib/api";
import { route } from "@/lib/route";

/** The state of the last sync, so that the browser knows when the data has changed. */
export const GET = route("platform:use", async ({ request }) => {
  try {
    const { status, finishedAt } = await getApi().latestSync(request.signal);
    return { sync: { status, finishedAt } };
  } catch (error) {
    if (error instanceof NotFoundError) return { sync: null };
    throw error;
  }
});
