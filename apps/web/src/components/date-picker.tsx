"use client";

import { formatDate } from "@peru-ruc-lookup/i18n";
import type { Localized } from "@peru-ruc-lookup/i18n";
import { dateTexts } from "@peru-ruc-lookup/i18n/web/date";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import { Calendar } from "@peru-ruc-lookup/ui/components/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@peru-ruc-lookup/ui/components/popover";
import { CalendarDays } from "lucide-react";
import { useState } from "react";
import { enUS, es } from "react-day-picker/locale";
import type { DayPickerLocale } from "react-day-picker/locale";

import { useLang } from "@/providers/lang-provider";
import { toDate, toDay, today } from "@/utils/day";

const locales: Localized<DayPickerLocale> = { en: enUS, es };

interface DatePickerProps {
  id: string;
  /** A day such as `2026-12-31`, or an empty text. */
  value: string;
  onChange: (day: string) => void;
  /** The first and the last day that can be chosen. */
  min?: string;
  max?: string;
  invalid?: boolean;
}

/** Chooses a day of the calendar of Lima, or none. Its label is outside, with `htmlFor`. */
export function DatePicker({ id, value, onChange, min, max, invalid = false }: DatePickerProps) {
  const lang = useLang();
  const texts = dateTexts[lang];
  const [open, setOpen] = useState(false);
  const selected = toDate(value);
  const first = min ? toDate(min) : undefined;
  const last = max ? toDate(max) : undefined;
  const current = toDate(today());

  function choose(day: string) {
    onChange(day);
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            id={id}
            variant="outline"
            aria-invalid={invalid}
            className={`w-full justify-between font-normal ${selected ? "" : "text-muted-foreground"}`}
          />
        }
      >
        {/* The day is already the one of Lima, so it is not moved to another time zone. */}
        {selected ? formatDate(lang, value, { timeZone: "UTC" }) : texts.choose}
        <CalendarDays aria-hidden className="text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto">
        <Calendar
          mode="single"
          locale={locales[lang]}
          selected={selected}
          defaultMonth={selected ?? last ?? current}
          {...(current && { today: current })}
          disabled={[...(first ? [{ before: first }] : []), ...(last ? [{ after: last }] : [])]}
          onSelect={(date) => date && choose(toDay(date))}
        />
        {selected && (
          <Button variant="ghost" onClick={() => choose("")}>
            {texts.clear}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
