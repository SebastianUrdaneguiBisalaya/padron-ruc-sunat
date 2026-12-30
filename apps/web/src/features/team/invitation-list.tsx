"use client";

import { roleTexts } from "@peru-ruc-lookup/i18n/web/roles";
import { teamTexts } from "@peru-ruc-lookup/i18n/web/team";
import { Button } from "@peru-ruc-lookup/ui/components/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@peru-ruc-lookup/ui/components/table";
import { Copy, RotateCw, X } from "lucide-react";

import { ListEmpty, ListFailed, ListLoading } from "@/components/list-state";
import { Pager } from "@/components/pager";
import { StatusBadge } from "@/components/status-badge";
import { useCopy } from "@/lib/use-copy";
import { useLang } from "@/providers/lang-provider";

import { useCancelInvitation, useInvitations, useInvite } from "./queries";
import { PAGE_SIZE } from "./schemas";

interface InvitationListProps {
  byEmail: boolean;
  page: number;
  onPage: (page: number) => void;
}

/** The people who are invited and have not entered yet. */
export function InvitationList({ byEmail, page, onPage }: InvitationListProps) {
  const lang = useLang();
  const texts = teamTexts[lang];
  const { data, isError, refetch } = useInvitations(page);
  const invite = useInvite(byEmail);
  const cancel = useCancelInvitation();
  const copy = useCopy(texts.copied);

  if (!data) return isError ? <ListFailed onRetry={() => refetch()} /> : <ListLoading />;
  if (data.total === 0) {
    return <ListEmpty title={texts.noInvitations} description={texts.noInvitationsHint} />;
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{texts.email}</TableHead>
              <TableHead className="max-sm:hidden">{texts.role}</TableHead>
              <TableHead>{texts.status}</TableHead>
              <TableHead>
                <span className="sr-only">{texts.actions}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map(({ id, email, role, daysLeft }) => (
              <TableRow key={id}>
                <TableCell className="font-medium">{email}</TableCell>
                <TableCell className="text-muted-foreground max-sm:hidden">
                  {roleTexts[lang].names[role]}
                </TableCell>
                <TableCell>
                  {daysLeft > 0 ? (
                    <StatusBadge tone="warning">{texts.expires(daysLeft)}</StatusBadge>
                  ) : (
                    <StatusBadge tone="neutral">{texts.expired}</StatusBadge>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex justify-end sm:gap-1">
                    {daysLeft > 0 ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => copy(`${window.location.origin}/sign-in?lang=${lang}`)}
                      >
                        <Copy aria-hidden />
                        <span className="max-sm:sr-only">{texts.copy}</span>
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={invite.isPending}
                        onClick={() => invite.mutate({ email, role })}
                      >
                        <RotateCw aria-hidden />
                        <span className="max-sm:sr-only">{texts.renew}</span>
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={texts.cancelOne(email)}
                      disabled={cancel.isPending}
                      onClick={() => cancel.mutate(id)}
                    >
                      <X aria-hidden className="sm:hidden" />
                      <span className="max-sm:sr-only">{texts.cancel}</span>
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <Pager page={page} size={PAGE_SIZE} total={data.total} onPage={onPage} />
    </div>
  );
}
