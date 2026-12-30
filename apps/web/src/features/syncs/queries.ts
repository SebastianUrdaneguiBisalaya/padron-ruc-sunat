import { syncTexts } from "@peru-ruc-lookup/i18n/web/syncs";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useEffect } from "react";
import { toast } from "sonner";

import { request } from "@/lib/request";
import { useLang } from "@/providers/lang-provider";

import { syncSchema, latestSchema } from "./schemas";
import type { Run } from "./schemas";

const latestKey = ["syncs", "latest"];
export function useSync() {
  const client = useQueryClient();
  const t = syncTexts[useLang()];
  const latest = useQuery({
    queryKey: latestKey,
    queryFn: ({ signal }) => request("/syncs/latest", { schema: latestSchema, signal }),
    staleTime: 0,
    refetchInterval: 15000,
  });
  const run = latest.data?.sync;
  const running = run?.status === "running" ? run.startedAt : null;
  const start = useMutation({
    meta: { success: t.started },
    mutationFn: () => request("/syncs", { method: "POST", schema: syncSchema }),
    onSuccess: async (sync) => {
      await client.cancelQueries({ queryKey: latestKey });
      client.setQueryData(latestKey, { sync });
    },
  });
  useEffect(() => {
    if (!running) return;
    const stream = new EventSource("/api/syncs/events");
    stream.addEventListener("message", (event) => {
      const result = syncSchema.safeParse(JSON.parse(event.data));
      if (!result.success) {
        stream.close();
        return;
      }
      const sync = result.data;
      if (sync.status !== "running") {
        stream.close();
        // A slower poll must not replace the final event with stale progress.
        void client.cancelQueries({ queryKey: latestKey });
      }
      client.setQueryData(latestKey, { sync });
    });
    // EventSource retries dropped connections. Polling covers silent stalls and HTTP failures.
    stream.addEventListener("error", () => {
      void client.invalidateQueries({ queryKey: latestKey });
    });
    return () => stream.close();
  }, [client, running]);

  const previous = useRef<Run | null | undefined>(undefined);
  useEffect(() => {
    const before = previous.current;
    previous.current = run;
    if (
      !run ||
      before === undefined ||
      (before?.startedAt === run.startedAt && before.status === run.status)
    )
      return;
    void client.invalidateQueries({ queryKey: ["syncs", "history"] });
    void client.invalidateQueries({ queryKey: ["schedule"] });
    if (run.status === "running") return;
    if (run.status === "failed") toast.error(t.failed);
    else toast.success(t[run.status]);
    void client.invalidateQueries({ queryKey: ["registry"] });
    void client.invalidateQueries({ queryKey: ["taxpayers"] });
  }, [client, run, t]);
  return { latest, start, run };
}
