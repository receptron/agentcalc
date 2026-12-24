/**
 * The operands of an expression over arrays with each call that draws anew counted among them, so a draw answering
 * one value is calculated once and spread over the elements, as any scalar operand is (`{1;2;3}*RAND()`). Pure.
 */
import { arrayOperands, type ArrayOperand, type CallNames } from "./arrayExpression";
import { answersAnew, calledNames } from "./answersAlike";
import { blankedLiterals } from "./percentOperator";

const draws = (call: string): boolean => calledNames(blankedLiterals(call)).some(answersAnew);

/** `names`, a call that draws counted as an operand as one that may answer a table is. */
const countingDraws = (names: CallNames): CallNames => ({
  isCall: names.isCall,
  answersTable: (name, call) => names.answersTable(name, call) || draws(call),
});

/** The array operands of `formula`, each call that draws among them; one `names` alone would not count is marked
 *  `spreadDraw`. */
export function operandsSpreadingDraws(formula: string, names: CallNames): ArrayOperand[] {
  const tableStarts = new Set(arrayOperands(formula, names).map(({ start }) => start));
  return arrayOperands(formula, countingDraws(names)).map((operand) => (tableStarts.has(operand.start) ? operand : { ...operand, spreadDraw: true }));
}
