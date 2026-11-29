import { describe, expect, it } from "vitest";
import { routes } from "../data/catalog";
import { deOpportunityCardPointsPolicy } from "../data/de-opportunity-card";
import { buildAssessment } from "./assessment";
import { resolvePublishedRoutes } from "./published-policies";

const berlinBefore = new Date("2026-12-31T22:59:00Z");
const berlinAfter = new Date("2026-12-31T23:01:00Z");
const germany = "de-opportunity-card";

describe("Opportunity Card points assessment coverage", () => {
  it("excludes the expired snapshot at Berlin midnight and reports expired coverage", () => {
    const before = buildAssessment({ availability: "available", routes }, berlinBefore);
    const after = buildAssessment({ availability: "available", routes }, berlinAfter);
    expect(before.dePointsCoverage).toBe("current");
    expect(before.policies[germany]?.policies).toContain(deOpportunityCardPointsPolicy);
    expect(after.localDates[germany]).toBe("2027-01-01");
    expect(after.dePointsCoverage).toBe("expired");
    expect(after.policies[germany]?.policies).not.toContain(deOpportunityCardPointsPolicy);
  });

  it("distinguishes missing publication and an unavailable approval store from expiry", () => {
    const unpublished = resolvePublishedRoutes(routes, []);
    const available = buildAssessment({ availability: "available", routes: unpublished }, berlinAfter);
    const unavailable = buildAssessment({ availability: "unavailable", routes: unpublished }, berlinAfter);
    expect(available.dePointsCoverage).toBe("unpublished");
    expect(unavailable.dePointsCoverage).toBe("unavailable");
    expect(available.policies[germany]).toBeUndefined();
    expect(unavailable.policies[germany]).toBeUndefined();
  });
});
