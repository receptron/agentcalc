/**
 * Opening and closing one formula's evaluation in `evaluateNamed`: its depth (oneCellLiftNotes.ts), its LET probes'
 * holdings and its handed arguments.
 */
import { letProbesHolding } from "./decisionsHeld";
import type { EvaluatorContext } from "./evaluatorContext";
import { releaseHoldings, type Holdings } from "./functions/let-lambda";
import { enterHandedEvaluation, leaveHandedEvaluation, type Handings } from "./handedArgumentsKept";
import { enterEvaluationDepth, leaveEvaluationDepth } from "./oneCellLiftNotes";
import type { UnionAnswer } from "./unionArguments";

/** An evaluation `evaluationOpened` opened: the union reading's answer for its calls, and what `evaluationClosed` closes. */
export interface OpenedEvaluation {
  answer: UnionAnswer;
  evaluation: Handings;
  holdings?: Holdings;
}

/** Opens the evaluation of `reading`'s formula, its LET probes' holdings with it; its calls are read in the caller's frame,
 *  as the union reading's probes may read further cells. */
export function evaluationOpened(reading: { resolved: string; probe: UnionAnswer; context: EvaluatorContext }): OpenedEvaluation {
  enterEvaluationDepth(reading.resolved);
  try {
    const { answer, holdings } = letProbesHolding(reading.resolved, reading.context, reading.probe);
    return { answer, evaluation: enterHandedEvaluation(), holdings };
  } catch (failure) {
    leaveEvaluationDepth();
    throw failure;
  }
}

/** Releases what the evaluation held and closes it. */
export function evaluationClosed(opened: OpenedEvaluation): void {
  if (opened.holdings !== undefined) releaseHoldings(opened.holdings);
  leaveHandedEvaluation(opened.evaluation);
  leaveEvaluationDepth();
}
