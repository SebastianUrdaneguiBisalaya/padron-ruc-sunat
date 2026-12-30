"use client";

import { includesRole } from "@peru-ruc-lookup/auth/roles";
import type { Role } from "@peru-ruc-lookup/auth/roles";
import { formatNumber } from "@peru-ruc-lookup/i18n";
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
import { useCallback, useState } from "react";

import { ConfirmDialog } from "@/components/confirm-dialog";
import { ListFailed, ListLoading } from "@/components/list-state";
import { Pager } from "@/components/pager";
import { StatusBadge } from "@/components/status-badge";
import { useLang } from "@/providers/lang-provider";

import { useMembers, useRemoveMember, useSetRole } from "./queries";
import { RoleSelect } from "./role-select";
import { PAGE_SIZE } from "./schemas";
import type { TeamMember } from "./schemas";

interface MemberListProps {
  memberId: string;
  page: number;
  onPage: (page: number) => void;
}

/** A change that ends keys or sessions, so it waits for a confirmation. */
type Pending = { member: TeamMember; role: Role | null };

/** Everyone who can enter, with their role. */
export function MemberList({ memberId, page, onPage }: MemberListProps) {
  const lang = useLang();
  const texts = teamTexts[lang];
  const { data, isError, refetch } = useMembers(page);
  const setRole = useSetRole();
  const remove = useRemoveMember();
  // The last change stays while the dialog closes, so that its text does not disappear before.
  const [pending, setPending] = useState<Pending | null>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  if (!data) return isError ? <ListFailed onRetry={() => refetch()} /> : <ListLoading />;

  function ask(change: Pending) {
    setPending(change);
    setOpen(true);
  }

  function changeRole(member: TeamMember, role: Role) {
    if (includesRole(role, member.role)) setRole.mutate({ id: member.id, role });
    else ask({ member, role });
  }

  function confirm() {
    if (!pending) return;
    const { member, role } = pending;
    if (role) setRole.mutate({ id: member.id, role }, { onSettled: close });
    else remove.mutate(member.id, { onSettled: close });
  }

  const question = pending?.role ? texts.lower : texts.removal;
  return (
    <div className="flex flex-col gap-3">
      <div className="border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{texts.email}</TableHead>
              <TableHead>{texts.role}</TableHead>
              <TableHead className="max-sm:hidden">{texts.access}</TableHead>
              <TableHead className="text-right max-sm:hidden">{texts.keys}</TableHead>
              <TableHead>
                <span className="sr-only">{texts.actions}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map((member) => {
              const fixed = member.id === memberId || member.configured;
              return (
                <TableRow key={member.id}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <div className="flex flex-col">
                        {member.name && <span className="font-medium">{member.name}</span>}
                        <span className={member.name ? "text-muted-foreground" : "font-medium"}>
                          {member.email}
                        </span>
                      </div>
                      {member.id === memberId && (
                        <span className="text-muted-foreground">({texts.you})</span>
                      )}
                      {member.blocked && <StatusBadge tone="problem">{texts.blocked}</StatusBadge>}
                    </div>
                  </TableCell>
                  <TableCell>
                    <RoleSelect
                      label={texts.changeRole(member.email)}
                      value={member.role}
                      disabled={fixed || member.blocked || setRole.isPending}
                      onChange={(role) => changeRole(member, role)}
                    />
                  </TableCell>
                  <TableCell className="text-muted-foreground max-sm:hidden">
                    {texts.methods[member.method]}
                  </TableCell>
                  <TableCell className="text-right tabular-nums max-sm:hidden">
                    {member.keys === null ? "—" : formatNumber(lang, member.keys)}
                  </TableCell>
                  <TableCell className="text-right">
                    {!fixed && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={texts.removeOne(member.email)}
                        onClick={() => ask({ member, role: null })}
                      >
                        {texts.remove}
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <Pager page={page} size={PAGE_SIZE} total={data.total} onPage={onPage} />
      <ConfirmDialog
        open={open}
        title={question.title(pending?.member.email ?? "")}
        description={question.description}
        confirm={question.confirm}
        cancel={texts.cancel}
        pending={setRole.isPending || remove.isPending}
        onConfirm={confirm}
        onClose={close}
      />
    </div>
  );
}
