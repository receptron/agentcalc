/**
 * The handler of a choosing function (IF, IFS, CHOOSE, SWITCH, IFERROR, IFNA): it answers the outcome
 * its deciding arguments reach (choiceOutcome.ts), the same one an aggregate reads it by.
 */

import type { Outcome, OutcomeOf, ReadArgument } from "../choiceOutcome";
import { scalarOf } from "../cellArray";
import { answerArgumentWhole, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isLoneLiteral, literalText } from "../stringLiterals";
import type { FormulaValue } from "../types";
import { takeCaughtArgument } from "../caughtArgument";

/** How a deciding argument is read: as one value, or as one value with a blank element kept, for IFERROR
 *  and IFNA, which answer their first argument itself when it is no error (blankElement.ts). */
export type DecidingReading = "value" | "blank kept";

/** A choosing function's answer from its outcome: the value, or the chosen argument answered whole.
 *  With `keepsLiteral`, a chosen argument that is one string literal is its text as written, never
 *  read as a date. */
function answerOf(outcome: Outcome, args: string[], context: FunctionContext, keepsLiteral: boolean): FormulaValue {
  if ("value" in outcome) return outcome.value;
  const chosen = requiredArg(context, args, outcome.at);
  return keepsLiteral && isLoneLiteral(chosen.trim()) ? literalText(chosen.trim()) : answerArgumentWhole(context, chosen);
}

function deciding(args: string[], context: FunctionContext, reading: DecidingReading): ReadArgument {
  const keepingBlanks = reading === "blank kept" ? context.evaluateKeepingBlanks : undefined;
  return (at) => {
    const arg = requiredArg(context, args, at);
    const kept = at === 0 ? takeCaughtArgument(context.currentCell, context.functionName, args) : undefined;
    if (kept !== undefined && "thrown" in kept) throw kept.thrown;
    if (kept !== undefined) return scalarOf(kept.value);
    return keepingBlanks ? scalarOf(keepingBlanks(arg)) : context.evaluateFormula(arg);
  };
}

/** A handler answering the outcome `decide` reaches, its deciding arguments read as `reading` says. */
export const choosingHandler =
  (decide: OutcomeOf, keepsLiteral: boolean, reading: DecidingReading = "value"): FunctionHandler =>
  (args, context) =>
    answerOf(decide(args, deciding(args, context, reading)), args, context, keepsLiteral);
