import { assessmentDate } from "../data/assessment-date";
import { routes, type Route } from "../data/catalog";
import { deOpportunityCardPointsPolicy, dePointsFundingEnd } from "../data/de-opportunity-card";
import { evaluatePolicy, type Policy } from "../domain/policy";
import { loadPublishedRoutes } from "./published-policies";

export type DePointsCoverage = "current" | "expired" | "unpublished" | "unavailable";

export type Assessment = {
  availability: "available" | "unavailable";
  asOf: string;
  dePointsCoverage: DePointsCoverage;
  localDates: Readonly<Record<string, string>>;
  policies: Readonly<Partial<Record<string, Pick<Route, "policy" | "policies">>>>;
};

export async function loadAssessment(): Promise<Assessment> {
  return buildAssessment(await loadPublishedRoutes(routes), new Date());
}

export function buildAssessment(publication: Awaited<ReturnType<typeof loadPublishedRoutes>>, now: Date): Assessment {
  const asOf = assessmentDate(now);
  const localDates: Record<string, string> = {};
  const policies: Record<string, Pick<Route, "policy" | "policies">> = {};

  let dePointsCoverage: DePointsCoverage = publication.availability === "available" ? "unpublished" : "unavailable";

  for (const route of publication.routes) {
    const localDate = route.policyTimeZone ? assessmentDate(now, route.policyTimeZone) : asOf;
    if (route.policyTimeZone) localDates[route.id] = localDate;
    const isUsable = (policy: Policy) => evaluatePolicy(policy, {}, localDate).coverageIssue === null;
    const policy = route.policy && isUsable(route.policy) ? route.policy : undefined;
    const variants = route.policies?.filter(isUsable);
    if (policy || variants?.length) policies[route.id] = { policy, policies: variants };

    if (route.id === "de-opportunity-card" && publication.availability === "available") {
      const publishedPoints = route.policies?.find(({ id }) => id === deOpportunityCardPointsPolicy.id);
      if (publishedPoints) {
        dePointsCoverage = isUsable(publishedPoints) ? "current" : localDate >= dePointsFundingEnd ? "expired" : "unavailable";
      }
    }
  }

  return { availability: publication.availability, asOf, dePointsCoverage, localDates, policies };
}
