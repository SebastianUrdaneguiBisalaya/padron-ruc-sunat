"use client";

import type { Method } from "@peru-ruc-lookup/auth";
import { signInTexts } from "@peru-ruc-lookup/i18n/web/sign-in";
import { FieldSeparator } from "@peru-ruc-lookup/ui/components/field";
import { useState } from "react";

import { Logo } from "@/components/logo";
import { useLang } from "@/providers/lang-provider";

import { CodeForm } from "./code-form";
import { EmailForm } from "./email-form";
import { GoogleButton } from "./google-button";
import { useGoogleError } from "./use-google-error";

/** The sign-in form, with the methods that the deployment has enabled. */
export function SignIn({ methods }: { methods: Method[] }) {
  const texts = signInTexts[useLang()];
  // An address is personal data, so it stays out of the URL.
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);

  useGoogleError();

  if (sent) return <CodeForm email={email} onBack={() => setSent(false)} />;

  const withEmail = methods.includes("email");
  const withGoogle = methods.includes("google");
  return (
    <div className="flex flex-col gap-6">
      <Logo className="size-7" />
      <h1 className="text-2xl font-semibold tracking-tight">{texts.title}</h1>
      {withEmail && (
        <EmailForm
          email={email}
          onSent={(address) => {
            setEmail(address);
            setSent(true);
          }}
        />
      )}
      {withEmail && withGoogle && <FieldSeparator>{texts.or}</FieldSeparator>}
      {withGoogle && <GoogleButton />}
      <p className="text-xs/relaxed text-muted-foreground">{texts.invited}</p>
    </div>
  );
}
