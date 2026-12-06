/* SymbolRow — one changed symbol in the Blast radius tree: a toggle row with its caller
   count, and when expanded its callers (file:line links to GitHub) and the endpoint and
   cron chips behind them. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { DownstreamImpact } from "@devdigest/shared";
import { Badge, Icon, MonoLink } from "@devdigest/ui";
import { callerHref } from "../../helpers";
import { s } from "./styles";

interface SymbolRowProps {
  impact: DownstreamImpact;
  expanded: boolean;
  onToggle: () => void;
  repoFullName: string | null;
  headSha: string;
}

export function SymbolRow({ impact, expanded, onToggle, repoFullName, headSha }: SymbolRowProps) {
  const t = useTranslations("blast");
  const Chevron = expanded ? Icon.ChevronDown : Icon.ChevronRight;
  const hasChips = impact.endpoints_affected.length > 0 || impact.crons_affected.length > 0;

  return (
    <li style={s.row}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-label={t(expanded ? "collapse" : "expand", { symbol: impact.symbol })}
        onClick={onToggle}
        style={s.toggle(expanded)}
      >
        <Chevron size={14} style={s.muted} />
        <Icon.Code size={14} style={s.accent} />
        <span className="mono" style={s.symbol}>
          {impact.symbol}()
        </span>
        <span style={s.count}>{t("callerCount", { count: impact.callers.length })}</span>
      </button>

      {expanded && (
        <div style={s.body}>
          <ul style={s.callers}>
            {impact.callers.map((c, i) => {
              const href = callerHref(repoFullName, headSha, c.file, c.line);
              const label = `${c.file}:${c.line}`;
              return (
                <li key={`${i}-${label}`} style={s.caller}>
                  <span aria-hidden="true" style={s.tick} />
                  <Icon.CornerDownRight size={13} style={s.muted} />
                  <span title={`${c.name} · ${label}`} style={s.location}>
                    {href ? (
                      <MonoLink href={href}>{label}</MonoLink>
                    ) : (
                      <span className="mono" style={s.plainLocation}>
                        {label}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
          {hasChips && (
            <div style={s.chips}>
              {impact.endpoints_affected.length > 0 && (
                <ul aria-label={t("endpoints")} style={s.chipList}>
                  {impact.endpoints_affected.map((e) => (
                    <li key={e}>
                      <Badge icon="Globe" color="var(--accent-text)" bg="var(--accent-bg)" mono>
                        {e}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
              {impact.crons_affected.length > 0 && (
                <ul aria-label={t("crons")} style={s.chipList}>
                  {impact.crons_affected.map((c) => (
                    <li key={c}>
                      <Badge icon="Clock" color="var(--warn)" bg="var(--warn-bg)" mono>
                        {c}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  );
}
