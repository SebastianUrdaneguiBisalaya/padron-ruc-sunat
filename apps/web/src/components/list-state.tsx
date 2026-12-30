"use client";

import { tableTexts } from "@peru-ruc-lookup/i18n/web/table";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@peru-ruc-lookup/ui/components/empty";
import { Skeleton } from "@peru-ruc-lookup/ui/components/skeleton";

import { useLang } from "@/providers/lang-provider";

const ROWS = ["w-4/5", "w-3/5", "w-11/12", "w-1/2"];

/** What a list shows before its first data arrives. */
export function ListLoading() {
  return (
    <div
      role="status"
      aria-label={tableTexts[useLang()].loading}
      className="flex min-h-48 flex-col justify-center gap-5 border p-5"
    >
      {ROWS.map((width) => (
        <Skeleton key={width} className={`h-3 ${width}`} />
      ))}
    </div>
  );
}

/** What a list shows when its data did not arrive. The toast has already said why. */
export function ListFailed({ onRetry }: { onRetry: () => void }) {
  const texts = tableTexts[useLang()];
  return (
    <Empty className="min-h-48 border border-solid">
      <EmptyHeader>
        <EmptyTitle>{texts.failed}</EmptyTitle>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" onClick={onRetry}>
          {texts.retry}
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function ListEmpty({ title, description }: { title: string; description: string }) {
  return (
    <Empty className="min-h-48 border border-solid">
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
