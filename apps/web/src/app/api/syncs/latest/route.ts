import { NotFoundError } from "peru-ruc-lookup";

import { getApi } from "@/lib/api";
import { route } from "@/lib/route";
export const GET = route("platform:use", async ({ request }) => {
  try {
    return { sync: await getApi().latestSync(request.signal) };
  } catch (error) {
    if (error instanceof NotFoundError) return { sync: null };
    throw error;
  }
});
