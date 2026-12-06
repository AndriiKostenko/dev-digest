import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { DATA_NOTICE, enforceBudget } from '../format.js';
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

  const out: GetBlastRadiusOutput = { repo: repo.full_name, pr: args.pr, ...body, data_notice: DATA_NOTICE };
  const hint = blastHint(body.degraded, body.downstream.length === 0, `${repo.full_name}#${args.pr}`);
  if (hint !== undefined) out.hint = hint;
  return toolResult(enforceBudget(out));
}

function blastHint(degraded: boolean, empty: boolean, pr: string): string | undefined {
  const parts: string[] = [];
  if (empty) parts.push(`No callers found for the changed symbols of ${pr}.`);
  if (degraded) parts.push('The repo index is incomplete, so callers may be missing; resync the repo in DevDigest to rebuild it.');
  return parts.length > 0 ? parts.join(' ') : undefined;
}
