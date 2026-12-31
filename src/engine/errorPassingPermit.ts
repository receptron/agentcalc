// Where an IFERROR, IFNA or LET beside `:` may pass a reference whose cells hold an error (passedReference.ts
// `passesErrors`), decided once from the cell's own formula as written.

import { callsBack, rangeOperatorsBesideCalls, writesDrawingName, writesOnlyPlainNames } from "./chosenRangeChainReaders";
import { CHAIN_NAMES } from "./chainNames";
import { writesWholeReference } from "./wholeReferences";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { parseFunctionArgs } from "./expressionText";
import { deepestBracket } from "./aggregateDrawnValues";
import { MAX_BRACKET_DEPTH } from "./drawingFallback";
import { isGridCellWord } from "./excelGrid";

// The choosing calls a decided LET may write: its in-place reading decides each by the handler the evaluator calls.
const PICKS: ReadonlySet<string> = new Set(["IF", "IFS", "CHOOSE", "SWITCH", "IFNA", "IFERROR"]);
const CELL = /^\$?[A-Z]{1,3}\$?\d+$/i;
const CONSTANT = /^(?:TRUE|FALSE|\d+)$/i;
const CELL_WORD = /\$?[A-Z]+\$?\d+/gi;
const BOUND_NAME = /^[A-Z_][\w.]*$/i;
const CALL_OPENING = /^([A-Z][\w.]*)\(/i;
const ARGUMENTS_PER_BINDING = 2;

type TakesArguments = (name: string, count: number) => boolean;

/** Whether `around`, the cell's formula with the call written as one cell, permits passing a reference holding an
 *  error: null where the range is not the whole formula or a whole argument of a plain reader held by no other call
 *  (plainDecision.ts `endsBesideOneCell`), since a choice, a lift or another reader around it may already read the
 *  argument as one value. It must write no other range operator beside a call, so the cell holds one such end and
 *  every reading of the formula decides alike. Else it must draw, sample, read the clock and call back nothing, and write no name but a
 *  built-in it calls (a database function not among them), a cell, a number or a logical: a defined name is refused.
 *  `cellFormula`, the cell's own formula as written ("" where unknown, refused), must write no whole row or column:
 *  the evaluator bounds one by probing the sheet before the call is read. */
export const passesErrorsAround = (around: string | null, cellFormula: string): boolean =>
  around !== null &&
  cellFormula !== "" &&
  !writesWholeReference(cellFormula) &&
  rangeOperatorsBesideCalls(around) === 0 &&
  !writesDrawingName(around) &&
  !callsBack(around) &&
  writesOnlyPlainNames(around, CHAIN_NAMES);

/** `text` as one call written against its bracket: its upper-cased name and its arguments; null for anything else. */
export function writtenCall(text: string): { name: string; args: string[] } | null {
  const opening = CALL_OPENING.exec(text);
  const open = opening === null ? -1 : opening[0].length - 1;
  if (opening === null || closingBracket(blankedLiterals(text), open) !== text.length - 1) return null;
  return { name: (opening[1] ?? "").toUpperCase(), args: parseFunctionArgs(text.slice(open + 1, -1)) };
}

/** Whether `arg` is a permitted term: a cell, a logical, a whole number, a name `bound` holds, or a pick (`PICKS`)
 *  given a count it takes (`takes`) whose every argument is a permitted term. */
function isPermittedTerm(arg: string, bound: ReadonlySet<string>, takes: TakesArguments): boolean {
  const text = arg.trim();
  if (CELL.test(text) || CONSTANT.test(text) || bound.has(text.toUpperCase())) return true;
  const call = writtenCall(text);
  if (call === null || !PICKS.has(call.name) || !takes(call.name, call.args.length)) return false;
  return call.args.every((inner) => isPermittedTerm(inner, bound, takes));
}

/** Whether `call` is one pick (`PICKS`) written against its bracket, given a count it takes (`takes`), whose every
 *  argument is a cell on the grid, a logical, a whole number or such a pick: it decides by written cells alone. */
export function isPermittedPick(call: string, takes: TakesArguments): boolean {
  // The walk recurses once per bracket, so a deeper pick is refused before it could exhaust the stack.
  if (deepestBracket(blankedLiterals(call)) > MAX_BRACKET_DEPTH) return false;
  const pick = writtenCall(call.trim());
  if (pick === null || !PICKS.has(pick.name) || !isPermittedTerm(call, new Set<string>(), takes)) return false;
  // Past the grid a cell-shaped word (`XFE1`) is a name, which a LET around the answer may bind.
  return Array.from(call.matchAll(CELL_WORD)).every(([word]) => isGridCellWord(word));
}

/** Whether a LET's `args` bind names, each to a permitted term of the names bound before it, and calculate one. */
function bindsPermittedTerms(args: readonly string[], takes: TakesArguments): boolean {
  const bound = new Set<string>();
  const pairs = Array.from({ length: (args.length - 1) / ARGUMENTS_PER_BINDING }, (_, at) => ({
    name: (args[ARGUMENTS_PER_BINDING * at] ?? "").trim().toUpperCase(),
    value: args[ARGUMENTS_PER_BINDING * at + 1] ?? "",
  }));
  const allBound = pairs.every(({ name, value }) => {
    const permitted = isPermittedTerm(value, bound, takes) && BOUND_NAME.test(name) && !CELL.test(name) && !CONSTANT.test(name);
    bound.add(name);
    return permitted;
  });
  return allBound && isPermittedTerm(args.at(-1) ?? "", bound, takes);
}

/** Whether a LET deciding a call beside `:`, `call` as the cell's formula writes it, may pass the cell it is decided to
 *  answer though that cell holds an error (passedReference.ts `passesDecidedErrors`), where `passesErrorsAround` holds.
 *  Only what is listed is permitted, and some safe LETs are refused: a LET written against its bracket, given an odd
 *  count it takes, binding names each to a permitted term (`isPermittedTerm`: no group, operator, empty slot, nested LET or other
 *  call), and calculating one. Its in-place reading then reads what the evaluator's LET reads, so an equal error is
 *  the decided cell's, not one of the LET's own. */
export function isPermittedDecidedLet(call: string, takes: TakesArguments): boolean {
  // The walk recurses once per bracket, so a deeper LET is refused before it could exhaust the stack.
  if (deepestBracket(blankedLiterals(call)) > MAX_BRACKET_DEPTH) return false;
  const let_ = writtenCall(call.trim());
  if (let_ === null || let_.name !== "LET" || let_.args.length % ARGUMENTS_PER_BINDING !== 1 || !takes(let_.name, let_.args.length)) return false;
  return bindsPermittedTerms(let_.args, takes);
}

/** For a catcher whose range is a first argument always read (decidingRangeEnd.ts), replaced out of the choosing call
 *  holding it: `passesErrorsAround`, and `cellFormula`, the catcher included, writes only plain names (so no `$` or quoted
 *  sheet), calls nothing back and writes no name that answers anew (`writesDrawingName`): a drawn decision is held and
 *  decided apart from the cell's formula (heldDecisions.ts), where this permit cannot see it. */
export const passesDecidingErrorsAround = (around: string, cellFormula: string): boolean =>
  passesErrorsAround(around, cellFormula) && !writesDrawingName(cellFormula) && !callsBack(cellFormula) && writesOnlyPlainNames(cellFormula, CHAIN_NAMES);
