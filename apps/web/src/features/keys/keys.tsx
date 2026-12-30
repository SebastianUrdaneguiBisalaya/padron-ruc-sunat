"use client";

import { keyTexts } from "@peru-ruc-lookup/i18n/web/keys";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@peru-ruc-lookup/ui/components/tabs";
import { parseAsInteger, parseAsString, parseAsStringLiteral, useQueryStates } from "nuqs";
import { useCallback } from "react";

import { Choice } from "@/components/choice";
import { PageHeader } from "@/components/page-header";
import { useLang } from "@/providers/lang-provider";

import { CreateDialog } from "./create-dialog";
import type { Access } from "./create-dialog";
import { KeyList, ClientList } from "./lists";
import { states, idSchema } from "./schemas";
import { UsageDialog } from "./usage-dialog";

const tabs = ["keys", "clients"] as const;
const parsers = {
  tab: parseAsStringLiteral(tabs).withDefault("keys"),
  page: parseAsInteger.withDefault(1),
  owner: parseAsString.withDefault("all"),
  state: parseAsStringLiteral(states).withDefault("all"),
  usage: parseAsString,
};

export function Keys({ role, owners }: Access) {
  const t = keyTexts[useLang()];
  const [{ tab, page: asked, owner, state, usage }, setView] = useQueryStates(parsers, {
    history: "push",
  });
  const page = Math.max(1, asked);
  const onPage = useCallback((next: number) => void setView({ page: next }), [setView]);
  const onOpen = useCallback((id: string) => void setView({ usage: id }), [setView]);
  const names = owners
    ? Object.fromEntries(owners.map((person) => [person.id, person.email]))
    : null;
  const query = new URLSearchParams({
    page: String(page),
    state,
    ...(owners && owner !== "all" && { owner }),
  });
  const props = { onPage, onOpen, page, query: query.toString() };
  return (
    <>
      <PageHeader
        title={t.title}
        description={t.description}
        action={<CreateDialog role={role} owners={owners} />}
      />
      <Tabs value={tab} onValueChange={(next) => setView({ tab: next, page: null })}>
        <div className="flex flex-wrap justify-between gap-3">
          <TabsList>
            {tabs.map((value) => (
              <TabsTrigger key={value} value={value} className="px-3">
                {t.tabs[value]}
              </TabsTrigger>
            ))}
          </TabsList>
          <div className="flex min-w-0 flex-wrap gap-2">
            {names && (
              <Choice
                label={t.owner}
                value={owner}
                options={["all", "general", ...Object.keys(names)]}
                names={{ all: t.all, general: t.general, ...names }}
                onChange={(next) => void setView({ owner: next, page: null })}
              />
            )}
            <Choice
              label={t.state}
              value={state}
              options={states}
              names={t.states}
              onChange={(next) => void setView({ state: next, page: null })}
            />
          </div>
        </div>
        <TabsContent value="keys" className="pt-2">
          <KeyList {...props} owners={owners} />
        </TabsContent>
        <TabsContent value="clients" className="pt-2">
          <ClientList {...props} />
        </TabsContent>
      </Tabs>
      {usage && idSchema.safeParse(usage).success && (
        <UsageDialog id={usage} close={() => void setView({ usage: null })} />
      )}
    </>
  );
}
