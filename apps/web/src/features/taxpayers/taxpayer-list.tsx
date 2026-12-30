"use client";

import { taxpayerTexts } from "@peru-ruc-lookup/i18n/web/taxpayers";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import { useMemo } from "react";

import { DataTable, columnsOf } from "@/components/data-table";
import { ListEmpty, ListLoading } from "@/components/list-state";
import { Pager } from "@/components/pager";
import { StatusBadge } from "@/components/status-badge";
import { useLang } from "@/providers/lang-provider";
import { isRuc } from "@/utils/taxpayer";
import type { Taxpayer } from "@/utils/taxpayer";
import { conditionTone, statusTone } from "@/utils/tones";

import { useTaxpayers } from "./queries";
import { PAGE_SIZE, searchSchema } from "./schemas";
import { TaxpayerFailed } from "./taxpayer-failed";

interface TaxpayerListProps {
  search: string;
  page: number;
  onPage: (page: number) => void;
  onOpen: (ruc: string) => void;
}

const column = columnsOf<Taxpayer>();

const columnsFor = (texts: (typeof taxpayerTexts)["en"], onOpen: (ruc: string) => void) =>
  column.columns([
    column.accessor("ruc", {
      header: texts.fields.ruc,
      meta: { className: "w-32 tabular-nums max-sm:hidden" },
    }),
    column.accessor("name", {
      header: texts.fields.name,
      meta: { className: "whitespace-normal" },
      cell: ({ row, getValue }) => (
        <>
          <Button
            variant="link"
            className="h-auto justify-start p-0 text-left break-words whitespace-normal text-foreground"
            aria-label={texts.open(getValue())}
            onClick={() => onOpen(row.original.ruc)}
          >
            {getValue()}
          </Button>
          <span className="block text-muted-foreground tabular-nums sm:hidden">
            {row.original.ruc}
          </span>
        </>
      ),
    }),
    column.accessor("status", {
      header: texts.fields.status,
      cell: ({ getValue }) => <StatusBadge tone={statusTone(getValue())}>{getValue()}</StatusBadge>,
    }),
    column.accessor("condition", {
      header: texts.fields.condition,
      meta: { className: "max-md:hidden" },
      cell: ({ getValue }) => {
        const condition = getValue();
        return condition ? (
          <StatusBadge tone={conditionTone(condition)}>{condition}</StatusBadge>
        ) : (
          "—"
        );
      },
    }),
    column.accessor("ubigeo", {
      header: texts.fields.ubigeo,
      meta: { className: "text-muted-foreground tabular-nums max-lg:hidden" },
      cell: ({ getValue }) => getValue() ?? "—",
    }),
  ]);

/** The registry, or what a search finds in it. */
export function TaxpayerList({ search, page, onPage, onOpen }: TaxpayerListProps) {
  const texts = taxpayerTexts[useLang()];
  const { data, error, isPlaceholderData, refetch } = useTaxpayers(search, page);
  const columns = useMemo(() => columnsFor(texts, onOpen), [texts, onOpen]);

  if (!searchSchema.safeParse(search).success) return <ListEmpty {...texts.problems.invalid_ruc} />;
  if (error) return <TaxpayerFailed error={error} onRetry={() => refetch()} />;
  if (!data) return <ListLoading />;
  if (data.total === 0) {
    const { title, name, ruc } = texts.noResults;
    return <ListEmpty title={title} description={(isRuc(search) ? ruc : name)(search)} />;
  }
  return (
    <div className="flex flex-col gap-3">
      <DataTable
        label={texts.results}
        columns={columns}
        rows={data.items}
        rowId={(taxpayer) => taxpayer.ruc}
        stale={isPlaceholderData}
      />
      <Pager page={page} size={PAGE_SIZE} total={data.total} onPage={onPage} />
    </div>
  );
}
