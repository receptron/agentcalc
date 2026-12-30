/** Whether an operand's own call was lifted over a one-cell array, so is an array in Excel though it answers a value; noted only at the operand formula's depth so a call inside an aggregate leaves it a value. */

interface OperandRead {
  depth: number;
  liftedOverOneCell: boolean;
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

/** `read`'s value, and whether the formula it evaluates noted its outermost call lifted over a one-cell array. */
export function readOperand<T>(read: () => T): { value: T; liftedOverOneCell: boolean } {
  const depth = evaluation.depth;
  const operand: OperandRead = { depth: depth + 1, liftedOverOneCell: false };
  operandReads.push(operand);
  try {
    return { value: read(), liftedOverOneCell: operand.liftedOverOneCell };
  } finally {
    operandReads.pop();
    // An evaluation that failed while opening never closed; the depth only rises by it, so a note is missed, never misplaced.
    evaluation.depth = depth;
  }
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
