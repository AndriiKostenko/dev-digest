import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  EvalCase,
  EvalCaseDraft,
  EvalCaseInput,
  EvalCompareQuery,
  EvalDashboard,
  EvalRunComparison,
  EvalRunDetail,
  EvalRunSummary,
  EvalRunsQuery,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { makeEvalModule } from './module.js';

/**
 * Eval pipeline (SPEC-05). HTTP ring: validate, resolve the workspace, call one
 * use case. Every route is workspace-scoped (404 for another workspace's ids).
 *   POST   /findings/:id/eval-case-draft  → draft from a judged finding, nothing stored (no body)
 *   GET    /agents/:id/eval-cases         → the agent's cases
 *   POST   /agents/:id/eval-cases         → 201 new case (409 duplicate source, 422 rules)
 *   GET    /eval-cases/:id · PUT /eval-cases/:id · DELETE /eval-cases/:id (204)
 *   POST   /agents/:id/eval-runs          → 202 running run (409 active, 422 no cases; no body)
 *   GET    /agents/:id/eval-runs?limit=   → history, newest first
 *   GET    /eval-runs/compare?base=&head= → comparison (422 different agents / unfinished)
 *   GET    /eval-runs/:id                 → run detail
 *   GET    /evals/dashboard               → agents with cases + recent runs
 */
export default async function evalRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { service } = makeEvalModule(app.container, app.log);

  app.post(
    '/findings/:id/eval-case-draft',
    { schema: { params: IdParams, response: { 200: EvalCaseDraft } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.draftFromFinding(workspaceId, req.params.id);
    },
  );

  app.get(
    '/agents/:id/eval-cases',
    { schema: { params: IdParams, response: { 200: z.array(EvalCase) } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.listCases(workspaceId, req.params.id);
    },
  );

  app.post(
    '/agents/:id/eval-cases',
    { schema: { params: IdParams, body: EvalCaseInput, response: { 201: EvalCase } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const created = await service.createCase(workspaceId, req.params.id, req.body);
      reply.status(201);
      return created;
    },
  );

  app.get(
    '/eval-cases/:id',
    { schema: { params: IdParams, response: { 200: EvalCase } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getCase(workspaceId, req.params.id);
    },
  );

  app.put(
    '/eval-cases/:id',
    { schema: { params: IdParams, body: EvalCaseInput, response: { 200: EvalCase } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.updateCase(workspaceId, req.params.id, req.body);
    },
  );

  app.delete(
    '/eval-cases/:id',
    { schema: { params: IdParams, response: { 204: z.null() } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      await service.deleteCase(workspaceId, req.params.id);
      return reply.status(204).send(null);
    },
  );

  // Each run makes one model call per case (server INSIGHTS: rate-limit every route that can reach a model).
  app.post(
    '/agents/:id/eval-runs',
    {
      schema: { params: IdParams, response: { 202: EvalRunSummary } },
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const run = await service.startRun(workspaceId, req.params.id);
      reply.status(202);
      return run;
    },
  );

  app.get(
    '/agents/:id/eval-runs',
    { schema: { params: IdParams, querystring: EvalRunsQuery, response: { 200: z.array(EvalRunSummary) } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.listRuns(workspaceId, req.params.id, req.query.limit);
    },
  );

  // Registered before `/eval-runs/:id`; find-my-way prefers the static segment either way.
  app.get(
    '/eval-runs/compare',
    { schema: { querystring: EvalCompareQuery, response: { 200: EvalRunComparison } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.compare(workspaceId, req.query.base, req.query.head);
    },
  );

  app.get(
    '/eval-runs/:id',
    { schema: { params: IdParams, response: { 200: EvalRunDetail } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getRun(workspaceId, req.params.id);
    },
  );

  app.get('/evals/dashboard', { schema: { response: { 200: EvalDashboard } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.dashboard(workspaceId);
  });
}
