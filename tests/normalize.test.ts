import { describe, expect, it } from "vitest";
import { compactKey, isAcceptedAnswer, levenshtein, normalizeAnswer } from "@/lib/normalize";
import { QUESTIONS } from "@/content/questions";

const accepts = (id: string, input: string) => {
  const q = QUESTIONS.find((x) => x.id === id)!;
  return isAcceptedAnswer(input, [q.canonicalAnswer, ...q.aliases], q.acceptedAnswerPolicy);
};

describe("normalizeAnswer", () => {
  it("is deterministic and trims unicode whitespace", () => {
    expect(normalizeAnswer("   Carbon Dioxide \n")).toBe("carbon dioxide");
    expect(normalizeAnswer("Carbon Dioxide")).toBe(normalizeAnswer("carbon dioxide"));
  });
  it("normalizes subscripts and superscripts", () => {
    expect(compactKey("CO₂")).toBe("co2");
    expect(compactKey("CO₃²⁻")).toBe(compactKey("CO3 2-"));
  });
  it("strips accents, punctuation and leading articles", () => {
    expect(normalizeAnswer("The Ocean-Acidification!")).toBe("ocean acidification");
    expect(normalizeAnswer("Sêagrass")).toBe("seagrass");
    expect(normalizeAnswer("an  OAE.")).toBe("oae");
  });
  it("levenshtein caps work", () => {
    expect(levenshtein("kelp", "kelp")).toBe(0);
    expect(levenshtein("kelp", "help")).toBe(1);
  });
});

describe("question bank", () => {
  it("has exactly seven English questions with 5 problem + 2 solution", () => {
    expect(QUESTIONS).toHaveLength(7);
    expect(QUESTIONS.filter((q) => q.category === "problem")).toHaveLength(5);
    expect(QUESTIONS.filter((q) => q.category === "solution")).toHaveLength(2);
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(7);
    QUESTIONS.forEach((q, i) => {
      expect(q.order).toBe(i + 1);
      expect(q.referenceUrl).toMatch(/^https:\/\//);
      expect(q.explanation.length).toBeGreaterThan(60);
    });
  });
  it("contains no CJK characters anywhere (English only)", () => {
    const text = JSON.stringify(QUESTIONS);
    expect(/[぀-ヿ㐀-鿿가-힯]/.test(text)).toBe(false);
  });
  it("accepts all canonical answers and aliases", () => {
    for (const q of QUESTIONS) for (const a of [q.canonicalAnswer, ...q.aliases]) expect(accepts(q.id, a), `${q.id}: ${a}`).toBe(true);
  });
});

describe("answer matching", () => {
  it.each([
    ["q1-co2", "CO2"], ["q1-co2", "co₂"], ["q1-co2", " Carbon dioxide "], ["q1-co2", "c o 2"], ["q1-co2", "carbon dioxide (CO2)"],
    ["q2-acidification", "Ocean Acidification"], ["q4-industry", "Aquaculture"], ["q4-industry", "oyster farming"], ["q5-justice", "environmental injustice"],
    ["q6-kelp-seagrass", "Sea-grass"], ["q6-kelp-seagrass", "KELP"], ["q7-oae", "O.A.E."], ["q7-oae", "ocean alkalinity enhancement"],
  ])("%s accepts %s", (id, input) => expect(accepts(id, input)).toBe(true));

  it.each([
    ["q1-co2", "carbon"], ["q1-co2", "methane"], ["q1-co2", "carbon monoxide"], ["q1-co2", "co"], ["q1-co2", ""],
    ["q2-acidification", "acid rain"], ["q2-acidification", "ocean"], ["q4-industry", "tourism"], ["q5-justice", "justice"], ["q6-kelp-seagrass", "coral"],
    ["q6-kelp-seagrass", "kelp and coral"], ["q7-oae", "ocean acidification"], ["q7-oae", "alkalinity"],
  ])("%s rejects %s", (id, input) => expect(accepts(id, input)).toBe(false));
});

describe("Q3 — economic impact (flexible)", () => {
  const ok = [
    // the listed answers, in many spellings / wordings
    "Job loss", "job losses", "jobs lost", "loss of jobs", "lost jobs", "losing jobs", "fewer jobs", "JOB-LOSS", "  job   loss ",
    "Unemployment", "unemployed fishermen", "unemploymant", "layoffs",
    "Loss of income", "income loss", "lost income", "less income", "lower incomes", "reduced income", "Reduced Income", "income reduction", "incomes decline", "less money",
    "Reduced seafood production", "reduced sea food production", "seafood production decreases", "less seafood", "lower seafood production", "smaller harvests", "less catch", "fewer shellfish to sell",
    "Declining fishing revenue", "decline in fishing revenue", "fishing revenue declines", "lower revenue", "loss of revenue", "revenue loss", "less profit", "lower profits",
    "Economic losses", "economic loss", "economic lost", "econimic losses", "economic damage", "financial loss", "the economy suffers", "economic decline",
    "fishing industry hurt", "loss of tourism", "higher seafood prices", "rising costs",
  ];
  const no = ["", "fishing", "aquaculture", "seafood", "ocean acidification", "lower pH", "coral bleaching", "more jobs", "increased income", "harm to fish",
    "fish die", "damaged shells", "habitat loss", "loss of biodiversity", "carbonate ions", "co2", "pollution", "jobs", "income", "money"];
  it.each(ok)("accepts %j", (a) => expect(accepts("q3-economic", a)).toBe(true));
  it.each(no)("rejects %j", (a) => expect(accepts("q3-economic", a)).toBe(false));
});

describe("Q4 — coastal industry (flexible)", () => {
  const ok = [
    "Fishing", "fishing industry", "fishin", "FISHING", "Commercial fishing", "commercial fisheries", "Fisheries", "fishery", "fisherys", "fishermen",
    "Fish farming", "fish farms", "fish farm", "Shellfish farming", "shell fish farming", "shellfish farms", "shellfish", "shellfish industry", "shelfish farming",
    "Oyster farming", "oyster farms", "oysters", "oyster industry", "oyster hatcheries", "Aquaculture", "aquaculter", "aqua culture", "mariculture",
    "Seafood industry", "sea food industry", "seafood", "Seafood production", "seafood businesses", "clam farming", "mussel farms", "crab fishing",
  ];
  const no = ["", "tourism", "shipping", "oil drilling", "farming", "agriculture", "fish", "ocean acidification", "job loss", "coral reefs", "carbonate", "boats", "kelp"];
  it.each(ok)("accepts %j", (a) => expect(accepts("q4-industry", a)).toBe(true));
  it.each(no)("rejects %j", (a) => expect(accepts("q4-industry", a)).toBe(false));
});

describe("Q1, Q2, Q5–Q7 stay strict", () => {
  it("exact questions don't get plural/typo/keyword matching", () => {
    expect(accepts("q1-co2", "carbon dioxides")).toBe(false);
    expect(accepts("q2-acidification", "ocean acidifcation")).toBe(false);
    expect(accepts("q6-kelp-seagrass", "kelps")).toBe(false);
    for (const id of ["q1-co2", "q2-acidification", "q5-justice", "q6-kelp-seagrass", "q7-oae"]) {
      expect(QUESTIONS.find((q) => q.id === id)!.acceptedAnswerPolicy.mode).toBe("exact");
    }
  });
});
