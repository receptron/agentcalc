/**
 * What an aggregate reads for a choosing call that one value decides (`SUM(CHOOSE(2,B1:B3,TRUE))`):
 * the argument the call chooses, read as if written in its place, or the one value the call answers.
 * Excel reads it so; reading the call as a table skipped a chosen TRUE or text. Pure: the
 * evaluation and the test for an array deciding are injected.
 */

import { isCellArray } from "./cellArray";
import { isErrorResult, isSpreadsheetErrorValue, NA_ERROR } from "./spreadsheet-errors";
import type { CellValue, FormulaValue } from "./types";
import { callParts, chosenArgument, type Evaluate } from "./unionCalls";

/** The chosen argument as written, the one value the call answers, or a table it answers (read as one). */
export type ChosenReading = { kind: "argument"; text: string } | { kind: "value"; value: CellValue } | { kind: "table" };

export interface ChoosingSources {
  evaluate: Evaluate;
  /** Whether an array decides the call (`IF(A1:A3>0,…)`), so it answers element by element. */
  decidesByArray: (name: string, call: string) => boolean;
}

/** IFERROR and IFNA: whether the first argument's value is what they catch, and whether they catch a
 *  failure thrown while it is evaluated (IFERROR does; IFNA lets it reach the formula, as its handler does). */
interface Catching {
  catches: (value: FormulaValue) => boolean;
  catchesThrown: boolean;
}

const CATCHING: Readonly<Record<string, Catching>> = {
  IFERROR: { catches: (value) => isErrorResult(value), catchesThrown: true },
  IFNA: {
    catches: (value) => value === null || value === undefined || (isSpreadsheetErrorValue(value) && value.code === NA_ERROR.code),
    catchesThrown: false,
  },
};

/** A value the call answers, a table told apart. */
const answered = (value: FormulaValue): ChosenReading => (isCellArray(value) ? { kind: "table" } : { kind: "value", value });

/** An argument chosen as written; one written empty answers 0, as the call does (`IF(FALSE,1,)`). */
const chosenText = (text: string): ChosenReading => (text.trim() === "" ? { kind: "value", value: 0 } : { kind: "argument", text: text.trim() });

/** IFERROR's or IFNA's reading: its fallback when the first argument fails as they catch, else that value. */
function caughtReading({ catches, catchesThrown }: Catching, args: string[], evaluate: Evaluate): ChosenReading {
  const fallback = chosenText(args[1] ?? "");
  try {
    const first = evaluate(args[0] ?? "");
    return catches(first) ? fallback : answered(first);
  } catch (thrown) {
    if (catchesThrown) return fallback;
    throw thrown;
  }
}

/** What `text` is read as, when it is a choosing call that one value decides; null for anything else. */
export function chosenReading(text: string, { evaluate, decidesByArray }: ChoosingSources): ChosenReading | null {
  const call = callParts(text);
  if (call === null || call.name === "LET" || decidesByArray(call.name, text)) return null;
  const catching = CATCHING[call.name];
  if (catching) return caughtReading(catching, call.args, evaluate);
  const chosen = chosenArgument(call.name, call.args, evaluate);
  // No argument chosen (a branch left out, a failed condition, an index out of range): the call's answer.
  return chosen === null ? answered(evaluate(text)) : chosenText(chosen);
}
