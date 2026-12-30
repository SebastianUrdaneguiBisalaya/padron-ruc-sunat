"use client";

import { teamTexts } from "@peru-ruc-lookup/i18n/web/team";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@peru-ruc-lookup/ui/components/tabs";
import { parseAsInteger, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useCallback } from "react";

import { PageHeader } from "@/components/page-header";
import { useLang } from "@/providers/lang-provider";

import { InvitationList } from "./invitation-list";
import { InviteDialog } from "./invite-dialog";
import { MemberList } from "./member-list";

const tabs = ["people", "invitations"] as const;

const parsers = {
  tab: parseAsStringLiteral(tabs).withDefault("people"),
  page: parseAsInteger.withDefault(1),
};

interface TeamProps {
  /** The ID of who looks at the page. */
  memberId: string;
  /** Whether the deployment sends the invitations by email. */
  byEmail: boolean;
}

/** The people of the platform and the pending invitations, each in its tab. */
export function Team({ memberId, byEmail }: TeamProps) {
  const texts = teamTexts[useLang()];
  const [{ tab, page: asked }, setView] = useQueryStates(parsers, { history: "push" });
  const page = Math.max(1, asked);
  const setPage = useCallback((next: number) => void setView({ page: next }), [setView]);
  return (
    <>
      <PageHeader
        title={texts.title}
        description={texts.description}
        action={
          <InviteDialog
            byEmail={byEmail}
            onInvited={() => setView({ tab: "invitations", page: null })}
          />
        }
      />
      <Tabs value={tab} onValueChange={(next) => setView({ tab: next, page: null })}>
        <TabsList>
          {tabs.map((each) => (
            <TabsTrigger key={each} value={each} className="px-3">
              {texts.tabs[each]}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="people" className="pt-2">
          <MemberList memberId={memberId} page={page} onPage={setPage} />
        </TabsContent>
        <TabsContent value="invitations" className="pt-2">
          <InvitationList byEmail={byEmail} page={page} onPage={setPage} />
        </TabsContent>
      </Tabs>
    </>
  );
}
