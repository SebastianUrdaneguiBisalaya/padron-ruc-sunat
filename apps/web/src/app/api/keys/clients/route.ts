import { list } from "@/features/keys/server";
import { getApi } from "@/lib/api";
import { route } from "@/lib/route";

export const GET = route("platform:use", ({ member, request }) =>
  list(member, request, (options) => getApi().listMcpClients(options, request.signal)),
);
