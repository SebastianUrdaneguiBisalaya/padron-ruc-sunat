"use client";

import { formatNumber } from "@peru-ruc-lookup/i18n";
import { bulkTexts } from "@peru-ruc-lookup/i18n/web/bulk";
import { taxpayerTexts } from "@peru-ruc-lookup/i18n/web/taxpayers";
import { Alert, AlertDescription, AlertTitle } from "@peru-ruc-lookup/ui/components/alert";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@peru-ruc-lookup/ui/components/select";
import { useMemo } from "react";

import { DataTable, columnsOf } from "@/components/data-table";
import { ListEmpty } from "@/components/list-state";
import { Pager } from "@/components/pager";
import { StatusBadge } from "@/components/status-badge";
import type { Tone } from "@/components/status-badge";
import { useLang } from "@/providers/lang-provider";
import { conditionTone, statusTone } from "@/utils/tones";

import { PAGE_SIZE, outcomes } from "./schemas";
import type { Outcome, Row } from "./schemas";

const tones: Record<Outcome, Tone> = {
  found: "success",
  not_found: "warning",
  invalid: "problem",
  pending: "neutral",
};

const column = columnsOf<Row>();

const columnsFor = (texts: (typeof bulkTexts)["en"], { fields }: (typeof taxpayerTexts)["en"]) =>
  column.columns([
    column.accessor("ruc", {
      header: fields.ruc,
      meta: { className: "max-w-32 truncate tabular-nums" },
    }),
    column.accessor("status", {
      header: texts.result,
      cell: ({ getValue }) => (
        <StatusBadge tone={tones[getValue()]}>{texts.outcomes[getValue()]}</StatusBadge>
      ),
    }),
    column.accessor((row) => row.taxpayer?.name, {
      id: "name",
      header: fields.name,
      meta: { className: "whitespace-normal" },
      cell: ({ getValue }) => getValue() ?? "—",
    }),
    column.accessor((row) => row.taxpayer?.status, {
      id: "taxpayerStatus",
      header: fields.status,
      meta: { className: "max-md:hidden" },
      cell: ({ getValue }) => <Value value={getValue()} toneOf={statusTone} />,
    }),
    column.accessor((row) => row.taxpayer?.condition, {
      id: "condition",
      header: fields.condition,
      meta: { className: "max-lg:hidden" },
      cell: ({ getValue }) => <Value value={getValue()} toneOf={conditionTone} />,
    }),
  ]);

interface ValueProps {
  value: string | null | undefined;
  toneOf: (value: string) => Tone;
}

function Value({ value, toneOf }: ValueProps) {
  return value ? <StatusBadge tone={toneOf(value)}>{value}</StatusBadge> : "—";
}

interface BulkResultsProps {
  rows: Row[];
  running: boolean;
  /** The only result to show, or null for all of them. */
  result: Outcome | null;
  page: number;
  onResult: (result: Outcome | null) => void;
  onPage: (page: number) => void;
  onResume: () => void;
}

/** The result of each RUC. What did not arrive can be asked for again. */
export function BulkResults(props: BulkResultsProps) {
  const { rows, running, result, page, onResult, onPage, onResume } = props;
  const lang = useLang();
  const texts = bulkTexts[lang];
  const columns = useMemo(() => columnsFor(texts, taxpayerTexts[lang]), [texts, lang]);
  const count = (outcome: Outcome) => rows.filter(({ status }) => status === outcome).length;
  const shown = result ? rows.filter(({ status }) => status === result) : rows;
  const pending = count("pending");
  const options = [
    { value: null, label: `${texts.all} (${formatNumber(lang, rows.length)})` },
    ...outcomes.map((value) => ({
      value,
      label: `${texts.outcomes[value]} (${formatNumber(lang, count(value))})`,
    })),
  ];
  return (
    <div className="flex flex-col gap-3">
      {!running && pending > 0 && (
        <Alert className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <AlertTitle>{texts.incomplete}</AlertTitle>
            <AlertDescription>{texts.missing(formatNumber(lang, pending))}</AlertDescription>
          </div>
          <Button variant="outline" onClick={onResume}>
            {texts.resume}
          </Button>
        </Alert>
      )}
      <Select items={options} value={result} onValueChange={onResult}>
        <SelectTrigger aria-label={texts.filter} className="w-56 max-w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map(({ value, label }) => (
            <SelectItem key={value ?? "all"} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {shown.length === 0 ? (
        <ListEmpty title={texts.none.title} description={texts.none.description} />
      ) : (
        <>
          <DataTable
            label={texts.results}
            columns={columns}
            rows={shown.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)}
            rowId={({ ruc }) => ruc}
          />
          <Pager page={page} size={PAGE_SIZE} total={shown.length} onPage={onPage} />
        </>
      )}
    </div>
  );
}
