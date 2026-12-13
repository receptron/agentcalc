import type { CalculateSheetInput, EvaluateFormulaInput } from "./schemas.ts";
import { ToolInputError } from "./toolInputError.ts";
import { calculateSheet } from "./tools/calculateSheet.ts";
import { evaluateFormula } from "./tools/evaluateFormula.ts";

/** A calculation a worker runs: the tool and its input, already checked by the tool's schema. */
export type CalculationRequest = { tool: "evaluate_formula"; input: EvaluateFormulaInput } | { tool: "calculate_sheet"; input: CalculateSheetInput };

/** A worker's reply: the answer, or the message of a ToolInputError the caller can act on. Any other failure is a bug and travels as `failure`. */
export type CalculationReply = { kind: "answer"; answer: unknown } | { kind: "refused"; message: string } | { kind: "failure"; message: string };

const answerOf = (request: CalculationRequest): unknown =>
  request.tool === "evaluate_formula" ? evaluateFormula(request.input) : calculateSheet(request.input);

export const runCalculation = (request: CalculationRequest): CalculationReply => {
  try {
    return { kind: "answer", answer: answerOf(request) };
  } catch (error) {
    if (error instanceof ToolInputError) return { kind: "refused", message: error.message };
    return { kind: "failure", message: error instanceof Error ? (error.stack ?? error.message) : String(error) };
  }
};

const TOOLS: readonly unknown[] = ["evaluate_formula", "calculate_sheet"];

/** Whether a message posted to a worker is a request; the input itself was checked by the tool's schema in the server. */
export const isCalculationRequest = (message: unknown): message is CalculationRequest =>
  typeof message === "object" &&
  message !== null &&
  "tool" in message &&
  TOOLS.includes(message.tool) &&
  "input" in message &&
  typeof message.input === "object" &&
  message.input !== null;

/** What a worker posts when it takes a request, before it calculates: the time limit counts from here, not from the worker's start. */
export const STARTED_NOTICE = "started";

export const isCalculationReply = (message: unknown): message is CalculationReply =>
  typeof message === "object" &&
  message !== null &&
  "kind" in message &&
  (message.kind === "answer" || ((message.kind === "refused" || message.kind === "failure") && "message" in message && typeof message.message === "string"));
