/**
 * The rules of FUZZYSCORE and FUZZYLOOKUP: how alike two texts are, from 0 (nothing shared) to 1 (the
 * same), compared by Unicode code points so a character outside the BMP (`𠮷`) counts once. Two measures,
 * as rapidfuzz computes them: the normalized Levenshtein similarity, 1 - distance / the longer length,
 * and the Jaro-Winkler similarity (prefix weight 0.1 over at most 4 characters, added above 0.7).
 */

export type FuzzyMethod = "levenshtein" | "jaro-winkler";
export const FUZZY_METHODS: readonly FuzzyMethod[] = ["levenshtein", "jaro-winkler"];

export const isFuzzyMethod = (name: string): name is FuzzyMethod => FUZZY_METHODS.some((method) => method === name);

/** How many character pairs one comparison, or one lookup over its candidates, may weigh: past it the
 *  answer is #NUM! rather than a calculation that holds the sheet for seconds. */
export const MAX_COMPARED_PAIRS = 50_000_000;

const PREFIX_WEIGHT = 0.1;
const MAX_PREFIX = 4;
const BOOST_ABOVE = 0.7;
const JARO_PARTS = 3;

/** A text's code points, the unit both measures count in. */
export const codePoints = (text: string): number[] => Array.from(text, (character) => character.codePointAt(0) ?? 0);

/** The Levenshtein distance: the fewest insertions, deletions and substitutions turning `a` into `b`. */
export function levenshteinDistance(a: readonly number[], b: readonly number[]): number {
  const previous = Array.from({ length: b.length + 1 }, (_, at) => at);
  a.forEach((fromA, row) => {
    const diagonal = { value: previous[0] ?? 0 };
    previous[0] = row + 1;
    b.forEach((fromB, column) => {
      const above = previous[column + 1] ?? 0;
      const substitution = diagonal.value + (fromA === fromB ? 0 : 1);
      previous[column + 1] = Math.min(above + 1, (previous[column] ?? 0) + 1, substitution);
      diagonal.value = above;
    });
  });
  return previous[b.length] ?? 0;
}

/** 1 - distance / the longer length; two empty texts are the same, 1. */
export function levenshteinSimilarity(a: readonly number[], b: readonly number[]): number {
  const longer = Math.max(a.length, b.length);
  return longer === 0 ? 1 : 1 - levenshteinDistance(a, b) / longer;
}

/** For each character of `a`, the position of the character of `b` it matches within the window, or -1. */
function jaroMatches(a: readonly number[], b: readonly number[]): number[] {
  const window = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const taken = b.map(() => false);
  return a.map((character, at) => {
    const from = Math.max(0, at - window);
    const to = Math.min(b.length - 1, at + window);
    const found = b.findIndex((other, position) => position >= from && position <= to && !taken[position] && other === character);
    if (found >= 0) taken[found] = true;
    return found;
  });
}

/** The Jaro similarity: matching characters within the window, less half the out-of-order ones taken
 *  down to a whole number, as rapidfuzz (and Winkler's own strcmp95) counts them. */
export function jaroSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 && b.length === 0) return 1;
  const matchedAt = jaroMatches(a, b);
  const fromA = a.filter((_character, at) => (matchedAt[at] ?? -1) >= 0);
  const positionsInB = matchedAt.filter((position) => position >= 0).toSorted((left, right) => left - right);
  const matches = fromA.length;
  if (matches === 0) return 0;
  const transpositions = Math.floor(fromA.filter((character, at) => character !== b[positionsInB[at] ?? 0]).length / 2);
  return (matches / a.length + matches / b.length + (matches - transpositions) / matches) / JARO_PARTS;
}

/** The Jaro-Winkler similarity: Jaro, raised for a shared prefix when it is above 0.7. */
export function jaroWinklerSimilarity(a: readonly number[], b: readonly number[]): number {
  const jaro = jaroSimilarity(a, b);
  if (jaro <= BOOST_ABOVE) return jaro;
  const limit = Math.min(MAX_PREFIX, a.length, b.length);
  const prefix = Array.from({ length: limit }).findIndex((_unused, at) => a[at] !== b[at]);
  return Math.min(1, jaro + (prefix < 0 ? limit : prefix) * PREFIX_WEIGHT * (1 - jaro));
}

/** The similarity of two texts' code points by `method`. */
export const similarity = (method: FuzzyMethod, a: readonly number[], b: readonly number[]): number =>
  method === "levenshtein" ? levenshteinSimilarity(a, b) : jaroWinklerSimilarity(a, b);

/** Whether a Levenshtein similarity of at least `threshold` is out of reach by the lengths alone. */
const tooFarApart = (method: FuzzyMethod, a: readonly number[], b: readonly number[], threshold: number): boolean => {
  const longer = Math.max(a.length, b.length);
  return method === "levenshtein" && longer > 0 && 1 - Math.abs(a.length - b.length) / longer < threshold;
};

/** A lookup's choice: the 0-based position of the best candidate and its score. */
export interface FuzzyChoice {
  index: number;
  score: number;
}

/** What a lookup is asked: the query, the candidates (null where a cell takes no part), and how to score them. */
export interface FuzzyQuery {
  query: readonly number[];
  candidates: readonly (readonly number[] | null)[];
  threshold: number;
  method: FuzzyMethod;
}

/** The candidates worth scoring, or "too large" when scoring them would weigh past MAX_COMPARED_PAIRS. */
function scoredCandidates(lookup: FuzzyQuery): number[] | "too large" {
  const { query, candidates, threshold, method } = lookup;
  const kept = candidates.flatMap((candidate, index) => (candidate === null || tooFarApart(method, query, candidate, threshold) ? [] : [index]));
  const weight = kept.reduce((total, index) => total + query.length * (candidates[index]?.length ?? 0), 0);
  return weight > MAX_COMPARED_PAIRS ? "too large" : kept;
}

/** rapidfuzz `process.extractOne(query, choices, score_cutoff=threshold)`: the first best-scoring
 *  candidate at or above the threshold; null when none reaches it; "too large" past the work bound. */
export function bestMatch(lookup: FuzzyQuery): FuzzyChoice | null | "too large" {
  const kept = scoredCandidates(lookup);
  if (kept === "too large") return kept;
  return kept.reduce<FuzzyChoice | null>((best, index) => {
    const score = similarity(lookup.method, lookup.query, lookup.candidates[index] ?? []);
    return score >= lookup.threshold && (best === null || score > best.score) ? { index, score } : best;
  }, null);
}
