// Which arguments AGGREGATE's reference form (functions 1–13) takes as LET would bind them: calculated once, in written
// order, ahead of the call. Each can answer only a value, or is a drawn choice of a callable whose decider alone is
// bound.

import { blankedLiterals } from "./percentOperator";
import { DRAWS_A_CHART, keptCall, mayHandCallback } from "./computedRangeReads";
import { callAnswersAnew, calledNames, evaluatesAlike } from "./answersAlike";
import { isBareName, writtenNames, type WrittenName } from "./calledText";
import { keepsReadingOf } from "./aggregateCalculated";
import { parseFunctionArgs } from "./expressionText";
import { takesArgumentCount } from "./functionArity";
import { emptyArgumentsAsRead, refusedEmptyArgument } from "./emptyArgumentRefusal";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { closingBrackets } from "./referenceCalls";
import { choosesCallables } from "./functionValues";
import { functionRegistry, handedArguments, isFunctionValueName } from "./registry";
import { MAX_BRACKET_DEPTH } from "./drawingFallback";
import { letBoundParts } from "./letBoundParts";
import { writesUnion } from "./unionArguments";
import { drawnChoiceParts, isPlainLiteral, type DrawnChoice } from "./drawnChoiceDecider";
import { mayHoldDecisions } from "./heldDecisionVeto";
import { parseLambda } from "./nameBinding";
import { isValueOnlyHelper } from "./valueOnlyHelper";
import { mayAnswerReference } from "./aggregateArguments";
import { isSoleReference } from "./spillCandidate";
import { writesOnlyPermittedTokens } from "./permittedTokens";
import { isValueCategoryCall } from "./valueCategories";
import { foldsReadNoCell, withoutOneValueFolds } from "./oneValueFolds";
import { answersAlikeOnce } from "./liftedOnce";
import { holdsValue } from "./earlierScalarDraws";

// A range, a spill reference or a sheet name in the text may make it answer a reference.
const REFERENCE_SIGN = /[:#!]/;
const ERROR_LITERAL = new RegExp(SPREADSHEET_ERRORS.map((code) => code.replace(/[/?!]/g, "\\$&")).join("|"), "gi");

// Draw from the sheet's random stream when their seed is left out (seed-arg.ts).
const STREAM_DRAWS: ReadonlySet<string> = new Set(["SAMPLE", "RANDOM.DRAW", "LHS"]);

// Calls that answer a reference from no reference written: built from text.
const BUILDS_REFERENCE = "INDIRECT";

/** Whether `name` is a function the workbook defines, picking no argument: what it answers is a value, and the
 *  engine cannot tell whether it answers anew, so it is taken as drawing. */
function isWorkbookCall(name: string): boolean {
  const definition = functionRegistry.isBuiltIn(name) ? undefined : functionRegistry.get(name);
  return definition !== undefined && definition.chosenArgument === undefined;
}

/** Whether a written name may stand in a text that writes no reference: a logical word, or a built-in call that
 *  builds no reference from text, draws no chart and is no Database function. */
const namesNoReference = (written: WrittenName): boolean => {
  if (written.isReference || isBareName(written)) return false;
  const name = written.name.toUpperCase();
  return written.callOpen === -1 || (keptCall(name) && name !== BUILDS_REFERENCE && name !== DRAWS_A_CHART);
};

/** Each name `text` writes, but a workbook function's call, which answers a value whatever it is given. */
const builtInNames = (text: string): WrittenName[] =>
  writtenNames(text).filter((written) => written.callOpen === -1 || !isWorkbookCall(written.name.toUpperCase()));

/** `blanked` with each outermost workbook call's arguments blanked: what such a call is given cannot make it answer a
 *  reference, so a range or sheet written there is no reference sign. */
function workbookArgumentsBlanked(text: string, blanked: string): string {
  const closes = closingBrackets(blanked);
  const chars = blanked.split("");
  const opens = writtenNames(text)
    .filter((written) => written.callOpen !== -1 && isWorkbookCall(written.name.toUpperCase()))
    .map((written) => written.callOpen)
    .sort((left, right) => left - right);
  opens.reduce((blankedTo, open) => {
    if (open < blankedTo) return blankedTo;
    const close = closes[open] ?? -1;
    const end = close === -1 ? chars.length : close;
    chars.fill(" ", open + 1, end);
    return end;
  }, 0);
  return chars.join("");
}

/** Whether `blanked` (literals blanked) writes a list in a grouping bracket, as a union is written: `(RAND(),RAND())`.
 *  A bracket is a call's when a call opens there (`writtenNames`, which reads `IF (` as one). */
function writesGroupedList(text: string, blanked: string): boolean {
  const callOpens = new Set(writtenNames(text).map((written) => written.callOpen));
  const open: string[] = [];
  return blanked.split("").some((char, index) => {
    if (char === "(") open.push(callOpens.has(index) ? "call" : "group");
    else if (char === "{") open.push("constant");
    else if (char === ")" || char === "}") open.pop();
    return char === "," && open.at(-1) === "group";
  });
}

/** The deepest nesting of round brackets in `blanked` (literals blanked). */
export const deepestBracket = (blanked: string): number =>
  blanked.split("").reduce(
    (depth, char) => {
      const at = depth.at + (char === "(" ? 1 : 0) - (char === ")" ? 1 : 0);
      return { at, deepest: Math.max(depth.deepest, at) };
    },
    { at: 0, deepest: 0 },
  ).deepest;

/** Whether `text` may answer anew (it calls a drawing built-in or a workbook function, and no unknown function) and
 *  can answer only a value: it
 *  writes no range, spill, sheet or grouped list (a union) outside a workbook function's arguments, chooses no callable,
 *  draws no chart, and every other name in it is one `keepsReading` permits, or no reference is written at all, so a
 *  choice or lookup in it picks only values. Error literals are no reference sign; a text nested past Excel's limit is
 *  turned away. A text that is one LET call is taken as `letAnswersOnlyValue` says. */
export function isDrawnValue(text: string): boolean {
  // Each error literal blanked at its width, so a name written after one (`#N/A/FOO(1)`) is still read.
  const scanned = text.replace(ERROR_LITERAL, (code) => " ".repeat(code.length));
  const blanked = blankedLiterals(scanned);
  // Past Excel's nesting limit the per-call scans below would grow with the depth; such a text keeps main's path.
  if (deepestBracket(blanked) > MAX_BRACKET_DEPTH) return false;
  if (!callsADraw(text, scanned)) return false;
  const parts = letBoundParts(text);
  return parts === null ? answersOnlyValue(text) : letAnswersOnlyValue(text, parts);
}

/** Whether a LET (`text`, split into `parts`) answers only a value: it writes no union, which a binding probes apart,
 *  each value it binds writes no reference at all, so its name is no reference, and its calculation, the names read as
 *  values, can answer only a value. */
function letAnswersOnlyValue(text: string, parts: readonly string[]): boolean {
  const calculation = parts.at(-1) ?? "";
  const bindsValues = parts.slice(0, -1).every((part) => valueNames(part)?.every(namesNoReference) === true);
  return !writesUnion(text) && bindsValues && answersOnlyValue(calculation);
}

/** Whether `text` can answer only a value: see `isDrawnValue`. */
function answersOnlyValue(text: string): boolean {
  const names = valueNames(text);
  return names !== null && (names.every(keepsReadingOf) || names.every(namesNoReference));
}

/** The built-in names `text` writes outside a workbook function's arguments, or null when it chooses a callable, writes
 *  a range, spill, sheet or grouped list there, or draws a chart. */
function valueNames(text: string): WrittenName[] | null {
  const scanned = text.replace(ERROR_LITERAL, (code) => " ".repeat(code.length));
  const blanked = blankedLiterals(scanned);
  if (choosesCallables(text, isFunctionValueName)) return null;
  const outside = workbookArgumentsBlanked(scanned, blanked);
  if (REFERENCE_SIGN.test(outside) || writesGroupedList(scanned, outside)) return null;
  if (writtenNames(scanned).some((written) => written.name.toUpperCase() === DRAWS_A_CHART)) return null;
  return builtInNames(scanned).filter((written) => outside[written.start] !== " ");
}

/** Whether `text` (`scanned`: its error literals blanked at their width) calls a drawing built-in or a workbook function,
 *  and every call it makes is a known one passing the evaluator's count check (`passesCountCheck`); the calls are those
 *  `writtenNames` opens, so a fragment such as `1RAND(` is none. */
function callsADraw(text: string, scanned: string): boolean {
  if (evaluatesAlike(scanned, (name) => functionRegistry.isBuiltIn(name))) return false;
  const blanked = blankedLiterals(text);
  const closes = closingBrackets(blanked);
  const inConstant = arrayConstantDepths(blanked);
  const calls = writtenNames(scanned).filter((written) => written.callOpen !== -1);
  const known = (written: WrittenName): boolean => functionRegistry.isBuiltIn(written.name) || isWorkbookCall(written.name.toUpperCase());
  const draws = (written: WrittenName): boolean =>
    dispatchedAsWritten(written, inConstant) && (callAnswersAnew(blanked, written.name, written.start) || isWorkbookCall(written.name.toUpperCase()));
  return calls.every((written) => known(written) && passesCountCheck(text, closes, written)) && calls.some(draws);
}

/** Whether the evaluator dispatches `written` as the call it is written as: its bracket follows the name directly
 *  (`RAND ()` is not called) and it stands outside an array constant, whose elements are refused before any is
 *  calculated (`{RAND()}`). Only such a call is evidence of a draw. */
const dispatchedAsWritten = (written: WrittenName, inConstant: readonly number[]): boolean =>
  written.end === written.callOpen && (inConstant[written.start] ?? 0) === 0;

/** For each position of `blanked` (literals blanked), how deep in array-constant braces it stands. */
const arrayConstantDepths = (blanked: string): number[] =>
  blanked.split("").reduce<{ depth: number; depths: number[] }>(
    (scan, char) => {
      const depth = Math.max(0, scan.depth + (char === "{" ? 1 : 0) - (char === "}" ? 1 : 0));
      scan.depths.push(Math.max(depth, scan.depth));
      return { depth, depths: scan.depths };
    },
    { depth: 0, depths: [] },
  ).depths;

/** Whether the call opened at `written` (`closes`: `closingBrackets` of `text` with literals blanked) passes the
 *  evaluator's own count check, after its handling of arguments written empty. A count a handler refuses later (an odd
 *  `IFS`) is a call that may draw, bound as LET binds it. */
function passesCountCheck(text: string, closes: readonly number[], written: WrittenName): boolean {
  const name = written.name.toUpperCase();
  const definition = functionRegistry.get(name);
  const close = closes[written.callOpen] ?? -1;
  if (definition === undefined || close <= written.callOpen) return false;
  const writtenArgs = parseFunctionArgs(text.slice(written.callOpen + 1, close));
  if (refusedEmptyArgument(name, writtenArgs, definition.minArgs ?? 0) !== undefined) return false;
  return takesArgumentCount(definition, handedArguments(emptyArgumentsAsRead(name, writtenArgs), definition).length);
}

/** Whether calculating `arg` can take a draw only through a call it writes: every call in it is a kept built-in (no
 *  Database function, whose criteria cells are calculated in the call) or a workbook function, it hands no function by
 *  name or LAMBDA, and it calls no function drawing from the stream when unseeded, which the draw list does not name. */
const drawsOnlyAsWritten = (arg: string): boolean =>
  !mayHandCallback(arg) &&
  calledNames(blankedLiterals(arg)).every((name) => !STREAM_DRAWS.has(name.toUpperCase()) && (keptCall(name) || isWorkbookCall(name.toUpperCase())));

/** `drawsOnlyAsWritten` of a drawing argument, which a LET may be (`letBoundParts`): each of its parts, its names read
 *  as values. Only a drawing argument is bound ahead, so any other keeps the check on its whole text. */
function drawingDrawsOnlyAsWritten(arg: string): boolean {
  const parts = letBoundParts(arg);
  return parts === null ? drawsOnlyAsWritten(arg) : parts.every(drawsOnlyAsWritten);
}

/** The argument (from `first`) that is a helper calculated once as LET binds it (`isValueOnlyHelper`), where it is the
 *  only text in the call that may hand a callback, but the bound values at `bound`, and no answer is a callable choice;
 *  -1 for any other call. */
function soleCallbackHelperAt(args: readonly string[], first: number, choices: readonly (DrawnChoice | null)[], bound: ReadonlySet<number>): number {
  const isHelper = (arg: string, index: number): boolean =>
    index >= first && deepestBracket(blankedLiterals(arg)) <= MAX_BRACKET_DEPTH && isValueOnlyHelper(arg);
  const at = choices.some((choice) => choice !== null) ? -1 : args.findIndex(isHelper);
  return at >= 0 && args.every((arg, index) => index === at || bound.has(index) || !mayHandCallback(arg)) ? at : -1;
}

/** A drawn IF or CHOOSE (`drawnChoiceParts`) written with a count it takes, whose answers are each a plain literal or a
 *  whole LAMBDA, one at least a LAMBDA: LET binds it by holding its decider in its turn (#755), the answers as written.
 *  Null for any other text. */
function callableChoiceOf(arg: string): DrawnChoice | null {
  const choice = drawnChoiceParts(arg);
  const isLambda = (answer: string): boolean => parseLambda(answer.trim()) !== null;
  const definition = choice === null ? undefined : functionRegistry.get(choice.name);
  if (choice === null || definition === undefined || !takesArgumentCount(definition, choice.rest.length + 1)) return null;
  if (!choice.rest.every((answer) => isPlainLiteral(answer) || isLambda(answer))) return null;
  return choice.rest.some(isLambda) ? choice : null;
}

/** An AGGREGATE argument LET would bind ahead of the call, at `index`: its value, or a choice whose decider alone is. */
export interface DrawnPlace {
  index: number;
  choice: DrawnChoice | null;
}

/** The places of AGGREGATE's arguments (from `first`) that may answer anew and LET would bind ahead of the call: values
 *  answering anew, and drawn choices of a callable (`callableChoiceOf`) where decisions may be held. None when any other
 *  argument may draw other than through a call it writes (`drawsOnlyAsWritten`) or any that may answer anew is not a
 *  value (`isDrawnValue`), so the call reads them as before. */
function drawingPlaces(args: readonly string[], first: number, bound: ReadonlySet<number>): DrawnPlace[] {
  const choices = args.map((arg, index) => (index >= first && mayHoldDecisions() ? callableChoiceOf(arg) : null));
  const isValuePlace = (arg: string, index: number): boolean =>
    index >= first && choices[index] === null && !bound.has(index) && !evaluatesAlike(arg, (name) => functionRegistry.isBuiltIn(name));
  const drawing = args.flatMap((arg, index) => (isValuePlace(arg, index) ? [index] : []));
  const helperAt = soleCallbackHelperAt(args, first, choices, bound);
  const readsAsWritten = (arg: string, index: number): boolean =>
    index < first ||
    choices[index] !== null ||
    index === helperAt ||
    bound.has(index) ||
    (drawing.includes(index) ? drawingDrawsOnlyAsWritten(arg) : drawsOnlyAsWritten(arg));
  if (!args.every(readsAsWritten) || !drawing.every((index) => index === helperAt || isDrawnValue(args[index] ?? ""))) return [];
  return args.flatMap((_, index) => (drawing.includes(index) || choices[index] !== null ? [{ index, choice: choices[index] ?? null }] : []));
}

/** Whether an argument that answers alike is one LET binds as the value it calculates: a call, which the reference
 *  form takes unread where a value written plainly is refused, within Excel's nesting limit, handing no callback,
 *  calling only kept built-ins and reading no cell (`readsNoCell`). Bound so, a text or logical it answers is read as a
 *  bound value is, not as one written in the call. */
export function isBoundValue(arg: string): boolean {
  const text = arg.trim();
  if (text === "" || isSoleReference(text) || !mayAnswerReference(text) || !evaluatesAlike(text, (name) => functionRegistry.isBuiltIn(name))) return false;
  const scanned = blankedLiterals(text.replace(ERROR_LITERAL, (code) => " ".repeat(code.length)));
  if (deepestBracket(scanned) > MAX_BRACKET_DEPTH || !drawingDrawsOnlyAsWritten(text)) return false;
  const parts = letBoundParts(text);
  if (!writesOnlyPermittedTokens(scanned, { call: isValueCategoryCall, localNames: parts !== null })) return false;
  return parts === null ? readsNoCell(text) : !writesUnion(text) && parts.every(readsNoCell);
}

/** Whether a written name is a logical word or a call `isValueCategoryCall` permits, and no reference. */
const namesValueOnly = (written: WrittenName): boolean => namesNoReference(written) && (written.callOpen === -1 || isValueCategoryCall(written.name));

/** Whether `text` can answer only a value and every name it writes is one `namesValueOnly` permits: it reads no cell,
 *  so calculating it ahead of the call's other readings decides no spill and no other cell's answer. */
const readsNoCell = (text: string): boolean => valueNames(text)?.every(namesValueOnly) === true;

// A call answering one value alike, which a one-value fold stands as in `isBoundFold`.
const ONE_VALUE_CALL = "ABS(0)";

/** Whether `arg` holds a one-value fold from a literal (oneValueFolds.ts) reading no cell and, each fold written as a call
 *  answering one value alike, is a bound value (`isBoundValue`): LET binds it as that value, its fold drawn once. */
const isBoundFold = (arg: string): boolean => {
  const standing = withoutOneValueFolds(arg, ONE_VALUE_CALL);
  return standing !== arg && foldsReadNoCell(arg) && isBoundValue(standing);
};

/** The places of AGGREGATE's arguments (from `first`) that LET would bind ahead of the call, in written order: those
 *  `drawingPlaces` plans, and each other argument that is a bound value (`isBoundValue`, `isBoundFold`), whose calculation
 *  has no effect but its value, so binding it ahead of any other changes only how its value is read. Folds are bound
 *  only where `cellCall`, the cell's whole formula when it is this call, draws nothing outside its one-value folds. */
export function drawnPlan(args: readonly string[], first: number, cellCall?: string): DrawnPlace[] {
  const placesWhere = (holds: (arg: string) => boolean): Set<number> => new Set(args.flatMap((arg, index) => (index >= first && holds(arg) ? [index] : [])));
  const bound = placesWhere(isBoundValue);
  const withFolds = drawsOnlyInFolds(cellCall) ? new Set([...bound, ...placesWhere(isBoundFold)]) : bound;
  const folded = withFolds.size > bound.size ? planBinding(args, first, withFolds) : null;
  return folded !== null && foldsKeepOrder(args, first, folded) ? folded : planBinding(args, first, bound);
}

/** The plan `drawingPlaces` makes beside the values at `bound`, in written order. */
function planBinding(args: readonly string[], first: number, bound: ReadonlySet<number>): DrawnPlace[] {
  const drawing = new Map(drawingPlaces(args, first, bound).map((place) => [place.index, place]));
  return args.flatMap((_, index) => drawing.get(index) ?? (bound.has(index) ? [{ index, choice: null }] : []));
}

/** Whether `arg` draws nothing however it is read: it answers alike, hands no draw by name and hands no callback. */
const drawsNothing = (arg: string): boolean => answersAlikeOnce(arg) && !mayHandCallback(arg);

// The evaluator may decide a drawing choice ahead and hand the call what it reached, so the arguments alone cannot show
// a draw; the call as written can.
const drawsOnlyInFolds = (cellCall: string | undefined): boolean => cellCall !== undefined && drawsNothing(withoutOneValueFolds(cellCall));

/** Whether binding a fold as `plan` does keeps every draw in written order, as LET binding them: no argument holds a
 *  value calculated ahead of the call (its draws are out of order already), neither leading argument draws (they are
 *  read on either side of the plan), and every argument after them that may draw is planned too. Otherwise a fold
 *  would be drawn ahead of a draw written before it. */
function foldsKeepOrder(args: readonly string[], first: number, plan: readonly DrawnPlace[]): boolean {
  const planned = new Set(plan.map(({ index }) => index));
  const inOrder = (arg: string, index: number): boolean => (index < first ? drawsNothing(arg) : planned.has(index) || drawsNothing(arg));
  return !args.some(holdsValue) && args.every(inOrder);
}
