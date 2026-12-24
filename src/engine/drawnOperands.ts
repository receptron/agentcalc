/**
 * The operands of an expression over arrays with each built-in call that draws anew counted among them, so a draw
 * answering one value is calculated once and spread over the elements, as any scalar operand is (`{1;2;3}*RAND()`).
 */
import { arrayOperands, type ArrayOperand, type CallNames } from "./arrayExpression";
import { calledNames } from "./answersAlike";
import { blankedLiterals } from "./percentOperator";
import { mayNameReference } from "./rangeArguments";
import { answersAlikeAhead } from "./referenceCalls";

/** `names`, with a built-in call counted as an operand too when it draws anew by its text (a draw, the clock, one
 *  handed to a helper by name) and cannot answer a reference, whose blank cell a value would read as 0. */
const countingDraws = (names: CallNames, isBuiltIn: (name: string) => boolean): CallNames => ({
  isCall: names.isCall,
  answersTable: (name, call) => names.answersTable(name, call) || (isBuiltIn(name) && !mayNameReference(call) && !answersAlikeAhead(call)),
});

const callsNothing = (text: string): boolean => calledNames(blankedLiterals(text)).length === 0;

/** The array operands of `formula`, with each drawing call `names` alone would not count marked `spreadDraw`. One is
 *  marked only while no call left in the formula's text stands before it, so nothing is calculated ahead of a call
 *  written earlier: its draw, its error or its chart keeps its turn. */
export function operandsSpreadingDraws(formula: string, names: CallNames, isBuiltIn: (name: string) => boolean): ArrayOperand[] {
  const tableStarts = new Set(arrayOperands(formula, names).map(({ start }) => start));
  const state = { from: 0, inOrder: true };
  return arrayOperands(formula, countingDraws(names, isBuiltIn)).flatMap((operand) => {
    state.inOrder = state.inOrder && callsNothing(formula.slice(state.from, operand.start));
    const table = tableStarts.has(operand.start);
    if (table || state.inOrder) state.from = operand.end;
    if (table) return [operand];
    return state.inOrder ? [{ ...operand, spreadDraw: true }] : [];
  });
}
