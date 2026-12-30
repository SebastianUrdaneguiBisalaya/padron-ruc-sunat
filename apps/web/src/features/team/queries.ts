import type { Role } from "@peru-ruc-lookup/auth/roles";
import { teamTexts } from "@peru-ruc-lookup/i18n/web/team";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";

import { request } from "@/lib/request";
import { useLang } from "@/providers/lang-provider";

import { invitationsSchema, membersSchema } from "./schemas";
import type { Invite } from "./schemas";

const KEY = "team";

export function useMembers(page: number) {
  return useQuery({
    queryKey: [KEY, "members", page],
    queryFn: ({ signal }) =>
      request(`/team/members?page=${page}`, { schema: membersSchema, signal }),
    placeholderData: keepPreviousData,
  });
}

export function useInvitations(page: number) {
  return useQuery({
    queryKey: [KEY, "invitations", page],
    queryFn: ({ signal }) =>
      request(`/team/invitations?page=${page}`, { schema: invitationsSchema, signal }),
    placeholderData: keepPreviousData,
  });
}

/** An operation that changes the team. Even a failed one may have changed a part of it. */
function useChange<T>(success: string, change: (values: T) => Promise<unknown>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: change,
    meta: { success },
    onSettled: () => client.invalidateQueries({ queryKey: [KEY] }),
  });
}

const schema = z.undefined();

export function useInvite(byEmail: boolean) {
  const lang = useLang();
  const { sent, created } = teamTexts[lang].invite;
  return useChange(byEmail ? sent : created, (invite: Invite) =>
    request("/team/invitations", { method: "POST", body: { ...invite, lang }, schema }),
  );
}

export function useCancelInvitation() {
  return useChange(teamTexts[useLang()].cancelled, (id: string) =>
    request(`/team/invitations/${id}`, { method: "DELETE", schema }),
  );
}

export function useSetRole() {
  return useChange(teamTexts[useLang()].roleChanged, ({ id, role }: { id: string; role: Role }) =>
    request(`/team/members/${id}`, { method: "PATCH", body: { role }, schema }),
  );
}

export function useRemoveMember() {
  return useChange(teamTexts[useLang()].removed, (id: string) =>
    request(`/team/members/${id}`, { method: "DELETE", schema }),
  );
}
