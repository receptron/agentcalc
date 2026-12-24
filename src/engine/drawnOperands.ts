/**
 * The operands of an expression over arrays with its one built-in call that draws anew counted among them, so a draw
 * answering one value is calculated once and spread over the elements, as any scalar operand is (`{1;2;3}*RAND()`).
 */
import { arrayOperands, type ArrayOperand, type CallNames } from "./arrayExpression";
import { answersAnew, calledNames } from "./answersAlike";
import { blankedLiterals } from "./percentOperator";
import { mayNameReference } from "./rangeArguments";
import { isBareName, writtenNames } from "./calledText";
import { bindingScopes, isBoundAt } from "./bindingScopes";

/** Whether `call` draws anew by its text, a draw or the clock called or handed to a helper by name, and calls or hands
 *  over only built-in functions: an unknown or workbook function may answer anything, so it keeps its turn. */
function drawsByText(call: string, isBuiltIn: (name: string) => boolean): boolean {
  const { called, handed } = functionsWritten(blankedLiterals(call));
  return called.every(isBuiltIn) && handed.every(isBuiltIn) && [...called, ...handed].some(answersAnew);
}

/** The functions `blanked` calls and hands over alone by name; a cell, and a name a LET or LAMBDA there binds (called
 *  or not), are values of the text and no function. */
function functionsWritten(blanked: string): { called: string[]; handed: string[] } {
  const scopes = bindingScopes(blanked);
  const free = writtenNames(blanked).filter((written) => !isBoundAt(scopes, written.name.toUpperCase(), written.start));
  return { called: free.filter(({ callOpen }) => callOpen !== -1).map(({ name }) => name), handed: free.filter(isBareName).map(({ name }) => name) };
}

/** `names`, with a built-in call that draws by its text and cannot answer a reference, whose blank cell a value would
 *  read as 0, counted as an operand too. */
const countingDraws = (names: CallNames, isBuiltIn: (name: string) => boolean): CallNames => ({
  isCall: names.isCall,
  answersTable: (name, call) => names.answersTable(name, call) || (!mayNameReference(call) && drawsByText(call, isBuiltIn)),
});

const callsNothing = (text: string): boolean => calledNames(blankedLiterals(text)).length === 0;

/** The array operands of `formula`, with a drawing call `names` alone would not count marked `spreadDraw` when it is
 *  the only call in the formula read as one value: no other call is left to keep its turn before or after it, so a
 *  draw, an error or a chart is read in the order it was, and a failing draw is its error in its own place. */
export function operandsSpreadingDraws(formula: string, names: CallNames, isBuiltIn: (name: string) => boolean): ArrayOperand[] {
  const tableStarts = new Set(arrayOperands(formula, names).map(({ start }) => start));
  const operands = arrayOperands(formula, countingDraws(names, isBuiltIn));
  const draws = operands.filter(({ start }) => !tableStarts.has(start));
  const tables = operands.filter(({ start }) => tableStarts.has(start));
  if (draws.length !== 1 || !callsNothing(textBetween(formula, operands))) return tables;
  return operands.map((operand) => (tableStarts.has(operand.start) ? operand : { ...operand, spreadDraw: true }));
}

/** `formula` with every operand taken out. */
const textBetween = (formula: string, operands: ArrayOperand[]): string =>
  operands.reduceRight((text, { start, end }) => text.slice(0, start) + text.slice(end), formula);
