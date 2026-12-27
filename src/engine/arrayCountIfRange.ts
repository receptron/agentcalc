/**
 * COUNTIF given a written array of criteria answers element by element, and every element reads the same range: a range
 * written as a whole IF that draws and answers one value (`IF(RAND()<0.4,1/0,1)`) is calculated once and written as
 * what it answered before the call is taken element by element, so its error reaches every element and it draws once
 * per COUNTIF call, as a drawless range does (#628). Any other range is read per element as before.
 */
import { parseArrayConstant, isWrittenArrayConstant } from "./arrayExpression";
import { writtenValue } from "./aggregateCalculated";
import { wholeCall } from "./heldDecisions";
import { loneBoolean } from "./logicalLiterals";
import { stripOuterParens } from "./outerParens";
import { isScalarCalculation } from "./selectedScalarOperand";
import type { LiftedCall } from "./arrayMatchType";

const RANGE_PLACE = 0;
const CRITERIA_PLACE = 1;
const COUNTIF_ARGUMENT_COUNT = 2;
const IF_ARGUMENT_COUNT = 3;
// A draw written as a call: a space before its bracket makes it a name.
const RAND_CALLS = /(?<![\w.])RAND\(\s*\)/gi;
const RAND_CALL = /(?<![\w.])RAND\(\s*\)/i;
// One comparison between two scalar calculations, the longer operators first.
const COMPARISON = /<=|>=|<>|<|>|=/;

/** Whether `operand` is a scalar calculation once each `RAND()` in it is read as a number. */
const isDrawnScalar = (operand: string): boolean => isScalarCalculation(operand.replace(RAND_CALLS, "0"));

/** Whether a decider is a written TRUE or FALSE, or one comparison of two drawn scalars. */
function isScalarDecider(decider: string): boolean {
  const inner = stripOuterParens(decider.trim()).trim();
  if (loneBoolean(inner.toLowerCase()) !== null) return true;
  const sides = inner.split(COMPARISON);
  return sides.length === 2 && sides.every(isDrawnScalar);
}

/** Whether `range` is a whole IF that draws, deciding on a scalar decider between two drawn scalars: it answers one
 *  number, logical or error whatever it draws, reading no cell. */
export function isDrawnScalarChoice(range: string): boolean {
  const call = wholeCall(range);
  if (call?.name !== "IF" || call.args.length !== IF_ARGUMENT_COUNT || !RAND_CALL.test(range)) return false;
  const [decider = "", chosen = "", other = ""] = call.args;
  return isScalarDecider(decider) && isDrawnScalar(chosen) && isDrawnScalar(other);
}

/** Whether `criteria` is a written array constant of more than one element. */
function isWrittenArray(criteria: string): boolean {
  const rows = isWrittenArrayConstant(criteria) ? parseArrayConstant(criteria) : null;
  return rows !== null && rows.flat().length > 1;
}

/** The COUNTIF call with its range written as calculated, when the call is taken element by element over a written
 *  array of criteria outside any other call's elements and its range is a drawn scalar choice; null to evaluate it as
 *  written. */
export function countIfCallOverArray({ name, args, liftsAt, evaluate, withinElements }: LiftedCall): string | null {
  const [range = "", criteria = ""] = args;
  if (args.length !== COUNTIF_ARGUMENT_COUNT || withinElements || liftsAt(RANGE_PLACE) || !liftsAt(CRITERIA_PLACE)) return null;
  if (!isWrittenArray(criteria.trim()) || !isDrawnScalarChoice(range)) return null;
  const written = writtenValue(evaluate(range));
  return written === null ? null : `${name}(${written},${criteria})`;
}
