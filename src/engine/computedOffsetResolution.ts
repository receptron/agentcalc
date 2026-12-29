/**
 * OFFSET calls whose reference a call computes (`OFFSET(IF(TRUE,A3),0,0)`), beside a choosing call: whether a formula's
 * may all be resolved ahead (computedOffsetRule.ts), and the formula with them resolved, innermost first.
 */

import { standsUnread } from "./answersAlike";
import { isCellFormula } from "./choiceRanges";
import { isPermittedContext, mayResolveComputedOffset } from "./computedOffsetRule";
import type { EvaluatorContext } from "./evaluatorContext";
import { matchesStartingNames } from "./nameCharacters";
import { blankedLiterals } from "./percentOperator";
import { computesAnOffsetBase } from "./pieceByPieceCalls";
import { joinedOnSheets } from "./rangeOperandBrackets";
import { besideRangeOperator } from "./rangeOperandValues";
import { closingBrackets, resolvedCall } from "./referenceCalls";
import type { ReferenceOf } from "./referenceOf";
import { isSoleReference } from "./spillCandidate";

const OFFSET_CALL = /(?<![\w.$])OFFSET\s*\(/gi;
// Every call resolveReferenceCalls resolves, wherever it stands: one outside a computed OFFSET would be left half read.
const ANY_REFERENCE_CALL = /(?:OFFSET|INDIRECT|TRIMRANGE|ANCHORARRAY|INDEX)\s*\(/gi;
/** The OFFSET calls in `formula` whose reference a call computes, each with where it starts and ends. */
function computedOffsetCalls(formula: string, blanked: string): { start: number; end: number; call: string }[] {
  const closes = closingBrackets(blanked);
  return matchesStartingNames(blanked, OFFSET_CALL)
    .map(({ index = 0, 0: opening }) => ({ start: index, end: (closes[index + opening.length - 1] ?? -1) + 1 }))
    .map((span) => ({ ...span, call: formula.slice(span.start, span.end) }))
    .filter(({ call }) => computesAnOffsetBase(blankedLiterals(call)));
}

/** The computed OFFSET calls in `formula` not inside another, each resolved whole with what it holds. */
function outermostComputedOffsets(formula: string, blanked: string): { start: number; end: number; call: string }[] {
  const calls = computedOffsetCalls(formula, blanked);
  return calls.filter(({ start, end }) => !calls.some((other) => other.start < start && end <= other.end));
}

/** Whether every reference call in `blanked` lies inside one of `spans`. */
const allInside = (blanked: string, spans: readonly { start: number; end: number }[]): boolean =>
  [...blanked.matchAll(ANY_REFERENCE_CALL)].every(({ index = 0 }) => spans.some(({ start, end }) => start <= index && index < end));

/** Whether every outermost OFFSET in `formula` whose reference a call computes may be resolved ahead: the formula is the
 *  cell's whole formula (a piece read on its own cannot see the operands beside it), one of the calls and forms
 *  isPermittedContext permits (checked first, so no deep text is sliced), every OFFSET in it is permitted
 *  (computedOffsetRule.ts), it holds no other reference call, and no such OFFSET stands in a call refused for its
 *  argument count. */
export function computedOffsetsResolveAhead(formula: string, blanked: string, context: EvaluatorContext): boolean {
  if (!isCellFormula(formula, context) || !isPermittedContext(formula)) return false;
  const outermost = outermostComputedOffsets(formula, blanked);
  return allInside(blanked, outermost) && outermost.every(({ start, call }) => !standsUnread(blanked, start) && mayResolveComputedOffset(call));
}

/** `formula` with each outermost OFFSET whose reference a call computes replaced by the reference it names, read through
 *  `referenceOf`, last first so earlier places hold; null where any names no single reference, so the whole formula is
 *  read as before (#N/A, #NAME?, an error its other calls would otherwise answer ahead of it). */
export function withComputedOffsetsResolved(formula: string, context: EvaluatorContext, referenceOf: ReferenceOf): string | null {
  const calls = outermostComputedOffsets(formula, blankedLiterals(formula));
  return calls.reduceRight<string | null>((text, { start, end, call }) => {
    if (text === null) return null;
    const reference = resolvedCall("OFFSET", call.slice(call.indexOf("(") + 1, -1), context, referenceOf);
    if (!isSoleReference(reference)) return null;
    const [before, after] = [text.slice(0, start), text.slice(end)];
    const onSheets = besideRangeOperator(text, start, end) ? joinedOnSheets(before, reference, after, context.currentSheet ?? null) : null;
    return onSheets ?? before + reference + after;
  }, formula);
}
