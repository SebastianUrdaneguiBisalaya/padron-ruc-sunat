"use client";
import { formatDate, formatNumber } from "@peru-ruc-lookup/i18n";
import { syncTexts } from "@peru-ruc-lookup/i18n/web/syncs";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { DataTable, columnsOf } from "@/components/data-table";
import { ListFailed, ListLoading, ListEmpty } from "@/components/list-state";
import { PageHeader } from "@/components/page-header";
import { Pager } from "@/components/pager";
import { ProgressText } from "@/components/progress-text";
import { StatusBadge } from "@/components/status-badge";
import { request } from "@/lib/request";
import { timeZone } from "@/lib/time-zone";
import { useLang } from "@/providers/lang-provider";

import { useHistoryFilter } from "./date-filter";
import { useSync } from "./queries";
import { Schedule } from "./schedule";
import { historySchema, PAGE_SIZE } from "./schemas";
import type { Run, Entry } from "./schemas";

const tones = {
  failed: "problem",
  succeeded: "success",
  running: "progress",
  unchanged: "neutral",
} as const;
function Status({ status }: { status: Run["status"] }) {
  return <StatusBadge tone={tones[status]}>{syncTexts[useLang()][status]}</StatusBadge>;
}

function Latest({ run }: { run: Run }) {
  const lang = useLang();
  const t = syncTexts[lang];
  const p = run.progress;
  const fields = [
    [t.begin, formatDate(lang, run.startedAt, { timeZone, time: true })],
    [t.end, run.finishedAt ? formatDate(lang, run.finishedAt, { timeZone, time: true }) : "—"],
    [t.loaded, formatNumber(lang, p?.rowsLoaded ?? run.rowsLoaded)],
    [t.rejected, formatNumber(lang, p?.rowsRejected ?? run.rowsRejected)],
  ] as const;
  return (
    <section className="grid gap-4 border p-4 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-medium">{t.latest}</h2>
        <Status status={run.status} />
      </div>
      {p && (
        <div className="flex flex-wrap items-center gap-4">
          {p.percent === null ? t[p.stage] : <ProgressText label={t[p.stage]} value={p.percent} />}
          {p.stage === "downloading" && (
            <span>
              {t.bytes} · {formatNumber(lang, p.bytesReceived)}
            </span>
          )}
        </div>
      )}
      <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {fields.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {run.error && <p className="break-words text-status-problem">{run.error}</p>}
    </section>
  );
}
const table = columnsOf<Entry>();
const secondary = { className: "max-md:hidden text-muted-foreground" };
function historyColumns(lang: ReturnType<typeof useLang>) {
  const t = syncTexts[lang];
  const date = (value: string | null) =>
    value ? formatDate(lang, value, { timeZone, time: true }) : "—";
  return table.columns([
    table.accessor("status", {
      header: t.status,
      cell: ({ getValue }) => <Status status={getValue()} />,
    }),
    table.accessor("source", {
      header: t.by,
      meta: { className: "max-sm:hidden whitespace-normal break-all" },
      cell: ({ row }) => {
        const { source, label } = row.original;
        return source === "api_key" && label ? t.key + " · " + label : (label ?? t[source]);
      },
    }),
    table.accessor("startedAt", {
      header: t.begin,
      meta: { className: "whitespace-normal" },
      cell: ({ getValue }) => date(getValue()),
    }),
    table.accessor("finishedAt", {
      header: t.end,
      meta: secondary,
      cell: ({ getValue }) => date(getValue()),
    }),
    table.accessor(
      (row) =>
        row.finishedAt ? (Date.parse(row.finishedAt) - Date.parse(row.startedAt)) / 1000 : null,
      {
        id: "duration",
        header: t.duration,
        meta: secondary,
        cell: ({ getValue }) => {
          const seconds = getValue();
          return seconds === null ? "—" : formatNumber(lang, seconds) + " s";
        },
      },
    ),
  ]);
}
function History() {
  const lang = useLang();
  const t = syncTexts[lang];
  const { page, query, onPage, control } = useHistoryFilter();
  const { data, isError, refetch } = useQuery({
    queryKey: ["syncs", "history", query],
    queryFn: ({ signal }) => request("/syncs?" + query, { schema: historySchema, signal }),
  });
  const columns = useMemo(() => historyColumns(lang), [lang]);
  return (
    <section className="grid min-w-0 gap-3">
      <h2 className="text-sm font-medium">{t.history}</h2>
      {control}
      {data ? (
        <>
          {data.items.length ? (
            <DataTable
              label={t.history}
              columns={columns}
              rows={data.items}
              rowId={(row) => row.startedAt}
            />
          ) : (
            <ListEmpty {...t.empty} />
          )}
          <Pager page={page} size={PAGE_SIZE} total={data.total} onPage={onPage} />
        </>
      ) : isError ? (
        <ListFailed onRetry={() => refetch()} />
      ) : (
        <ListLoading />
      )}
    </section>
  );
}
export function Syncs({ start, edit }: { start: boolean; edit: boolean }) {
  const t = syncTexts[useLang()];
  const { latest, start: mutation, run } = useSync();
  return (
    <>
      <PageHeader
        title={t.title}
        description={t.description}
        action={
          start && (
            <Button
              disabled={latest.isPending || mutation.isPending || run?.status === "running"}
              onClick={() => mutation.mutate()}
            >
              {t.start}
            </Button>
          )
        }
      />
      {run ? (
        <Latest run={run} />
      ) : latest.isError ? (
        <ListFailed onRetry={() => latest.refetch()} />
      ) : latest.isPending ? (
        <ListLoading />
      ) : (
        <p>{t.none}</p>
      )}
      <Schedule edit={edit} />
      <History />
    </>
  );
}
