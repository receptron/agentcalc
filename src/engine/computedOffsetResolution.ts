/**
 * OFFSET calls whose reference a call computes (`OFFSET(IF(TRUE,A3),0,0)`), beside a choosing call: whether a formula's
 * may all be resolved ahead (computedOffsetRule.ts), and the formula with them resolved, innermost first.
 */

import { standsUnread } from "./answersAlike";
import { holdsNoSheetOrSpace, mayResolveComputedOffset } from "./computedOffsetRule";
import type { EvaluatorContext } from "./evaluatorContext";
import { matchesStartingNames } from "./nameCharacters";
import { blankedLiterals } from "./percentOperator";
import { computesAnOffsetBase, heldBackPositions } from "./pieceByPieceCalls";
import { joinedOnSheets } from "./rangeOperandBrackets";
import { besideRangeOperator } from "./rangeOperandValues";
import { closingBrackets, resolvedCall } from "./referenceCalls";
import type { ReferenceOf } from "./referenceOf";
import { isSoleReference } from "./spillCandidate";

const OFFSET_CALL = /(?<![\w.$])OFFSET\s*\(/gi;
const ANY_OFFSET_CALL = /OFFSET\s*\(/gi;
// Every call resolveReferenceCalls resolves, wherever it stands: one outside a computed OFFSET would be left half read.
const ANY_REFERENCE_CALL = /(?:OFFSET|INDIRECT|TRIMRANGE|ANCHORARRAY|INDEX)\s*\(/gi;
// What may stand before an OFFSET call: the formula's start, a bracket, comma, colon, space or operator. Anything else (a
// sheet, a digit of any script, a name) makes it a part this resolver cannot read, so the formula is read as before.
const OPENS_A_CALL = /[\s(,:=<>+\-*/^&;]/;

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

/** Whether every OFFSET in `blanked` stands as a call of its own (OPENS_A_CALL). */
const standsAsCalls = (blanked: string): boolean =>
  [...blanked.matchAll(ANY_OFFSET_CALL)].every(({ index = 0 }) => index === 0 || OPENS_A_CALL.test(blanked[index - 1] ?? ""));

/** Whether every reference call in `blanked` lies inside one of `spans`. */
const allInside = (blanked: string, spans: readonly { start: number; end: number }[]): boolean =>
  [...blanked.matchAll(ANY_REFERENCE_CALL)].every(({ index = 0 }) => spans.some(({ start, end }) => start <= index && index < end));

/** Whether every outermost OFFSET in `formula` whose reference a call computes may be resolved ahead
 *  (computedOffsetRule.ts, which judges those inside it) and is read where it stands: not in an argument read only when
 *  needed, nor in a call refused for its argument count; every OFFSET stands as a call of its own; the formula names
 *  no sheet and holds no space (an intersection); and it holds no other reference call. */
export function computedOffsetsResolveAhead(formula: string, blanked: string): boolean {
  const held = heldBackPositions(blanked);
  const outermost = outermostComputedOffsets(formula, blanked);
  return (
    standsAsCalls(blanked) &&
    holdsNoSheetOrSpace(formula) &&
    allInside(blanked, outermost) &&
    outermost.every(({ start, call }) => {
      const readsHere = held[start] !== true && !standsUnread(blanked, start);
      return readsHere && mayResolveComputedOffset(call);
    })
  );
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
