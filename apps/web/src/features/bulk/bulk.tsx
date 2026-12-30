"use client";

import { bulkTexts } from "@peru-ruc-lookup/i18n/web/bulk";
import { taxpayerTexts } from "@peru-ruc-lookup/i18n/web/taxpayers";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import { Download } from "lucide-react";
import { parseAsInteger, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useCallback } from "react";

import { PageHeader } from "@/components/page-header";
import { useLang } from "@/providers/lang-provider";

import { BulkForm } from "./bulk-form";
import { BulkResults } from "./bulk-results";
import { download, toCsv } from "./export";
import { outcomes } from "./schemas";
import { useBulkLookup } from "./use-bulk-lookup";

const parsers = {
  result: parseAsStringLiteral(outcomes),
  page: parseAsInteger.withDefault(1),
};

/** Looks up a list of RUCs. The URL has the filter and the page, and never the list. */
export function Bulk() {
  const lang = useLang();
  const texts = bulkTexts[lang];
  const { rows, running, start, resume, clear } = useBulkLookup();
  const [{ result, page }, setView] = useQueryStates(parsers, { history: "push" });
  const setPage = useCallback((next: number) => void setView({ page: next }), [setView]);

  if (rows.length === 0) {
    return (
      <>
        <PageHeader title={texts.title} description={texts.description} />
        <BulkForm
          onLookUp={(entries) => {
            void setView({ result: null, page: null });
            start(entries);
          }}
        />
      </>
    );
  }
  return (
    <>
      <PageHeader
        title={texts.title}
        description={texts.description}
        action={
          <div className="flex gap-2">
            <Button variant="outline" disabled={running} onClick={clear}>
              {texts.another}
            </Button>
            <Button
              disabled={running}
              onClick={() =>
                download(texts.fileName, toCsv(rows, taxpayerTexts[lang].fields, texts))
              }
            >
              <Download aria-hidden />
              {texts.export}
            </Button>
          </div>
        }
      />
      <BulkResults
        rows={rows}
        running={running}
        result={result}
        page={Math.max(1, page)}
        onResult={(next) => setView({ result: next, page: null })}
        onPage={setPage}
        onResume={resume}
      />
    </>
  );
}
