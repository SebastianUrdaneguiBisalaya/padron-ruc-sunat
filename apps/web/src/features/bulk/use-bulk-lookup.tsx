import { formatNumber } from "@peru-ruc-lookup/i18n";
import { bulkTexts } from "@peru-ruc-lookup/i18n/web/bulk";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { ProgressText } from "@/components/progress-text";
import { request } from "@/lib/request";
import { useLang } from "@/providers/lang-provider";
import { isRuc } from "@/utils/taxpayer";

import { lookUp } from "./look-up";
import { resultsSchema } from "./schemas";
import type { Result, Row } from "./schemas";

const TOAST = "bulk-lookup";

async function send(rucs: string[], signal: AbortSignal): Promise<Result[]> {
  const options = { method: "POST", body: { rucs }, schema: resultsSchema, signal } as const;
  return (await request("/taxpayers/batch", options)).results;
}

/** The list and its results, which live only in this page. Leaving it cancels the lookup. */
export function useBulkLookup() {
  const lang = useLang();
  const texts = bulkTexts[lang];
  const [rows, setRows] = useState<Row[]>([]);
  const controller = useRef<AbortController>(null);
  const cancel = useCallback(() => controller.current?.abort(), []);
  useEffect(() => cancel, [cancel]);

  const { mutate, isPending } = useMutation({
    mutationFn: async (list: Row[]) => {
      const { signal } = (controller.current = new AbortController());
      const missing = list.filter(({ status }) => status === "pending").map(({ ruc }) => ruc);
      let done = list.length - missing.length;
      const showProgress = () => {
        const count = texts.progress(formatNumber(lang, done), formatNumber(lang, list.length));
        toast.loading(<ProgressText label={count} value={(done / list.length) * 100} />, {
          id: TOAST,
          dismissible: false,
          action: { label: texts.cancel, onClick: cancel },
        });
      };
      try {
        if (missing.length > 0) showProgress();
        for await (const results of lookUp(missing, { send, signal })) {
          const received = new Map(results.map((result) => [result.ruc, result]));
          setRows((current) => current.map((row) => received.get(row.ruc) ?? row));
          done += results.length;
          showProgress();
        }
      } finally {
        toast.dismiss(TOAST);
      }
    },
    meta: { success: texts.finished },
    // The list does not stay in memory.
    gcTime: 0,
  });

  return {
    rows,
    running: isPending,
    /** Repeated RUCs are looked up once. */
    start(entries: string[]) {
      const list = [...new Set(entries)].map((ruc): Row => ({
        ruc,
        status: isRuc(ruc) ? "pending" : "invalid",
        taxpayer: null,
      }));
      setRows(list);
      mutate(list);
    },
    /** Asks only for the RUCs without a result. */
    resume: () => mutate(rows),
    clear: () => setRows([]),
  };
}
