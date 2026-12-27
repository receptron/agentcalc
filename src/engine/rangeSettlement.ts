/**
 * Settling a drawing range argument in a call being evaluated (rangeErrorReads.ts): its choice decided once through
 * `argumentReading`, the operand it leaves evaluated once, and the argument written for the call as what it read as.
 */
import { insideElements } from "./elementCalls";
import { decidedReading } from "./functions/chosenArgument";
import { writtenValue } from "./aggregateCalculated";
import { callsOnlyPureFunctions, keptKey } from "./computedRangeReads";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { isSoleReference } from "./spillCandidate";
import { readOutcome } from "./operandOutcomes";
import { earlierValueError, mayNameReference, rangeArgumentPlaces, readsFirstAt } from "./rangeArguments";
import { earlierScalarDraws } from "./earlierScalarDraws";
import { drawsOrSamples } from "./drawnTable";
import { selectedWithoutDrawing, settledText, settlesWhereRead, type Settlement, type SettlingTests } from "./rangeErrorReads";
import { randomCallsMade } from "./randomCalls";
import { isSpreadsheetError, isSpreadsheetErrorValue, type SpreadsheetErrorCode } from "./spreadsheet-errors";
import type { EvaluatorContext } from "./evaluatorContext";
import type { CellValue } from "./types";

/** How a drawing range argument is settled: the call's evaluation and the tests choosing what is settled. */
export interface SettlingContext {
  readonly evaluator: EvaluatorContext;
  readonly tests: SettlingTests;
  /** The call's arguments as written, before a choice among references was resolved (and drawn) ahead of the call. */
  readonly written?: readonly string[];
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

/** The error a drawing range argument that may answer a table answers without drawing: its selected operand's
 *  (`selectedWithoutDrawing`), which reads nothing, so evaluating it ahead changes nothing else. */
function selectedError(arg: string, context: SettlingContext): SpreadsheetErrorCode | undefined {
  const operand = selectedWithoutDrawing(arg, context.tests);
  const value = operand === null ? null : readOutcome(operand, context.evaluator.evaluateFormula);
  return isSpreadsheetErrorValue(value) ? value.code : undefined;
}

/** How the call reads the range at `place` first: as written, after the earlier scalar draws it waits on
 *  (earlierScalarDraws.ts), drawn in written order and written into `args` as the numbers they drew, or not at all. */
type FirstReading = "as written" | "after earlier draws" | null;

function readsFirst(name: string, args: string[], place: number, context: SettlingContext): FirstReading {
  const reads = (): boolean => readsFirstAt(name, args, place, settlesAfter(context.tests), NO_ERROR, readAheadOnce(context.tests));
  if (reads()) return "as written";
  const tests = { settlesAfter: settlesAfter(context.tests), draws: drawsOrSamples };
  const written = context.written ?? [];
  const draws = written.length === args.length ? earlierScalarDraws(name, written, place, rangeArgumentPlaces(name, args.length), tests) : null;
  if (draws === null) return null;
  draws.forEach((at) => {
    args[at] = writtenValue(readOutcome(args[at] ?? "", context.evaluator.evaluateFormula)) ?? args[at] ?? "";
  });
  return reads() ? "after earlier draws" : null;
}

/** The text a settled value is written as at a range place: after earlier draws, a one-cell array, as the same value
 *  bound by LET reads there (a written value would be #VALUE!, and the earlier draws can no longer be taken back); a
 *  number in it written plainly, as an array constant holds no calculation such as `(0-1e-310)`. */
function settledValueText(value: CellValue, reading: FirstReading): string | null {
  const text = writtenValue(value);
  if (reading !== "after earlier draws" || text === null) return text;
  return `{${typeof value === "number" ? String(value) : text}}`;
}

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
    const selected = selectedError(arg, context);
    if (insideElements(context.evaluator.currentCell) || !(selected !== undefined || settlesWhereRead(arg, context.tests))) return unsettled(arg, place);
    const reading = readsFirst(name, args, place, context);
    if (reading === null) return unsettled(arg, place);
    const earlier = earlierValueError(name, args, place, errorOf);
    if (earlier !== undefined || selected !== undefined) return earlier ?? selected;
    const settlement = settlementOf(name, arg, context);
    if (settlement.kind === "error") return settlement.code;
    const text = settledText(settlement, (value) => settledValueText(value, reading));
    if (text === null) return unsettled(arg, place);
    args[place] = text;
    return settlement.kind === "reference" ? unsettled(text, place) : undefined;
  };
