import { expect, test, type Page } from "@playwright/test";
import { rm, writeFile } from "node:fs/promises";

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

const serverClock = ".next/e2e-assessment-clock";

function sgEpAnswers(page: Page) {
  return (name: string) => page.locator(`#question-sg-employment-pass-${name}`);
}

async function enterCompassForty(page: Page) {
  const answer = sgEpAnswers(page);
  await answer("sgEpCompassOverseasIct").selectOption("no");
  await answer("sgEpCompassShortRole").selectOption("no");
  for (const [index, points] of ["0", "20", "10", "10", "0", "0"].entries()) {
    await answer(`sgEpCompassC${index + 1}`).selectOption(points);
  }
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
  await question("deApplyingFromAbroad").selectOption("yes");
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

const ukSponsorFields = [
  "ukSkilledJobCos", "ukSkilledSponsorRated", "ukSkilledCosIssueInWindow",
  "ukSkilledCosStartInWindow", "ukSkilledCosUsable", "ukSkilledAtasBasis",
  "ukSkilledStandardOption", "ukSkilledPayConfirmed",
];

function ukAnswers(page: Page) {
  return (name: string) => page.locator(`#question-uk-skilled-worker-${name}`);
}

async function enterUkJob(page: Page, hours = "37.5", pay = "54700") {
  const answer = ukAnswers(page);
  await page.getByLabel("Main goal").selectOption("skilled-work");
  await answer("ukSkilledWorkerInitial").selectOption("yes");
  await answer("ukSkilledAge").fill("30");
  await answer("ukSkilledEnglishBasis").selectOption("selt-b2");
  await answer("ukSkilledSocCode").fill("2134");
  await answer("ukSkilledWeeklyHours").fill(hours);
  await answer("ukSkilledAnnualPayGbp").fill(pay);
}

async function confirmUkCoS(page: Page, confirmPay = true) {
  const answer = ukAnswers(page);
  for (const field of ukSponsorFields.slice(0, 5)) await answer(field).selectOption("yes");
  await answer("ukSkilledAtasBasis").selectOption("not-required");
  await answer("ukSkilledStandardOption").selectOption("yes");
  if (confirmPay) await answer("ukSkilledPayConfirmed").selectOption("yes");
}

async function expectUkEvidenceCleared(page: Page) {
  for (const field of ukSponsorFields) await expect(ukAnswers(page)(field)).toHaveValue("");
}

test("checks Skilled Worker evidence and keeps full UK eligibility pending", async ({ page }) => {
  await openEnglish(page);
  await enterUkJob(page);
  const answer = ukAnswers(page);
  await answer("ukSkilledApplyingFromAbroad").selectOption("yes");
  await answer("ukSkilledAge").fill("18");
  await answer("ukSkilledJobCos").selectOption("no");

  const results = await checkProfile(page);
  const skilledWorker = results.locator('[data-route-id="uk-skilled-worker"]');
  await expect(skilledWorker.getByText("Gaps in checked requirements", { exact: true })).toBeVisible();
  await expect(skilledWorker.getByText("Information still needed", { exact: true })).toBeVisible();
  await confirmUkCoS(page);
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
  await expect(answer("ukSkilledUsingAfghanNationality")).toHaveCount(0);
  await expectUkEvidenceCleared(page);
  await answer("ukSkilledCurrentPermission").selectOption("graduate");
  await answer("ukSkilledSwitchStatus").selectOption("clear");
  await checkProfile(page);
  await expect(skilledWorker.getByText("More information needed", { exact: true })).toBeVisible();

  await confirmUkCoS(page);
  await checkProfile(page);
  await expect(skilledWorker.getByText("All checked conditions met", { exact: true })).toBeVisible();
  await expect(skilledWorker.getByText("Full eligibility still needs review", { exact: true })).toBeVisible();
});

test("checks the prorated UK going rate only after the sponsor confirms the Table 1 evidence", async ({ page }) => {
  await openEnglish(page);
  await enterUkJob(page, "40", "58346.66");
  const answer = ukAnswers(page);
  await answer("ukSkilledApplyingFromAbroad").selectOption("no");
  await answer("ukSkilledCurrentPermission").selectOption("graduate");
  await answer("ukSkilledSwitchStatus").selectOption("clear");
  await confirmUkCoS(page, false);

  const results = await checkProfile(page);
  const worker = results.locator('[data-route-id="uk-skilled-worker"]');
  await expect(worker.getByText("More information needed", { exact: true })).toBeVisible();

  await answer("ukSkilledPayConfirmed").selectOption("yes");
  await checkProfile(page);
  await expect(worker.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();
  await expect(worker.getByText(/54,700 GBP per year at 37.5 hours/)).toBeVisible();

  await answer("ukSkilledAnnualPayGbp").fill("58346.67");
  await expectUkEvidenceCleared(page);
  await confirmUkCoS(page);
  await checkProfile(page);
  await expect(worker.getByText("All checked conditions met", { exact: true })).toBeVisible();
  await expect(worker.getByText("Full eligibility still needs review", { exact: true })).toBeVisible();

  await answer("ukSkilledSocCode").fill("6135");
  await expectUkEvidenceCleared(page);
  await confirmUkCoS(page);
  await checkProfile(page);
  await expect(worker.getByText("More information needed", { exact: true })).toBeVisible();
  await expect(worker.getByText("Minimum for these answers", { exact: true })).toHaveCount(0);
});

test("reports UK general gaps ahead of unresolved salary coverage", async ({ page }) => {
  await openEnglish(page);
  await page.getByLabel("Main goal").selectOption("skilled-work");
  const answer = ukAnswers(page);
  await answer("ukSkilledWorkerInitial").selectOption("yes");
  await answer("ukSkilledApplyingFromAbroad").selectOption("yes");
  await answer("ukSkilledUsingAfghanNationality").selectOption("yes");
  await answer("ukSkilledAge").fill("17");
  await answer("ukSkilledJobCos").selectOption("no");
  await answer("ukSkilledCosUsable").selectOption("no");
  const results = await checkProfile(page);
  const worker = results.locator('[data-route-id="uk-skilled-worker"]');
  const first = results.locator(".match-card").first();

  for (const option of ["", "no"]) {
    if (option) {
      await answer("ukSkilledStandardOption").selectOption(option);
      await checkProfile(page);
    }
    await expect(worker.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();
    await expect(worker.getByText(/using Afghan nationality are refused/)).toBeVisible();
    await expect(worker.getByText("At least 18 years old on the application date")).toBeVisible();
    await expect(worker.getByText("The CoS remains usable for this application")).toBeVisible();
    await expect(worker.getByText("Minimum for these answers", { exact: true })).toHaveCount(0);
    await expect(first).toHaveAttribute("data-route-id", "sg-employment-pass");
  }
});

test("checks in-country permission and requires fresh evidence when switching to entry clearance", async ({ page }) => {
  await openEnglish(page);
  await enterUkJob(page);
  const answer = ukAnswers(page);
  await answer("ukSkilledApplyingFromAbroad").selectOption("no");
  await confirmUkCoS(page);
  const results = await checkProfile(page);
  const worker = results.locator('[data-route-id="uk-skilled-worker"]');
  const pending = worker.getByText("More information needed", { exact: true });
  const passed = worker.getByText("All checked conditions met", { exact: true });
  await expect(pending).toBeVisible();

  await answer("ukSkilledCurrentPermission").selectOption("visitor");
  await checkProfile(page);
  await expect(worker.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();
  await expect(worker.getByText(/you need to leave the UK and apply from abroad/)).toBeVisible();

  await answer("ukSkilledCurrentPermission").selectOption("student");
  await answer("ukSkilledSwitchStatus").selectOption("clear");
  await confirmUkCoS(page);
  await checkProfile(page);
  await expect(pending).toBeVisible();
  await expect(worker.getByText("Student switch meets one of the course or sponsored start-date conditions")).toBeVisible();

  await answer("ukSkilledStudentSwitchBasis").selectOption("degree-start");
  await checkProfile(page);
  await expect(passed).toBeVisible();

  await answer("ukSkilledApplyingFromAbroad").selectOption("yes");
  await answer("ukSkilledUsingAfghanNationality").selectOption("no");
  await expect(answer("ukSkilledCurrentPermission")).toHaveCount(0);
  await expectUkEvidenceCleared(page);
  await checkProfile(page);
  await expect(pending).toBeVisible();

  await confirmUkCoS(page);
  await checkProfile(page);
  await expect(passed).toBeVisible();
});

test("keeps UK sponsor evidence across a same-context retry and clears it after rule changes", async ({ page }) => {
  const serverClock = ".next/e2e-assessment-clock";
  try {
    await writeFile(serverClock, "2026-11-27T23:59:00Z");
    await openEnglish(page);
    await enterUkJob(page);
    const answer = ukAnswers(page);
    await answer("ukSkilledApplyingFromAbroad").selectOption("yes");
    await answer("ukSkilledUsingAfghanNationality").selectOption("no");
    await confirmUkCoS(page);
    const results = await checkProfile(page);
    const worker = results.locator('[data-route-id="uk-skilled-worker"]');
    const passed = worker.getByText("All checked conditions met", { exact: true });
    const pending = worker.getByText("More information needed", { exact: true });
    await expect(passed).toBeVisible();

    await page.route("**/api/assessment", (route) => route.fulfill({ status: 503 }));
    await page.getByRole("button", { name: "Check published rules" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Current rules could not be loaded" })).toBeVisible();
    await expect(answer("ukSkilledCosUsable")).toHaveValue("yes");
    await page.unroute("**/api/assessment");
    await checkProfile(page);
    await expect(passed).toBeVisible();

    await writeFile(serverClock, "2026-11-28T00:01:00Z");
    await checkProfile(page);
    await expect(worker.locator("time")).toHaveText("2026-11-28");
    await expectUkEvidenceCleared(page);
    await expect(answer("ukSkilledSocCode")).toHaveValue("2134");
    await expect(pending).toBeVisible();

    await confirmUkCoS(page);
    await checkProfile(page);
    await expect(passed).toBeVisible();

    await page.route("**/api/assessment", async (route) => {
      const live = await route.fetch();
      const metadata = await live.json();
      const ukPolicy = metadata.policies["uk-skilled-worker"].policy;
      ukPolicy.version += ".test-update";
      await route.fulfill({ response: live, json: metadata });
    });
    await checkProfile(page);
    await expectUkEvidenceCleared(page);
    await expect(pending).toBeVisible();

    await confirmUkCoS(page);
    await page.getByRole("button", { name: "Clear UK sponsor confirmations" }).click();
    await expectUkEvidenceCleared(page);
    await expect(answer("ukSkilledAnnualPayGbp")).toHaveValue("54700");
  } finally {
    await rm(serverClock, { force: true });
  }
});

test("refreshes the Singapore rule after local midnight without reloading or sending answers", async ({ page }) => {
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
    await enterCompassForty(page);
    const results = await checkProfile(page);
    const employmentPass = results.locator('[data-route-id="sg-employment-pass"]');
    await expect(employmentPass.locator("time")).toHaveText("2026-12-31");
    await expect(employmentPass.getByText(/7,223/)).toBeVisible();
    const compass = employmentPass.locator('[data-policy-id="sg-ep-stage-2-compass"]');
    await expect(compass.getByText("All checked conditions met", { exact: true })).toBeVisible();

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
    await expect(answer("sgEpCompassC2")).toHaveValue("");
    await expect(answer("sgEpCompassShortRole")).toHaveValue("");
    await expect(compass.getByText("More information needed", { exact: true })).toBeVisible();
  } finally {
    await rm(serverClock, { force: true });
  }
});

test("keeps UK and Singapore evidence separate in the same profile and ranks the current checks", async ({ page }) => {
  try {
    await writeFile(serverClock, "2026-12-31T15:59:00Z");
    await openEnglish(page);
    await enterUkJob(page);
    const uk = ukAnswers(page);
    await uk("ukSkilledApplyingFromAbroad").selectOption("yes");
    await uk("ukSkilledUsingAfghanNationality").selectOption("no");
    await confirmUkCoS(page);

    const sg = sgEpAnswers(page);
    await sg("sgEpInitialApplication").selectOption("yes");
    await sg("sgEpSingaporeJobOffer").selectOption("yes");
    await sg("sgEpAge").fill("30");
    await sg("sgEpFinancialSector").selectOption("no");
    await sg("sgEpFixedMonthlySalarySgd").fill("10000");
    await enterCompassForty(page);

    const results = await checkProfile(page);
    const first = results.locator(".match-card").first();
    const worker = results.locator('[data-route-id="uk-skilled-worker"]');
    const employmentPass = results.locator('[data-route-id="sg-employment-pass"]');
    const compass = employmentPass.locator('[data-policy-id="sg-ep-stage-2-compass"]');
    const passed = "All checked conditions met";
    const pending = "More information needed";
    await expect(worker.getByText(passed, { exact: true })).toBeVisible();
    await expect(employmentPass.getByText(passed, { exact: true })).toHaveCount(2);
    for (const pathway of [worker, employmentPass]) {
      await expect(pathway.getByText("Full eligibility still needs review", { exact: true })).toBeVisible();
    }

    await writeFile(serverClock, "2026-12-31T16:01:00Z");
    await checkProfile(page);
    await expect(first).toHaveAttribute("data-route-id", "uk-skilled-worker");
    await expect(employmentPass.locator("time")).toHaveText("2027-01-01");
    await expect(worker.locator("time")).toHaveText("2026-12-31");
    await expect(sg("sgEpCompassC2")).toHaveValue("");
    await expect(compass.getByText(pending, { exact: true })).toBeVisible();
    await expect(uk("ukSkilledPayConfirmed")).toHaveValue("yes");
    await expect(worker.getByText(passed, { exact: true })).toBeVisible();

    await enterCompassForty(page);
    await uk("ukSkilledAnnualPayGbp").fill("55000");
    await expectUkEvidenceCleared(page);
    await expect(sg("sgEpCompassC2")).toHaveValue("20");
    await confirmUkCoS(page);
    await checkProfile(page);
    await expect(worker.getByText(passed, { exact: true })).toBeVisible();

    await writeFile(serverClock, "2027-01-01T00:01:00Z");
    await checkProfile(page);
    await expect(first).toHaveAttribute("data-route-id", "sg-employment-pass");
    await expect(worker.locator("time")).toHaveText("2027-01-01");
    await expect(employmentPass.locator("time")).toHaveText("2027-01-01");
    await expectUkEvidenceCleared(page);
    await expect(uk("ukSkilledAnnualPayGbp")).toHaveValue("55000");
    await expect(worker.getByText(pending, { exact: true })).toBeVisible();
    await expect(sg("sgEpCompassC2")).toHaveValue("20");
    await expect(employmentPass.getByText(passed, { exact: true })).toHaveCount(2);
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
    const newApplication = employmentPass.locator('[data-policy-id="sg-ep-stage-1-2025"]');
    await expect(newApplication.getByText("More information needed", { exact: true })).toBeVisible();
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

async function openCanadianProfile(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await openEnglish(page);
  await page.getByLabel("Main goal").selectOption("skilled-migration");
  return enterCanadianEvidence(page);
}

async function enterCanadianEvidence(page: Page) {
  const answer = (name: string) => page.locator(`#question-ca-express-entry-caFsw${name}`);
  for (const field of ["OutsideQuebec", "FirstTest", "PrimaryWork", "FundsDocumentable"]) {
    await answer(field).selectOption("yes");
  }
  for (const field of ["SecondLanguage", "CanadianWork", "CanadianStudy", "PartnerLanguage", "PartnerStudy", "PartnerWork", "CanadianRelative"]) {
    await answer(field).selectOption("no");
  }
  await answer("Offer").selectOption("none");
  await answer("PartnerStatus").selectOption("no-partner");
  await answer("Education").selectOption("three-plus");
  for (const [field, value] of Object.entries({
    Age: "30", Reading: "8", Writing: "8", Listening: "8", Speaking: "7",
    WorkYears: "6", FamilySize: "1", FundsCad: "15263",
  })) {
    await answer(field).fill(value);
  }
  return answer;
}

test("separates the Canadian pre-pool 67-point threshold from later decisions on mobile", async ({ page }) => {
  const answer = await openCanadianProfile(page);
  const results = await checkProfile(page);
  const canadian = results.locator('[data-route-id="ca-express-entry"]');
  const score = canadian.locator(".points-breakdown > div").filter({ hasText: "Confirmed from your answers" }).locator("dd");
  await expect(score).toHaveText("67");
  await expect(canadian.getByText("All checked conditions met", { exact: true })).toBeVisible();
  await expect(canadian.getByText("CRS score not calculated", { exact: true })).toBeVisible();
  await expect(canadian.getByText("Invitation not verified", { exact: true })).toBeVisible();
  await expect(canadian.getByText("Application eligibility not assessed", { exact: true })).toBeVisible();

  await answer("Listening").fill("7");
  await checkProfile(page);
  await expect(score).toHaveText("66");
  await expect(canadian.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();

  await answer("Listening").fill("");
  await checkProfile(page);
  await expect(canadian.getByText("More information needed", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "简体中文", exact: true }).click();
  const chineseResult = page.getByRole("region", { name: "你的路径核对结果" })
    .locator('[data-route-id="ca-express-entry"]');
  await expect(chineseResult.getByText("未核实是否收到邀请", { exact: true })).toBeVisible();
  await expect(chineseResult.getByText("未评估获邀后的申请资格", { exact: true })).toBeVisible();
});

test("reconfirms Canadian language and education evidence at Toronto midnight", async ({ page }) => {
  test.setTimeout(60_000);
  try {
    // A test result from 2024-12-05 reaches two years on the new Toronto date.
    await writeFile(serverClock, "2026-12-05T04:59:00Z");
    const answer = await openCanadianProfile(page);
    const results = await checkProfile(page);
    const canadian = results.locator('[data-route-id="ca-express-entry"]');
    const score = canadian.locator(".points-breakdown > div").filter({ hasText: "Confirmed from your answers" }).locator("dd");
    const met = canadian.getByText("All checked conditions met", { exact: true });
    await expect(canadian.locator("time")).toHaveText("2026-12-04");
    await expect(score).toHaveText("67");
    await expect(met).toBeVisible();

    await answer("SecondLanguage").selectOption("yes");
    await answer("PartnerStatus").selectOption("eligible-accompanying");
    await answer("PartnerLanguage").selectOption("yes");
    await answer("FamilySize").fill("2");
    await answer("FundsCad").fill("19001");
    await checkProfile(page);
    await expect(score).toHaveText("76");
    await expect(met).toBeVisible();

    await writeFile(serverClock, "2026-12-05T05:01:00Z");
    await checkProfile(page);
    await expect(canadian.locator("time")).toHaveText("2026-12-05");
    for (const field of ["FirstTest", "SecondLanguage", "PartnerLanguage", "Education"]) {
      await expect(answer(field)).toHaveValue("");
    }
    await expect(answer("Reading")).toHaveValue("8");
    await expect(answer("Speaking")).toHaveValue("7");
    await expect(answer("FundsCad")).toHaveValue("19001");
    await expect(answer("PartnerStudy")).toHaveValue("no");
    await expect(canadian.getByText("More information needed", { exact: true })).toBeVisible();
    await expect(met).toHaveCount(0);

    await answer("Education").selectOption("three-plus");
    await answer("SecondLanguage").selectOption("no");
    await answer("PartnerLanguage").selectOption("no");
    await answer("FirstTest").selectOption("no");
    await checkProfile(page);
    await expect(canadian.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();

    // The applicant supplies a current test with the same levels.
    await answer("FirstTest").selectOption("yes");
    await checkProfile(page);
    await expect(score).toHaveText("67");
    await expect(met).toBeVisible();
    await expect(canadian.getByText("Full eligibility still needs review", { exact: true })).toBeVisible();
  } finally {
    await rm(serverClock, { force: true });
  }
});

for (const field of ["PartnerLanguage", "PartnerStudy", "PartnerWork"]) {
  test(`rechecks the family size when Canadian ${field} points are claimed`, async ({ page }) => {
    const answer = await openCanadianProfile(page);
    await answer("Reading").fill("7");
    await answer("WorkYears").fill("2");
    await answer("PartnerStatus").selectOption("eligible-accompanying");
    await answer(field).selectOption("yes");

    const results = await checkProfile(page);
    const canadian = results.locator('[data-route-id="ca-express-entry"]');
    const score = canadian.locator(".points-breakdown > div").filter({ hasText: "Confirmed from your answers" }).locator("dd");
    await expect(score).toHaveText("67");
    await expect(canadian.getByText("More information needed", { exact: true })).toBeVisible();
    await expect(canadian.getByText("Minimum for these answers", { exact: true })).toHaveCount(0);
    await expect(canadian.getByText(/Confirm your family size/)).toBeVisible();

    await answer("FamilySize").fill("2");
    await answer("FundsCad").fill("19000.99");
    await checkProfile(page);
    await expect(canadian.getByText("19,001 CAD", { exact: true })).toBeVisible();
    await expect(canadian.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();

    await answer("FundsCad").fill("19001");
    await checkProfile(page);
    await expect(canadian.getByText("All checked conditions met", { exact: true })).toBeVisible();
  });
}

test("keeps Canadian partner status and the funds exemption independent", async ({ page }) => {
  const answer = await openCanadianProfile(page);
  await answer("Reading").fill("7");
  await answer("WorkYears").fill("2");
  await answer("PartnerWork").selectOption("yes");
  await answer("FamilySize").fill("2");
  await answer("FundsCad").fill("19001");

  await answer("PartnerStatus").selectOption("other-partner");
  const results = await checkProfile(page);
  const canadian = results.locator('[data-route-id="ca-express-entry"]');
  const score = canadian.locator(".points-breakdown > div").filter({ hasText: "Confirmed from your answers" }).locator("dd");
  await expect(score).toHaveText("62");
  await expect(canadian.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();

  await answer("PartnerStatus").selectOption("");
  await checkProfile(page);
  await expect(score).toHaveText("62");
  await expect(canadian.getByText("More information needed", { exact: true })).toBeVisible();

  await answer("PartnerStatus").selectOption("eligible-accompanying");
  await answer("FamilySize").fill("1");
  await answer("Offer").selectOption("ordinary-exempt");
  await checkProfile(page);
  await expect(canadian.getByText("All checked conditions met", { exact: true })).toBeVisible();
  await expect(canadian.getByText("Minimum for these answers", { exact: true })).toHaveCount(0);
});

test("credits a Canadian primary work year while the total is blank", async ({ page }) => {
  const answer = await openCanadianProfile(page);
  await answer("Education").selectOption("doctoral");
  for (const skill of ["Reading", "Writing", "Listening", "Speaking"]) await answer(skill).fill("9");
  await answer("WorkYears").fill("");

  const results = await checkProfile(page);
  const canadian = results.locator('[data-route-id="ca-express-entry"]');
  const score = canadian.locator(".points-breakdown > div").filter({ hasText: "Confirmed from your answers" }).locator("dd");
  const possible = canadian.locator(".points-breakdown > div").filter({ hasText: "Possible with missing evidence" }).locator("dd");
  await expect(score).toHaveText("70");
  await expect(possible).toHaveText("76");
  await expect(canadian.getByText("All checked conditions met", { exact: true })).toBeVisible();

  await answer("WorkYears").fill("0");
  await checkProfile(page);
  await expect(score).toHaveText("61");
  await expect(canadian.getByText("More information needed", { exact: true })).toBeVisible();

  await answer("WorkYears").fill("1");
  await checkProfile(page);
  await expect(score).toHaveText("70");
  await expect(possible).toHaveText("70");
});

test("checks three countries in one private draft across their local dates and a policy outage", async ({ page }) => {
  test.setTimeout(60_000);
  const privateFunds = "15263.17";
  const requests: string[] = [];
  page.on("request", (request) => requests.push(`${request.url()} ${request.postData() ?? ""}`));
  await page.setViewportSize({ width: 390, height: 844 });
  try {
    await writeFile(serverClock, "2026-12-31T15:59:00Z");
    await openEnglish(page);
    await enterUkJob(page);
    const uk = ukAnswers(page);
    await uk("ukSkilledApplyingFromAbroad").selectOption("yes");
    await uk("ukSkilledUsingAfghanNationality").selectOption("no");
    await confirmUkCoS(page);

    const sg = sgEpAnswers(page);
    await sg("sgEpInitialApplication").selectOption("yes");
    await sg("sgEpSingaporeJobOffer").selectOption("yes");
    await sg("sgEpAge").fill("30");
    await sg("sgEpFinancialSector").selectOption("no");
    await sg("sgEpFixedMonthlySalarySgd").fill("10000");
    await enterCompassForty(page);

    const ca = await enterCanadianEvidence(page);
    await ca("FundsCad").fill(privateFunds);
    await page.getByLabel("Main goal").selectOption("");
    const results = await checkProfile(page);
    const worker = results.locator('[data-route-id="uk-skilled-worker"]');
    const pass = results.locator('[data-route-id="sg-employment-pass"]');
    const expressEntry = results.locator('[data-route-id="ca-express-entry"]');
    const rank = results.locator(".match-card");
    const met = "All checked conditions met";
    const pending = "More information needed";
    for (const pathway of [worker, pass, expressEntry]) {
      await expect(pathway.getByText("Full eligibility still needs review", { exact: true })).toBeVisible();
    }
    await expect(worker.getByText(met, { exact: true })).toBeVisible();
    await expect(pass.getByText(met, { exact: true })).toHaveCount(2);
    await expect(expressEntry.getByText(met, { exact: true })).toBeVisible();
    await expect(expressEntry.getByText("Invitation not verified", { exact: true })).toBeVisible();

    await page.route("**/api/assessment", (route) => route.fulfill({ status: 503 }));
    await page.getByRole("button", { name: "Check published rules" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Current rules could not be loaded" })).toBeVisible();
    await expect(results).toHaveCount(0);
    await expect(uk("ukSkilledPayConfirmed")).toHaveValue("yes");
    await expect(sg("sgEpCompassC2")).toHaveValue("20");
    await expect(ca("FirstTest")).toHaveValue("yes");
    await expect(ca("FundsCad")).toHaveValue(privateFunds);
    await page.unroute("**/api/assessment");
    await checkProfile(page);
    await expect(pass.getByText(met, { exact: true })).toHaveCount(2);

    await writeFile(serverClock, "2026-12-31T16:01:00Z");
    await checkProfile(page);
    await expect(pass.locator("time")).toHaveText("2027-01-01");
    await expect(pass.locator('[data-policy-id="sg-ep-stage-2-compass"]').getByText(pending, { exact: true })).toBeVisible();
    await expect(sg("sgEpCompassC2")).toHaveValue("");
    await expect(uk("ukSkilledPayConfirmed")).toHaveValue("yes");
    await expect(expressEntry.locator("time")).toHaveText("2026-12-31");
    await expect(ca("FirstTest")).toHaveValue("yes");
    await expect(rank.nth(0)).toHaveAttribute("data-route-id", "ca-express-entry");
    await expect(rank.nth(1)).toHaveAttribute("data-route-id", "uk-skilled-worker");
    await enterCompassForty(page);

    await writeFile(serverClock, "2027-01-01T00:01:00Z");
    await checkProfile(page);
    await expect(worker.locator("time")).toHaveText("2027-01-01");
    await expectUkEvidenceCleared(page);
    await expect(sg("sgEpCompassC2")).toHaveValue("20");
    await expect(expressEntry.locator("time")).toHaveText("2026-12-31");
    await expect(rank.nth(1)).toHaveAttribute("data-route-id", "sg-employment-pass");

    await writeFile(serverClock, "2027-01-01T05:01:00Z");
    await checkProfile(page);
    await expect(expressEntry.locator("time")).toHaveText("2027-01-01");
    await expect(ca("FundsCad")).toHaveValue(privateFunds);
    await expect(ca("FirstTest")).toHaveValue("");
    await expect(ca("Education")).toHaveValue("");
    await expect(ca("SecondLanguage")).toHaveValue("no");
    await expect(expressEntry.getByText(pending, { exact: true })).toBeVisible();
    await ca("FirstTest").selectOption("yes");
    await ca("Education").selectOption("three-plus");
    await checkProfile(page);
    await expect(expressEntry.getByText(met, { exact: true })).toBeVisible();
    await ca("Listening").fill("7");
    await checkProfile(page);
    await expect(rank.first()).toHaveAttribute("data-route-id", "sg-employment-pass");
    await expect(expressEntry.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();
    await expect(pass.getByText(met, { exact: true })).toHaveCount(2);

    await page.getByRole("button", { name: "简体中文", exact: true }).click();
    const chineseResult = page.getByRole("region", { name: "你的路径核对结果" })
      .locator('[data-route-id="ca-express-entry"]');
    await expect(chineseResult.getByText("未核实是否收到邀请", { exact: true })).toBeVisible();
    await expect(chineseResult.getByText("完整资格仍待核实", { exact: true })).toBeVisible();
    expect(requests.some((request) => request.includes(privateFunds))).toBe(false);
    expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(privateFunds);
  } finally {
    await rm(serverClock, { force: true });
  }
});

test("checks a Singapore renewal and unknown COMPASS points in both languages on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  try {
    await writeFile(serverClock, "2027-12-01T12:00:00Z");
    await openEnglish(page);
    await page.getByLabel("Main goal").selectOption("skilled-work");
    const answer = (name: string) => page.locator(`#question-sg-employment-pass-${name}`);
    await answer("sgEpInitialApplication").selectOption("no");
    await answer("sgEpRenewalOrdinary").selectOption("yes");
    await expect(answer("sgEpSingaporeJobOffer")).toHaveCount(0);
    await answer("sgEpRenewalExpiryDate").fill("2028-01-01");
    await answer("sgEpRenewalSameEmployerRole").selectOption("yes");
    await answer("sgEpAge").fill("30");
    await answer("sgEpFinancialSector").selectOption("yes");
    await answer("sgEpFixedMonthlySalarySgd").fill("8540.99");
    await answer("sgEpCompassOverseasIct").selectOption("no");
    await answer("sgEpCompassShortRole").selectOption("no");
    await answer("sgEpCompassC1").selectOption("20");
    await answer("sgEpCompassC2").selectOption("10");

    const results = await checkProfile(page);
    const pathway = results.locator('[data-route-id="sg-employment-pass"]');
    const renewal = pathway.locator('[data-policy-id="sg-ep-stage-1-renewal"]');
    const compass = pathway.locator('[data-policy-id="sg-ep-stage-2-compass"]');
    await expect(renewal.getByText(/8,541/)).toBeVisible();
    await expect(renewal.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();
    await expect(compass.getByText("More information needed", { exact: true })).toBeVisible();

    await answer("sgEpRenewalExpiryDate").fill("2027-12-31");
    await expect(answer("sgEpCompassC1")).toHaveValue("");
    await answer("sgEpCompassC1").selectOption("20");
    await answer("sgEpCompassC2").selectOption("10");
    await answer("sgEpCompassC3").selectOption("10");
    await answer("sgEpCompassC4").selectOption("0");
    await answer("sgEpCompassC5").selectOption("0");
    await answer("sgEpCompassC6").selectOption("0");
    await checkProfile(page);
    await expect(renewal.getByText(/7,982/)).toBeVisible();
    await expect(compass.getByText("All checked conditions met", { exact: true })).toBeVisible();
    await expect(pathway.getByText("Full eligibility still needs review", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "简体中文" }).click();
    await expect(page.getByLabel("现有就业准证到期日")).toHaveValue("2027-12-31");
    const chinesePathway = page.getByRole("region", { name: "你的路径核对结果" }).locator('[data-route-id="sg-employment-pass"]');
    await expect(chinesePathway.getByRole("heading", { name: "COMPASS 积分或豁免核对" })).toBeVisible();
    await expect(chinesePathway.getByText("完整资格仍待核实", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  } finally {
    await rm(serverClock, { force: true });
  }
});

test("stops a renewal on its expiry date at Singapore midnight", async ({ page }) => {
  try {
    await writeFile(serverClock, "2026-12-01T15:59:00Z");
    await openEnglish(page);
    await page.getByLabel("Main goal").selectOption("skilled-work");
    const answer = sgEpAnswers(page);
    await answer("sgEpInitialApplication").selectOption("no");
    await answer("sgEpRenewalOrdinary").selectOption("yes");
    await answer("sgEpRenewalExpiryDate").fill("2026-12-02");
    await answer("sgEpRenewalSameEmployerRole").selectOption("yes");
    await answer("sgEpAge").fill("30");
    await answer("sgEpFinancialSector").selectOption("no");
    await answer("sgEpFixedMonthlySalarySgd").fill("22500");
    const results = await checkProfile(page);
    const pathway = results.locator('[data-route-id="sg-employment-pass"]');
    const salary = pathway.locator('[data-policy-id="sg-ep-stage-1-renewal"]');
    const compass = pathway.locator('[data-policy-id="sg-ep-stage-2-compass"]');
    await expect(pathway.getByText("All checked conditions met", { exact: true })).toHaveCount(2);

    await writeFile(serverClock, "2026-12-01T16:01:00Z");
    await checkProfile(page);
    await expect(pathway.locator("time")).toHaveText("2026-12-02");
    await expect(salary.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();
    await expect(salary.getByText(/ask your employer to apply for a new pass/)).toBeVisible();
    await expect(compass.getByText("These checks do not apply", { exact: true })).toBeVisible();
    await expect(pathway.getByText("All checked conditions met", { exact: true })).toHaveCount(0);
    await expect(results.locator(".match-card").first()).toHaveAttribute("data-route-id", "uk-skilled-worker");
  } finally {
    await rm(serverClock, { force: true });
  }
});

test("ranks required EP stages together and shows missing coverage after withdrawal", async ({ page }) => {
  await openEnglish(page);
  await page.getByLabel("Main goal").selectOption("skilled-work");
  const answer = sgEpAnswers(page);
  await answer("sgEpInitialApplication").selectOption("yes");
  await answer("sgEpSingaporeJobOffer").selectOption("yes");
  await answer("sgEpAge").fill("30");
  await answer("sgEpFinancialSector").selectOption("no");
  await answer("sgEpFixedMonthlySalarySgd").fill("5000");
  await enterCompassForty(page);

  const results = await checkProfile(page);
  const firstMatch = results.locator(".match-card").first();
  const pathway = results.locator('[data-route-id="sg-employment-pass"]');
  const salary = pathway.locator('[data-policy-id="sg-ep-stage-1-2025"]');
  const compass = pathway.locator('[data-policy-id="sg-ep-stage-2-compass"]');
  await expect(pathway.locator("[data-policy-id]").first()).toHaveAttribute("data-policy-id", "sg-ep-stage-1-2025");
  await expect(salary.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();
  await expect(compass.getByText("All checked conditions met", { exact: true })).toBeVisible();
  await expect(firstMatch).toHaveAttribute("data-route-id", "uk-skilled-worker");

  await answer("sgEpFixedMonthlySalarySgd").fill("");
  await expect(answer("sgEpCompassC2")).toHaveValue("");
  await answer("sgEpCompassOverseasIct").selectOption("yes");
  await checkProfile(page);
  await expect(salary.getByText("More information needed", { exact: true })).toBeVisible();
  await expect(compass.getByText("All checked conditions met", { exact: true })).toBeVisible();
  await expect(firstMatch).toHaveAttribute("data-route-id", "uk-skilled-worker");

  await answer("sgEpFixedMonthlySalarySgd").fill("8000");
  await expect(answer("sgEpCompassOverseasIct")).toHaveValue("");
  await enterCompassForty(page);
  await checkProfile(page);
  await expect(pathway.getByText("All checked conditions met", { exact: true })).toHaveCount(2);
  await expect(firstMatch).toHaveAttribute("data-route-id", "sg-employment-pass");

  for (const [withdrawn, missing] of [["sg-ep-stage-1-2025", "qualifying-salary"], ["sg-ep-stage-2-compass", "compass"]]) {
    await page.route("**/api/assessment", async (route) => {
      const live = await route.fetch();
      const metadata = await live.json();
      const epPolicies = metadata.policies["sg-employment-pass"].policies as { id: string }[];
      metadata.policies["sg-employment-pass"].policies = epPolicies.filter(({ id }) => id !== withdrawn);
      await route.fulfill({ response: live, json: metadata });
    });
    await checkProfile(page);
    await expect(pathway.locator(`[data-stage-id="${missing}"]`).getByText(/No published check covers this stage/)).toBeVisible();
    await expect(firstMatch).toHaveAttribute("data-route-id", "uk-skilled-worker");
    await page.unroute("**/api/assessment");
  }

  await checkProfile(page);
  await expect(answer("sgEpCompassC2")).toHaveValue("20");
  await page.route("**/api/assessment", (route) => route.fulfill({ status: 503 }));
  await page.getByRole("button", { name: "Check published rules" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Current rules could not be loaded" })).toBeVisible();
  await expect(answer("sgEpCompassC2")).toHaveValue("20");
  await page.unroute("**/api/assessment");

  await checkProfile(page);
  await expect(answer("sgEpCompassC2")).toHaveValue("20");
  await expect(pathway.getByText("All checked conditions met", { exact: true })).toHaveCount(2);

  await page.route("**/api/assessment", async (route) => {
    const live = await route.fetch();
    const metadata = await live.json();
    const epPolicies = metadata.policies["sg-employment-pass"].policies as { id: string; version: string }[];
    metadata.policies["sg-employment-pass"].policies = epPolicies.map((policy) =>
      policy.id === "sg-ep-stage-2-compass" ? { ...policy, version: policy.version + ".test-update" } : policy,
    );
    await route.fulfill({ response: live, json: metadata });
  });
  await checkProfile(page);
  await expect(answer("sgEpCompassC2")).toHaveValue("");
  await expect(compass.getByText("More information needed", { exact: true })).toBeVisible();
});

test("requires new COMPASS confirmations when the C1 expiry edition or application type changes", async ({ page }) => {
  try {
    await writeFile(serverClock, "2027-03-01T12:00:00Z");
    await openEnglish(page);
    await page.getByLabel("Main goal").selectOption("skilled-work");
    const answer = sgEpAnswers(page);
    await answer("sgEpInitialApplication").selectOption("no");
    await answer("sgEpRenewalOrdinary").selectOption("yes");
    await answer("sgEpRenewalExpiryDate").fill("2027-06-30");
    await answer("sgEpRenewalSameEmployerRole").selectOption("yes");
    await answer("sgEpAge").fill("30");
    await answer("sgEpFinancialSector").selectOption("no");
    await answer("sgEpFixedMonthlySalarySgd").fill("10000");
    await enterCompassForty(page);
    const results = await checkProfile(page);
    const compass = results.locator('[data-policy-id="sg-ep-stage-2-compass"]');
    await expect(compass.getByText("All checked conditions met", { exact: true })).toBeVisible();

    await answer("sgEpRenewalExpiryDate").fill("2027-07-01");
    await expect(answer("sgEpCompassC2")).toHaveValue("");
    await expect(answer("sgEpCompassC3")).toHaveValue("");
    await checkProfile(page);
    await expect(compass.getByText("More information needed", { exact: true })).toBeVisible();

    await answer("sgEpCompassC1").selectOption("20");
    await answer("sgEpCompassShortRole").selectOption("yes");
    await answer("sgEpInitialApplication").selectOption("yes");
    await answer("sgEpSingaporeJobOffer").selectOption("yes");
    await expect(answer("sgEpCompassC1")).toHaveValue("");
    await expect(answer("sgEpCompassShortRole")).toHaveValue("");
    await checkProfile(page);
    await expect(compass.getByText("More information needed", { exact: true })).toBeVisible();
  } finally {
    await rm(serverClock, { force: true });
  }
});

test("requires the ordinary pass type for the 180-day renewal window", async ({ page }) => {
  await openEnglish(page);
  await page.getByLabel("Main goal").selectOption("skilled-work");
  const answer = sgEpAnswers(page);
  await answer("sgEpInitialApplication").selectOption("no");
  await answer("sgEpRenewalExpiryDate").fill("2027-03-31");
  await answer("sgEpRenewalSameEmployerRole").selectOption("yes");
  await answer("sgEpAge").fill("30");
  await answer("sgEpFinancialSector").selectOption("no");
  await answer("sgEpFixedMonthlySalarySgd").fill("22500");

  const type = page.getByLabel("Which type of Employment Pass do you currently hold?");
  const results = await checkProfile(page);
  const firstMatch = results.locator(".match-card").first();
  const pathway = results.locator('[data-route-id="sg-employment-pass"]');
  const salary = pathway.locator('[data-policy-id="sg-ep-stage-1-renewal"]');
  const compass = pathway.locator('[data-policy-id="sg-ep-stage-2-compass"]');
  const passed = pathway.getByText("All checked conditions met", { exact: true });
  const renewalWindow = pathway.getByText(/ordinary EP renewal window has opened/);

  await expect(pathway.locator("time")).toHaveText("2026-11-28");
  await expect(type).toHaveValue("");
  await expect(salary.getByText("More information needed", { exact: true })).toBeVisible();
  await expect(compass.getByText("More information needed", { exact: true })).toBeVisible();
  await expect(renewalWindow).toHaveCount(0);
  await expect(firstMatch).toHaveAttribute("data-route-id", "uk-skilled-worker");

  await type.selectOption("yes");
  await enterCompassForty(page);
  await answer("sgEpCompassShortRole").selectOption("yes");
  await checkProfile(page);
  await expect(passed).toHaveCount(2);
  await expect(firstMatch).toHaveAttribute("data-route-id", "sg-employment-pass");

  await type.selectOption("no");
  await expect(answer("sgEpCompassC2")).toHaveValue("");
  await expect(answer("sgEpCompassShortRole")).toHaveValue("");
  await checkProfile(page);
  await expect(pathway.getByText(/separate three-month renewal window/)).toBeVisible();
  await expect(pathway.locator('[data-stage-id="qualifying-salary"]')).toContainText("No published check covers this stage");
  await expect(renewalWindow).toHaveCount(0);
  await expect(passed).toHaveCount(0);
  await expect(firstMatch).toHaveAttribute("data-route-id", "uk-skilled-worker");

  const snapshots = ["sg-ep-stage-1-renewal", "sg-ep-stage-2-compass"];
  for (const present of snapshots) {
    await page.route("**/api/assessment", async (route) => {
      const live = await route.fetch();
      const metadata = await live.json();
      const epPolicies = metadata.policies["sg-employment-pass"].policies as { id: string }[];
      metadata.policies["sg-employment-pass"].policies = epPolicies.filter(({ id }) => id === present);
      await route.fulfill({ response: live, json: metadata });
    });
    await checkProfile(page);
    await expect(type).toHaveValue("no");
    await expect(passed).toHaveCount(0);
    await expect(renewalWindow).toHaveCount(0);
    await expect(firstMatch).toHaveAttribute("data-route-id", "uk-skilled-worker");

    await type.selectOption("yes");
    await checkProfile(page);
    await expect(passed).toHaveCount(1);
    await expect(firstMatch).toHaveAttribute("data-route-id", "uk-skilled-worker");
    await type.selectOption("no");
    await page.unroute("**/api/assessment");
  }

  await answer("sgEpRenewalExpiryDate").fill("2026-11-28");
  await checkProfile(page);
  await expect(salary.getByText("A checked requirement is unmet", { exact: true })).toBeVisible();
  await expect(salary.getByText(/ask your employer to apply for a new pass/)).toBeVisible();
  await expect(compass.getByText("These checks do not apply", { exact: true })).toBeVisible();
  await expect(passed).toHaveCount(0);
});
