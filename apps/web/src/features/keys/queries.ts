import { keyTexts } from "@peru-ruc-lookup/i18n/web/keys";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";

import { request } from "@/lib/request";
import { useLang } from "@/providers/lang-provider";

import { clientsSchema, detailSchema, keysSchema } from "./schemas";
import type { NewKey } from "./schemas";

export function useKeys(query: string) {
  return useQuery({
    queryKey: ["keys", "list", query],
    queryFn: ({ signal }) => request("/keys?" + query, { schema: keysSchema, signal }),
  });
}
export function useClients(query: string) {
  return useQuery({
    queryKey: ["keys", "clients", query],
    queryFn: ({ signal }) => request("/keys/clients?" + query, { schema: clientsSchema, signal }),
  });
}
export function useUsage(id: string, query: string, enabled: boolean) {
  return useQuery({
    queryKey: ["keys", "usage", id, query],
    enabled,
    queryFn: ({ signal }) => request("/keys/" + id + "?" + query, { schema: detailSchema, signal }),
  });
}

function useRefresh() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: ["keys"] });
    void client.invalidateQueries({ queryKey: ["team", "members"] });
  };
}

export function useCreate(reveal: (secret: string) => void) {
  const texts = keyTexts[useLang()];
  return useMutation({
    meta: { success: texts.created },
    onSuccess: useRefresh(),
    mutationFn: async (body: NewKey) => {
      const { secret } = await request("/keys", {
        method: "POST",
        body,
        schema: z.object({ secret: z.string().min(1) }),
      });
      // Only the open dialog gets the secret. The mutation result is void.
      reveal(secret);
    },
  });
}

export function useRevoke() {
  const texts = keyTexts[useLang()];
  return useMutation({
    meta: { success: texts.revoked },
    onSuccess: useRefresh(),
    mutationFn: (id: string) => request("/keys/" + id, { method: "DELETE", schema: z.undefined() }),
  });
}
