/**
 * What AGGREGATE does with an argument after function_num and options, apart from the sheet. Excel's
 * recorded answers: functions 1–13 take references only (`AGGREGATE(9,4,1,2)` is #VALUE!), and the
 * fourth argument, given an array, is answered element by element (`AGGREGATE(14,4,A1:A3,{1,2})`).
 */

import { formulaTokens, isOther, isWhitespace, type FormulaToken } from "./formulaTokens";
import { takesArrayAndK } from "./aggregateOptions";

/** A reference; an argument that may answer one or failed to read (a call such as XLOOKUP, a spill
 *  `A1#`, an error), which keeps the reading it had; or a value that is no reference. */
export type AggregateArgumentKind = "reference" | "undecided" | "value";

/** What reading an argument as a reference found: areas, an error, or a value. */
export type ReferenceReading = "areas" | "error" | "value";

const endsOperand = (token: FormulaToken | undefined): boolean => token?.kind === "word" || isOther(token, ")");
const startsOperand = (token: FormulaToken | undefined): boolean => token?.kind === "word" || token?.kind === "sheet" || isOther(token, "(");

/** Whether a space between two operands stands at `index`: Excel's intersection operator. */
const isIntersectionAt = (tokens: FormulaToken[], index: number): boolean =>
  isWhitespace(tokens[index] ?? { text: "x" }) && endsOperand(tokens[index - 1]) && startsOperand(tokens[index + 1]);

/** Whether a formula's text calls a function, spills (`A1#`) or intersects (`A1:A3 A2:A4`), any of which may answer a reference. */
export function mayAnswerReference(text: string): boolean {
  const tokens = formulaTokens(text.trim());
  const solid = tokens.filter((token) => !isWhitespace(token));
  const calls = solid.some((token, index) => (token.kind === "word" && isOther(solid[index + 1], "(")) || (index > 0 && isOther(token, "#")));
  return calls || tokens.some((_, index) => isIntersectionAt(tokens, index));
}

/** An argument's kind, told from its text and what reading it as a reference found. */
export const aggregateArgumentKind = (text: string, reading: ReferenceReading): AggregateArgumentKind => {
  if (reading === "areas") return "reference";
  return reading === "error" || mayAnswerReference(text) ? "undecided" : "value";
};

/** Whether function_num refuses an argument of this kind with #VALUE!: 1–13 take references only. */
export const refusesArgument = (functionNumber: number, kind: AggregateArgumentKind): boolean => !takesArrayAndK(functionNumber) && kind === "value";

/** Whether an array the fourth argument answers is lifted, element by element: a value always, an
 *  undecided one where it is k (14–19); a reference never. */
export const liftsFourthArgument = (functionNumber: number, kind: AggregateArgumentKind): boolean =>
  kind === "value" || (kind === "undecided" && takesArrayAndK(functionNumber));
