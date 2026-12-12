/* SectionCard — one collapsible tour section: icon, title and chevron in a header button,
   expanded on load (AC-10, AC-11, NFR-4). `id` is the "On this page" anchor target. */
"use client";

import { useId, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Icon, type IconName } from "@devdigest/ui";
import { s } from "./styles";

export interface SectionCardProps {
  id: string;
  icon: IconName;
  title: string;
  /** Short note shown above the body (e.g. how the reading path is ranked). Kept out of the
      header button so the button's accessible name stays the title. */
  note?: string;
  children: ReactNode;
}

export function SectionCard({ id, icon, title, note, children }: SectionCardProps) {
  const t = useTranslations("onboarding.card");
  const [expanded, setExpanded] = useState(true);
  const bodyId = useId();
  const headingId = `${id}-title`;
  const SectionIcon = Icon[icon];
  const Chevron = expanded ? Icon.ChevronDown : Icon.ChevronRight;

  return (
    <section id={id} aria-labelledby={headingId} style={s.card}>
      <h2 style={s.heading}>
        <button
          type="button"
          id={headingId}
          aria-expanded={expanded}
          aria-controls={bodyId}
          title={expanded ? t("collapse", { title }) : t("expand", { title })}
          onClick={() => setExpanded((v) => !v)}
          style={s.toggle}
        >
          <SectionIcon size={16} aria-hidden="true" style={s.icon} />
          <span style={s.title}>{title}</span>
          <Chevron size={16} aria-hidden="true" style={s.chevron} />
        </button>
      </h2>
      <div id={bodyId} hidden={!expanded} style={s.body}>
        {note && <p style={s.note}>{note}</p>}
        {children}
      </div>
    </section>
  );
}
