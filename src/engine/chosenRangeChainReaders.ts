// The readers that read a chosen range chain (passingRangeChain.ts) as the range it bounds, and the arguments they may.

import { blankedLiterals } from "./percentOperator";
import { NAME_CHARACTERS } from "./nameCharacters";
import { answersAnew } from "./answersAlike";
import { SAMPLERS } from "./streamSeedSlot";
import { bindingScopes, isBoundAt, type BindingScope } from "./bindingScopes";
import { isOnExcelGrid } from "./excelGrid";

// Each reads its arguments' cells in order and nothing else of them: no filtering, counting from the text, or reading
// another argument first.
const READERS = new Set(["SUM", "AVERAGE", "MIN", "MAX", "COUNT", "AND", "OR", "XOR"]);

const NAME_RUN = new RegExp(`[${NAME_CHARACTERS}]+`, "gu");

/** Whether the function the evaluator calls as `name` reads a chosen range chain as the range it bounds. */
export const readsChosenRangeChains = (name: string): boolean => READERS.has(name.toUpperCase());

/** Whether `text` writes the name of a function that draws, samples or reads the clock anywhere outside its literals,
 *  called, handed by name or bound: each evaluation may answer anew. */
export const writesDrawingName = (text: string): boolean =>
  Array.from(blankedLiterals(text).matchAll(NAME_RUN)).some(([run]) => answersAnew(run) || SAMPLERS.has(run.toUpperCase()));

const CELL_NAME = /^[A-Za-z]{1,3}\d+$/;
const LOGICAL_NAME = /^(TRUE|FALSE)$/i;
const STARTS_WITH_DIGIT = /^\d/;
const NEXT_SIGNIFICANT = /\s*(.)/y;
const UNSCANNED = /[$']/;
// LAMBDA and the helpers that call a function or a formula text back, each call deciding the choices inside it anew.
export const CALLS_BACK: ReadonlySet<string> = new Set([
  "LAMBDA",
  "MAP",
  "REDUCE",
  "SCAN",
  "BYROW",
  "BYCOL",
  "MAKEARRAY",
  "RESAMPLE",
  "GROUPBY",
  "PIVOTBY",
  "ROLLING",
  "BOOTSTRAP.CI",
  "CURVEFIT",
  "EXPANDING",
  "ROLLING2",
  "PERMUTATION.TEST",
  "DERIV.TEXT",
  "INTEG.TEXT",
  "TAYLOR",
  "ODE.SOLVE",
  "ODE.BVP",
  "INTEGRATE",
  "INTEGRATE2",
  "ROOT",
  "DERIVATIVE",
  "MINIMIZE",
  "MAXIMIZE",
  "MINIMIZE.SCALAR",
  "MAXIMIZE.SCALAR",
  "SOLVE.SYSTEM",
  "NSUM",
  "NPRODUCT",
  "INVLAPLACE",
]);
const RANGE_OPERATOR = /:/g;
const CLOSES_BEFORE = /\)\s*$/;
const CALL_AFTER = new RegExp(`^\\s*[${NAME_CHARACTERS}]+\\s*\\(`, "u");

/** The character after `end` in `blanked`, past spaces; "" at the end. */
function nextCharacter(blanked: string, end: number): string {
  NEXT_SIGNIFICANT.lastIndex = end;
  return NEXT_SIGNIFICANT.exec(blanked)?.[1] ?? "";
}

/** What the registry knows of a name: whether it is a built-in, and whether any function, a workbook one included,
 *  answers to it. */
export interface FunctionNames {
  isBuiltIn: (name: string) => boolean;
  isFunction: (name: string) => boolean;
}

/** Whether the name run `run` at `at` is one a reader may meet in an argument answering alike: a built-in it calls, a
 *  logical, or, when no function answers to it (so it cannot be handed on as one, whatever binds or spells it), a sheet's
 *  name, a cell, a number or a name a LET or LAMBDA around it binds. */
function isPlainName(blanked: string, run: string, at: number, scopes: readonly BindingScope[], names: FunctionNames): boolean {
  // A text literal is blanked in place to underscores between its quotes.
  if (blanked[at - 1] === '"' || LOGICAL_NAME.test(run)) return true;
  const upper = run.toUpperCase();
  const next = nextCharacter(blanked, at + run.length);
  if (next === "(") return names.isBuiltIn(upper);
  if (names.isFunction(upper)) return false;
  if (next === "!" || STARTS_WITH_DIGIT.test(run)) return true;
  return (CELL_NAME.test(run) && isOnExcelGrid(run)) || isBoundAt(scopes, upper, at);
}

/** Whether every name `text` writes outside its literals is a plain one (`isPlainName`); anything else, such as a
 *  workbook function handed by name or a defined name, may answer anew. */
export function writesOnlyPlainNames(text: string, names: FunctionNames): boolean {
  const blanked = blankedLiterals(text);
  // The scan reads names by their characters alone, so `$` and a quoted sheet name would split into stray runs.
  if (UNSCANNED.test(blanked)) return false;
  const scopes = bindingScopes(text);
  return Array.from(blanked.matchAll(NAME_RUN)).every((match) => isPlainName(blanked, match[0], match.index ?? 0, scopes, names));
}

/** How many range operators `text` writes beside a call outside its literals (`A1:IFERROR(A3,A3)`, `INDEX(…):A3`):
 *  each may stand for a chain. */
export const rangeOperatorsBesideCalls = (text: string): number => rangeOperatorsBesideCallsAt(text).length;

/** Where each range operator `text` writes beside a call outside its literals stands (`rangeOperatorsBesideCalls`). */
export function rangeOperatorsBesideCallsAt(text: string): number[] {
  const blanked = blankedLiterals(text);
  return Array.from(blanked.matchAll(RANGE_OPERATOR), ({ index }) => index).filter(
    (index) => CLOSES_BEFORE.test(blanked.slice(0, index)) || CALL_AFTER.test(blanked.slice(index + 1)),
  );
}

/** Whether `text` calls LAMBDA or a helper that calls a function or formula text back (`CALLS_BACK`), outside its
 *  literals: what it calls back is evaluated again, a chain in it read one way on one pass and another on the next. */
export function callsBack(text: string): boolean {
  const blanked = blankedLiterals(text);
  return Array.from(blanked.matchAll(NAME_RUN)).some(
    ({ 0: run, index = 0 }) => CALLS_BACK.has(run.toUpperCase()) && nextCharacter(blanked, index + run.length) === "(",
  );
}
