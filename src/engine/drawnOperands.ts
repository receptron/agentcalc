/**
 * The operands of an expression over arrays with each built-in call that draws anew counted among them, so a draw
 * answering one value is calculated once and spread over the elements, as any scalar operand is (`{1;2;3}*RAND()`).
 */
import { arrayOperands, type ArrayOperand, type CallNames } from "./arrayExpression";
import { answersAnew, calledNames } from "./answersAlike";
import { blankedLiterals } from "./percentOperator";
import { mayNameReference } from "./rangeArguments";
import { namesHandedAlone } from "./pieceByPieceCalls";

/** Whether `call` draws anew by its text, a draw or the clock called or handed to a helper by name, and calls or hands
 *  over only built-in functions: an unknown or workbook function may answer anything, so it keeps its turn. */
function drawsByText(call: string, isBuiltIn: (name: string) => boolean): boolean {
  const blanked = blankedLiterals(call);
  const [called, handed] = [calledNames(blanked), namesHandedAlone(blanked)];
  return called.every(isBuiltIn) && handed.every(isBuiltIn) && [...called, ...handed].some(answersAnew);
}

/** `names`, with a built-in call that draws by its text and cannot answer a reference, whose blank cell a value would
 *  read as 0, counted as an operand too. */
const countingDraws = (names: CallNames, isBuiltIn: (name: string) => boolean): CallNames => ({
  isCall: names.isCall,
  answersTable: (name, call) => names.answersTable(name, call) || (!mayNameReference(call) && drawsByText(call, isBuiltIn)),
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
