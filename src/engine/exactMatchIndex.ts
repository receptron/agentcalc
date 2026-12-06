/**
 * Where an exact-match lookup finds a value, answered from an index of the cells rather than by
 * scanning them. It answers what the lookups' scan answers: two texts are equal as the lookup's text
 * rule finds them, and anything else is equal as JavaScript's loose `==` finds it, so `"10"`
 * matches 10 and `""` matches 0.
 */
import type { CellValue } from "./types";
import { lookupTextKey, type LookupTextRule } from "./lookupTextKey";

/** Where the first and the last cell holding one key sit. */
interface Span {
  first: number;
  last: number;
}

/** Positions of the cells by what they match, built once for a range's cells. */
export interface ExactMatchIndex {
  /** The position a scan finds from the first cell (1) or the last (-1), -1 for none; undefined when
   *  the value is not one the index answers (a wildcard text, a logical value, an error), to scan. */
  position: (lookupValue: CellValue, direction: 1 | -1, rule: LookupTextRule) => number | undefined;
}

/** The cells an index is built over: texts and numbers only. */
export const isIndexableCell = (value: CellValue): value is string | number => typeof value === "string" || typeof value === "number";

const usesWildcards = (text: string): boolean => text.includes("*") || text.includes("?");

function noteSpan(spans: Map<string | number, Span>, key: string | number, position: number): void {
  const span = spans.get(key);
  if (span) span.last = position;
  else spans.set(key, { first: position, last: position });
}

// A text loosely equals a number when it reads as that number (`" 10 "`, `"1e1"`, `""` as 0).
const looseNumber = (text: string): number => Number(text);

/** The nearest of the spans' ends: the earliest first cell from the start, the latest last cell from the end. */
function nearest(spans: readonly (Span | undefined)[], direction: 1 | -1): number {
  const found = spans.filter((span): span is Span => span !== undefined);
  if (found.length === 0) return -1;
  return direction === 1 ? Math.min(...found.map((span) => span.first)) : Math.max(...found.map((span) => span.last));
}

/** Where each text sits, keyed as `rule` compares texts. */
function textSpans(cells: readonly (string | number)[], rule: LookupTextRule): Map<string | number, Span> {
  const spans = new Map<string | number, Span>();
  cells.forEach((cell, position) => {
    if (typeof cell === "string") noteSpan(spans, lookupTextKey(cell, rule), position);
  });
  return spans;
}

/** The index of `cells`, each a text or a number. Texts are keyed for a rule when it is first asked. */
export function exactMatchIndex(cells: readonly (string | number)[]): ExactMatchIndex {
  const textsByRule = new Map<LookupTextRule, Map<string | number, Span>>();
  const numbers = new Map<string | number, Span>();
  const numericTexts = new Map<string | number, Span>();
  cells.forEach((cell, position) => {
    if (typeof cell === "number") {
      if (!Number.isNaN(cell)) noteSpan(numbers, cell, position);
      return;
    }
    const asNumber = looseNumber(cell);
    if (!Number.isNaN(asNumber)) noteSpan(numericTexts, asNumber, position);
  });
  const texts = (rule: LookupTextRule): Map<string | number, Span> => {
    const known = textsByRule.get(rule);
    if (known) return known;
    const made = textSpans(cells, rule);
    textsByRule.set(rule, made);
    return made;
  };

  const position = (lookupValue: CellValue, direction: 1 | -1, rule: LookupTextRule): number | undefined => {
    if (typeof lookupValue === "string") {
      if (usesWildcards(lookupValue)) return undefined;
      const asNumber = looseNumber(lookupValue);
      return nearest([texts(rule).get(lookupTextKey(lookupValue, rule)), Number.isNaN(asNumber) ? undefined : numbers.get(asNumber)], direction);
    }
    if (typeof lookupValue === "number") {
      return Number.isNaN(lookupValue) ? -1 : nearest([numbers.get(lookupValue), numericTexts.get(lookupValue)], direction);
    }
    return undefined;
  };
  return { position };
}
