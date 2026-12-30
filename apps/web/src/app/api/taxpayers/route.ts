import { NotFoundError } from "peru-ruc-lookup";

import { PAGE_SIZE } from "@/features/taxpayers/schemas";
import { getApi } from "@/lib/api";
import { pageOf, route } from "@/lib/route";
import { isRuc } from "@/utils/taxpayer";

/** A page of the registry, of the names with some words, or the only taxpayer with a RUC. */
export const GET = route("platform:use", async ({ request }) => {
  const api = getApi();
  const search = new URL(request.url).searchParams.get("search")?.trim();
  if (search && isRuc(search)) {
    try {
      return { total: 1, items: [await api.lookup(search, request.signal)] };
    } catch (error) {
      if (error instanceof NotFoundError) return { total: 0, items: [] };
      throw error;
    }
  }
  const page = { ...pageOf(request, PAGE_SIZE), ...(search && { search }) };
  const { total, items } = await api.listTaxpayers(page, request.signal);
  return { total, items };
});
