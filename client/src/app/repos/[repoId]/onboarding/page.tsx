import { OnboardingTourView } from "./_components/OnboardingTourView";

/* Route: /repos/:repoId/onboarding (Onboarding Tour, SPEC-03). Thin route entry; the tour page is
   colocated under _components/OnboardingTourView. */
export default function OnboardingTourPage() {
  return <OnboardingTourView />;
}
