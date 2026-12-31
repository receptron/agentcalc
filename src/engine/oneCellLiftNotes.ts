/** Whether an operand's own call was lifted over a one-cell array, so is an array in Excel though it answers a value; noted only at the operand formula's depth so a call inside an aggregate leaves it a value. */

export interface OperandRead {
  depth: number;
  liftedOverOneCell: boolean;
  /** Whether the reader takes a one-cell lift as an array: a call lifted over it, or a choice's deciding operand. */
  holds: boolean;
  /** The arguments read as the reader's own reader reads a lift, where the reader passes its other arguments on whole. */
  inheriting?: InheritingArguments;
}

/** The written arguments a reader reads as one value (a choice's decision, a size, a lookup value), and whether they
 *  take a one-cell lift as an array. */
export interface InheritingArguments {
  readonly texts: ReadonlySet<string>;
  readonly holds: boolean;
}

const evaluation = { depth: 0 };
const operandReads: OperandRead[] = [];
// The formula opened at each depth, so a reader can tell the arguments it reads as one value from the rest.
const openFormulas: string[] = [];

/** Opens the evaluation of `formula`, a depth deeper. */
export function enterEvaluationDepth(formula: string): void {
  evaluation.depth += 1;
  openFormulas[evaluation.depth] = formula.trim();
}

/** Closes the evaluation `enterEvaluationDepth` opened. */
export function leaveEvaluationDepth(): void {
  evaluation.depth -= 1;
}

/** An operand read begun by `beginOperandRead`, and the depth to restore. Begun and ended around the read rather than
 *  wrapping it, so a chain of cells costs no more stack than it did. */
export interface OperandReadOpen {
  readonly operand: OperandRead;
  readonly depth: number;
}

/** Begins reading an operand formula one depth deeper; end it with `endOperandRead` in a finally. */
export function beginOperandRead(holds: boolean, inheriting?: InheritingArguments): OperandReadOpen {
  const depth = evaluation.depth;
  const operand: OperandRead = { depth: depth + 1, liftedOverOneCell: false, holds, inheriting };
  operandReads.push(operand);
  return { operand, depth };
}

/** Ends the read `open` began; its operand then tells whether its formula's outermost call was noted. */
export function endOperandRead(open: OperandReadOpen): void {
  operandReads.pop();
  // An evaluation that failed while opening never closed; the depth only rises by it, so a note is missed, never misplaced.
  evaluation.depth = open.depth;
}

/** The depth of the formula under evaluation now. */
export const currentEvaluationDepth = (): number => evaluation.depth;

/** Whether an operand read holding a one-cell lift is open for the formula being evaluated now. */
export function liftHeldByReader(): boolean {
  const operand = operandReads[operandReads.length - 1];
  if (operand === undefined || operand.depth !== evaluation.depth) return false;
  return operand.holds || (operand.inheriting?.holds === true && operand.inheriting.texts.has(openFormulas[evaluation.depth] ?? ""));
}

/** Notes that the call being answered at the current depth was lifted over a one-cell array. */
export function noteOneCellLift(): void {
  const operand = operandReads[operandReads.length - 1];
  if (operand !== undefined && operand.depth === evaluation.depth) operand.liftedOverOneCell = true;
}

/** Moves the operand read open for the call answered now one depth deeper, to its rewrite; `endOperandRelay` moves it back. */
export function beginOperandRelay(): OperandRead | undefined {
  const operand = operandReads[operandReads.length - 1];
  if (operand === undefined || operand.depth !== evaluation.depth) return undefined;
  operand.depth += 1;
  return operand;
}

/** Moves back the operand read `beginOperandRelay` moved. */
export function endOperandRelay(operand: OperandRead | undefined): void {
  if (operand !== undefined) operand.depth -= 1;
}

/** `answer`, its call's lift over a one-cell array noted where `lifted`. */
export function notedIf<T>(lifted: boolean, answer: T): T {
  if (lifted) noteOneCellLift();
  return answer;
}
