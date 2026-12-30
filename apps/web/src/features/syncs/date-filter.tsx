import { syncTexts } from "@peru-ruc-lookup/i18n/web/syncs";
import { Field, FieldLabel } from "@peru-ruc-lookup/ui/components/field";
import { parseAsInteger, parseAsString, useQueryStates } from "nuqs";
import { useCallback } from "react";

import { DatePicker } from "@/components/date-picker";
import { useLang } from "@/providers/lang-provider";
import { today } from "@/utils/day";

import { periodOf } from "./period";

const parsers = {
  page: parseAsInteger.withDefault(1),
  from: parseAsString.withDefault(""),
  to: parseAsString.withDefault(""),
};

/** The page and the days of the history, which are in the URL. */
export function useHistoryFilter() {
  const [view, setView] = useQueryStates(parsers, { history: "push" });
  const page = Math.min(1_000_000, Math.max(1, view.page));
  const { from, to } = periodOf(view.from, view.to);
  const onPage = useCallback((next: number) => void setView({ page: next }), [setView]);
  return {
    page,
    from,
    to,
    query: new URLSearchParams({
      page: String(page),
      ...(from && { from }),
      ...(to && { to }),
    }).toString(),
    onPage,
    onPeriod: (period: { from?: string; to?: string }) => void setView({ ...period, page: null }),
  };
}

interface DateFilterProps {
  from: string;
  to: string;
  onPeriod: (period: { from?: string; to?: string }) => void;
}

/** Shows only the syncs that started between two days of Lima, both included. */
export function DateFilter({ from, to, onPeriod }: DateFilterProps) {
  const t = syncTexts[useLang()];
  return (
    <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
      <Field>
        <FieldLabel htmlFor="history-from">{t.from}</FieldLabel>
        <DatePicker
          id="history-from"
          value={from}
          max={to || today()}
          onChange={(day) => onPeriod({ from: day })}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="history-to">{t.to}</FieldLabel>
        <DatePicker
          id="history-to"
          value={to}
          min={from}
          max={today()}
          onChange={(day) => onPeriod({ to: day })}
        />
      </Field>
    </div>
  );
}
