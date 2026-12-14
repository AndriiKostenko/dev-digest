"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel, Button } from "@devdigest/ui";
import { DiffViewer, pathsWithFindings, type DiffCommentApi, type DiffFindingApi } from "@/components/diff-viewer";
import { usePrComments, useCreatePrComment, usePrReviews, useFindingAction } from "@/lib/hooks/reviews";
import { useSmartDiff } from "@/lib/hooks/smart-diff";
import { notify } from "@/lib/toast";
import type { PrFile } from "@devdigest/shared";
import type { DiffOrder } from "./constants";
import { diffTotals, filesWithFindings, orderBySmartDiff, selectDiffFindings } from "./helpers";
import { RoleGroup } from "./_components/RoleGroup";
import { OrderToggle } from "./_components/OrderToggle";
import { s } from "./styles";

interface DiffTabProps {
  prId: string | null;
  filesCount: number;
  files: PrFile[];
  /** Inline commenting is offered only on open PRs (GitHub rejects otherwise). */
  canComment?: boolean;
  /** "owner/repo" and head SHA, for github.com links on finding cards. */
  repoFullName?: string | null;
  headSha?: string | null;
  /** The `file` query param: the file to expand, scroll to and outline (AC-22). */
  focusFile?: string | null;
}

export function DiffTab({ prId, filesCount, files, canComment, repoFullName, headSha, focusFile }: DiffTabProps) {
  const t = useTranslations("prReview");
  const { data: comments } = usePrComments(prId);
  const create = useCreatePrComment(prId);
  const { data: reviews } = usePrReviews(prId);
  const smartDiff = useSmartDiff(prId);
  const findingAction = useFindingAction();
  // Comments start hidden so the diff is clean by default — toggle to reveal.
  const [showComments, setShowComments] = React.useState(false);
  // Finding cards start visible (they are why the reviewer opened the diff); markers stay when hidden.
  const [showFindings, setShowFindings] = React.useState(true);
  const [order, setOrder] = React.useState<DiffOrder>("smart");

  const commentCount = comments?.length ?? 0;

  const commenting: DiffCommentApi = {
    comments: comments ?? [],
    canComment: !!canComment && !!prId,
    showComments,
    posting: create.isPending,
    onSubmit: async (input) => {
      try {
        const res = await create.mutateAsync(input);
        setShowComments(true); // a just-posted comment shouldn't stay hidden
        return res;
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Couldn't post the comment to GitHub.");
        throw err;
      }
    },
  };

  // Rule L, computed once here so dots, "● K" and inline cards agree in both orders (D5).
  const diffFindings = React.useMemo(() => selectDiffFindings(reviews ?? []), [reviews]);
  const flaggedPaths = React.useMemo(() => pathsWithFindings(diffFindings), [diffFindings]);
  const findings: DiffFindingApi = {
    findings: diffFindings,
    showFindings,
    onAction: (f, action) => findingAction.mutate({ findingId: f.id, action, prId: prId ?? undefined }),
    isPending: (id) => findingAction.isPending && findingAction.variables?.findingId === id,
    repoFullName,
    headSha,
  };

  // Without smart-diff data (loading, or the first fetch failed) show Original order (D7): the diff is
  // never blocked. A failed refetch keeps the last data, so the grouped view does not flip to flat.
  const smart = smartDiff.data;
  const groups = order === "smart" ? orderBySmartDiff(files, smart) : null;
  const totals = diffTotals(files);
  // Only a path of this PR is honoured; anything else renders as without the param (AC-23).
  const focusPath = focusFile && files.some((f) => f.path === focusFile) ? focusFile : null;

  // Scroll to the focused card once per focus request, after the smart-diff layout settles (the flat
  // fallback shows while it loads). Remounting a card (group collapsed and reopened, order switched)
  // keeps the outline but does not jump the viewport back.
  const sectionRef = React.useRef<HTMLElement>(null);
  const scrolledFor = React.useRef<string | null>(null);
  const layoutSettled = !smartDiff.isLoading;
  React.useEffect(() => {
    if (!focusPath) {
      scrolledFor.current = null;
      return;
    }
    if (!layoutSettled || scrolledFor.current === focusPath) return;
    scrolledFor.current = focusPath;
    sectionRef.current
      ?.querySelector('[aria-current="location"]')
      ?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [focusPath, layoutSettled]);

  return (
    <section ref={sectionRef}>
      <SectionLabel
        icon="Code"
        right={
          <div style={s.headerRight}>
            <span className="tnum" style={s.summary}>
              {t("smartDiff.summary", { files: filesCount, additions: totals.additions, deletions: totals.deletions })}
            </span>
            <OrderToggle value={order} onChange={setOrder} />
            {diffFindings.length > 0 && (
              <Button
                kind="ghost"
                size="sm"
                icon={showFindings ? "EyeOff" : "Eye"}
                aria-pressed={showFindings}
                onClick={() => setShowFindings((v) => !v)}
              >
                {t(showFindings ? "smartDiff.hideFindings" : "smartDiff.showFindings", { count: diffFindings.length })}
              </Button>
            )}
            {commentCount > 0 && (
              <Button
                kind="ghost"
                size="sm"
                icon={showComments ? "EyeOff" : "Eye"}
                onClick={() => setShowComments((v) => !v)}
              >
                {t(showComments ? "smartDiff.hideComments" : "smartDiff.showComments", { count: commentCount })}
              </Button>
            )}
          </div>
        }
      >
        {t("smartDiff.header")}
      </SectionLabel>
      {groups && groups.length > 0 ? (
        <div style={s.groups}>
          {groups.map((g) => (
            <RoleGroup
              key={g.role}
              role={g.role}
              files={g.files}
              filesWithFindings={filesWithFindings(g.files, flaggedPaths)}
              commenting={commenting}
              findings={findings}
              focusPath={focusPath}
            />
          ))}
        </div>
      ) : (
        <DiffViewer files={files} commenting={commenting} findings={findings} focusPath={focusPath} />
      )}
    </section>
  );
}
