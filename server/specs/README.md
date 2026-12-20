# server specs

Written specifications for this module (one file per feature or milestone, e.g. `M1-run-cost-badge.md`).
Read the relevant spec before implementing a feature; update it when behavior changes.

## Cross-module specs
- SPEC-03 Onboarding Generator: [docs/specs/SPEC-03-onboarding-generator.md](../../docs/specs/SPEC-03-onboarding-generator.md)
  (new `modules/onboarding`, `OnboardingTour` contract, repo-intel index stats read).
- SPEC-04 PR Brief: [docs/specs/SPEC-04-pr-brief.md](../../docs/specs/SPEC-04-pr-brief.md) (new modules/brief, GET/POST /pulls/:id/brief, PrBrief contract reshaped, pr_brief cache).
- SPEC-05 Eval Pipeline: [docs/specs/SPEC-05-eval-pipeline.md](../../docs/specs/SPEC-05-eval-pipeline.md) (eval cases from findings, frozen-snapshot eval runs, mechanical scoring, eval_runs reshaped + eval_run_results, verify:l06).
