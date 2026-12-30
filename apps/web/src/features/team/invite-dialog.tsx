"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { roles } from "@peru-ruc-lookup/auth/roles";
import { roleTexts } from "@peru-ruc-lookup/i18n/web/roles";
import { teamTexts } from "@peru-ruc-lookup/i18n/web/team";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@peru-ruc-lookup/ui/components/dialog";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@peru-ruc-lookup/ui/components/field";
import { Input } from "@peru-ruc-lookup/ui/components/input";
import { RadioGroup, RadioGroupItem } from "@peru-ruc-lookup/ui/components/radio-group";
import { Spinner } from "@peru-ruc-lookup/ui/components/spinner";
import { Plus } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";

import { RequestError } from "@/lib/request";
import { useLang } from "@/providers/lang-provider";

import { useInvite } from "./queries";
import { inviteSchema } from "./schemas";
import type { Invite } from "./schemas";

const defaultValues: Invite = { email: "", role: "read" };

interface InviteDialogProps {
  byEmail: boolean;
  onInvited: () => void;
}

/** Invites a person with a role. */
export function InviteDialog({ byEmail, onInvited }: InviteDialogProps) {
  const lang = useLang();
  const texts = teamTexts[lang];
  const { names, descriptions } = roleTexts[lang];
  const [open, setOpen] = useState(false);
  const form = useForm<Invite>({ resolver: zodResolver(inviteSchema), defaultValues });
  const invite = useInvite(byEmail);
  const invalid = form.formState.errors.email !== undefined;

  function change(next: boolean) {
    setOpen(next);
    if (next) form.reset(defaultValues);
  }

  function finish() {
    setOpen(false);
    onInvited();
  }

  const submit = form.handleSubmit((values) =>
    invite.mutate(values, {
      onSuccess: finish,
      // The invitation exists, and its link can be copied from the list.
      onError: (error) => {
        if (error instanceof RequestError && error.code === "email_not_sent") finish();
      },
    }),
  );

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger render={<Button />}>
        <Plus aria-hidden />
        {texts.invite.open}
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <form className="contents" onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>{texts.invite.title}</DialogTitle>
            <DialogDescription>
              {byEmail ? texts.invite.withEmail : texts.invite.withoutEmail}
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={invalid}>
            <FieldLabel htmlFor="invite-email">{texts.email}</FieldLabel>
            <Input
              id="invite-email"
              type="email"
              autoComplete="off"
              placeholder={texts.invite.example}
              aria-invalid={invalid}
              aria-describedby={invalid ? "invite-email-error" : undefined}
              // Phones zoom into a field with smaller letters.
              className="text-base"
              {...form.register("email")}
            />
            {invalid && (
              <FieldError id="invite-email-error">{texts.invite.invalidEmail}</FieldError>
            )}
          </Field>
          <FieldSet>
            <FieldLegend variant="label">{texts.role}</FieldLegend>
            <Controller
              control={form.control}
              name="role"
              render={({ field }) => (
                <RadioGroup value={field.value} onValueChange={field.onChange}>
                  {roles.map((role) => (
                    <FieldLabel key={role} htmlFor={`invite-${role}`}>
                      <Field orientation="horizontal">
                        <RadioGroupItem id={`invite-${role}`} value={role} />
                        <FieldContent>
                          <FieldTitle>{names[role]}</FieldTitle>
                          <FieldDescription>{descriptions[role]}</FieldDescription>
                        </FieldContent>
                      </Field>
                    </FieldLabel>
                  ))}
                </RadioGroup>
              )}
            />
          </FieldSet>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {texts.cancel}
            </Button>
            <Button type="submit" disabled={invite.isPending}>
              {invite.isPending && <Spinner aria-hidden />}
              {byEmail ? texts.invite.send : texts.invite.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
