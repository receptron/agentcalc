/**
 * AGGREGATE: one of nineteen functions, leaving out nested SUBTOTAL / AGGREGATE cells or error
 * values as its options say. The function itself is the registered one: functions 1–13 are handed
 * the references cut around the cells left out (any other argument is #VALUE!), 14–19 the numbers
 * left as an array, with k. An array in the fourth argument is answered element by element.
 */

import { cellsOf, isCellArray } from "../cellArray";
import { parseFunctionArgs, renderOperand } from "../expressionText";
import {
  aggregateArgumentKind,
  liftsFourthArgument,
  mayAnswerReference,
  refusesArgument,
  type AggregateArgumentKind,
  type ReferenceReading,
} from "../aggregateArguments";
import { aggregateFunctionName, aggregateOptions, holdsNestedTotal, takesArrayAndK, type AggregateOptions } from "../aggregateOptions";
import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSoleReference } from "../spillCandidate";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { answerOverNothing, namesCell, rangesWithout } from "../subtotalRanges";
import { pastSheetOf } from "./keptSubtotalRanges";
import { keepsReading, readsAsOneValue, isCellFreeChoice, writtenValue } from "../aggregateCalculated";
import { drawnPlan, type DrawnPlace } from "../aggregateDrawnValues";
import { shapedValueOf, withHoldingScope } from "./let-lambda";
import type { CellArray, CellValue, FormulaValue } from "../types";
import { leavesRowOut } from "../filteredRows";
import { toScalarNumber } from "../numericCoercion";
import { numberWritten } from "../emptyArgumentNumber";
import { numberArg } from "./distribution-args";
import { referencedAsWritten, referencedInReaderScope } from "./workbook-info";
import { readerArgument } from "./chosenArgument";
import { countaAsWritten } from "./statistical";
import { enterReadAheadArgument, leaveReadAheadArgument } from "../readAheadValues";

// Excel takes up to 253 references after function_num and options.
const MAX_AGGREGATE_REFS = 253;
const LEADING_ARGS = 2;

/** Whether the cell `ref` names is one these options leave out; never the cell being calculated. */
const skipper =
  (options: AggregateOptions, context: FunctionContext) =>
  (ref: string): boolean => {
    const here = context.currentCell;
    if (here !== undefined && namesCell(ref, context.currentSheet, here.row, here.col)) return false;
    if (options.skipNested && holdsNestedTotal(context.answeringFormula?.(ref) ?? null)) return true;
    if (leavesRowOut({ kind: "AGGREGATE", skipsHiddenRows: options.skipHidden }, context.rowHiding?.(ref) ?? "shown")) return true;
    return options.skipErrors && isSpreadsheetErrorValue(context.getCellValue(ref));
  };

/** The values of the array argument, the cells these options leave out gone. */
function arrayValues(arg: string, context: FunctionContext, isSkipped: (ref: string) => boolean, options: AggregateOptions): CellValue[] {
  const text = arg.trim();
  if (isSoleReference(text))
    return rangesWithout(text, isSkipped, pastSheetOf(text, context)).flatMap(
      (piece) => context.getFilledRangeValues?.(piece) ?? context.getRangeValues(piece),
    );
  const value = context.evaluateValue ? context.evaluateValue(text) : context.evaluateFormula(text);
  return cellsOf(value).filter((cell) => !(options.skipErrors && isSpreadsheetErrorValue(cell)));
}

const K_INDEX = LEADING_ARGS + 1;

/** LARGE … QUARTILE.EXC over the numbers left, with k: k is required (#VALUE! without it), and its
 *  error, then the first error kept in the array, is the answer. */
function overArray(name: string, args: string[], context: FunctionContext, options: AggregateOptions, kValue?: CellValue): FormulaValue {
  // The array form takes exactly an array and k.
  if (args.length !== K_INDEX + 1) return VALUE_ERROR;
  const k =
    kValue === undefined ? numberArg(args, context, K_INDEX) : numberWritten(requiredArg(context, args, K_INDEX), () => toScalarNumber(kValue, context));
  if (isSpreadsheetErrorValue(k)) return k;
  const values = arrayValues(requiredArg(context, args, LEADING_ARGS), context, skipper(options, context), options);
  const error = values.find((value): value is SpreadsheetError => isSpreadsheetErrorValue(value));
  if (error) return error;
  const numbers = values.filter((value): value is number => typeof value === "number");
  if (numbers.length === 0) return NUM_ERROR;
  const func = functionRegistry.get(name);
  return func ? func.handler([`{${numbers.join(",")}}`, String(k)], { ...context, functionName: name }) : VALUE_ERROR;
}

/** An element of an array constant standing for `value`. */
const constantElement = (value: CellValue): string => (typeof value === "boolean" ? String(value).toUpperCase() : renderOperand(value));

/** A calculated one value as the function is handed it: written as that value where reading it is how the function
 *  reads `arg` (aggregateCalculated.ts), so it is not calculated again; else `arg` as written. */
const asHanded = (arg: string, value: FormulaValue): string[] => [(readsAsOneValue(arg) ? writtenValue(value) : null) ?? arg];

/** A calculated argument (`A1:A3*2`) with its errors gone, as an array constant; as written when the options keep
 *  errors or it answers no table. `known` is the value it was already calculated to, used where it reads as one value
 *  and, with errors left out, where it is a table, which is written as its kept values either way. */
function withoutErrors(arg: string, context: FunctionContext, options: AggregateOptions, known: FormulaValue | undefined): string[] {
  const reused = known !== undefined && readsAsOneValue(arg) ? known : undefined;
  if (!options.skipErrors || !context.evaluateValue) return reused === undefined ? [arg] : asHanded(arg, reused);
  const value = reused ?? (isCellArray(known) ? known : context.evaluateValue(arg));
  if (!isCellArray(value)) return isSpreadsheetErrorValue(value) ? [] : asHanded(arg, value);
  const kept = cellsOf(value).filter((cell) => !isSpreadsheetErrorValue(cell));
  return kept.length === 0 ? [] : [`{${kept.map(constantElement).join(",")}}`];
}

// The functions 1–13 delegate to whose own handler reads a choice literals decide in place of its argument.
const AS_WRITTEN_HANDLERS: Readonly<Record<string, FunctionHandler>> = { COUNTA: countaAsWritten };

/** Functions 1–13 over the references cut around the cells left out, and calculated arguments
 *  with their errors gone; `fourth` is the fourth argument's reading, when one was made. */
function overReferences(name: string, args: string[], context: FunctionContext, options: AggregateOptions, fourth: FourthReading | null): FormulaValue {
  const isSkipped = skipper(options, context);
  const handed = (arg: string, index: number): string[] => {
    if (arg.trim() === "") return [];
    if (isSoleReference(arg.trim())) return rangesWithout(arg.trim(), isSkipped, pastSheetOf(arg.trim(), context));
    return withoutErrors(arg, context, options, index === K_INDEX && keepsReading(arg) ? fourth?.value : undefined);
  };
  const refs = args.flatMap((arg, index) => (index < LEADING_ARGS ? [] : handed(arg, index)));
  const func = functionRegistry.get(name);
  if (!func) return VALUE_ERROR;
  return refs.length === 0 ? answerOverNothing(name) : (AS_WRITTEN_HANDLERS[name] ?? func.handler)(refs, { ...context, functionName: name });
}

/** What reading an argument as a reference finds: written as one, or read as one through OFFSET, IF, a union, … */
function referenceReading(arg: string, context: FunctionContext): ReferenceReading {
  if (isSoleReference(arg.trim())) return "areas";
  return referencedAsWritten(arg, context).kind;
}

/** Whether a written argument is a call that may answer a reference, which `argumentKind` tells as undecided unread. */
const argumentIsUndecided = (text: string): boolean => mayAnswerReference(text) && !isSoleReference(text.trim());

/** An argument's kind; a call is told without evaluating it, as it keeps the reading it had anyway. */
const argumentKind = (arg: string, context: FunctionContext): AggregateArgumentKind =>
  argumentIsUndecided(arg) ? "undecided" : aggregateArgumentKind(arg, referenceReading(arg, context));

/** How a written fourth argument that is no plain reference reads, with its value where that reading calculated one,
 *  and `decided`: what k is read again as, the reference or operand a choice reached (the LET, for one
 *  reached through a LET). */
interface FourthReading {
  text: string;
  kind: ReferenceReading;
  value?: FormulaValue;
  decided: string;
}

/** The fourth argument read once, or null when it is left out, empty or a plain reference. */
function readFourth(args: string[], context: FunctionContext): FourthReading | null {
  const text = args[K_INDEX];
  if (text === undefined || text.trim() === "" || isSoleReference(text.trim())) return null;
  return fourthReadingOf(text, referencedAsWritten(text, context));
}

// Only an INDEX call keeps what its reading read (its area), so only a k holding one needs the calculation in its scope.
const INDEX_CALL = /\bINDEX\s*\(/i;

/** k holding an INDEX call, read and read again where AGGREGATE may lift it, in one scope: the second takes what the first
 *  kept. */
function readFourthKeeping(functionNumber: number, args: string[], context: FunctionContext): FourthReading | null {
  const text = args[K_INDEX] ?? "";
  enterReadAheadArgument(context.currentCell, text);
  try {
    return withLiftingValue(functionNumber, fourthReadingOf(text, referencedInReaderScope(text, context)), context);
  } finally {
    leaveReadAheadArgument();
  }
}

/** The fourth argument `text` as `reading` read it. */
function fourthReadingOf(text: string, reading: ReturnType<typeof referencedAsWritten>): FourthReading {
  if (reading.kind === "value") return { text, kind: reading.kind, value: reading.value, decided: text };
  // An error the calculation answered, or a reference call over single values named, is the value k was read as.
  const value = reading.kind === "error" && reading.returned ? reading.error : undefined;
  return { text, kind: reading.kind, value, decided: reading.read };
}

/** Whether functions 1–13 may leave the fourth argument unread ahead: a call that may answer a reference is told
 *  "undecided" from its text alone, so it is never lifted nor refused, and its value is handed on only where
 *  `keepsReading` permits, so reading it ahead only calculates it twice. Only for a choice whose calculation has no
 *  effect but its value (`isCellFreeChoice`), beside arguments that are each empty or a sole reference: anything else
 *  keeps its reading ahead, whose timing may decide a spill, a diagnostic or a chart. */
function readingUnused(functionNumber: number, args: string[]): boolean {
  const text = args[K_INDEX];
  if (takesArrayAndK(functionNumber) || text === undefined || !argumentIsUndecided(text) || keepsReading(text)) return false;
  const others = args.filter((_, index) => index >= LEADING_ARGS && index !== K_INDEX);
  return isCellFreeChoice(text) && others.every((arg) => arg.trim() === "" || isSoleReference(arg.trim()));
}

/** The table the fourth argument answers when AGGREGATE lifts it, else null. */
function liftedFourth(functionNumber: number, fourth: FourthReading | null): CellArray | null {
  const lifts = fourth !== null && liftsFourthArgument(functionNumber, aggregateArgumentKind(fourth.text, fourth.kind));
  return lifts && isCellArray(fourth.value) ? fourth.value : null;
}

/** The fourth argument's reading with a value read again where AGGREGATE may lift it and the reading kept none: that
 *  value is k too, so k is not read a third time. */
function withLiftingValue(functionNumber: number, fourth: FourthReading | null, context: FunctionContext): FourthReading | null {
  if (fourth?.value !== undefined || context.evaluateValue === undefined) return fourth;
  if (fourth === null || !liftsFourthArgument(functionNumber, aggregateArgumentKind(fourth.text, fourth.kind))) return fourth;
  return { ...fourth, value: context.evaluateValue(fourth.decided) };
}

/** k as the fourth argument's reading already calculated it, when that is one value. */
const knownK = (fourth: FourthReading | null): CellValue | undefined => (fourth?.value === undefined || isCellArray(fourth.value) ? undefined : fourth.value);

/** The arguments with k written as it was decided: the reference or operand a choice reached (the LET, through a LET),
 *  else as written. Only
 *  k's functions (14–19) read it so; functions 1–13 take every reference as written, since a reached reference or a
 *  catcher's union is filtered differently from the call that reached it. */
function withFourthDecided(args: string[], fourth: FourthReading | null): string[] {
  return fourth === null ? args : args.map((arg, index) => (index === K_INDEX ? fourth.decided : arg));
}

/** The fourth argument's kind from the reading already made, told as `argumentKind` tells a written argument. */
const fourthKind = (fourth: FourthReading): AggregateArgumentKind =>
  mayAnswerReference(fourth.text) ? "undecided" : aggregateArgumentKind(fourth.text, fourth.kind);

/** Whether functions 1–13 refuse an argument, each told by what is written, the fourth by its reading already made. */
function refusesAny(functionNumber: number, args: string[], fourth: FourthReading | null, context: FunctionContext): boolean {
  const kindAt = (arg: string, index: number): AggregateArgumentKind =>
    index === K_INDEX && fourth !== null ? fourthKind(fourth) : argumentKind(arg, context);
  return args.some((arg, index) => index >= LEADING_ARGS && arg.trim() !== "" && refusesArgument(functionNumber, kindAt(arg, index)));
}

interface AggregateCall {
  functionNumber: number;
  optionsNumber: number;
  context: FunctionContext;
}

/** AGGREGATE once its fourth argument is decided; `fourth` is its reading, when one was made. */
function aggregateOnce(call: AggregateCall, args: string[], fourth: FourthReading | null, kValue?: CellValue): FormulaValue {
  const { functionNumber, optionsNumber, context } = call;
  const name = aggregateFunctionName(functionNumber);
  const options = aggregateOptions(optionsNumber);
  if (name === null || options === null) return VALUE_ERROR;
  if (takesArrayAndK(functionNumber)) return overArray(name, args, context, options, kValue);
  return refusesAny(functionNumber, args, fourth, context) ? VALUE_ERROR : overReferences(name, args, context, options, fourth);
}

/** The arguments of functions 14–19 with k as its reader reads it (`readerArgument`), for every reading of k after. */
const withReaderK = (args: string[]): string[] => args.map((arg, index) => (index === K_INDEX ? readerArgument(arg) : arg));

// A function number written as these digits alone is read without calculating anything.
const WRITTEN_NUMBER = /^\s*\d+\s*$/;

/** Whether the function number is written as a number naming the reference form (functions 1–13), so the form is
 *  known before the options are read. */
const writesReferenceForm = (text: string | undefined): boolean =>
  text !== undefined && WRITTEN_NUMBER.test(text) && aggregateFunctionName(Number(text)) !== null && !takesArrayAndK(Number(text));

// A reference form known from its text binds its planned arguments before the options are read, as LET binding them
// does. The numbers are read here, not through `aggregateRead`: each frame a cell's AGGREGATE holds shortens a cell chain.
const aggregateHandler: FunctionHandler = (written, context) => {
  const writtenPlan = writesReferenceForm(written[0]) ? drawnPlan(written, LEADING_ARGS) : null;
  if (writtenPlan !== null && writtenPlan.length > 0) return withPlanHeld(written, writtenPlan, context, (held) => aggregateRead(held, context));
  const functionNumber = numberArg(written, context, 0);
  if (isSpreadsheetErrorValue(functionNumber)) return functionNumber;
  const optionsNumber = numberArg(written, context, 1);
  if (isSpreadsheetErrorValue(optionsNumber)) return optionsNumber;
  if (aggregateFunctionName(functionNumber) === null || aggregateOptions(optionsNumber) === null) return VALUE_ERROR;
  const call = { functionNumber, optionsNumber, context };
  if (takesArrayAndK(functionNumber)) return aggregateOver(call, withReaderK(written));
  const places = writtenPlan ?? drawnPlan(written, LEADING_ARGS);
  return places.length === 0 ? aggregateOver(call, written) : withPlanHeld(written, places, context, (held) => aggregateOver(call, held));
};

/** AGGREGATE over arguments already bound, its function number written as a reference form's: its numbers read, then
 *  the call. */
function aggregateRead(written: string[], context: FunctionContext): FormulaValue {
  const functionNumber = numberArg(written, context, 0);
  if (isSpreadsheetErrorValue(functionNumber)) return functionNumber;
  const optionsNumber = numberArg(written, context, 1);
  if (isSpreadsheetErrorValue(optionsNumber)) return optionsNumber;
  if (aggregateOptions(optionsNumber) === null) return VALUE_ERROR;
  return aggregateOver({ functionNumber, optionsNumber, context }, written);
}

/** `calculate` over the arguments with each planned place bound as LET binds it: each drawn argument, a bound value or
 *  a drawn choice's decider calculated once in written order, held for the length of the calculation. */
function withPlanHeld(args: string[], places: readonly DrawnPlace[], context: FunctionContext, calculate: (held: string[]) => FormulaValue): FormulaValue {
  return withHoldingScope((holdValue) => {
    const held = new Map(places.map((place) => [place.index, heldArgument(place, args, context, holdValue)]));
    return calculate(args.map((arg, index) => held.get(index) ?? arg));
  });
}

/** The text standing for a planned argument, as LET binds it: its value held, or its choice with the decider's value held. */
function heldArgument(
  place: DrawnPlace,
  args: readonly string[],
  context: FunctionContext,
  holdValue: (value: FormulaValue, written?: string) => string,
): string {
  const { index, choice } = place;
  if (choice === null) return holdValue(shapedValueOf(args[index] ?? "", context));
  return `${choice.name}(${[holdValue(shapedValueOf(choice.decider, context), choice.decider), ...choice.rest].join(",")})`;
}

/** AGGREGATE over its written arguments, its function and options numbers already read. */
function aggregateOver(call: AggregateCall, args: string[]): FormulaValue {
  const { functionNumber, context } = call;
  // Chosen here, not in a helper, so a chain of cells through a k with no INDEX call costs no extra frame.
  const fourth = readingUnused(functionNumber, args)
    ? null
    : INDEX_CALL.test(args[K_INDEX] ?? "")
      ? readFourthKeeping(functionNumber, args, context)
      : withLiftingValue(functionNumber, readFourth(args, context), context);
  const lifted = liftedFourth(functionNumber, fourth);
  const decided = takesArrayAndK(functionNumber) ? withFourthDecided(args, fourth) : args;
  if (lifted === null) return aggregateOnce(call, decided, fourth, knownK(fourth));
  const withFourth = (cell: CellValue): string[] => args.map((arg, index) => (index === K_INDEX ? constantElement(cell) : arg));
  return lifted.map((row) => row.map((cell) => scalarAnswer(aggregateOnce(call, withFourth(cell), null))));
}

/** One element's answer: the top-left cell of a table. */
const scalarAnswer = (value: FormulaValue): CellValue => (isCellArray(value) ? (value[0]?.[0] ?? VALUE_ERROR) : value);

/** The fourth argument of an AGGREGATE call's text, or undefined. */
const fourthArgumentOf = (call: string): string | undefined => parseFunctionArgs(call.slice(call.indexOf("(") + 1, call.lastIndexOf(")")))[K_INDEX];

/** Whether a call may answer a table: its fourth argument is written and is no plain reference. */
const mayLift = (call: string): boolean => {
  const fourth = fourthArgumentOf(call)?.trim();
  return fourth !== undefined && fourth !== "" && !isSoleReference(fourth);
};

functionRegistry.register({
  name: "AGGREGATE",
  handler: aggregateHandler,
  minArgs: 3,
  maxArgs: MAX_AGGREGATE_REFS + LEADING_ARGS,
  spills: true,
  answersTableFor: mayLift,
  description:
    "Returns one of 19 aggregates (9 SUM, 1 AVERAGE, 14 LARGE, …), leaving out errors (options 6), hidden rows (options 5) or nested subtotals (options 0)",
  examples: ["AGGREGATE(9, 6, B2:B10)", "AGGREGATE(14, 6, B2:B10, 2)"],
  category: "Mathematical",
});
