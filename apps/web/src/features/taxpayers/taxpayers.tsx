"use client";

import { formatDate, formatNumber } from "@peru-ruc-lookup/i18n";
import { taxpayerTexts } from "@peru-ruc-lookup/i18n/web/taxpayers";
import { parseAsInteger, parseAsString, useQueryStates } from "nuqs";
import { useCallback } from "react";

import { PageHeader } from "@/components/page-header";
import { useLang } from "@/providers/lang-provider";

import { useRegistry, useTaxpayers } from "./queries";
import { SearchForm } from "./search-form";
import { TaxpayerDetail } from "./taxpayer-detail";
import { TaxpayerList } from "./taxpayer-list";

const parsers = {
  search: parseAsString.withDefault(""),
  page: parseAsInteger.withDefault(1),
  ruc: parseAsString,
};

/** Search the registry, move through it and open a taxpayer. The URL has the three. */
export function Taxpayers() {
  const [view, setView] = useQueryStates(parsers, { history: "push" });
  const search = view.search.trim();
  const page = Math.max(1, view.page);
  const setPage = useCallback((next: number) => void setView({ page: next }), [setView]);
  const open = useCallback((ruc: string) => void setView({ ruc }), [setView]);
  return (
    <>
      <Header />
      <SearchForm
        value={search}
        onSearch={(next) => setView({ search: next || null, page: null, ruc: null })}
      />
      <TaxpayerList search={search} page={page} onPage={setPage} onOpen={open} />
      <TaxpayerDetail ruc={view.ruc} onClose={() => setView({ ruc: null })} />
    </>
  );
}

/** How many taxpayers there are, whatever the search, and from when. */
function Header() {
  const lang = useLang();
  const texts = taxpayerTexts[lang];
  const sync = useRegistry();
  const total = useTaxpayers("", 1).data?.total;
  let description = texts.description;
  if (total !== undefined) {
    const count = formatNumber(lang, total);
    const synced = sync?.status === "succeeded" || sync?.status === "unchanged";
    const { timeZone } = new Intl.DateTimeFormat().resolvedOptions();
    description =
      synced && sync.finishedAt
        ? texts.synced(count, formatDate(lang, sync.finishedAt, { timeZone }))
        : texts.summary(count);
  }
  return <PageHeader title={texts.title} description={description} />;
}
