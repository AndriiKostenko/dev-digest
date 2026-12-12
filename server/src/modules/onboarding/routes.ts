import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { OnboardingState } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { makeOnboardingModule } from './module.js';

/**
 * Onboarding tour (SPEC-03). HTTP ring: validate, resolve context, call one use case.
 *   GET  /repos/:id/onboarding           → stored tour or live skeleton, 0 LLM calls (404 not in workspace)
 *   POST /repos/:id/onboarding/generate  → one LLM call, single flight (404, 409 clone_missing, 502 model)
 * The POST takes no body.
 */
export default async function onboardingRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { service } = makeOnboardingModule(app.container, app.log);

  app.get(
    '/repos/:id/onboarding',
    { schema: { params: IdParams, response: { 200: OnboardingState } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.get(workspaceId, req.params.id);
    },
  );

  app.post(
    '/repos/:id/onboarding/generate',
    { schema: { params: IdParams, response: { 200: OnboardingState } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.generate(workspaceId, req.params.id);
    },
  );
}
