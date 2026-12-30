"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { taxpayerTexts } from "@peru-ruc-lookup/i18n/web/taxpayers";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import { Field, FieldError } from "@peru-ruc-lookup/ui/components/field";
import { Input } from "@peru-ruc-lookup/ui/components/input";
import { Search, X } from "lucide-react";
import { useEffect } from "react";
import { useForm } from "react-hook-form";

import { useLang } from "@/providers/lang-provider";

import { MAX_SEARCH, formSchema } from "./schemas";

interface SearchFormProps {
  value: string;
  onSearch: (search: string) => void;
}

/** One field for both searches: eleven digits are a RUC, and the rest is a name. */
export function SearchForm({ value, onSearch }: SearchFormProps) {
  const texts = taxpayerTexts[useLang()];
  const form = useForm({ resolver: zodResolver(formSchema), values: { search: value } });
  const { setFocus } = form;
  const invalid = form.formState.errors.search !== undefined;

  // Ready to write on a computer. On a phone it would open the keyboard over the page.
  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) setFocus("search");
  }, [setFocus]);

  function clear() {
    form.reset({ search: "" });
    onSearch("");
    setFocus("search");
  }

  return (
    <form
      role="search"
      noValidate
      className="flex max-w-2xl items-start gap-2"
      onSubmit={form.handleSubmit(({ search }) => onSearch(search))}
    >
      <Field data-invalid={invalid} className="flex-1">
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground"
          />
          <Input
            aria-label={texts.search}
            placeholder={texts.search}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="search"
            maxLength={MAX_SEARCH}
            aria-invalid={invalid}
            aria-describedby={invalid ? "search-error" : undefined}
            // Phones zoom into a field with smaller letters.
            className="h-9 px-9 text-base md:text-sm"
            {...form.register("search")}
          />
          {value && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={texts.clear}
              className="absolute top-1 right-1"
              onClick={clear}
            >
              <X aria-hidden />
            </Button>
          )}
        </div>
        {invalid && <FieldError id="search-error">{texts.invalidRuc}</FieldError>}
      </Field>
      <Button type="submit" className="h-9 px-3">
        {texts.submit}
      </Button>
    </form>
  );
}
