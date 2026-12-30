"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { requestCode, signInWithCode } from "@peru-ruc-lookup/auth/client";
import { signInTexts } from "@peru-ruc-lookup/i18n/web/sign-in";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import { Field, FieldError } from "@peru-ruc-lookup/ui/components/field";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@peru-ruc-lookup/ui/components/input-otp";
import { Spinner } from "@peru-ruc-lookup/ui/components/spinner";
import { useMutation } from "@tanstack/react-query";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";

import { Logo } from "@/components/logo";
import { useLang } from "@/providers/lang-provider";

const DIGITS = [0, 1, 2, 3, 4, 5];
const schema = z.object({ code: z.string().regex(/^\d{6}$/) });

interface CodeFormProps {
  email: string;
  onBack: () => void;
}

/** Checks the code that the address received. */
export function CodeForm({ email, onBack }: CodeFormProps) {
  const lang = useLang();
  const texts = signInTexts[lang];
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { code: "" } });
  const enter = useMutation({
    mutationFn: (code: string) => signInWithCode(email, code),
    // A full load, so that nothing from before the sign-in stays in memory.
    onSuccess: () => window.location.assign(`/?lang=${lang}`),
    onError: () => clear(),
  });
  const resend = useMutation({
    mutationFn: () => requestCode(email),
    meta: { success: texts.resent },
    onSuccess: () => clear(),
  });
  const { setFocus } = form;
  useEffect(() => setFocus("code"), [setFocus]);

  function clear() {
    form.reset();
    setFocus("code");
  }

  const incomplete = form.formState.errors.code !== undefined;
  const busy = enter.isPending || enter.isSuccess;

  const submit = form.handleSubmit(({ code }) => enter.mutate(code));

  return (
    <form className="flex flex-col gap-6" onSubmit={submit} noValidate>
      <Logo className="size-7" />
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{texts.codeTitle}</h1>
        <p className="text-sm/relaxed break-words text-muted-foreground">{texts.codeSent(email)}</p>
      </div>
      <Field data-invalid={incomplete}>
        <Controller
          control={form.control}
          name="code"
          render={({ field }) => (
            <InputOTP
              {...field}
              maxLength={DIGITS.length}
              inputMode="numeric"
              pattern="^\d+$"
              aria-label={texts.code}
              aria-invalid={incomplete}
              pasteTransformer={(text) => text.replaceAll(/\D/g, "")}
              onComplete={() => submit()}
            >
              <InputOTPGroup className="w-full justify-between">
                {DIGITS.map((digit) => (
                  <InputOTPSlot
                    key={digit}
                    index={digit}
                    className="h-12 w-11 border-l bg-background font-mono text-lg"
                  />
                ))}
              </InputOTPGroup>
            </InputOTP>
          )}
        />
        {incomplete && <FieldError>{texts.incompleteCode}</FieldError>}
      </Field>
      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        {busy && <Spinner aria-hidden />}
        {texts.enter}
      </Button>
      <div className="flex justify-between">
        <Button variant="ghost" className="-ml-2.5" onClick={onBack}>
          {texts.changeEmail}
        </Button>
        <Button
          variant="ghost"
          className="-mr-2.5"
          disabled={resend.isPending}
          onClick={() => resend.mutate()}
        >
          {texts.resend}
        </Button>
      </div>
    </form>
  );
}
