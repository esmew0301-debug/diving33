/**
 * Deterministic answer normalization. Pure, no I/O, unit-tested in tests/normalize.test.ts.
 *
 *  - Unicode NFKC (CO₂ → CO2, CO₃²⁻ → CO32−, full-width letters → ASCII)
 *  - strip accents (NFD + remove combining marks)
 *  - lower-case, trim, collapse Unicode whitespace
 *  - harmless punctuation → space, "&" → "and"
 *  - drop a leading article ("the", "a", "an")
 *
 * `compactKey` additionally removes all spaces so "O A E", "sea grass" and "CO 2"
 * match "oae", "seagrass", "co2". Matching is always against an explicit alias list;
 * there is no substring or semantic matching.
 */

const MAX_INPUT = 200;

export function normalizeAnswer(raw: string): string {
  let s = String(raw ?? "").slice(0, MAX_INPUT);
  s = s.normalize("NFKC");
  s = s.normalize("NFD").replace(/\p{M}+/gu, "");
  s = s.toLowerCase();
  s = s.replace(/&/g, " and ");
  // anything that is not a latin letter or digit becomes a space (punctuation, dashes, quotes, symbols)
  s = s.replace(/[^a-z0-9]+/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  s = s.replace(/^(the|a|an) /, "");
  return s;
}

export function compactKey(raw: string): string {
  return normalizeAnswer(raw).replace(/ /g, "");
}

export function levenshtein(a: string, b: string, cap = 3): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > cap) return cap + 1;
    prev = cur;
  }
  return prev[b.length];
}

export interface MatchPolicy {
  maxEditDistance: number;
  minLengthForTypos: number;
  /**
   * Flexible questions only (open-ended "name one …" answers). Besides the exact alias match:
   *  - singular/plural and small typos are ignored (word by word, longer words only);
   *  - `rules`: the answer is also correct when, for ANY rule, every slot of that rule has one of
   *    its words somewhere in the answer, e.g. [["income","revenue"],["loss","lower","reduced"]]
   *    accepts "lower income" and "loss of revenue" but not "more income".
   */
  flexible?: { rules: string[][][]; maxWords: number };
}

/** Crude English singular: fisheries → fishery, losses → loss, oysters → oyster (never touches "less", "business"). */
export function singular(w: string): string {
  if (w.length <= 3 || w.endsWith("ss") || w.endsWith("us") || w.endsWith("is")) return w;
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y";
  if (/(ss|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith("s")) return w.slice(0, -1);
  return w;
}

/** Words of the answer (singular), plus every two neighbours joined ("shell fish" → "shellfish", "sea food" → "seafood"). */
function answerWords(raw: string): string[] {
  const ws = normalizeAnswer(raw).split(" ").filter(Boolean).map(singular);
  const joined = ws.slice(1).map((w, i) => singular(ws[i] + w));
  return [...ws, ...joined];
}

/**
 * Same word, allowing 1 typo in words of 6+ letters and 2 in words of 9+ letters. The first two
 * letters must match, so real look-alike words never count: increased ≠ decreased, agriculture ≠ aquaculture.
 */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.slice(0, 2) !== b.slice(0, 2)) return false;
  const n = Math.min(a.length, b.length);
  const cap = n >= 9 ? 2 : n >= 6 ? 1 : 0;
  return cap > 0 && levenshtein(a, b, cap) <= cap;
}

const phraseKey = (raw: string) => normalizeAnswer(raw).split(" ").filter(Boolean).map(singular).join(" ");

/** Whole-answer comparison, word by word, plural-insensitive and typo-tolerant. */
function samePhrase(input: string, alias: string): boolean {
  const a = phraseKey(input).split(" ");
  const b = phraseKey(alias).split(" ");
  if (a.join("") === b.join("")) return true; // "shell fish farming" = "shellfish farming"
  return a.length === b.length && a.every((w, i) => sameWord(w, b[i]));
}

export function isAcceptedAnswer(
  input: string,
  accepted: string[],
  policy: MatchPolicy = { maxEditDistance: 0, minLengthForTypos: 99 },
): boolean {
  const key = compactKey(input);
  if (!key) return false;
  const keys = accepted.map(compactKey).filter(Boolean);
  if (keys.includes(key)) return true;
  if (policy.maxEditDistance > 0) {
    if (keys.some((k) => k.length >= policy.minLengthForTypos && levenshtein(key, k, policy.maxEditDistance) <= policy.maxEditDistance)) return true;
  }
  const flex = policy.flexible;
  if (!flex) return false;
  if (accepted.some((a) => samePhrase(input, a))) return true;
  const words = answerWords(input);
  if (normalizeAnswer(input).split(" ").length > flex.maxWords) return false;
  return flex.rules.some((rule) => rule.every((slot) => slot.some((w) => words.some((x) => sameWord(x, singular(w))))));
}
