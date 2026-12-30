import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { request } from "@/lib/request";
import { taxpayerSchema } from "@/utils/taxpayer";

import { registrySchema, searchSchema, taxpayersSchema } from "./schemas";

const SECOND = 1000;

export const taxpayerKeys = {
  all: ["taxpayers"],
  list: (search: string, page: number) => [...taxpayerKeys.all, "list", search, page],
  detail: (ruc: string) => [...taxpayerKeys.all, "detail", ruc],
  registry: ["registry"],
} as const;

/** The problems that the views of this feature explain in the place of the data. */
export const problemCodes = [
  "invalid_ruc",
  "invalid_search",
  "ruc_not_found",
  "no_data",
  "search_unavailable",
] as const;

export function useTaxpayers(search: string, page: number) {
  return useQuery({
    queryKey: taxpayerKeys.list(search, page),
    queryFn: ({ signal }) => {
      const query = new URLSearchParams({ page: String(page), ...(search && { search }) });
      return request(`/taxpayers?${query}`, { schema: taxpayersSchema, signal });
    },
    // A link can have any text.
    enabled: searchSchema.safeParse(search).success,
    // The previous page stays while the next one arrives, but never the one of another search.
    placeholderData: (previous, query) => (query?.queryKey[2] === search ? previous : undefined),
    meta: { explained: problemCodes },
  });
}

export function useTaxpayer(ruc: string | null) {
  return useQuery({
    queryKey: taxpayerKeys.detail(ruc ?? ""),
    queryFn: ({ signal }) =>
      request(`/taxpayers/${encodeURIComponent(ruc ?? "")}`, { schema: taxpayerSchema, signal }),
    enabled: ruc !== null,
    meta: { explained: problemCodes },
  });
}

/** Follows the syncs. When one ends, the taxpayers are asked for again. */
export function useRegistry() {
  const client = useQueryClient();
  const { data } = useQuery({
    queryKey: taxpayerKeys.registry,
    queryFn: ({ signal }) => request("/registry", { schema: registrySchema, signal }),
    refetchInterval: ({ state }) => (state.data?.sync?.status === "running" ? 5 : 60) * SECOND,
    // The table already tells these problems, and this query repeats.
    meta: { explained: ["api_unavailable", "offline", "rate_limited"] },
  });
  const status = data?.sync?.status;
  const version = data && `${status}:${data.sync?.finishedAt}`;
  const seen = useRef(version);

  useEffect(() => {
    if (seen.current !== undefined && seen.current !== version && status !== "running") {
      void client.invalidateQueries({ queryKey: taxpayerKeys.all });
    }
    seen.current = version;
  }, [client, status, version]);

  return data?.sync ?? null;
}
