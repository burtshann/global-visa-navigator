import { expect, test, type Page } from "@playwright/test";
import { rm, writeFile } from "node:fs/promises";
import { routes } from "../src/data/catalog";
import { deOpportunityCardPointsPolicy } from "../src/data/de-opportunity-card";
import { buildAssessment } from "../src/server/assessment";
import { snapshotDigest } from "../src/server/policy-snapshots";
import { resolvePublishedRoutes } from "../src/server/published-policies";

async function openEnglish(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
}

async function checkProfile(page: Page) {
  await page.getByRole("button", { name: "Check published rules" }).click();
  const results = page.getByRole("region", { name: "Your pathway checks" });
  await expect(results).toBeVisible();
  return results;
}

test("keeps a directory-only pathway out of the personal results for the same goal", async ({ page }) => {
  await openEnglish(page);
  await page.getByLabel("Main goal").selectOption("post-study");

  const results = await checkProfile(page);
  const graduate = results.locator('[data-route-id="uk-graduate"]');
  await expect(graduate.getByRole("heading", { name: "Graduate visa", exact: true })).toBeVisible();
  await expect(graduate.getByText("Matches your goal", { exact: true })).toBeVisible();
  await expect(graduate.getByText("More information needed", { exact: true })).toBeVisible();
  await expect(results.locator('[data-route-id="de-opportunity-card"]')).toHaveCount(0);
  await expect(results.getByRole("heading", { name: "Post-graduation work permit" })).toHaveCount(0);

  const directory = page.getByRole("region", { name: "Find a visa pathway" });
  const permit = directory.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Post-graduation work permit" }) });
  await expect(permit.getByText("Directory listing", { exact: true })).toBeVisible();
  await expect(permit.getByRole("link", { name: "Official requirements" })).toHaveAttribute("href", /^https:\/\/www\.canada\.ca\//);
});

test("reports a gap and an unknown, then limits the meaning of meeting the checked conditions", async ({ page }) => {
  await openEnglish(page);
  await page.getByLabel("Main goal").selectOption("post-study");
  const location = page.getByLabel("Are you currently in the UK?");
  const completion = page.getByLabel("Has your education provider told the Home Office that you successfully completed your course?");
  await location.selectOption("no");

  const results = await checkProfile(page);
  const graduate = results.locator('[data-route-id="uk-graduate"]');
  await expect(graduate.getByText("Gaps in checked requirements", { exact: true })).toBeVisible();
  await expect(graduate.getByText("Information still needed", { exact: true })).toBeVisible();
  await expect(graduate.getByText("Full eligibility still needs review", { exact: true })).toBeVisible();
  await expect(graduate.getByText(/check the in-country application requirement/i)).toBeVisible();

  await location.selectOption("yes");
  await completion.selectOption("yes");
  await checkProfile(page);
  await expect(graduate.getByText("All checked conditions met", { exact: true })).toBeVisible();
  await expect(graduate.getByText("Full eligibility still needs review", { exact: true })).toBeVisible();
});

test("calculates Opportunity Card points from entered profile evidence", async ({ page }) => {
  await openEnglish(page);
  await page.getByLabel("Main goal").selectOption("job-search");
  const age = page.getByLabel("Age on your application date", { exact: true });
  await age.fill("30");

  const question = (answer: string) => page.locator(`#question-de-opportunity-card-${answer}`);
  await question("outsideEuEfta").selectOption("yes");
  await question("deCardCase").selectOption("first-abroad");
  await question("deQualificationBasis").selectOption("academic");
  await question("deGermanLevel").selectOption("B1");
  await question("deEnglishLevel").selectOption("none");
  await question("deRelevantYearsLast5").fill("2");
  await question("deRelevantYearsLast7").fill("2");
  await question("deBlockedEurMonthly").fill("1091");
  await page.locator("#profile-offer").selectOption("no");
  for (const answer of ["deFormalCommitment", "dePartialRecognition", "deShortageQualification", "dePriorStay", "deJointPartner"]) {
    await question(answer).selectOption("no");
  }

  const results = await checkProfile(page);
  const opportunityCard = results.locator('[data-route-id="de-opportunity-card"]');
  const points = opportunityCard.locator('[data-policy-id="de-opportunity-card-points"]');
  const score = points.locator(".points-breakdown > div").filter({ hasText: "Confirmed from your answers" }).locator("dd");
  await expect(score).toHaveText("6");
  await expect(points.getByText("All checked conditions met", { exact: true })).toBeVisible();
  await expect(opportunityCard.getByText("Full eligibility still needs review", { exact: true })).toBeVisible();

  await age.fill("36");
  await checkProfile(page);
  await expect(score).toHaveText("5");
  await expect(points.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();
  await expect(opportunityCard.getByText("Full eligibility still needs review", { exact: true })).toBeVisible();

  await age.fill("30");
  await question("deBlockedEurMonthly").fill("1090");
  await checkProfile(page);
  await expect(score).toHaveText("6");
  await expect(points.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();

  await page.locator("#profile-offer").selectOption("yes");
  await checkProfile(page);
  await expect(points.getByText("More information needed", { exact: true })).toBeVisible();

  await question("deGermanPartTimeContract").selectOption("yes");
  await question("deContractHoursWeekly").fill("20");
  await question("deContractNetEurMonthly").fill("500");
  await question("deBlockedEurMonthly").fill("591");
  await checkProfile(page);
  await expect(points.getByText("All checked conditions met", { exact: true })).toBeVisible();
  await expect(opportunityCard.getByText("Full eligibility still needs review", { exact: true })).toBeVisible();
});

test("does not transmit profile inputs or retain them after reloading", async ({ page }) => {
  const marker = "759134.83";
  const requests: string[] = [];
  page.on("request", (request) => requests.push(`${request.url()} ${request.postData() ?? ""}`));

  await openEnglish(page);
  await page.getByLabel("Main goal").selectOption("job-search");
  const monthlyFunds = page.locator("#question-de-opportunity-card-deBlockedEurMonthly");
  await monthlyFunds.fill(marker);
  await checkProfile(page);
  expect(await page.evaluate(() => JSON.stringify([window.localStorage, window.sessionStorage]))).not.toContain(marker);

  await page.reload();
  await page.getByLabel("主要目标").selectOption("job-search");
  await expect(monthlyFunds).toHaveValue("");
  await expect(page.getByRole("region", { name: "你的路径核对结果" })).toHaveCount(0);
  expect(requests.some((request) => request.includes(marker))).toBe(false);
});

test("checks Skilled Worker evidence and keeps full UK eligibility pending", async ({ page }) => {
  await openEnglish(page);
  await page.getByLabel("Main goal").selectOption("skilled-work");
  const answer = (name: string) => page.locator(`#question-uk-skilled-worker-${name}`);
  await answer("ukSkilledWorkerInitial").selectOption("yes");
  await answer("ukSkilledApplyingFromAbroad").selectOption("yes");
  await answer("ukSkilledAge").fill("18");
  await answer("ukSkilledJobCos").selectOption("no");
  await answer("ukSkilledSponsorRated").selectOption("yes");

  const results = await checkProfile(page);
  const skilledWorker = results.locator('[data-route-id="uk-skilled-worker"]');
  await expect(skilledWorker.getByText("Gaps in checked requirements", { exact: true })).toBeVisible();
  await expect(skilledWorker.getByText("Information still needed", { exact: true })).toBeVisible();
  await answer("ukSkilledJobCos").selectOption("yes");
  await answer("ukSkilledEnglishBasis").selectOption("other-verified-evidence");
  await checkProfile(page);
  await expect(skilledWorker.getByText("More information needed", { exact: true })).toBeVisible();

  await answer("ukSkilledUsingAfghanNationality").selectOption("yes");
  await checkProfile(page);
  await expect(skilledWorker.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();
  await expect(skilledWorker.getByText(/using Afghan nationality are refused/)).toBeVisible();

  await answer("ukSkilledUsingAfghanNationality").selectOption("no");
  await checkProfile(page);
  await expect(skilledWorker.getByText("All checked conditions met", { exact: true })).toBeVisible();

  await answer("ukSkilledApplyingFromAbroad").selectOption("no");
  await answer("ukSkilledUsingAfghanNationality").selectOption("");
  await checkProfile(page);
  await expect(skilledWorker.getByText("All checked conditions met", { exact: true })).toBeVisible();
  await expect(skilledWorker.getByText("Full eligibility still needs review", { exact: true })).toBeVisible();
});

test("refreshes the Singapore rule after local midnight without reloading or sending answers", async ({ page }) => {
  const serverClock = ".next/e2e-assessment-clock";
  try {
    await writeFile(serverClock, "2026-12-31T15:59:00Z");
    await openEnglish(page);
    await page.getByLabel("Main goal").selectOption("skilled-work");
    const answer = (name: string) => page.locator("#question-sg-employment-pass-" + name);
    await answer("sgEpInitialApplication").selectOption("yes");
    await answer("sgEpSingaporeJobOffer").selectOption("yes");
    await answer("sgEpAge").fill("30");
    await answer("sgEpFinancialSector").selectOption("no");
    await answer("sgEpFixedMonthlySalarySgd").fill("7300");
    const results = await checkProfile(page);
    const employmentPass = results.locator('[data-route-id="sg-employment-pass"]');
    await expect(employmentPass.locator("time")).toHaveText("2026-12-31");
    await expect(employmentPass.getByText(/7,223/)).toBeVisible();
    await expect(employmentPass.getByText("All checked conditions met", { exact: true })).toBeVisible();

    await writeFile(serverClock, "2026-12-31T16:01:00Z");
    const metadata = page.waitForResponse((response) => response.url().endsWith("/api/assessment"));
    await checkProfile(page);
    const response = await metadata;
    expect(response.headers()["cache-control"]).toBe("no-store");
    expect(response.request().method()).toBe("GET");
    expect(response.request().postData()).toBeNull();
    await expect(employmentPass.locator("time")).toHaveText("2027-01-01");
    await expect(employmentPass.getByText(/7,750/)).toBeVisible();
    await expect(employmentPass.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();
    await expect(answer("sgEpFixedMonthlySalarySgd")).toHaveValue("7300");
  } finally {
    await rm(serverClock, { force: true });
  }
});

test("keeps answers available for retry when current rules cannot be loaded", async ({ page }) => {
  await openEnglish(page);
  const goal = page.getByLabel("Main goal");
  await goal.selectOption("post-study");
  const location = page.locator("#question-uk-graduate-inUk");
  await location.selectOption("yes");
  const results = await checkProfile(page);

  await page.route("**/api/assessment", (route) => route.fulfill({ status: 503 }));
  await page.getByRole("button", { name: "Check published rules" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Current rules could not be loaded" })).toBeVisible();
  await expect(results).toHaveCount(0);
  await expect(goal).toHaveValue("post-study");
  await expect(location).toHaveValue("yes");

  await page.unroute("**/api/assessment");
  await checkProfile(page);
});

test("retains answers across a valid rule withdrawal and clears even hidden answers", async ({ page }) => {
  await openEnglish(page);
  const goal = page.getByLabel("Main goal");
  const location = page.locator("#question-uk-graduate-inUk");
  await goal.selectOption("post-study");
  await location.selectOption("yes");
  await page.locator("#question-uk-graduate-ukCompletionReported").selectOption("yes");
  const results = await checkProfile(page);

  const hideRules = () => page.route("**/api/assessment", async (route) => {
    const live = await route.fetch();
    await route.fulfill({ response: live, json: { ...await live.json(), policies: {} } });
  });
  await hideRules();
  await checkProfile(page);
  await expect(location).toHaveCount(0);
  await expect(results.locator('[data-route-id="uk-graduate"]')).toHaveCount(0);

  await page.unroute("**/api/assessment");
  await checkProfile(page);
  await expect(location).toHaveValue("yes");
  await expect(results.getByText("All checked conditions met", { exact: true })).toBeVisible();

  await hideRules();
  await checkProfile(page);
  await expect(location).toHaveCount(0);
  await page.getByRole("button", { name: "Clear answers" }).click();
  await expect(goal).toHaveValue("");
  await page.unroute("**/api/assessment");
  await checkProfile(page);
  await expect(location).toHaveValue("");
});

test.describe("mobile viewport", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test("shows missing information and the full eligibility notice in both languages", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-Hans");
    await page.getByLabel("主要目标").selectOption("post-study");
    await page.getByRole("button", { name: "核对已收录规则" }).click();

    const chineseResult = page.getByRole("region", { name: "你的路径核对结果" }).locator('[data-route-id="uk-graduate"]');
    await expect(chineseResult.getByText("仍需补充信息", { exact: true })).toBeVisible();
    await expect(chineseResult.getByText("完整资格仍待核实", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "English" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    const englishResult = page.getByRole("region", { name: "Your pathway checks" }).locator('[data-route-id="uk-graduate"]');
    await expect(englishResult.getByText("More information needed", { exact: true })).toBeVisible();
    await expect(englishResult.getByText("Full eligibility still needs review", { exact: true })).toBeVisible();
    const expectNoOverflow = async () => {
      const layout = await page.evaluate(async () => {
        await document.fonts.ready;
        const width = document.documentElement.scrollWidth;
        const overflow = Array.from(document.body.querySelectorAll("*")).flatMap((element) => {
          const right = Math.round(element.getBoundingClientRect().right);
          return right > 390 ? [{ tag: element.tagName, id: element.id, classes: element.className, right }] : [];
        });
        return { width, overflow: overflow.slice(0, 8) };
      });
      expect(layout.width, JSON.stringify(layout.overflow)).toBe(390);
    };
    await expectNoOverflow();

    // Wider fallback fonts must not force the English navigation outside the viewport.
    await page.addStyleTag({ content: ".primary-nav, .footer-inner { font-family: monospace; }" });
    await expectNoOverflow();
    expect(pageErrors).toEqual([]);
  });

  test("shows the Singapore salary threshold only when its selection criteria are known", async ({ page }) => {
    await openEnglish(page);
    await page.getByLabel("Main goal").selectOption("skilled-work");
    const answer = (name: string) => page.locator(`#question-sg-employment-pass-${name}`);
    await answer("sgEpInitialApplication").selectOption("yes");
    await answer("sgEpSingaporeJobOffer").selectOption("yes");
    await answer("sgEpAge").fill("30");
    await answer("sgEpFixedMonthlySalarySgd").fill("7981.99");
    const results = await checkProfile(page);
    const employmentPass = results.locator('[data-route-id="sg-employment-pass"]');
    await expect(employmentPass.getByText("More information needed", { exact: true })).toBeVisible();
    await expect(employmentPass.getByText("Minimum for these answers", { exact: true })).toHaveCount(0);

    await answer("sgEpFinancialSector").selectOption("yes");
    await checkProfile(page);
    await expect(employmentPass.getByText(/7,982/)).toBeVisible();
    await expect(employmentPass.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();

    await answer("sgEpFixedMonthlySalarySgd").fill("7982");
    await checkProfile(page);
    await expect(employmentPass.getByText("All checked conditions met", { exact: true })).toBeVisible();
    await expect(employmentPass.getByText("Full eligibility still needs review", { exact: true })).toBeVisible();
    await expect(employmentPass.getByText(/Asia\/Singapore/)).toBeVisible();
  });
});

test("requires fresh German evidence when the application type or location changes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openEnglish(page);
  await page.getByLabel("Main goal").selectOption("job-search");
  const answer = (name: string) => page.locator(`#question-de-opportunity-card-${name}`);
  await answer("outsideEuEfta").selectOption("yes");
  await answer("deCardCase").selectOption("first-abroad");
  await answer("deRecognizedQualification").selectOption("yes");
  await answer("deLivelihoodEvidence").selectOption("yes");
  const results = await checkProfile(page);
  const policy = (id: string) => results.locator(`[data-policy-id="de-opportunity-card-${id}"]`);
  const met = "All checked conditions met";
  const unknown = "More information needed";
  await expect(policy("skilled-worker").getByText(met, { exact: true })).toBeVisible();

  await answer("deCardCase").selectOption("first-in-germany");
  await expect(results).toHaveCount(0);
  await expect(answer("deLivelihoodEvidence")).toHaveValue("");
  await expect(answer("deRecognizedQualification")).toHaveValue("yes");
  await answer("deSection3Or4Title").selectOption("yes");
  await checkProfile(page);
  await expect(policy("in-germany").getByText(unknown, { exact: true })).toBeVisible();
  await answer("deLivelihoodEvidence").selectOption("yes");
  await checkProfile(page);
  await expect(policy("in-germany").getByText(met, { exact: true })).toBeVisible();

  await answer("deCardCase").selectOption("repeat");
  await answer("deRepeatInGermany").selectOption("no");
  await answer("deRepeatWaitConfirmed").selectOption("yes");
  await expect(answer("deSection3Or4Title")).toHaveCount(0);
  await checkProfile(page);
  await expect(policy("repeat").getByText(unknown, { exact: true })).toBeVisible();
  await answer("deLivelihoodEvidence").selectOption("yes");

  await answer("deRepeatInGermany").selectOption("yes");
  await expect(answer("deLivelihoodEvidence")).toHaveValue("");
  await expect(answer("deSection3Or4Title")).toHaveValue("");
  await checkProfile(page);
  await expect(policy("repeat").getByText(unknown, { exact: true })).toBeVisible();

  await answer("deCardCase").selectOption("follow-up");
  for (const question of ["deFollowUpDuringSearch", "deFollowUpQualifiedJob", "deFollowUpAgencyConsent", "deFollowUpNoOtherTitle"]) {
    await answer(question).selectOption("yes");
  }
  await checkProfile(page);
  await expect(policy("follow-up").getByText(unknown, { exact: true })).toBeVisible();
  await answer("deLivelihoodEvidence").selectOption("yes");
  await checkProfile(page);
  await expect(policy("follow-up").getByText(met, { exact: true })).toBeVisible();
  await answer("deFollowUpQualifiedJob").selectOption("no");
  await answer("deFollowUpQualifiedJob").selectOption("yes");
  await expect(answer("deFollowUpAgencyConsent")).toHaveValue("");
  await expect(answer("deLivelihoodEvidence")).toHaveValue("");
});

test("shows an unassessed ordinary search-card extension separately from a follow-up", async ({ page }) => {
  await openEnglish(page);
  await page.getByLabel("Main goal").selectOption("job-search");
  const answer = (name: string) => page.locator(`#question-de-opportunity-card-${name}`);
  await answer("outsideEuEfta").selectOption("yes");
  await answer("deCardCase").selectOption("extend-search");
  // A six-month initial card with a requested extension bringing the total to 12 months.
  await answer("deSearchAtMaximum").selectOption("no");
  await answer("deSearchWithinMaximum").selectOption("yes");
  const results = await checkProfile(page);
  const notice = results.getByRole("region", { name: "Extension of a shorter initial search card" });
  await expect(notice.getByText("Application conditions not checked", { exact: true })).toBeVisible();
  await expect(notice.getByText(/total limit of 12 months/)).toBeVisible();
  await expect(notice.getByText(/cannot receive an ordinary extension/)).toHaveCount(0);
  await expect(notice.getByRole("link")).toHaveAttribute("href", /questions-answers/);
  await expect(results.locator('[data-policy-id="de-opportunity-card-follow-up"]')).toHaveCount(0);

  await answer("deSearchWithinMaximum").selectOption("no");
  await checkProfile(page);
  await expect(notice.getByText(/would exceed 12 months/)).toBeVisible();

  await answer("deSearchWithinMaximum").selectOption("");
  await answer("deSearchAtMaximum").selectOption("yes");
  await checkProfile(page);
  await expect(notice.getByText(/already reached 12 months/)).toBeVisible();

  await answer("deCardCase").selectOption("further-extension");
  await checkProfile(page);
  await expect(notice).toHaveCount(0);
  const followUp = results.locator('[data-policy-id="de-opportunity-card-follow-up"]');
  await expect(followUp.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();
  await expect(followUp.getByText(/A further extension as an Opportunity Card is excluded/)).toBeVisible();
});

test("explains why the German points check is unavailable at Berlin midnight", async ({ page }) => {
  const serverClock = ".next/e2e-assessment-clock";
  try {
    await writeFile(serverClock, "2026-12-31T22:59:00Z");
    await openEnglish(page);
    await page.getByLabel("Main goal").selectOption("job-search");
    const answer = (name: string) => page.locator(`#question-de-opportunity-card-${name}`);
    await answer("outsideEuEfta").selectOption("yes");
    await answer("deCardCase").selectOption("first-abroad");
    await answer("deRecognizedQualification").selectOption("no");
    await answer("deLivelihoodEvidence").selectOption("yes");
    const results = await checkProfile(page);
    const germany = results.locator('[data-route-id="de-opportunity-card"]');
    const points = germany.locator('[data-policy-id="de-opportunity-card-points"]');
    await expect(germany.locator("time")).toHaveText("2026-12-31");
    await expect(points.getByText(/EUR 1,091 per month/)).toBeVisible();

    await writeFile(serverClock, "2026-12-31T23:01:00Z");
    await checkProfile(page);
    await expect(germany.locator("time")).toHaveText("2027-01-01");
    await expect(points).toHaveCount(0);
    await expect(germany.getByText(/EUR 1,091/)).toHaveCount(0);
    await expect(answer("deLivelihoodEvidence")).toHaveValue("");
    const coverage = germany.locator('[data-de-points-coverage="expired"]');
    await expect(coverage).toContainText("funding evidence for the current year still needs verification");
    await expect(coverage.getByRole("link")).toHaveAttribute("href", /questions-answers/);
  } finally {
    await rm(serverClock, { force: true });
  }
});


test("keeps same-context German drafts across a failed refresh and clears outdated evidence on a new snapshot", async ({ page }) => {
  await openEnglish(page);
  await page.getByLabel("Main goal").selectOption("job-search");
  const answer = (name: string) => page.locator(`#question-de-opportunity-card-${name}`);
  await answer("outsideEuEfta").selectOption("yes");
  await answer("deCardCase").selectOption("first-in-germany");
  await answer("deSection3Or4Title").selectOption("yes");
  await answer("deLivelihoodEvidence").selectOption("yes");

  await page.route("**/api/assessment", (route) => route.fulfill({ status: 503 }));
  await page.getByRole("button", { name: "Check published rules" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Current rules could not be loaded" })).toBeVisible();
  await expect(answer("deLivelihoodEvidence")).toHaveValue("yes");

  await page.unroute("**/api/assessment");
  const results = await checkProfile(page);
  const domestic = results.locator('[data-policy-id="de-opportunity-card-in-germany"]');
  await expect(domestic.getByText("All checked conditions met", { exact: true })).toBeVisible();

  await page.route("**/api/assessment", async (route) => {
    const response = await route.fetch();
    const assessment = await response.json();
    const opportunityCard = assessment.policies["de-opportunity-card"];
    opportunityCard.policies = opportunityCard.policies.map((policy: { id: string; version: string }) =>
      policy.id === "de-opportunity-card-in-germany" ? { ...policy, version: "fixture-revision" } : policy);
    await route.fulfill({ response, json: assessment });
  });
  await checkProfile(page);
  await expect(domestic.getByText("More information needed", { exact: true })).toBeVisible();
  await expect(answer("deSection3Or4Title")).toHaveValue("");
  await expect(answer("outsideEuEfta")).toHaveValue("yes");

  await answer("deLivelihoodEvidence").selectOption("yes");
  await page.getByRole("button", { name: "Recheck Opportunity Card evidence" }).click();
  await expect(answer("deLivelihoodEvidence")).toHaveValue("");
  await expect(answer("deCardCase")).toHaveValue("first-in-germany");
});


function germanPointsAssessment(approved: boolean, berlinNewYear = false) {
  const policy = deOpportunityCardPointsPolicy;
  const rows = approved ? [{
    route_id: "de-opportunity-card", policy_key: policy.id, stage: policy.stage, version: policy.version,
    snapshot_sha256: snapshotDigest(policy), rule_snapshot: policy,
  }] : [];
  return buildAssessment(
    { availability: "available", routes: resolvePublishedRoutes(routes, rows) },
    new Date(berlinNewYear ? "2026-12-31T23:01:00Z" : "2026-12-31T22:59:00Z"),
  );
}

for (const coverage of ["expired", "unpublished"] as const) {
  test(`retains German guidance when the last applicable snapshot becomes ${coverage}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    let assessment = germanPointsAssessment(true);
    await page.route("**/api/assessment", (route) => route.fulfill({ json: assessment }));
    await openEnglish(page);
    await page.getByLabel("Main goal").selectOption("job-search");
    const answer = (name: string) => page.locator(`#question-de-opportunity-card-${name}`);
    await answer("outsideEuEfta").selectOption("yes");
    await answer("deCardCase").selectOption("first-abroad");

    const results = await checkProfile(page);
    const points = results.locator('[data-policy-id="de-opportunity-card-points"]');
    const notice = results.locator(`[data-de-points-coverage="${coverage}"]`);
    await expect(points.getByText(/EUR 1,091 per month/)).toBeVisible();
    await answer("deBlockedEurMonthly").fill("1091");

    assessment = coverage === "expired" ? germanPointsAssessment(true, true) : germanPointsAssessment(false);
    expect(assessment.policies["de-opportunity-card"]).toBeUndefined();
    await checkProfile(page);
    await expect(notice).toBeVisible();
    await expect(notice.getByRole("link")).toHaveAttribute("href", /questions-answers/);
    await expect(results.getByRole("heading", { name: "Opportunity Card", exact: true })).toBeVisible();
    await expect(points).toHaveCount(0);
    await expect(results.getByText(/EUR 1,091/)).toHaveCount(0);
    await expect(answer("deCardCase")).toHaveValue("first-abroad");
    await expect(answer("outsideEuEfta")).toHaveValue("yes");
    await expect(answer("deBlockedEurMonthly")).toHaveCount(0);

    assessment = germanPointsAssessment(true);
    await checkProfile(page);
    await expect(notice).toHaveCount(0);
    await expect(points).toBeVisible();
    await expect(answer("deBlockedEurMonthly")).toHaveValue(coverage === "expired" ? "" : "1091");
    await answer("deGermanLevel").selectOption("none");
    await answer("deEnglishLevel").selectOption("none");
    await checkProfile(page);
    await expect(points.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();

    await answer("outsideEuEfta").selectOption("no");
    await checkProfile(page);
    await expect(points.getByText("These checks do not apply", { exact: true })).toBeVisible();
    await expect(results.locator("[data-de-points-coverage]")).toHaveCount(0);
  });
}

test("offers German scope and ordinary-extension guidance with no approved snapshots", async ({ page }) => {
  await page.route("**/api/assessment", (route) => route.fulfill({ json: germanPointsAssessment(false) }));
  await openEnglish(page);
  await page.getByLabel("Main goal").selectOption("job-search");
  const results = await checkProfile(page);
  const answer = (name: string) => page.locator(`#question-de-opportunity-card-${name}`);
  await expect(results.locator("[data-de-points-coverage]")).toHaveCount(0);
  await expect(answer("deBlockedEurMonthly")).toHaveCount(0);

  await answer("outsideEuEfta").selectOption("yes");
  await answer("deCardCase").selectOption("first-abroad");
  await checkProfile(page);
  await expect(results.locator('[data-de-points-coverage="unpublished"]')).toBeVisible();
  await expect(results.locator("[data-policy-id]")).toHaveCount(0);

  await answer("deCardCase").selectOption("extend-search");
  await answer("deSearchAtMaximum").selectOption("yes");
  await checkProfile(page);
  const extension = results.getByRole("region", { name: "Extension of a shorter initial search card" });
  await expect(extension.getByText(/already reached 12 months/)).toBeVisible();
  await expect(extension.getByText("Application conditions not checked", { exact: true })).toBeVisible();
  await expect(results.locator("[data-policy-id]")).toHaveCount(0);
});
