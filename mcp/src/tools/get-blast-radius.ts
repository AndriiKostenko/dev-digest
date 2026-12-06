import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { BLAST_BUDGET_HINT, REPO_DATA_NOTICE, RESPONSE_BUDGET_CHARS, responseChars } from '../format.js';
import { GetBlastRadiusOutput } from './output-schemas.js';
import { prInput, prScoped, repoInput, runTool, toolResult, type ToolDeps } from './shared.js';

export const GET_BLAST_RADIUS_DESCRIPTION =
  "Show what a pull request's changes can affect, from DevDigest's repo index: changed symbols, their callers " +
  '(file:line), and the HTTP endpoints and cron jobs behind those callers. Read-only, no LLM cost. degraded=true ' +
  'means the index is incomplete; degraded_reason says why.';

const GetBlastRadiusInput = z.strictObject({
  repo: repoInput("Repository as 'owner/name'."),
  pr: prInput('Pull request number.'),
});
type GetBlastRadiusInput = z.output<typeof GetBlastRadiusInput>;

export function registerGetBlastRadius(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    'get_blast_radius',
    {
      title: 'Get DevDigest blast radius',
      description: GET_BLAST_RADIUS_DESCRIPTION,
      inputSchema: GetBlastRadiusInput,
      outputSchema: GetBlastRadiusOutput,
      annotations: { title: 'Get DevDigest blast radius', readOnlyHint: true, openWorldHint: false },
    },
    (args) => runTool('get_blast_radius', () => getBlastRadius(deps, args)),
  );
}

/** Passes the server's map through unchanged; grouping, attribution and degradation are the server's rules. */
async function getBlastRadius(deps: ToolDeps, args: GetBlastRadiusInput) {
  const repo = await deps.resolver.resolveRepo(args.repo);
  const pull = await deps.resolver.resolvePr(repo.id, repo.full_name, args.pr);
  const scope = { repoId: repo.id, repoFullName: repo.full_name, number: args.pr };
  // Same order as the PR page: open the PR first so its changed files are synced, otherwise a PR never opened in
  // the browser has no `pr_files` and the map comes back empty (`no_data`).
  const body = await prScoped(deps, scope, async () => {
    await deps.api.refreshPull(pull.id);
    return deps.api.getBlastRadius(pull.id);
  });

  const out: GetBlastRadiusOutput = { repo: repo.full_name, pr: args.pr, ...body, data_notice: REPO_DATA_NOTICE };
  const hint = blastHint({ degraded: body.degraded, empty: body.downstream.length === 0, pr: `${repo.full_name}#${args.pr}` });
  if (hint !== undefined) out.hint = hint;
  return toolResult(fitBlastBudget(out));
}

function blastHint(o: { degraded: boolean; empty: boolean; pr: string }): string | undefined {
  const parts: string[] = [];
  if (o.empty) parts.push(`No callers found for the changed symbols of ${o.pr}.`);
  if (o.degraded) parts.push('The repo index is incomplete, so callers may be missing; resync the repo in DevDigest to rebuild it.');
  return parts.length > 0 ? parts.join(' ') : undefined;
}

/**
 * Keeps the response within the mcp budget. `enforceBudget` only cuts findings/conventions, so the blast lists are
 * capped here: `changed_symbols` first (the symbols with callers are named again in `downstream`), then
 * `downstream` from the end (lowest-ranked groups last). Each cut list gets its own `truncated` entry.
 */
export function fitBlastBudget(out: GetBlastRadiusOutput, budget: number = RESPONSE_BUDGET_CHARS): GetBlastRadiusOutput {
  if (responseChars(out) <= budget) return out;
  const copy = structuredClone(out);
  const totals = { changed_symbols: copy.changed_symbols.length, downstream: copy.downstream.length };
  const truncated: NonNullable<GetBlastRadiusOutput['truncated']> = {};
  for (const key of ['changed_symbols', 'downstream'] as const) {
    const list: unknown[] = copy[key];
    while (list.length > 0 && responseChars({ ...copy, truncated }) > budget) {
      list.pop();
      truncated[key] = { shown: list.length, total: totals[key], hint: BLAST_BUDGET_HINT };
    }
  }
  copy.truncated = truncated;
  return copy;
}
