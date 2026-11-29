import { describe, expect, it } from "vitest";
import { routes } from "../data/catalog";
import { deOpportunityCardPointsPolicy } from "../data/de-opportunity-card";
import { evaluatePolicy } from "../domain/policy";
import { getRuleQuestionGroups, readDeDisplayContext, readProfile } from "./profile-questions";

const opportunityCard = routes.find(({ id }) => id === "de-opportunity-card")!;
const withoutPolicies = { ...opportunityCard, policy: undefined, policies: undefined };
const pointsOnly = { ...withoutPolicies, policies: [deOpportunityCardPointsPolicy] };
const draft = {
  goal: "job-search", "answer:deCardCase": "first-abroad", "answer:outsideEuEfta": "yes",
  "answer:deBlockedEurMonthly": "1091", "answer:deLivelihoodEvidence": "yes",
};

describe("Opportunity Card’s display-only context", () => {
  it("keeps the case and scope available for guidance when no German rule is usable", () => {
    const groups = getRuleQuestionGroups([withoutPolicies]);
    expect(groups[0].fields.map(({ input, usedByRule }) => [input, usedByRule])).toEqual([
      ["answer:outsideEuEfta", false], ["answer:deCardCase", false],
      ["answer:deSearchAtMaximum", false], ["answer:deSearchWithinMaximum", false],
    ]);
    expect(readDeDisplayContext(draft)).toMatchObject({ applicationCase: "first-abroad", outsideScope: false });
    expect(readProfile(draft, groups).answers).toEqual({});
  });

  it("allows the current rule to use only its own displayed fields", () => {
    const profile = readProfile(draft, getRuleQuestionGroups([pointsOnly]));
    expect(profile.answers).toEqual({
      deCardCase: "first-abroad", outsideEuEfta: true, deBlockedEurMonthly: 1091,
    });
    const outsideScope = { ...draft, "answer:outsideEuEfta": "no" };
    expect(readDeDisplayContext(outsideScope).outsideScope).toBe(true);
    expect(evaluatePolicy(deOpportunityCardPointsPolicy,
      readProfile(outsideScope, getRuleQuestionGroups([pointsOnly])), "2026-12-31").status).toBe("conditions-not-applicable");
  });

  it("uses ordinary extension answers only for guidance", () => {
    const extension = {
      ...draft, "answer:deCardCase": "extend-search", "answer:deSearchAtMaximum": "yes",
    };
    expect(readDeDisplayContext(extension)).toMatchObject({
      applicationCase: "extend-search", exceedsExtensionLimit: true,
    });
    expect(readProfile(extension, getRuleQuestionGroups([opportunityCard])).answers).not.toHaveProperty("deSearchAtMaximum");
  });
});
