"use client";

import { taxpayerTexts } from "@peru-ruc-lookup/i18n/web/taxpayers";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@peru-ruc-lookup/ui/components/sheet";
import { Copy, X } from "lucide-react";
import { useState } from "react";

import { ListLoading } from "@/components/list-state";
import { StatusBadge } from "@/components/status-badge";
import { useCopy } from "@/lib/use-copy";
import { useLang } from "@/providers/lang-provider";
import type { Taxpayer } from "@/utils/taxpayer";
import { conditionTone, statusTone } from "@/utils/tones";

import { useTaxpayer } from "./queries";
import { TaxpayerFailed } from "./taxpayer-failed";

const address = [
  "ubigeo",
  "streetType",
  "streetName",
  "number",
  "interior",
  "zoneCode",
  "zoneType",
  "lot",
  "apartment",
  "block",
  "kilometer",
] as const;

interface TaxpayerDetailProps {
  /** The open taxpayer, or null. */
  ruc: string | null;
  onClose: () => void;
}

/** Everything that SUNAT publishes about a taxpayer, over the table. */
export function TaxpayerDetail({ ruc, onClose }: TaxpayerDetailProps) {
  const texts = taxpayerTexts[useLang()];
  const copy = useCopy(texts.copied);
  // The last one stays while the panel closes, so that its data does not disappear before.
  const [shown, setShown] = useState(ruc);
  if (ruc !== null && ruc !== shown) setShown(ruc);
  const { data, error, refetch } = useTaxpayer(shown);
  return (
    <Sheet open={ruc !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        showCloseButton={false}
        className="overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-md"
      >
        <SheetHeader className="flex-row items-start justify-between gap-4 p-6 pb-4">
          <div className="flex min-w-0 flex-col gap-1">
            <SheetTitle className="text-base break-words">{data?.name ?? texts.detail}</SheetTitle>
            <div className="flex items-center gap-1">
              <SheetDescription className="break-all tabular-nums">{shown}</SheetDescription>
              {data && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={texts.copy}
                  onClick={() => copy(data.ruc)}
                >
                  <Copy aria-hidden />
                </Button>
              )}
            </div>
          </div>
          <SheetClose render={<Button variant="ghost" size="icon" aria-label={texts.close} />}>
            <X aria-hidden />
          </SheetClose>
        </SheetHeader>
        <div className="px-6 pb-6">
          {data && <Fields taxpayer={data} />}
          {!data && error && <TaxpayerFailed error={error} onRetry={() => refetch()} />}
          {!data && !error && <ListLoading />}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Fields({ taxpayer }: { taxpayer: Taxpayer }) {
  const texts = taxpayerTexts[useLang()];
  const { status, condition } = taxpayer;
  const none = (
    <span className="text-muted-foreground">
      <span aria-hidden>—</span>
      <span className="sr-only">{texts.empty}</span>
    </span>
  );
  const rows = [
    { name: "status", value: <StatusBadge tone={statusTone(status)}>{status}</StatusBadge> },
    {
      name: "condition",
      value: condition && <StatusBadge tone={conditionTone(condition)}>{condition}</StatusBadge>,
    },
    ...address.map((name) => ({ name, value: taxpayer[name] })),
  ] as const;
  return (
    <dl className="text-xs">
      {rows.map(({ name, value }) => (
        <div key={name} className="flex min-h-10 items-center gap-4 border-b py-2">
          <dt className="w-32 shrink-0 text-muted-foreground">{texts.fields[name]}</dt>
          <dd className="min-w-0 break-words tabular-nums">{value ?? none}</dd>
        </div>
      ))}
    </dl>
  );
}
