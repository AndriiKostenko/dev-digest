/* OnThisPage — left anchor list of the tour sections (AC-7, AC-8, AC-9). A click scrolls the
   section's card into view; the entry of the section scrolled to the top is highlighted. */
"use client";

import type { MouseEvent } from "react";
import { useTranslations } from "next-intl";
import { s } from "./styles";

export interface OnThisPageEntry {
  id: string;
  label: string;
}

export function OnThisPage({
  entries,
  activeId,
  onSelect,
}: {
  entries: readonly OnThisPageEntry[];
  activeId: string | null;
  /** Highlights the clicked entry at once, before the smooth scroll settles. */
  onSelect?: (id: string) => void;
}) {
  const t = useTranslations("onboarding.nav");

  const jump = (e: MouseEvent<HTMLAnchorElement>, id: string) => {
    e.preventDefault();
    onSelect?.(id);
    const el = document.getElementById(id);
    // `scrollIntoView` is missing in jsdom; the browser always has it.
    el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };

  return (
    <nav aria-label={t("label")} style={s.nav}>
      <div style={s.heading}>{t("label")}</div>
      <ol style={s.list}>
        {entries.map(({ id, label }) => {
          const active = id === activeId;
          return (
            <li key={id}>
              <a
                href={`#${id}`}
                onClick={(e) => jump(e, id)}
                aria-current={active ? "location" : undefined}
                style={active ? s.linkActive : s.link}
              >
                {label}
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
