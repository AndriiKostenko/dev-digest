/* BriefFileRef — a file named by the PR brief (risk ref or review focus item). A changed file
   opens it on Files changed (AC-20/AC-21); any other file (a blast-radius caller) links to
   GitHub at the PR head (AC-24), or is plain text when the repo is unknown (AC-25). Native
   <button>/<a> elements, so Tab reaches them and Enter activates them (AC-26). */
"use client";

import React from "react";
import { githubBlobUrl } from "@/lib/github-urls";
import { s } from "./styles";

export interface BriefFileRefProps {
  path: string;
  line?: number;
  /** Paths of the PR's changed files. */
  changedFiles: ReadonlySet<string>;
  /** `owner/name`, or null while the repository is not loaded. */
  repoFullName: string | null;
  headSha: string;
  onOpenFile: (path: string) => void;
}

export function BriefFileRef({ path, line, changedFiles, repoFullName, headSha, onOpenFile }: BriefFileRefProps) {
  const label = line != null ? `${path}:${line}` : path;

  if (changedFiles.has(path)) {
    return (
      <button type="button" style={s.button} onClick={() => onOpenFile(path)}>
        {label}
      </button>
    );
  }

  if (repoFullName) {
    return (
      <a
        href={githubBlobUrl(repoFullName, headSha, path, line)}
        target="_blank"
        rel="noopener noreferrer"
        style={s.link}
      >
        {label}
      </a>
    );
  }

  return <span style={s.text}>{label}</span>;
}
