import type { Assessment } from "../server/assessment";
import type { ProfileDraft } from "./profile-questions";

const routeId = "de-opportunity-card";
const applicationCase = "answer:deCardCase";
const repeatLocation = "answer:deRepeatInGermany";
const residenceTitle = "answer:deSection3Or4Title";
const livelihood = "answer:deLivelihoodEvidence";
const qualifiedJob = "answer:deFollowUpQualifiedJob";
const agencyConsent = "answer:deFollowUpAgencyConsent";
const otherTitle = "answer:deFollowUpNoOtherTitle";
const signedContract = "answer:deGermanPartTimeContract";
const contractDetails = ["answer:deContractHoursWeekly", "answer:deContractNetEurMonthly"];
const fundingDetails = ["answer:deFormalCommitment", "answer:deBlockedEurMonthly", ...contractDetails];
const followUpEvidence = ["answer:deFollowUpDuringSearch", qualifiedJob, agencyConsent, otherTitle];
const applicationEvidence = [
  livelihood, residenceTitle, "answer:deRepeatWaitConfirmed", ...followUpEvidence,
  ...fundingDetails, signedContract, "answer:deJointPartner",
  "answer:deSearchAtMaximum", "answer:deSearchWithinMaximum",
];

function without(draft: ProfileDraft, inputs: readonly string[]): ProfileDraft {
  if (inputs.every((input) => !draft[input])) return draft;
  const updated = { ...draft };
  for (const input of inputs) delete updated[input];
  return updated;
}

export function clearDeApplicationEvidence(draft: ProfileDraft): ProfileDraft {
  return without(draft, applicationEvidence);
}

export function updateDeApplicationDraft(draft: ProfileDraft, input: string, value: string): ProfileDraft {
  const previous = draft[input] ?? "";
  if (previous === value) return draft;
  if (input === applicationCase) {
    return { ...without(clearDeApplicationEvidence(draft), [repeatLocation]), [input]: value };
  }
  if (input === repeatLocation) {
    const evidence = without(draft, [livelihood, residenceTitle, "answer:deRepeatWaitConfirmed"]);
    return { ...evidence, [input]: value };
  }
  if (input === qualifiedJob && previous) {
    return { ...without(draft, [livelihood, agencyConsent, otherTitle]), [input]: value };
  }
  if ((input === signedContract || input === "jobOffer") && previous) {
    return { ...without(draft, [livelihood, signedContract, ...contractDetails]), [input]: value };
  }
  if ((input === residenceTitle || fundingDetails.includes(input)) && previous) {
    return { ...without(draft, [livelihood]), [input]: value };
  }
  return { ...draft, [input]: value };
}

const casePolicies: Readonly<Record<string, readonly string[]>> = {
  "first-abroad": ["de-opportunity-card-skilled-worker", "de-opportunity-card-points"],
  "first-in-germany": ["de-opportunity-card-in-germany"],
  repeat: ["de-opportunity-card-repeat"],
  "follow-up": ["de-opportunity-card-follow-up"],
  "further-extension": ["de-opportunity-card-follow-up"],
};

type DeAssessmentContext = { date: string; versions: Readonly<Record<string, string>> };

export function deAssessmentContext(assessment: Assessment): DeAssessmentContext {
  const route = assessment.policies[routeId];
  const policies = [...(route?.policy ? [route.policy] : []), ...(route?.policies ?? [])];
  return {
    date: assessment.localDates[routeId] ?? assessment.asOf,
    versions: Object.fromEntries(policies.map(({ id, version }) => [id, version])),
  };
}

export function refreshDeApplicationEvidence(
  draft: ProfileDraft,
  previous: DeAssessmentContext,
  next: DeAssessmentContext,
) {
  const relevant = casePolicies[draft[applicationCase] ?? ""] ?? [];
  const changedVersion = relevant.some((id) => previous.versions[id] && next.versions[id]
    && previous.versions[id] !== next.versions[id]);
  return {
    context: { date: next.date, versions: { ...previous.versions, ...next.versions } },
    draft: changedVersion || previous.date !== next.date ? clearDeApplicationEvidence(draft) : draft,
  };
}
