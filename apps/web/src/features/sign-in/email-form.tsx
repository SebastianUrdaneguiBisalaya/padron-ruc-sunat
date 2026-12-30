"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { requestCode } from "@peru-ruc-lookup/auth/client";
import { signInTexts } from "@peru-ruc-lookup/i18n/web/sign-in";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import { Field, FieldError, FieldLabel } from "@peru-ruc-lookup/ui/components/field";
import { Input } from "@peru-ruc-lookup/ui/components/input";
import { Spinner } from "@peru-ruc-lookup/ui/components/spinner";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { useLang } from "@/providers/lang-provider";

const schema = z.object({ email: z.string().trim().pipe(z.email()) });

interface EmailFormProps {
  email: string;
  onSent: (email: string) => void;
}

/** Asks for the address that receives the code. */
export function EmailForm({ email, onSent }: EmailFormProps) {
  const texts = signInTexts[useLang()];
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { email } });
  const request = useMutation({ mutationFn: requestCode });
  const invalid = form.formState.errors.email !== undefined;

  const submit = form.handleSubmit((values) =>
    request.mutate(values.email, { onSuccess: () => onSent(values.email) }),
  );

  return (
    <form className="flex flex-col gap-3" onSubmit={submit} noValidate>
      <Field data-invalid={invalid}>
        <FieldLabel htmlFor="email">{texts.email}</FieldLabel>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          placeholder={texts.emailExample}
          aria-invalid={invalid}
          aria-describedby={invalid ? "email-error" : undefined}
          // Phones zoom into a field with smaller letters.
          className="h-9 text-base"
          {...form.register("email")}
        />
        {invalid && <FieldError id="email-error">{texts.invalidEmail}</FieldError>}
      </Field>
      <Button type="submit" size="lg" className="w-full" disabled={request.isPending}>
        {request.isPending && <Spinner aria-hidden />}
        {texts.sendCode}
      </Button>
    </form>
  );
}
