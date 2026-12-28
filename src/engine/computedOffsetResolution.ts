/**
 * OFFSET calls whose reference a call computes (`OFFSET(IF(TRUE,A3),0,0)`), beside a choosing call: whether a formula's
 * may all be resolved ahead (computedOffsetRule.ts), and the formula with them resolved, innermost first.
 */

import { standsUnread } from "./answersAlike";
import { mayResolveComputedOffset } from "./computedOffsetRule";
import type { EvaluatorContext } from "./evaluatorContext";
import { matchesStartingNames } from "./nameCharacters";
import { blankedLiterals } from "./percentOperator";
import { computesAnOffsetBase, heldBackPositions } from "./pieceByPieceCalls";
import { joinedOnSheets } from "./rangeOperandBrackets";
import { besideRangeOperator } from "./rangeOperandValues";
import { closingBracket, closingBrackets, resolvedCall } from "./referenceCalls";
import type { ReferenceOf } from "./referenceOf";
import { functionRegistry } from "./registry";
import { isSoleReference } from "./spillCandidate";

const OFFSET_CALL = /(?<![\w.$])OFFSET\s*\(/gi;

/** The OFFSET calls in `formula` whose reference a call computes, each with where it starts and ends. */
function computedOffsetCalls(formula: string, blanked: string): { start: number; end: number; call: string }[] {
  const closes = closingBrackets(blanked);
  return matchesStartingNames(blanked, OFFSET_CALL)
    .map(({ index = 0, 0: opening }) => ({ start: index, end: (closes[index + opening.length - 1] ?? -1) + 1 }))
    .map((span) => ({ ...span, call: formula.slice(span.start, span.end) }))
    .filter(({ call }) => computesAnOffsetBase(blankedLiterals(call)));
}

/** Whether every outermost OFFSET in `formula` whose reference a call computes may be resolved ahead
 *  (computedOffsetRule.ts, which judges those inside it) and is read where it stands: not in an argument read only when
 *  needed, nor in a call refused for its argument count. */
export function computedOffsetsResolveAhead(formula: string, blanked: string): boolean {
  const calls = computedOffsetCalls(formula, blanked);
  const held = heldBackPositions(blanked);
  const outermost = calls.filter(({ start, end }) => !calls.some((other) => other.start < start && end <= other.end));
  return outermost.every(({ start, call }) => {
    const readsHere = held[start] !== true && !standsUnread(blanked, start);
    return readsHere && mayResolveComputedOffset(call, (name) => functionRegistry.hasFunction(name));
  });
}

/** `formula` with each OFFSET whose reference a call computes replaced by the reference it names, innermost first, read
 *  through `referenceOf`; null where any names no single reference, so the whole formula is read as before (#N/A,
 *  #NAME?, an error its other calls would otherwise answer ahead of it). */
export function withComputedOffsetsResolved(formula: string, context: EvaluatorContext, referenceOf: ReferenceOf): string | null {
  const starts = matchesStartingNames(blankedLiterals(formula), OFFSET_CALL);
  return starts.reduceRight<string | null>((text, { index = 0, 0: opening }) => {
    const open = index + opening.length - 1;
    const close = text === null ? -1 : closingBracket(blankedLiterals(text), open);
    if (text === null || close === -1 || !computesAnOffsetBase(blankedLiterals(text.slice(index, close + 1)))) return text;
    const reference = resolvedCall("OFFSET", text.slice(open + 1, close), context, referenceOf);
    if (!isSoleReference(reference)) return null;
    const [before, after] = [text.slice(0, index), text.slice(close + 1)];
    const onSheets = besideRangeOperator(text, index, close + 1) ? joinedOnSheets(before, reference, after, context.currentSheet ?? null) : null;
    return onSheets ?? before + reference + after;
  }, formula);
}
