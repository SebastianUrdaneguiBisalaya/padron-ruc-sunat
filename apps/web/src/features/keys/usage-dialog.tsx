import { formatDate, formatNumber } from "@peru-ruc-lookup/i18n";
import { keyTexts } from "@peru-ruc-lookup/i18n/web/keys";
import { ChartContainer, ChartTooltip } from "@peru-ruc-lookup/ui/components/chart";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@peru-ruc-lookup/ui/components/dialog";
import { Field, FieldLabel } from "@peru-ruc-lookup/ui/components/field";
import { parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid } from "recharts";

import { Choice } from "@/components/choice";
import { DatePicker } from "@/components/date-picker";
import { ListLoading, ListFailed } from "@/components/list-state";
import { useLang } from "@/providers/lang-provider";
import { timeZone, today } from "@/utils/day";

import { useUsage } from "./queries";
import { ranges, measures, customSchema } from "./schemas";

const parsers = {
  range: parseAsStringLiteral(ranges).withDefault("1"),
  measure: parseAsStringLiteral(measures).withDefault("requests"),
  from: parseAsString.withDefault(""),
  to: parseAsString.withDefault(""),
};

export function UsageDialog({ id, close }: { id: string; close: () => void }) {
  const lang = useLang();
  const t = keyTexts[lang];
  const [{ range, measure, from, to }, setView] = useQueryStates(parsers);
  const custom = range === "custom";
  const valid = !custom || customSchema.safeParse({ from, to }).success;
  const query = new URLSearchParams({ range, ...(custom && { from, to }) });
  const { data, isError, refetch } = useUsage(id, query.toString(), valid);
  const label = t.measures[measure];
  const value = data?.[measure];
  return (
    <Dialog open onOpenChange={(next) => !next && close()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="break-all">{data?.key.name ?? t.usage}</DialogTitle>
          <DialogDescription>
            {t.usage} · {t.zone}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          <Choice
            label={t.range}
            value={range}
            options={ranges}
            names={t.ranges}
            onChange={(next) => void setView({ range: next })}
          />
          <Choice
            label={t.measure}
            value={measure}
            options={measures}
            names={t.measures}
            onChange={(next) => void setView({ measure: next })}
          />
        </div>
        {custom && (
          <div className="flex flex-wrap gap-2">
            {(["from", "to"] as const).map((field) => (
              <Field key={field} className="min-w-0 flex-1">
                <FieldLabel htmlFor={`usage-${field}`}>{t[field]}</FieldLabel>
                <DatePicker
                  id={`usage-${field}`}
                  value={field === "from" ? from : to}
                  min={field === "to" ? from : ""}
                  max={field === "from" && to ? to : today()}
                  onChange={(day) => void setView({ [field]: day })}
                />
              </Field>
            ))}
          </div>
        )}
        {!valid ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t.invalidRange}
          </p>
        ) : isError ? (
          <ListFailed onRetry={() => refetch()} />
        ) : !data ? (
          <ListLoading />
        ) : (
          <>
            <p className="text-sm">
              {label}{" "}
              <strong className="ml-2 text-xl tabular-nums">
                {value === null || value === undefined ? "—" : formatNumber(lang, value)}
              </strong>
            </p>
            <ChartContainer
              className="h-64 w-full min-w-0"
              config={{ value: { label, color: "var(--chart-1)" } }}
            >
              <BarChart
                data={data.points.map((point) => ({
                  date: formatDate(lang, point.start, { timeZone, time: range === "today" }),
                  value: point[measure],
                }))}
              >
                <CartesianGrid vertical={false} />
                <XAxis dataKey="date" tickLine={false} axisLine={false} minTickGap={24} />
                <YAxis
                  width="auto"
                  allowDecimals={measure === "averageLatencyMs"}
                  tickFormatter={(number) => formatNumber(lang, Number(number))}
                />
                <ChartTooltip
                  formatter={(number) => [formatNumber(lang, Number(number)), label]}
                  contentStyle={{ background: "var(--background)", borderColor: "var(--border)" }}
                />
                <Bar dataKey="value" fill="var(--color-value)" isAnimationActive={false} />
              </BarChart>
            </ChartContainer>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
