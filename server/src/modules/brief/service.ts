import type { BlastRadius, BriefInput, PrBrief, PrBriefResponse, PrIntentRecord, Provider, SmartDiff } from '@devdigest/shared';
import { buildBriefPrompt, fitBriefFacts, generateBrief, type GenerateBriefResult } from '@devdigest/reviewer-core';
import { ExternalServiceError, NotFoundError } from '../../platform/errors.js';
import { FACT_BUDGET, TIMEOUT_MS, briefFailureMessage } from './constants.js';
import {
  baseInputs,
  blastCallers,
  buildCallerSets,
  buildChangedRanges,
  capBrief,
  inputStatuses,
  isStale,
  mergeCuts,
  toPromptInput,
  validateGeneration,
} from './domain.js';
import type {
  BriefBlastReader,
  BriefIntentReader,
  BriefPull,
  BriefRepository,
  BriefSmartDiffReader,
  BriefSpecsReader,
  LlmFactory,
  Logger,
  ModelResolver,
  TokenCounter,
} from './ports.js';

/** Narrow dependencies: only what these use cases call. Built in module.ts. */
export interface BriefServiceDeps {
  repo: BriefRepository;
  intent: BriefIntentReader;
  blast: BriefBlastReader;
  smartDiff: BriefSmartDiffReader;
  specs: BriefSpecsReader;
  tokenizer: TokenCounter;
  llm: LlmFactory;
  resolveModel: ModelResolver;
  log: Logger;
  /** Clock, for `generated_at` and `durationMs`. */
  now?: () => Date;
}

/**
 * Application ring: the PR brief (SPEC-04). `get` reads the stored brief with no
 * model call (AC-27). `generate` gathers the facts other modules already hold,
 * makes exactly one structured model call with a 60 s abort (AC-31, AC-43),
 * validates and caps the answer (AC-37–AC-40) and replaces the stored brief.
 * Concurrent generations of one PR share a single flight (AC-44).
 */
export class BriefService {
  /** Running generations by PR id. Holds the promise returned by `.finally(cleanup)`. */
  private readonly inFlight = new Map<string, Promise<PrBriefResponse>>();

  constructor(private readonly deps: BriefServiceDeps) {}

  /** GET /pulls/:id/brief (AC-27, AC-28, AC-29). */
  async get(workspaceId: string, prId: string): Promise<PrBriefResponse> {
    const pull = await this.requirePull(workspaceId, prId);
    const brief = await this.deps.repo.getBrief(pull.id);
    return {
      brief,
      stale: brief ? isStale(brief.head_sha, pull.headSha) : false,
      current_head_sha: pull.headSha,
    };
  }

  /** POST /pulls/:id/brief (AC-28, AC-30, AC-41, AC-42, AC-44). */
  async generate(workspaceId: string, prId: string): Promise<PrBriefResponse> {
    const pull = await this.requirePull(workspaceId, prId);
    const running = this.inFlight.get(pull.id);
    if (running) return running;
    const p = this.runGeneration(workspaceId, pull).finally(() => this.inFlight.delete(pull.id));
    this.inFlight.set(pull.id, p);
    return p;
  }

  // -------------------------------------------------------------- internals

  private now(): Date {
    return this.deps.now ? this.deps.now() : new Date();
  }

  /** X3: 404 for a PR outside the caller's workspace, on both routes. */
  private async requirePull(workspaceId: string, prId: string): Promise<BriefPull> {
    const pull = await this.deps.repo.findPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    return pull;
  }

  /** A failed optional source becomes a `missing` input, never a failed brief. */
  private async optional<T>(kind: string, prId: string, read: () => Promise<T>): Promise<T | null> {
    try {
      return await read();
    } catch (err) {
      this.deps.log.warn({ prId, input: kind, err: (err as Error).name }, 'brief: input unavailable');
      return null;
    }
  }

  private async gather(workspaceId: string, pull: BriefPull) {
    const [files, intentRes, blast, smartDiff, specs] = await Promise.all([
      this.deps.repo.listFiles(pull.id),
      this.optional('intent', pull.id, () => this.deps.intent.get(workspaceId, pull.id)),
      this.optional<BlastRadius>('blast', pull.id, () => this.deps.blast.get(workspaceId, pull.id)),
      this.optional<SmartDiff>('smart_diff', pull.id, () => this.deps.smartDiff.get(workspaceId, pull.id)),
      this.optional('specs', pull.id, () => this.deps.specs.forBrief(workspaceId, pull.clonePath)),
    ]);
    const intent: PrIntentRecord | null = intentRes?.intent ?? null;
    return { files, intent, intentFailed: intentRes === null, blast, smartDiff, specs };
  }

  /**
   * One generation. Writes exactly one `brief generated` line, success or not
   * (AC-45, X4); joined callers write nothing because they share this promise.
   */
  private async runGeneration(workspaceId: string, pull: BriefPull): Promise<PrBriefResponse> {
    const started = this.now().getTime();
    let provider: Provider | null = null;
    let model: string | null = null;
    let tokensIn: number | null = null;
    let tokensOut: number | null = null;
    let costUsd: number | null = null;
    let attempts = 0;
    let inputs: BriefInput[] = [];
    let dropped: PrBrief['dropped'] | null = null;

    try {
      const choice = await this.deps.resolveModel(workspaceId);
      provider = choice.provider;
      model = choice.model;

      const g = await this.gather(workspaceId, pull);
      const promptInput = toPromptInput({
        title: pull.title,
        description: pull.body,
        files: g.files,
        intent: g.intent,
        blast: g.blast,
        smartDiff: g.smartDiff,
        specs: g.specs?.docs ?? [],
      });
      const fitted = fitBriefFacts(promptInput, (t) => this.deps.tokenizer.count(t), FACT_BUDGET);
      inputs = mergeCuts(
        baseInputs({
          headSha: pull.headSha,
          description: pull.body,
          fileCount: g.files.length,
          intent: g.intent,
          intentFailed: g.intentFailed,
          blast: g.blast,
          smartDiff: g.smartDiff,
          specs: g.specs
            ? { count: g.specs.docs.length, missingReason: g.specs.missingReason }
            : { count: 0, missingReason: null },
        }),
        fitted,
      );
      const { messages } = buildBriefPrompt(fitted.input);

      // A configuration error (missing key) surfaces as it is, not as a model failure.
      const llm = await this.deps.llm(choice.provider);
      let result: GenerateBriefResult;
      try {
        result = await generateBrief({ llm, model: choice.model, messages, timeoutMs: TIMEOUT_MS });
      } catch (err) {
        this.deps.log.warn(
          { prId: pull.id, provider: choice.provider, model: choice.model, err: (err as Error).name },
          'brief: model call failed',
        );
        // AC-42, AC-43: nothing is saved; the stored brief stays as it is.
        throw new ExternalServiceError(briefFailureMessage(choice.provider, choice.model), {
          provider: choice.provider,
          model: choice.model,
        });
      }
      model = result.model || choice.model;
      tokensIn = result.tokensIn;
      tokensOut = result.tokensOut;
      costUsd = result.costUsd;
      attempts = result.attempts;

      // Validation runs against the full file and caller lists, not the budget-cut prompt.
      const validated = capBrief(
        validateGeneration(result.data, {
          changedRanges: buildChangedRanges(g.files),
          ...buildCallerSets(blastCallers(g.blast)),
        }),
      );
      dropped = validated.dropped;
      const brief: PrBrief = {
        head_sha: pull.headSha,
        generated_at: this.now().toISOString(),
        provider: choice.provider,
        model,
        summary: validated.summary,
        risks: validated.risks,
        review_focus: validated.review_focus,
        inputs,
        dropped: validated.dropped,
      };
      await this.deps.repo.saveBrief(pull.id, brief);
      return { brief, stale: false, current_head_sha: pull.headSha };
    } finally {
      this.deps.log.info(
        {
          prId: pull.id,
          provider,
          model,
          tokensIn,
          tokensOut,
          costUsd,
          attempts,
          durationMs: this.now().getTime() - started,
          inputs: inputStatuses(inputs),
          dropped,
        },
        'brief generated',
      );
    }
  }
}
