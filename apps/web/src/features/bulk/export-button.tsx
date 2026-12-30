"use client";

import { bulkTexts } from "@peru-ruc-lookup/i18n/web/bulk";
import { taxpayerTexts } from "@peru-ruc-lookup/i18n/web/taxpayers";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { toast } from "sonner";

import { ProgressText } from "@/components/progress-text";
import { useLang } from "@/providers/lang-provider";

import { download, toCsv } from "./export";
import type { Row } from "./schemas";

const TOAST = "bulk-export";

/** Saves the results as a CSV file, and shows the progress in a toast. */
export function ExportButton({ rows, disabled }: { rows: Row[]; disabled: boolean }) {
  const lang = useLang();
  const texts = bulkTexts[lang];
  const { mutate, isPending } = useMutation({
    mutationFn: async () => {
      const showProgress = (done: number) =>
        toast.loading(<ProgressText label={texts.exporting} value={done * 100} />, { id: TOAST });
      showProgress(0);
      try {
        const csv = await toCsv(rows, taxpayerTexts[lang].fields, texts, showProgress);
        download(texts.fileName, csv);
      } catch (error) {
        toast.dismiss(TOAST);
        throw error;
      }
      toast.success(<ProgressText label={texts.exported} value={100} />, { id: TOAST });
    },
  });
  return (
    <Button disabled={disabled || isPending} onClick={() => mutate()}>
      <Download aria-hidden />
      {texts.export}
    </Button>
  );
}
