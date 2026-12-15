/**
 * NGRAMS' and TFIDF's rules, as scikit-learn 1.10.0's `CountVectorizer(ngram_range=(n, n))` and
 * `TfidfVectorizer(ngram_range=(n, n))` analyse words: each text lowercased (`str.lower`), split into tokens
 * by the token pattern, stop words left out, then the n-grams of the tokens that remain joined by a space.
 * The vocabulary is sorted as Python sorts strings, by code point. TF-IDF weighs each count by the smooth
 * idf, ln((1 + documents) / (1 + documents holding the term)) + 1, and scales each document to unit length.
 */

import { fitsInSheet } from "../cellArray";
import { CALC_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

/** Python's `(?u)\b\w\w+\b`: runs of two or more word characters. Python's `\w` is a letter, a number or
 *  `_` (`str.isalnum`), so a combining mark ends a run, as it does in scikit-learn. */
export const DEFAULT_TOKEN_PATTERN = /[\p{L}\p{N}_]{2,}/gu;

export interface Analysis {
  /** The pattern whose matches are the tokens. */
  pattern: RegExp;
  /** Whether the pattern has one capturing group, whose text is then the token. */
  grouped: boolean;
  /** The tokens left out before the n-grams are formed. */
  stopWords: ReadonlySet<string>;
  /** The words in each term. */
  n: number;
}

/** Python's `re.findall`: each match, or its one group (blank when the group took no part). */
const tokensOf = (text: string, pattern: RegExp, grouped: boolean): string[] =>
  Array.from(text.matchAll(pattern), (match) => (grouped ? (match[1] ?? "") : match[0]));

/** How many capturing groups the pattern has: the length of its match of the empty alternative. */
export const groupCount = (pattern: RegExp): number => (new RegExp(`${pattern.source}|`, pattern.flags).exec("")?.length ?? 1) - 1;

/** The terms of one text, in order, as `build_analyzer()` yields them. */
export function analysedTerms(text: string, { pattern, grouped, stopWords, n }: Analysis): string[] {
  const tokens = tokensOf(text.toLowerCase(), pattern, grouped).filter((token) => !stopWords.has(token));
  if (n === 1) return tokens;
  return Array.from({ length: Math.max(tokens.length - n + 1, 0) }, (_at, at) => tokens.slice(at, at + n).join(" "));
}

/** Python's string order: by code point, so a character past U+FFFF sorts after every one below it. */
export function codePointOrder(left: string, right: string): number {
  const [leftPoints, rightPoints] = [Array.from(left), Array.from(right)];
  const differing = leftPoints.findIndex((point, at) => point !== rightPoints[at]);
  if (differing === -1) return leftPoints.length - rightPoints.length;
  if (differing >= rightPoints.length) return 1;
  return (leftPoints[differing]?.codePointAt(0) ?? 0) - (rightPoints[differing]?.codePointAt(0) ?? 0);
}

/** Each text's count of each of its terms. */
const termCounts = (terms: readonly string[]): Map<string, number> =>
  terms.reduce((counts, term) => counts.set(term, (counts.get(term) ?? 0) + 1), new Map<string, number>());

export interface CountMatrix {
  /** Every term, in Python's order. */
  vocabulary: string[];
  /** Each text's count of each term it holds. */
  counts: Map<string, number>[];
}

/** The counts of every text's terms over the sorted vocabulary; #CALC! when no text holds a term, where
 *  scikit-learn raises "empty vocabulary". */
export function countMatrix(texts: readonly string[], analysis: Analysis): CountMatrix | SpreadsheetError {
  const counts = texts.map((text) => termCounts(analysedTerms(text, analysis)));
  const vocabulary = [...new Set(counts.flatMap((count) => [...count.keys()]))].sort(codePointOrder);
  return vocabulary.length === 0 ? CALC_ERROR : { vocabulary, counts };
}

/** Each term with its count over every text, the most frequent first, a tie in the vocabulary's order. */
export function rankedTermCounts({ counts }: CountMatrix): [string, number][] {
  const totals = counts.reduce((summed, count) => {
    count.forEach((times, term) => summed.set(term, (summed.get(term) ?? 0) + times));
    return summed;
  }, new Map<string, number>());
  return [...totals].sort(([leftTerm, left], [rightTerm, right]) => right - left || codePointOrder(leftTerm, rightTerm));
}

/** How many texts hold each term, keyed in the order the terms first appear in the texts. */
const documentFrequencies = (counts: readonly Map<string, number>[]): Map<string, number> =>
  counts.reduce((held, count) => {
    count.forEach((_count, term) => held.set(term, (held.get(term) ?? 0) + 1));
    return held;
  }, new Map<string, number>());

/** Each text's TF-IDF weight of each term it holds: count × smooth idf, ln((1 + texts) / (1 + texts
 *  holding it)) + 1, divided by the text's Euclidean length. The squares are summed in the order the terms
 *  first appear in the texts, the order scikit-learn's matrix stores them in, so the rounding matches. */
export function tfidfWeights({ counts }: CountMatrix): Map<string, number>[] {
  const frequencies = documentFrequencies(counts);
  const idf = new Map(Array.from(frequencies, ([term, held]) => [term, Math.log((counts.length + 1) / (held + 1)) + 1]));
  const order = new Map(Array.from(frequencies.keys(), (term, at) => [term, at]));
  return counts.map((count) => {
    const held = [...count.keys()].sort((left, right) => (order.get(left) ?? 0) - (order.get(right) ?? 0));
    const weights = held.map((term) => (count.get(term) ?? 0) * (idf.get(term) ?? 0));
    const length = Math.sqrt(weights.reduce((sum, weight) => sum + weight * weight, 0));
    return new Map(held.map((term, at) => [term, (weights[at] ?? 0) / length]));
  });
}

/** One text's weights over the whole vocabulary, 0 for a term it does not hold. */
export const weightRow = (weights: ReadonlyMap<string, number>, vocabulary: readonly string[]): number[] => vocabulary.map((term) => weights.get(term) ?? 0);

/** A text's `top` terms by weight, the heaviest first and a tie in the vocabulary's order; blank past the
 *  terms it holds. */
export function topTerms(weights: ReadonlyMap<string, number>, top: number): string[] {
  const ranked = [...weights].sort(([leftTerm, left], [rightTerm, right]) => right - left || codePointOrder(leftTerm, rightTerm));
  return Array.from({ length: top }, (_at, at) => ranked[at]?.[0] ?? "");
}

/** Whether a count of words per term, or of terms to keep, is a whole number from 1 up. */
export const isCount = (value: number): boolean => Number.isInteger(value) && value >= 1;

/** #NUM! when the answer, `rows` by `columns`, is larger than a sheet holds. */
export const sheetSized = (rows: number, columns: number): true | SpreadsheetError => (fitsInSheet(rows, columns) ? true : NUM_ERROR);
