import { getApi } from "@/lib/api";
import { route } from "@/lib/route";

export const GET = route<{ ruc: string }>("platform:use", ({ request, params }) =>
  getApi().lookup(params.ruc, request.signal),
);
