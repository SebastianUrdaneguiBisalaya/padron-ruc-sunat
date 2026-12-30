"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { formatNumber } from "@peru-ruc-lookup/i18n";
import { bulkTexts } from "@peru-ruc-lookup/i18n/web/bulk";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import { Field, FieldError, FieldLabel } from "@peru-ruc-lookup/ui/components/field";
import { Textarea } from "@peru-ruc-lookup/ui/components/textarea";
import { useMemo } from "react";
import { useForm, useWatch } from "react-hook-form";

import { useLang } from "@/providers/lang-provider";

import { guessColumn } from "./csv";
import { FileField, HEIGHT } from "./file-field";
import { entriesOf, formSchema } from "./schemas";
import type { FormValues } from "./schemas";

const defaultValues: FormValues = { text: "", table: null, column: 0 };

/** Two ways to give the list, which can be used together. */
export function BulkForm({ onLookUp }: { onLookUp: (entries: string[]) => void }) {
  const lang = useLang();
  const texts = bulkTexts[lang];
  const form = useForm({ resolver: zodResolver(formSchema), defaultValues, mode: "onChange" });
  const [text, table, column] = useWatch({
    control: form.control,
    name: ["text", "table", "column"],
  });
  const count = useMemo(() => entriesOf({ text, table, column }).length, [text, table, column]);
  const invalid = form.formState.errors.text !== undefined;

  return (
    <form
      noValidate
      className="flex flex-1 flex-col justify-center gap-4"
      onSubmit={form.handleSubmit((values) => onLookUp(entriesOf(values)))}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field data-invalid={invalid}>
          <FieldLabel htmlFor="rucs">{texts.paste}</FieldLabel>
          <Textarea
            id="rucs"
            placeholder={texts.placeholder}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={invalid}
            aria-describedby={invalid ? "rucs-error" : undefined}
            // A long list scrolls inside. Phones zoom into a field with smaller letters.
            className={`field-sizing-fixed resize-none overflow-y-auto p-4 text-base tabular-nums md:text-sm ${HEIGHT}`}
            {...form.register("text")}
          />
        </Field>
        <FileField
          table={table}
          column={column}
          onTable={(next) => {
            form.setValue("column", next ? guessColumn(next) : 0);
            form.setValue("table", next, { shouldValidate: true });
          }}
          onColumn={(next) => form.setValue("column", next, { shouldValidate: true })}
        />
      </div>
      {invalid && (
        <FieldError id="rucs-error">{texts.tooMany(formatNumber(lang, count))}</FieldError>
      )}
      <Button
        type="submit"
        size="lg"
        className="px-4 md:self-end"
        disabled={count === 0 || invalid}
      >
        {count === 0 ? texts.submit : texts.submitCount(formatNumber(lang, count))}
      </Button>
    </form>
  );
}
