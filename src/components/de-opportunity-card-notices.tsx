import { deOpportunityCardFaq } from "../data/de-opportunity-card-scope";
import type { DePointsCoverage } from "../server/assessment";
import { OfficialLink, type Language } from "./policy-result";

const officialGuidance = { en: "Official Opportunity Card guidance", zh: "机会卡官方指引" };

const coverageText = {
  expired: {
    en: "For the points mechanism, funding evidence for the current year still needs verification. The earlier assessment window has ended.",
    zh: "积分路径本年度资金标准仍待核实。上一核对周期已结束。",
  },
  unpublished: {
    en: "The points mechanism is awaiting publication of an approved rule snapshot for personal checks.",
    zh: "积分路径仍待发布经批准的个人核对规则快照。",
  },
  unavailable: {
    en: "The points mechanism’s rules could not be verified for this assessment date.",
    zh: "积分路径仍待核实本次日期适用的规则。",
  },
};

export function DePointsCoverageNotice({ coverage, language }: { coverage: DePointsCoverage; language: Language }) {
  if (coverage === "current") return null;
  return (
    <p className="route-scope" data-de-points-coverage={coverage}>
      {coverageText[coverage][language]}{" "}
      <OfficialLink href={deOpportunityCardFaq} label={officialGuidance[language]} />
    </p>
  );
}

const searchExtension = {
  title: { en: "Extension of a shorter initial search card", zh: "较短首次求职机会卡的普通延期" },
  status: { en: "Application conditions not checked", zh: "此情形的申请条件暂未核对" },
  limit: {
    en: "The search card, including an ordinary extension, has a total limit of 12 months.",
    zh: "求职机会卡累计最长 12 个月，包含普通延期。",
  },
  capped: {
    en: "A search card that has already reached 12 months, or would exceed 12 months after the extension, cannot receive an ordinary extension for that period.",
    zh: "已累计满 12 个月，或拟延期后会超过 12 个月的求职机会卡，无法按所填时长办理普通延期。",
  },
  details: {
    en: "If the initial card was issued for a shorter period, ask the local immigration authority to review the circumstances and evidence for an ordinary extension.",
    zh: "若首次机会卡签发时长较短，请当地外国人管理部门核对你的情形及普通延期所需证明。",
  },
};

export function DeSearchExtensionNotice({ exceedsLimit, language }: { exceedsLimit: boolean; language: Language }) {
  return (
    <section className="empty-state" aria-labelledby="de-search-extension-title">
      <h3 id="de-search-extension-title">{searchExtension.title[language]}</h3>
      <p><strong>{searchExtension.status[language]}</strong></p>
      <p>{searchExtension.limit[language]} {searchExtension[exceedsLimit ? "capped" : "details"][language]}</p>
      <OfficialLink className="text-link" href={deOpportunityCardFaq} label={officialGuidance[language]} />
    </section>
  );
}
