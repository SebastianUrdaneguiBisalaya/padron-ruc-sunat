import type { Lang } from "@peru-ruc-lookup/i18n";
import { formatDate, formatNumber } from "@peru-ruc-lookup/i18n";
import { keyTexts } from "@peru-ruc-lookup/i18n/web/keys";
import { roleTexts } from "@peru-ruc-lookup/i18n/web/roles";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import { useMemo, useState } from "react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { DataTable, columnsOf } from "@/components/data-table";
import { ListEmpty, ListFailed, ListLoading } from "@/components/list-state";
import { Pager } from "@/components/pager";
import { StatusBadge } from "@/components/status-badge";
import { timeZone } from "@/lib/time-zone";
import { useLang } from "@/providers/lang-provider";

import type { Access } from "./create-dialog";
import { useKeys, useClients, useRevoke } from "./queries";
import { PAGE_SIZE } from "./schemas";
import type { Summary, ClientRow } from "./schemas";

interface ListProps {
  query: string;
  page: number;
  onPage: (page: number) => void;
  onOpen: (id: string) => void;
}
const tones = { active: "success", expired: "warning", revoked: "neutral" } as const;
const keys = columnsOf<Summary>();
const clients = columnsOf<ClientRow>();
const secondary = { className: "max-md:hidden text-muted-foreground" };
const wrap = { className: "whitespace-normal break-all" };

function KeyLink({ item, onOpen }: { item: Summary["key"]; onOpen: ListProps["onOpen"] }) {
  const t = keyTexts[useLang()];
  return (
    <Button
      variant="link"
      className="h-auto justify-start p-0 text-left break-all whitespace-normal text-foreground"
      aria-label={t.open(item.name)}
      onClick={() => onOpen(item.id)}
    >
      {item.name}
    </Button>
  );
}

function keyColumns(
  lang: Lang,
  owners: Access["owners"],
  onOpen: ListProps["onOpen"],
  ask: (key: Summary["key"]) => void,
) {
  const t = keyTexts[lang];
  const names = new Map(owners?.map((person) => [person.id, person.email]));
  const ownerOf = (id: string | null) => (id ? (names.get(id) ?? id) : t.general);
  return keys.columns([
    keys.accessor("key.name", {
      header: t.name,
      meta: wrap,
      cell: ({ row }) => (
        <>
          <KeyLink item={row.original.key} onOpen={onOpen} />
          <span className="block text-xs text-muted-foreground md:hidden">
            {roleTexts[lang].names[row.original.key.scope]}
            {owners && " · " + ownerOf(row.original.key.owner)}
          </span>
        </>
      ),
    }),
    ...(owners
      ? [
          keys.accessor("key.owner", {
            header: t.owner,
            meta: { className: "max-md:hidden whitespace-normal break-all" },
            cell: ({ getValue }) => ownerOf(getValue()),
          }),
        ]
      : []),
    keys.accessor("key.scope", {
      header: t.scope,
      meta: secondary,
      cell: ({ getValue }) => roleTexts[lang].names[getValue()],
    }),
    keys.accessor("state", {
      header: t.state,
      cell: ({ getValue }) => (
        <StatusBadge tone={tones[getValue()]}>{t.states[getValue()]}</StatusBadge>
      ),
    }),
    keys.accessor("key.lastUsedAt", {
      header: t.last,
      meta: secondary,
      cell: ({ getValue }) => {
        const date = getValue();
        return date ? formatDate(lang, date, { timeZone, time: true }) : "—";
      },
    }),
    keys.accessor("requests", {
      header: t.total,
      meta: { className: "text-right tabular-nums max-sm:hidden" },
      cell: ({ getValue }) => formatNumber(lang, getValue()),
    }),
    keys.accessor("key.id", {
      header: "",
      cell: ({ row }) =>
        row.original.state !== "revoked" && (
          <Button
            size="sm"
            variant="ghost"
            aria-label={t.confirm(row.original.key.name)}
            onClick={() => ask(row.original.key)}
          >
            {t.revoke}
          </Button>
        ),
    }),
  ]);
}
function clientColumns(lang: Lang, onOpen: ListProps["onOpen"]) {
  const t = keyTexts[lang];
  return clients.columns([
    clients.accessor("name", {
      header: t.name,
      meta: wrap,
      cell: ({ row }) => (
        <>
          {row.original.name ?? "—"}
          <span className="block text-muted-foreground sm:hidden">{row.original.version}</span>
        </>
      ),
    }),
    clients.accessor("version", {
      header: t.version,
      meta: { className: "max-sm:hidden whitespace-normal break-all" },
      cell: ({ getValue }) => getValue() ?? "—",
    }),
    clients.accessor("key.name", {
      header: t.key,
      meta: wrap,
      cell: ({ row }) => <KeyLink item={row.original.key} onOpen={onOpen} />,
    }),
    clients.accessor("lastUsedAt", {
      header: t.last,
      meta: { className: "whitespace-normal" },
      cell: ({ getValue }) => formatDate(lang, getValue(), { timeZone, time: true }),
    }),
  ]);
}

export function KeyList({
  query,
  page,
  onPage,
  onOpen,
  owners,
}: ListProps & Pick<Access, "owners">) {
  const lang = useLang();
  const t = keyTexts[lang];
  const { data, isError, refetch } = useKeys(query);
  const revoke = useRevoke();
  const [pending, ask] = useState<Summary["key"] | null>(null);
  const columns = useMemo(() => keyColumns(lang, owners, onOpen, ask), [lang, owners, onOpen]);
  if (!data) return isError ? <ListFailed onRetry={() => refetch()} /> : <ListLoading />;
  return (
    <div className="flex flex-col gap-3">
      {data.total ? (
        <DataTable
          label={t.title}
          rows={data.items}
          columns={columns}
          rowId={(row) => row.key.id}
        />
      ) : (
        <ListEmpty {...t.empty} />
      )}
      <Pager page={page} size={PAGE_SIZE} total={data.total} onPage={onPage} />
      <ConfirmDialog
        open={!!pending}
        title={t.confirm(pending?.name ?? "")}
        description={t.warning}
        confirm={t.revoke}
        cancel={t.cancel}
        pending={revoke.isPending}
        onClose={() => ask(null)}
        onConfirm={() => pending && revoke.mutate(pending.id, { onSettled: () => ask(null) })}
      />
    </div>
  );
}

export function ClientList({ query, page, onPage, onOpen }: ListProps) {
  const lang = useLang();
  const t = keyTexts[lang];
  const { data, isError, refetch } = useClients(query);
  const columns = useMemo(() => clientColumns(lang, onOpen), [lang, onOpen]);
  if (!data) return isError ? <ListFailed onRetry={() => refetch()} /> : <ListLoading />;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{t.declared}</p>
      {data.total ? (
        <DataTable
          label={t.tabs.clients}
          rows={data.items}
          columns={columns}
          rowId={(row) => JSON.stringify([row.key.id, row.name, row.version])}
        />
      ) : (
        <ListEmpty {...t.noClients} />
      )}
      <Pager page={page} size={PAGE_SIZE} total={data.total} onPage={onPage} />
    </div>
  );
}
