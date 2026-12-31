/**
 * A choosing call ending a range (`IF(c,A1,B1):A5`, `A1:IFERROR(B2,1)`, `(CHOOSE(1,A1)):A2`), read for whether the
 * formula may answer a table: the evaluator replaces such a call by the cell it passes (choiceRanges.ts), so the range
 * may spill, which the call's text alone does not say. Written as a range over several cells, the formula is read by
 * the scan as that range written there is.
 */

import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { besideRangeOperator } from "./rangeOperandValues";
import { followsNameCharacter, matchesStartingNames } from "./nameCharacters";

const RANGE_END_CHOICE = /(?:IF|IFS|CHOOSE|SWITCH|IFERROR|IFNA)\s*\(/giu;
// Two cells apart, so the range it makes spans several cells whatever cell stands at its other end.
const SEVERAL_CELLS = "A1:B2";

/** A span of text: from `start` to `end`, exclusive. */
interface Span {
  start: number;
  end: number;
}

/** `formula` with each choosing call that ends a range, brackets that only group it included, written as a range over
 *  several cells, outermost first. */
export function withRangeEndChoicesAsRanges(formula: string): string {
  const span = firstRangeEndChoice(formula);
  return span === null ? formula : withRangeEndChoicesAsRanges(`${formula.slice(0, span.start)}${SEVERAL_CELLS}${formula.slice(span.end)}`);
}

/** The first choosing call of `formula` that, with the brackets that only group it, stands beside `:`; null for none. */
function firstRangeEndChoice(formula: string): Span | null {
  const blanked = blankedLiterals(formula);
  const spans = matchesStartingNames(blanked, RANGE_END_CHOICE).map(({ index = 0, 0: opening }): Span | null => {
    const close = closingBracket(blanked, index + opening.length - 1);
    return close === -1 ? null : groupedSpan(blanked, { start: index, end: close + 1 });
  });
  return spans.find((span): span is Span => span !== null && besideRangeOperator(blanked, span.start, span.end)) ?? null;
}

/** `span` widened over each bracket pair around it that only groups it: one no name is written against. */
function groupedSpan(blanked: string, span: Span): Span {
  const before = blanked.slice(0, span.start).trimEnd();
  const after = blanked.slice(span.end).trimStart();
  const opens = before.endsWith("(") && !followsNameCharacter(before, before.length - 1);
  if (!opens || !after.startsWith(")")) return span;
  return groupedSpan(blanked, { start: before.length - 1, end: blanked.length - after.length + 1 });
}
