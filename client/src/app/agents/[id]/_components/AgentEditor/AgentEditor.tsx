/* AgentEditor — agent editor tabs: Config (model + system prompt), Skills (linked
   skills, in prompt order), Context, Evals (regression set, SPEC-05) and Stats
   (30-day performance + run history). A later milestone adds CI. Tab state lives in ?tab=. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Tabs } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import { ConfigTab } from "./_components/ConfigTab";
import { ContextTab } from "./_components/ContextTab";
import { EvalsTab } from "./_components/EvalsTab";
import { SkillsTab } from "./_components/SkillsTab";
import { StatsTab } from "./_components/StatsTab";
import { TABS } from "./constants";
import { s } from "./styles";

export function AgentEditor({ agent, tab, onTab }: { agent: Agent; tab: string; onTab: (t: string) => void }) {
  const t = useTranslations("agents");
  const tabs = TABS.map((tb) => ({ key: tb.key, label: t(tb.labelKey), icon: tb.icon }));
  return (
    <div style={s.wrap}>
      <div style={s.tabsBar}>
        <Tabs tabs={tabs} value={tab} onChange={onTab} pad="0 24px" />
      </div>
      <div style={s.body}>
        <TabBody agent={agent} tab={tab} />
      </div>
    </div>
  );
}

function TabBody({ agent, tab }: { agent: Agent; tab: string }) {
  switch (tab) {
    case "skills":
      return <SkillsTab agent={agent} />;
    case "context":
      return <ContextTab agent={agent} />;
    case "evals":
      return <EvalsTab agent={agent} />;
    case "stats":
      return <StatsTab agent={agent} />;
    default:
      return <ConfigTab agent={agent} />;
  }
}
