/**
 * Settling a drawing range argument in a call being evaluated (rangeErrorReads.ts): its choice decided once through
 * `argumentReading`, the operand it leaves evaluated once, and the argument written for the call as what it read as.
 */
import { insideElements } from "./elementCalls";
import { argumentReading, decidedReading } from "./functions/chosenArgument";
import { writtenValue } from "./aggregateCalculated";
import { callsOnlyPureFunctions, keptKey } from "./computedRangeReads";
import { blankedLiterals } from "./percentOperator";
import { closingBracket, drawnArgumentRead } from "./referenceCalls";
import { isSoleReference } from "./spillCandidate";
import { readOutcome } from "./operandOutcomes";
import { earlierValueError, mayNameReference, readsFirstAt } from "./rangeArguments";
import { settledText, settlesWhereRead, type Settlement, type SettlingTests } from "./rangeErrorReads";
import { randomCallsMade } from "./randomCalls";
import { isSpreadsheetError, isSpreadsheetErrorValue, type SpreadsheetErrorCode } from "./spreadsheet-errors";
import type { EvaluatorContext } from "./evaluatorContext";
import type { CellValue } from "./types";

/** How a drawing range argument is settled: the call's evaluation and the tests choosing what is settled. */
export interface SettlingContext {
  readonly evaluator: EvaluatorContext;
  readonly tests: SettlingTests;
}

/** What a value read for a settled argument settles it as. */
const valueSettlement = (value: CellValue): Settlement => (isSpreadsheetErrorValue(value) ? { kind: "error", code: value.code } : { kind: "value", value });

/** What the operand a decided choice leaves reads as: itself when it names a reference (handed to the call as written,
 *  its choice already decided), else its one value, evaluated once. The whole argument read back after deciding drew
 *  is left unsettled, as evaluating it would decide again; a whole reference call is the call's to read. */
function operandSettlement(operand: string, arg: string, drewDeciding: boolean, context: SettlingContext): Settlement {
  const whole = keptKey(operand) === keptKey(arg);
  if (whole && drewDeciding) return { kind: "unsettled" };
  if (namesReference(operand, context.tests)) return whole ? { kind: "unsettled" } : { kind: "reference", text: operand };
  const value = readOutcome(operand, context.evaluator.evaluateFormula);
  return Array.isArray(value) ? { kind: "unsettled" } : valueSettlement(value);
}

/** Whether `operand` is a reference, a range chain or one whole call that may answer a reference (`INDEX(…)`). */
function namesReference(operand: string, tests: SettlingTests): boolean {
  const inner = keptKey(operand);
  if (isSoleReference(inner) || tests.isRangeChain(inner)) return true;
  return mayNameReference(inner) && closingBracket(blankedLiterals(inner), inner.indexOf("(")) === inner.length - 1;
}

/** What the drawing range argument `arg` of `name`'s call reads as, each choice on the way decided once. */
export function settlementOf(name: string, arg: string, context: SettlingContext): Settlement {
  const cell = context.evaluator.currentCell;
  const drawsBefore = randomCallsMade(cell);
  const reading = decidedReading(arg, { ...context.evaluator, functionName: name });
  if (reading === null) return { kind: "unsettled" };
  if (reading.kind === "value") return valueSettlement(reading.value);
  if (reading.kind === "reference") return isSpreadsheetError(reading.text) ? { kind: "error", code: reading.text } : { kind: "reference", text: reading.text };
  return operandSettlement(reading.text, arg, randomCallsMade(cell) !== drawsBefore, context);
}

/** Whether an argument before a settled place lets it be settled: decided ahead and naming only pure functions, so the
 *  call reading it after the settled place changes nothing it would have done first (a chart, a Database call). */
const settlesAfter =
  (tests: SettlingTests) =>
  (earlier: string): boolean =>
    tests.decidedAhead(earlier) && callsOnlyPureFunctions(earlier);

/** Whether a value argument before a settled place may be evaluated ahead of the call: one answering a table is read
 *  again by the call. */
const readAheadOnce =
  (tests: SettlingTests) =>
  (earlier: string): boolean =>
    !tests.answersTable(earlier);

const NO_ERROR = (): undefined => undefined;

/** The range error check of `name`'s call, settling a drawing argument where the call reads it first: every argument
 *  before it permits it (`readsFirstAt`), and an earlier one read as one value that is an error answers first, read
 *  once. A settled argument is written into `args` for the call; any other place is checked by `unsettled`. */
export const settlingRangeError =
  (
    name: string,
    args: string[],
    context: SettlingContext,
    errorOf: (arg: string) => SpreadsheetErrorCode | undefined,
    unsettled: (arg: string, place: number) => SpreadsheetErrorCode | undefined,
  ) =>
  (arg: string, place: number): SpreadsheetErrorCode | undefined => {
    if (
      insideElements(context.evaluator.currentCell) ||
      !settlesWhereRead(arg, context.tests) ||
      !readsFirstAt(name, args, place, settlesAfter(context.tests), NO_ERROR, readAheadOnce(context.tests))
    )
      return unsettled(arg, place);
    const earlier = earlierValueError(name, args, place, errorOf);
    if (earlier !== undefined) return earlier;
    const settlement = settlementOf(name, arg, context);
    if (settlement.kind === "error") return settlement.code;
    const text = settledText(settlement, (value) => writtenValue(value));
    if (text === null) return unsettled(arg, place);
    args[place] = text;
    return settlement.kind === "reference" ? unsettled(text, place) : undefined;
  };

/** The error a drawing range argument read ahead of a later range error is (`drawnTableReading`): a drawing choice read
 *  through its choices, each decided once, an error only where it answers one (a reference is the call's to read); a
 *  drawn table the error its whole value is (`wholeError`). */
export const drawnArgumentError =
  (name: string, context: EvaluatorContext, wholeError: (inner: string) => SpreadsheetErrorCode | undefined) =>
  (inner: string): SpreadsheetErrorCode | undefined => {
    if (drawnArgumentRead(inner) !== "choice") return wholeError(inner);
    const reading = argumentReading(inner, { ...context, functionName: name });
    if (reading === null) return undefined;
    if (reading.kind === "reference") return isSpreadsheetError(reading.text) ? reading.text : undefined;
    if (reading.kind === "value") return isSpreadsheetErrorValue(reading.value) ? reading.value.code : undefined;
    return wholeError(reading.text);
  };
