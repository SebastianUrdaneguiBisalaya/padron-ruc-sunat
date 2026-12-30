import { zodResolver } from "@hookform/resolvers/zod";
import { includesRole } from "@peru-ruc-lookup/auth/roles";
import type { Role } from "@peru-ruc-lookup/auth/roles";
import { keyTexts } from "@peru-ruc-lookup/i18n/web/keys";
import { roleTexts } from "@peru-ruc-lookup/i18n/web/roles";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@peru-ruc-lookup/ui/components/dialog";
import { Field, FieldLabel, FieldError } from "@peru-ruc-lookup/ui/components/field";
import { Input } from "@peru-ruc-lookup/ui/components/input";
import { useMutation } from "@tanstack/react-query";
import { Plus, Copy } from "lucide-react";
import { useRef, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";

import { Choice } from "@/components/choice";
import { DatePicker } from "@/components/date-picker";
import { useLang } from "@/providers/lang-provider";
import { today } from "@/utils/day";

import { useCreate } from "./queries";
import { createSchema } from "./schemas";
import type { NewKey } from "./schemas";

export interface Access {
  role: Role;
  owners: { id: string; email: string; role: Role }[] | null;
}

export function CreateDialog({ role, owners }: Access) {
  const lang = useLang();
  const t = keyTexts[lang];
  const [open, setOpen] = useState(false);
  const [secret, setSecret] = useState("");
  const output = useRef<HTMLElement>(null);
  const create = useCreate(setSecret);
  // Passing the secret as a mutation variable would keep it in the cache.
  const copy = useMutation({
    mutationFn: () => navigator.clipboard.writeText(output.current?.textContent ?? ""),
    meta: { success: t.copied },
  });
  const form = useForm<NewKey>({
    resolver: zodResolver(createSchema),
    defaultValues: { name: "", scope: "read", owner: "", limit: "", expires: "" },
  });
  const owner = useWatch({ control: form.control, name: "owner" });
  const allowed = owners?.find((person) => person.id === owner)?.role ?? role;
  const errors = form.formState.errors;
  function change(next: boolean) {
    if (create.isPending) return;
    setOpen(next);
    setSecret("");
    form.reset();
  }
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger render={<Button />}>
        <Plus aria-hidden />
        {t.create}
      </DialogTrigger>
      <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto">
        {secret ? (
          <>
            <DialogHeader>
              <DialogTitle>{t.created}</DialogTitle>
              <DialogDescription>{t.once}</DialogDescription>
            </DialogHeader>
            <code className="min-w-0 border bg-muted p-3 text-sm break-all select-all" ref={output}>
              {secret}
            </code>
            <DialogFooter>
              <Button variant="ghost" onClick={() => change(false)}>
                {t.close}
              </Button>
              <Button onClick={() => copy.mutate()}>
                <Copy aria-hidden />
                {t.copy}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form
            className="contents"
            noValidate
            onSubmit={form.handleSubmit((values) => create.mutate(values))}
          >
            <DialogHeader>
              <DialogTitle>{t.create}</DialogTitle>
              <DialogDescription>{t.hint}</DialogDescription>
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor="key-name">{t.name}</FieldLabel>
              <Input
                id="key-name"
                autoComplete="off"
                {...form.register("name")}
                aria-invalid={!!errors.name}
              />
              {errors.name && <FieldError>{t.invalidName}</FieldError>}
            </Field>
            {owners && (
              <Field>
                <FieldLabel>{t.owner}</FieldLabel>
                <Controller
                  name="owner"
                  control={form.control}
                  render={({ field }) => (
                    <Choice
                      label={t.owner}
                      value={field.value || "general"}
                      options={["general", ...owners.map((person) => person.id)]}
                      names={{
                        general: t.general,
                        ...Object.fromEntries(owners.map((person) => [person.id, person.email])),
                      }}
                      onChange={(id) => {
                        field.onChange(id === "general" ? "" : id);
                        form.setValue("scope", "read");
                      }}
                    />
                  )}
                />
              </Field>
            )}
            <Field>
              <FieldLabel>{t.scope}</FieldLabel>
              <Controller
                name="scope"
                control={form.control}
                render={({ field }) => (
                  <Choice
                    label={t.scope}
                    names={roleTexts[lang].names}
                    value={field.value}
                    options={includesRole(allowed, "write") ? ["read", "write"] : ["read"]}
                    onChange={field.onChange}
                  />
                )}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="key-limit">{t.limit}</FieldLabel>
              <Input
                id="key-limit"
                type="number"
                min={1}
                max={1000000}
                {...form.register("limit")}
                aria-invalid={!!errors.limit}
              />
              {errors.limit && <FieldError>{t.invalidLimit}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor="key-expires">{t.expires}</FieldLabel>
              <Controller
                name="expires"
                control={form.control}
                render={({ field }) => (
                  <DatePicker
                    id="key-expires"
                    value={field.value ?? ""}
                    min={today()}
                    invalid={!!errors.expires}
                    onChange={field.onChange}
                  />
                )}
              />
              {errors.expires && <FieldError>{t.invalidExpiry}</FieldError>}
            </Field>
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                disabled={create.isPending}
                onClick={() => change(false)}
              >
                {t.cancel}
              </Button>
              <Button type="submit" disabled={create.isPending}>
                {t.create}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
