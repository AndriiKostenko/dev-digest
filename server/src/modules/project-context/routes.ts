import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ContextAttachments,
  ContextDocument,
  ContextDocumentList,
  ContextPathQuery,
  ContextUsage,
  SaveContextAttachments,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { makeProjectContextModule } from './module.js';

/**
 * Project Context (SPEC-01). HTTP ring: validate, resolve context, call one use case.
 * Zod checks only shape and length; path rules are domain errors (400).
 *   GET /repos/:id/context             → documents in the repo clone (409 clone_not_ready)
 *   GET /repos/:id/context/file?path=  → one document with its content
 *   GET /context/usage?path=           → distinct agents using the path
 *   GET|PUT /agents/:id/context        → the agent's ordered attached paths
 *   GET|PUT /skills/:id/context        → the skill's ordered attached paths
 */
export default async function projectContextRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const { service } = makeProjectContextModule(app.container);

  app.get(
    '/repos/:id/context',
    { schema: { params: IdParams, response: { 200: ContextDocumentList } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.listDocuments(workspaceId, req.params.id);
    },
  );

  app.get(
    '/repos/:id/context/file',
    { schema: { params: IdParams, querystring: ContextPathQuery, response: { 200: ContextDocument } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.readDocument(workspaceId, req.params.id, req.query.path);
    },
  );

  app.get(
    '/context/usage',
    { schema: { querystring: ContextPathQuery, response: { 200: ContextUsage } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.usage(workspaceId, req.query.path);
    },
  );

  app.get(
    '/agents/:id/context',
    { schema: { params: IdParams, response: { 200: ContextAttachments } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getAgentAttachments(workspaceId, req.params.id);
    },
  );

  app.put(
    '/agents/:id/context',
    { schema: { params: IdParams, body: SaveContextAttachments, response: { 200: ContextAttachments } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.saveAgentAttachments(workspaceId, req.params.id, req.body);
    },
  );

  app.get(
    '/skills/:id/context',
    { schema: { params: IdParams, response: { 200: ContextAttachments } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.getSkillAttachments(workspaceId, req.params.id);
    },
  );

  app.put(
    '/skills/:id/context',
    { schema: { params: IdParams, body: SaveContextAttachments, response: { 200: ContextAttachments } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.saveSkillAttachments(workspaceId, req.params.id, req.body);
    },
  );
}
