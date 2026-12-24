// Which arguments AGGREGATE's reference form (functions 1–13) takes as LET would bind them: calculated once, in written
// order, ahead of the call. Each may answer anew and can answer only a value.

import { blankedLiterals } from "./percentOperator";
import { DRAWS_A_CHART, keptCall, mayHandCallback } from "./computedRangeReads";
import { answersAnew, calledNames, evaluatesAlike } from "./answersAlike";
import { isBareName, writtenNames, type WrittenName } from "./calledText";
import { keepsReadingOf, takesItsArguments } from "./aggregateCalculated";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { closingBracket } from "./referenceCalls";
import { choosesCallables } from "./functionValues";
import { functionRegistry, isFunctionValueName } from "./registry";

// A range, a spill reference or a sheet name in the text may make it answer a reference.
const REFERENCE_SIGN = /[:#!]/;
const ERROR_LITERAL = new RegExp(SPREADSHEET_ERRORS.map((code) => code.replace(/[/?!]/g, "\\$&")).join("|"), "gi");

// Draw from the sheet's random stream when their seed is left out (seed-arg.ts).
const STREAM_DRAWS: ReadonlySet<string> = new Set(["SAMPLE", "RANDOM.DRAW", "LHS"]);
const callsStreamDraw = (text: string): boolean => calledNames(blankedLiterals(text)).some((name) => STREAM_DRAWS.has(name.toUpperCase()));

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
  const spans = writtenNames(text)
    .filter((written) => written.callOpen !== -1 && isWorkbookCall(written.name.toUpperCase()))
    .map((written): [number, number] => [written.callOpen, closingBracket(blanked, written.callOpen)]);
  const inside = (at: number): boolean => spans.some(([open, close]) => at > open && (close === -1 || at < close));
  return blanked
    .split("")
    .map((char, at) => (inside(at) ? " " : char))
    .join("");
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

/** Whether `text` may answer anew (it calls a drawing built-in or a workbook function, and no unknown function) and
 *  can answer only a value: it
 *  writes no range, spill, sheet or grouped list (a union) outside a workbook function's arguments, chooses no callable,
 *  draws no chart, and every other name in it is one `keepsReading` permits, or no reference is written at all, so a
 *  choice or lookup in it picks only values. Error literals are no reference sign. */
export function isDrawnValue(text: string): boolean {
  // Each error literal blanked at its width, so a name written after one (`#N/A/FOO(1)`) is still read.
  const scanned = text.replace(ERROR_LITERAL, (code) => " ".repeat(code.length));
  if (!callsADraw(scanned) || choosesCallables(text, isFunctionValueName)) return false;
  const blanked = blankedLiterals(scanned);
  const outside = workbookArgumentsBlanked(scanned, blanked);
  if (REFERENCE_SIGN.test(outside) || writesGroupedList(scanned, outside)) return false;
  if (writtenNames(scanned).some((written) => written.name.toUpperCase() === DRAWS_A_CHART)) return false;
  const names = builtInNames(scanned).filter((written) => outside[written.start] !== " ");
  return names.every(keepsReadingOf) || names.every(namesNoReference);
}

/** Whether `text` calls a drawing built-in or a workbook function, given an argument count it takes, and every other
 *  call it makes is a built-in one; the calls are those `writtenNames` opens, so a fragment such as `1RAND(` is none. */
function callsADraw(text: string): boolean {
  if (evaluatesAlike(text, (name) => functionRegistry.isBuiltIn(name))) return false;
  const blanked = blankedLiterals(text);
  const calls = writtenNames(text).filter((written) => written.callOpen !== -1);
  const known = (written: WrittenName): boolean => functionRegistry.isBuiltIn(written.name) || isWorkbookCall(written.name.toUpperCase());
  const draws = (written: WrittenName): boolean => answersAnew(written.name) || isWorkbookCall(written.name.toUpperCase());
  return calls.every(known) && calls.some((written) => draws(written) && takesItsArguments(text, blanked, written));
}

/** The places of AGGREGATE's arguments (from `first`) that LET would bind as values answering anew, in written order;
 *  none when any argument that may answer anew is not one (`isDrawnValue`), so the call reads them all as before. */
export function drawnPlaces(args: readonly string[], first: number): number[] {
  const drawing = args.flatMap((arg, index) => (index >= first && !evaluatesAlike(arg, (name) => functionRegistry.isBuiltIn(name)) ? [index] : []));
  // A function handed by name may draw when the call runs it, after the drawn arguments; so may one drawing from the
  // sheet's stream when its seed is left out, which the draw list does not name.
  if (args.slice(first).some((arg) => mayHandCallback(arg) || callsStreamDraw(arg))) return [];
  return drawing.every((index) => isDrawnValue(args[index] ?? "")) ? drawing : [];
}
