/* ArchitectureSection — detected stack and top-level folders (AC-45, AC-46), the model's prose
   with repo paths as chips (AC-47) and the Mermaid diagram, hidden when invalid (AC-48, AC-49).
   The prose is untrusted model output (NFR-6): only p, strong, em, code and lists render; links,
   images and raw HTML never do (review amendment R3). */
"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import { useTranslations } from "next-intl";
import type { OnboardingArchitecture } from "@devdigest/shared";
import { MermaidDiagram } from "@/components/mermaid-diagram";
import { looksLikeMermaid } from "@/lib/mermaid";
import { chipPaths } from "./helpers";
import { s } from "./styles";

/** The only Markdown elements the prose may produce; anything else is unwrapped to its text. */
const PROSE_ELEMENTS = ["p", "strong", "em", "code", "ul", "ol", "li"];

const PROSE_COMPONENTS: Components = {
  code: ({ children }) => (
    <code className="mono" style={s.chip}>
      {children}
    </code>
  ),
};

export interface ArchitectureSectionProps {
  architecture: OnboardingArchitecture;
  /** Repo paths the tour names; occurrences in the prose become chips. */
  knownPaths: readonly string[];
}

export function ArchitectureSection({ architecture, knownPaths }: ArchitectureSectionProps) {
  const t = useTranslations("onboarding.architecture");
  const { stack, folders, prose, diagram } = architecture;
  const list = (items: readonly string[]) => (items.length > 0 ? items.join(", ") : t("none"));

  return (
    <div style={s.root}>
      <div>
        <h3 style={s.subheading}>{t("stack")}</h3>
        <dl style={s.stack}>
          <dt style={s.term}>{t("languages")}</dt>
          <dd style={s.value}>{list(stack.languages)}</dd>
          <dt style={s.term}>{t("frameworks")}</dt>
          <dd style={s.value}>{list(stack.frameworks)}</dd>
          <dt style={s.term}>{t("packageManager")}</dt>
          <dd style={s.value}>{stack.package_manager ?? t("none")}</dd>
          <dt style={s.term}>{t("services")}</dt>
          <dd style={s.value}>{list(stack.services)}</dd>
        </dl>
      </div>

      <div>
        <h3 style={s.subheading}>{t("folders")}</h3>
        {folders.length > 0 ? (
          <ul style={s.folders}>
            {folders.map((f) => (
              <li key={f.path} style={s.folder}>
                <span className="mono" style={s.folderPath}>
                  {f.path}
                </span>
                <span style={s.folderCount}>{t("folderFiles", { count: f.files })}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p style={s.muted}>{t("noFolders")}</p>
        )}
      </div>

      {prose && (
        <div style={s.prose} data-testid="onboarding-prose">
          <ReactMarkdown
            allowedElements={PROSE_ELEMENTS}
            unwrapDisallowed
            skipHtml
            components={PROSE_COMPONENTS}
          >
            {chipPaths(prose, knownPaths)}
          </ReactMarkdown>
        </div>
      )}

      {diagram && looksLikeMermaid(diagram) && (
        <figure aria-label={t("diagram")} style={s.diagram}>
          <MermaidDiagram chart={diagram} />
        </figure>
      )}
    </div>
  );
}
