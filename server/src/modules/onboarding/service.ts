import type { OnboardingCloneState, OnboardingState, OnboardingTour, OnboardingTourStatus, Provider } from '@devdigest/shared';
import type { CloneRootReader } from '../../adapters/clone-root/index.js';
import { AppError, ExternalServiceError, NotFoundError } from '../../platform/errors.js';
import { FACT_BUDGET, MANIFEST_READ_MAX_BYTES, MAX_TOKENS, SCHEMA_NAME, TIMEOUT_MS } from './constants.js';
import {
  OnboardingDraft,
  buildPromptFacts,
  buildSkeletonSections,
  deriveStatus,
  fitFactsToBudget,
  groundDraft,
  manifestsToRead,
  skeletonTour,
  toCoverage,
  type ManifestFile,
  type RootEntry,
  type TourInput,
} from './domain.js';
import type {
  LlmFactory,
  Logger,
  ModelResolver,
  OnboardingIndexReader,
  OnboardingRepo,
  OnboardingRepository,
  SystemPrompt,
  TokenCounter,
} from './ports.js';

/** Narrow dependencies: only what these use cases call. Built in module.ts. */
export interface OnboardingServiceDeps {
  repo: OnboardingRepository;
  index: OnboardingIndexReader;
  cloneRoot: CloneRootReader;
  tokenizer: TokenCounter;
  llm: LlmFactory;
  resolveModel: ModelResolver;
  systemPrompt: SystemPrompt;
  log: Logger;
  /** Clock, for `generated_at` and `durationMs`. */
  now?: () => Date;
}

/**
 * Application ring: the onboarding tour (SPEC-03). `get` reads the stored tour
 * or builds the live skeleton, with no model call. `generate` builds the facts,
 * makes exactly one structured model call, grounds the draft and replaces the
 * stored tour; concurrent generations of one repo share a single flight.
 */
export class OnboardingService {
  /** Running generations by repo id. Holds the promise returned by `.finally(cleanup)` (R6). */
  private readonly inFlight = new Map<string, Promise<OnboardingState>>();

  constructor(private readonly deps: OnboardingServiceDeps) {}

  /** GET /repos/:id/onboarding: zero model calls, no clone walk (AC-12, AC-13, R4). */
  async get(workspaceId: string, repoId: string): Promise<OnboardingState> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const [clone, coverage, stored] = await Promise.all([
      this.cloneState(workspaceId, repo),
      this.deps.index.getIndexCoverage(repo.id),
      this.deps.repo.getTour(repo.id),
    ]);
    const current = coverage.lastIndexedSha;
    if (stored) return { clone, stored: true, tour: stored, current_indexed_commit: current };
    const input = await this.collectInput(repo, clone === 'ready');
    const tour = skeletonTour(buildSkeletonSections(input), coverage, 'none');
    return { clone, stored: false, tour, current_indexed_commit: current };
  }

  /** POST /repos/:id/onboarding/generate (AC-17, AC-20, AC-21, AC-23, AC-43). */
  async generate(workspaceId: string, repoId: string): Promise<OnboardingState> {
    const repo = await this.requireRepo(workspaceId, repoId);
    if (!(await this.hasClone(repo))) {
      throw new AppError('clone_missing', 'The repository has no clone yet. Resync it, then generate the tour.');
    }
    const running = this.inFlight.get(repo.id);
    if (running) return running;
    const p = this.runGeneration(workspaceId, repo).finally(() => this.inFlight.delete(repo.id));
    this.inFlight.set(repo.id, p);
    return p;
  }

  // -------------------------------------------------------------- internals

  private now(): Date {
    return this.deps.now ? this.deps.now() : new Date();
  }

  private async requireRepo(workspaceId: string, repoId: string): Promise<OnboardingRepo> {
    const repo = await this.deps.repo.findRepo(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repo not found');
    return repo;
  }

  private async hasClone(repo: OnboardingRepo): Promise<boolean> {
    return repo.clonePath !== null && (await this.deps.cloneRoot.exists(repo.clonePath));
  }

  private async cloneState(workspaceId: string, repo: OnboardingRepo): Promise<OnboardingCloneState> {
    if (await this.hasClone(repo)) return 'ready';
    return (await this.deps.repo.cloneJobActive(workspaceId, repo.id)) ? 'cloning' : 'missing';
  }

  /** Root listing, allowlisted manifests and ranked files. Without a clone only the index is read. */
  private async collectInput(repo: OnboardingRepo, cloneReady: boolean): Promise<TourInput> {
    const ranked = await this.deps.index.getRankedFiles(repo.id);
    let root: RootEntry[] = [];
    const manifests: ManifestFile[] = [];
    if (cloneReady && repo.clonePath !== null) {
      const clonePath = repo.clonePath;
      root = await this.deps.cloneRoot.listRoot(clonePath);
      const names = manifestsToRead(root);
      const texts = await Promise.all(names.map((n) => this.deps.cloneRoot.read(clonePath, n, MANIFEST_READ_MAX_BYTES)));
      names.forEach((name, i) => {
        const text = texts[i];
        if (text !== null && text !== undefined) manifests.push({ name, text });
      });
    }
    return { repoFullName: repo.fullName, root, manifests, ranked };
  }

  /**
   * One generation. Writes exactly one `onboarding generated` line, success or
   * not (AC-25, R5); joined callers write nothing because they share this promise.
   */
  private async runGeneration(workspaceId: string, repo: OnboardingRepo): Promise<OnboardingState> {
    const started = this.now().getTime();
    let provider: Provider | null = null;
    let model: string | null = null;
    let llmCalls = 0;
    let tokensIn: number | null = null;
    let tokensOut: number | null = null;
    let costUsd: number | null = null;
    let tourStatus: OnboardingTourStatus = 'unavailable';
    let droppedItems = 0;

    try {
      const choice = await this.deps.resolveModel(workspaceId);
      provider = choice.provider;
      model = choice.model;

      // The only place that may walk the clone to recount coverage (R4).
      const coverage = await this.deps.index.getIndexCoverage(repo.id, { recount: true });
      const input = await this.collectInput(repo, true);
      const skeleton = buildSkeletonSections(input);
      const facts = buildPromptFacts(input, skeleton, toCoverage(coverage));
      const system = await this.deps.systemPrompt();
      const fitted = fitFactsToBudget(system, facts, (t) => this.deps.tokenizer.count(t), FACT_BUDGET);
      droppedItems = fitted.dropped;

      let result;
      try {
        const llm = await this.deps.llm(choice.provider);
        llmCalls = 1;
        result = await llm.completeStructured({
          model: choice.model,
          schema: OnboardingDraft,
          schemaName: SCHEMA_NAME,
          messages: fitted.messages,
          maxTokens: MAX_TOKENS,
          timeoutMs: TIMEOUT_MS,
          maxRetries: 0,
        });
      } catch (err) {
        this.deps.log.warn(
          { repoId: repo.id, provider: choice.provider, model: choice.model, err: (err as Error).name },
          'onboarding: model call failed',
        );
        // AC-23, AC-24: the stored tour stays as it is; the client gets the skeleton in `details`.
        throw new ExternalServiceError(
          `The onboarding model (${choice.provider}/${choice.model}) did not return a valid answer. Showing facts only; try again or pick another model in Settings → Feature Models.`,
          {
            provider: choice.provider,
            model: choice.model,
            tour: skeletonTour(skeleton, coverage, 'failed'),
          },
        );
      }
      model = result.model || choice.model;
      tokensIn = result.tokensIn;
      tokensOut = result.tokensOut;
      costUsd = result.costUsd;

      const known = {
        indexed: new Set(input.ranked.map((f) => f.path)),
        root: new Set(input.root.map((e) => e.name)),
      };
      const grounded = groundDraft(skeleton, result.data, known);
      const { status, reasons } = deriveStatus(coverage, 'ok');
      const tour: OnboardingTour = {
        status,
        reasons,
        coverage: toCoverage(coverage),
        indexed_commit: coverage.lastIndexedSha,
        generated_at: this.now().toISOString(),
        dropped_items: fitted.dropped + grounded.dropped,
        sections: grounded.sections,
      };
      tourStatus = tour.status;
      droppedItems = tour.dropped_items;

      // False when the repo was deleted meanwhile (FK): nothing is stored.
      const saved = await this.deps.repo.saveTour(repo.id, tour);
      return { clone: 'ready', stored: saved, tour, current_indexed_commit: coverage.lastIndexedSha };
    } finally {
      this.deps.log.info(
        {
          repoId: repo.id,
          provider,
          model,
          llmCalls,
          tokensIn,
          tokensOut,
          costUsd,
          durationMs: this.now().getTime() - started,
          tourStatus,
          droppedItems,
        },
        'onboarding generated',
      );
    }
  }
}
