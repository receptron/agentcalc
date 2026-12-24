/**
 * The operands of an expression over arrays with each built-in call answering one value counted among them, so one
 * that draws is calculated once and spread over the elements, as any scalar operand is (`{1;2;3}*RAND()`). Pure.
 */
import { arrayOperands, type ArrayOperand, type CallNames } from "./arrayExpression";
import { calledNames } from "./answersAlike";
import { blankedLiterals } from "./percentOperator";
import { mayNameReference } from "./rangeArguments";

/** `names`, with a built-in call that cannot answer a reference counted as an operand too: read as a value, such a
 *  call answers alike in every element unless it draws. */
const countingValueCalls = (names: CallNames, isBuiltIn: (name: string) => boolean): CallNames => ({
  isCall: names.isCall,
  answersTable: (name, call) => names.answersTable(name, call) || (isBuiltIn(name) && !mayNameReference(call)),
});

const callsNothing = (text: string): boolean => calledNames(blankedLiterals(text)).length === 0;

/** The array operands of `formula`, with each value call `names` alone would not count marked `spreadDraw`: it is
 *  calculated ahead to see whether it draws. One is marked only while no call left in the formula's text stands before
 *  it, so no draw is taken ahead of one written earlier. */
export function operandsSpreadingDraws(formula: string, names: CallNames, isBuiltIn: (name: string) => boolean): ArrayOperand[] {
  const tableStarts = new Set(arrayOperands(formula, names).map(({ start }) => start));
  const state = { from: 0, inOrder: true };
  return arrayOperands(formula, countingValueCalls(names, isBuiltIn)).flatMap((operand) => {
    state.inOrder = state.inOrder && callsNothing(formula.slice(state.from, operand.start));
    const table = tableStarts.has(operand.start);
    if (table || state.inOrder) state.from = operand.end;
    if (table) return [operand];
    return state.inOrder ? [{ ...operand, spreadDraw: true }] : [];
  });
}
