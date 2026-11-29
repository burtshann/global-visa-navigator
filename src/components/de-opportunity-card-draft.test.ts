import { describe, expect, it } from "vitest";
import { refreshDeApplicationEvidence, updateDeApplicationDraft } from "./de-opportunity-card-draft";

const draft = {
  goal: "job-search", age: "35", "answer:deCardCase": "repeat", "answer:deRepeatInGermany": "yes",
  "answer:deSection3Or4Title": "yes", "answer:deLivelihoodEvidence": "yes",
  "answer:deRepeatWaitConfirmed": "yes", "answer:deRecognizedQualification": "yes",
};

describe("Opportunity Card draft evidence", () => {
  it("clears former case confirmations and retains general credentials", () => {
    expect(updateDeApplicationDraft(draft, "answer:deCardCase", "follow-up")).toEqual({
      goal: "job-search", age: "35", "answer:deCardCase": "follow-up", "answer:deRecognizedQualification": "yes",
    });
    expect(updateDeApplicationDraft(draft, "answer:deRepeatInGermany", "no")).toEqual({
      goal: "job-search", age: "35", "answer:deCardCase": "repeat", "answer:deRepeatInGermany": "no",
      "answer:deRecognizedQualification": "yes",
    });
  });

  it("retains the last known version during a withdrawal and rechecks on an actual version change", () => {
    const date = "2026-11-28";
    const versions = { "de-opportunity-card-repeat": "1" };
    const withdrawn = refreshDeApplicationEvidence(draft, { date, versions }, { date, versions: {} });
    expect(withdrawn.draft).toBe(draft);
    expect(withdrawn.context.versions).toEqual(versions);
    expect(refreshDeApplicationEvidence(draft, withdrawn.context, { date, versions }).draft).toBe(draft);
    const changed = refreshDeApplicationEvidence(draft, withdrawn.context, { date, versions: { "de-opportunity-card-repeat": "2" } });
    expect(changed.draft["answer:deLivelihoodEvidence"]).toBeUndefined();
    expect(changed.draft["answer:deSection3Or4Title"]).toBeUndefined();
  });

  it("preserves current evidence when only the snapshot of another case changes", () => {
    const date = "2026-11-28";
    const previous = { date, versions: { "de-opportunity-card-in-germany": "1" } };
    const next = { date, versions: { "de-opportunity-card-in-germany": "2" } };
    expect(refreshDeApplicationEvidence(draft, previous, next).draft).toBe(draft);
    expect(refreshDeApplicationEvidence(draft, previous, { ...next, date: "2026-11-29" }).draft["answer:deLivelihoodEvidence"])
      .toBeUndefined();
  });
});
