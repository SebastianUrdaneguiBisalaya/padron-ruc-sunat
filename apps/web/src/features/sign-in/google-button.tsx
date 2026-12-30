"use client";

import { startGoogle } from "@peru-ruc-lookup/auth/client";
import { signInTexts } from "@peru-ruc-lookup/i18n/web/sign-in";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import { Google } from "@ridemountainpig/svgl-react";
import { useMutation } from "@tanstack/react-query";

import { useLang } from "@/providers/lang-provider";

/** Continues the sign-in on the page of Google. */
export function GoogleButton() {
  const lang = useLang();
  const start = useMutation({
    mutationFn: () => startGoogle(lang),
    onSuccess: (url) => window.location.assign(url),
  });
  return (
    <Button
      variant="outline"
      size="lg"
      className="w-full"
      disabled={start.isPending}
      onClick={() => start.mutate()}
    >
      <Google aria-hidden />
      {signInTexts[lang].google}
    </Button>
  );
}
