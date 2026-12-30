import { formatDate } from "@peru-ruc-lookup/i18n";
import { syncTexts } from "@peru-ruc-lookup/i18n/web/syncs";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@peru-ruc-lookup/ui/components/dialog";
import { Input } from "@peru-ruc-lookup/ui/components/input";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { parseAsBoolean, useQueryState } from "nuqs";
import { useState } from "react";

import { Choice } from "@/components/choice";
import { ListFailed, ListLoading } from "@/components/list-state";
import { request } from "@/lib/request";
import { timeZone } from "@/lib/time-zone";
import { useLang } from "@/providers/lang-provider";

import { scheduleSchema } from "./schemas";

const frequencies = ["hourly", "daily", "weekly", "monthly", "custom"] as const;
type Frequency = (typeof frequencies)[number];

function Editor({
  expression,
  timezone,
  close,
}: {
  expression: string;
  timezone: string;
  close: () => void;
}) {
  const t = syncTexts[useLang()];
  const client = useQueryClient();
  const match = /^(\d+) (\d+|\*) (\*|1) \* (\*|1)$/.exec(expression);
  const [frequency, setFrequency] = useState<Frequency>(
    expression === "0 * * * *"
      ? "hourly"
      : !match || match[2] === "*" || (match[3] === "1" && match[4] === "1")
        ? "custom"
        : match[3] === "1"
          ? "monthly"
          : match[4] === "1"
            ? "weekly"
            : "daily",
  );
  const [clock, setClock] = useState(
    match && match[2] !== "*"
      ? String(match[2]).padStart(2, "0") + ":" + String(match[1]).padStart(2, "0")
      : "06:00",
  );
  const [hour, minute] = clock.split(":").map(Number);
  const [custom, setCustom] = useState(expression);
  const [zone, setZone] = useState(timezone);
  const spec =
    frequency === "custom"
      ? custom
      : frequency === "hourly"
        ? "0 * * * *"
        : `${minute} ${hour} ${frequency === "monthly" ? "1" : "*"} * ${frequency === "weekly" ? "1" : "*"}`;
  const save = useMutation({
    meta: { success: t.saved },
    mutationFn: () =>
      request("/syncs/schedule", {
        method: "PATCH",
        schema: scheduleSchema,
        body: { expression: spec, timezone: zone },
      }),
    onSuccess: (plan) => {
      client.setQueryData(["schedule"], plan);
      close();
    },
  });
  return (
    <form
      className="grid gap-4 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <Choice
        label={t.frequency}
        options={frequencies}
        names={t}
        value={frequency}
        onChange={setFrequency}
      />
      {frequency !== "custom" && frequency !== "hourly" && (
        <label>
          {t.time}
          <Input
            required
            type="time"
            value={clock}
            onChange={(event) => setClock(event.target.value)}
          />
        </label>
      )}
      <label>
        {t.zone}
        <Input required value={zone} onChange={(event) => setZone(event.target.value)} />
      </label>
      <label>
        {t.expression}
        <Input
          required
          readOnly={frequency !== "custom"}
          className="font-mono"
          value={spec}
          onChange={(event) => setCustom(event.target.value)}
        />
      </label>
      <p className="text-xs text-muted-foreground">{t.help}</p>
      <DialogFooter>
        <Button type="submit" disabled={save.isPending}>
          {t.save}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function Schedule({ edit }: { edit: boolean }) {
  const lang = useLang();
  const t = syncTexts[lang];
  const [open, setOpen] = useQueryState("schedule", parseAsBoolean.withDefault(false));
  const { data, isError, refetch } = useQuery({
    queryKey: ["schedule"],
    queryFn: ({ signal }) => request("/syncs/schedule", { schema: scheduleSchema, signal }),
    refetchInterval: 60000,
  });
  if (!data) return isError ? <ListFailed onRetry={() => refetch()} /> : <ListLoading />;
  const next = t.next + " · " + formatDate(lang, data.nextRun, { timeZone, time: true });
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 border p-4 text-sm">
      <div>
        <h2 className="font-medium">{next}</h2>
        <p className="mt-1 text-muted-foreground">
          <code>{data.expression}</code> · {data.timezone}
        </p>
      </div>
      {edit && (
        <>
          <Button variant="outline" onClick={() => void setOpen(true)}>
            {t.change}
          </Button>
          <Dialog open={open} onOpenChange={(value) => void setOpen(value)}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t.change}</DialogTitle>
                <DialogDescription>
                  {next} · {data.expression} · {data.timezone}
                </DialogDescription>
              </DialogHeader>
              <Editor
                expression={data.expression}
                timezone={data.timezone}
                close={() => void setOpen(false)}
              />
            </DialogContent>
          </Dialog>
        </>
      )}
    </section>
  );
}
