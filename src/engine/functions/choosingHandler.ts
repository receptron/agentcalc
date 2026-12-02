/**
 * The handler of a choosing function (IF, IFS, CHOOSE, SWITCH, IFERROR, IFNA): it answers the outcome
 * its deciding arguments reach (choiceOutcome.ts), the same one an aggregate reads it by.
 */

import type { Outcome, OutcomeOf } from "../choiceOutcome";
import { answerArgumentWhole, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isLoneLiteral, literalText } from "../stringLiterals";
import type { FormulaValue } from "../types";

/** A choosing function's answer from its outcome: the value, or the chosen argument answered whole.
 *  With `keepsLiteral`, a chosen argument that is one string literal is its text as written, never
 *  read as a date. */
function answerOf(outcome: Outcome, args: string[], context: FunctionContext, keepsLiteral: boolean): FormulaValue {
  if ("value" in outcome) return outcome.value;
  const chosen = requiredArg(context, args, outcome.at);
  return keepsLiteral && isLoneLiteral(chosen.trim()) ? literalText(chosen.trim()) : answerArgumentWhole(context, chosen);
}

/** A handler answering the outcome `decide` reaches, its deciding arguments read as one value each. */
export const choosingHandler =
  (decide: OutcomeOf, keepsLiteral: boolean): FunctionHandler =>
  (args, context) =>
    answerOf(
      decide(args, (at) => context.evaluateFormula(requiredArg(context, args, at))),
      args,
      context,
      keepsLiteral,
    );
