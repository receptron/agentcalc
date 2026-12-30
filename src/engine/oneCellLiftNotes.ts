/** Whether an operand's own call was lifted over a one-cell array, so is an array in Excel though it answers a value; noted only at the operand formula's depth so a call inside an aggregate leaves it a value. */

export interface OperandRead {
  depth: number;
  liftedOverOneCell: boolean;
  /** Whether the reader takes a one-cell lift as an array: a call lifted over it, or a choice's deciding operand. */
  holds: boolean;
}

const evaluation = { depth: 0 };
const operandReads: OperandRead[] = [];

/** Opens one formula's evaluation, a depth deeper. */
export function enterEvaluationDepth(): void {
  evaluation.depth += 1;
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
export function beginOperandRead(holds: boolean): OperandReadOpen {
  const depth = evaluation.depth;
  const operand: OperandRead = { depth: depth + 1, liftedOverOneCell: false, holds };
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
  return operand !== undefined && operand.depth === evaluation.depth && operand.holds;
}

/** Notes that the call being answered at the current depth was lifted over a one-cell array. */
export function noteOneCellLift(): void {
  const operand = operandReads[operandReads.length - 1];
  if (operand !== undefined && operand.depth === evaluation.depth) operand.liftedOverOneCell = true;
}

/** `formula`, a rewrite of the call being answered, whose own lift is then noted for the operand reading this call. */
export function relayedToSameCall(formula: string): string {
  const operand = operandReads[operandReads.length - 1];
  if (operand !== undefined && operand.depth === evaluation.depth) operand.depth += 1;
  return formula;
}

/** `answer`, its call's lift over a one-cell array noted where `lifted`. */
export function notedIf<T>(lifted: boolean, answer: T): T {
  if (lifted) noteOneCellLift();
  return answer;
}
