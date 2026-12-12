/* FirstTasksSection — up to 5 starter tasks from the generated tour, each with a title, a one-line
   description and the indexed paths it touches (AC-63). While the tour is a skeleton: "First
   tasks need a generated tour" with a Generate action (AC-64). */
"use client";

import { useTranslations } from "next-intl";
import type { OnboardingFirstTask } from "@devdigest/shared";
import { Button } from "@devdigest/ui";
import { s } from "./styles";

export interface FirstTasksSectionProps {
  tasks: readonly OnboardingFirstTask[];
  skeleton: boolean;
  generating: boolean;
  onGenerate: () => void;
}

export function FirstTasksSection({ tasks, skeleton, generating, onGenerate }: FirstTasksSectionProps) {
  const t = useTranslations("onboarding.tasks");

  if (skeleton) {
    return (
      <div style={s.needsTour}>
        <p style={s.muted}>{t("needsTour")}</p>
        <Button kind="primary" size="sm" icon="Sparkles" onClick={onGenerate} loading={generating} disabled={generating}>
          {t("generate")}
        </Button>
      </div>
    );
  }

  if (tasks.length === 0) return <p style={s.muted}>{t("empty")}</p>;

  return (
    <ul style={s.list}>
      {tasks.map((task) => (
        <li key={task.title} style={s.task}>
          <div style={s.title}>{task.title}</div>
          <div style={s.description}>{task.description}</div>
          {task.paths.length > 0 && (
            <div style={s.paths}>
              <span style={s.touches}>{t("touches")}</span>
              {task.paths.map((p) => (
                <code key={p} className="mono" style={s.chip}>
                  {p}
                </code>
              ))}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
