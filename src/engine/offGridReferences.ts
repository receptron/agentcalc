/**
 * References past Excel's grid (`XFE1`, `A1048577`, the `Sheet2` of `A1:Sheet2`). Excel reads such a
 * word as a name, so an undefined one answers #NAME?; this writes each reference holding one as
 * the `#NAME?` literal, leaving names a LET or LAMBDA in the formula binds. Pure.
 */

import { isOnExcelGrid } from "./excelGrid";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { formulaTokens, isOther, isWhitespace, otherText, type FormulaToken } from "./formulaTokens";
import { endKind, referenceRuns, withRunsReplaced } from "./referenceRuns";

const BINDING_CALLS = new Set(["LET", "LAMBDA"]);
const NAME_LITERAL = "#NAME?";

export interface CallFrame {
  name: string | null;
  args: FormulaToken[][];
}

/** The names a LET or LAMBDA call binds: each argument a lone word, except a LET's values and either's last. */
export function namesBoundBy(frame: CallFrame): string[] {
  if (frame.name === null || !BINDING_CALLS.has(frame.name)) return [];
  const binding = frame.args.slice(0, -1).filter((_, index) => frame.name === "LAMBDA" || index % 2 === 0);
  return binding.flatMap((arg) => (arg.length === 1 && arg[0]?.kind === "word" ? [arg[0].text.toUpperCase()] : []));
}

/** The call or array constant a bracket opens: a call is named by the word before its `(`. */
const frameOpenedBy = (text: string, previous: FormulaToken | undefined): CallFrame => ({
  name: text === "(" && previous?.kind === "word" ? previous.text.toUpperCase() : null,
  args: [[]],
});

/** Every name a LET or LAMBDA in the formula binds, uppercased; scopes are not told apart. */
export function boundNames(significant: readonly FormulaToken[]): Set<string> {
  const bound = new Set<string>();
  const open: CallFrame[] = [];
  significant.forEach((token, index) => {
    const text = otherText(token);
    const frame = open[open.length - 1];
    if (text === "(" || text === "{") open.push(frameOpenedBy(text, significant[index - 1]));
    else if (text === ")" || text === "}") namesBoundBy(open.pop() ?? { name: null, args: [] }).forEach((name) => bound.add(name));
    else if (text === "," && frame !== undefined) frame.args.push([]);
    else frame?.args[frame.args.length - 1]?.push(token);
  });
  return bound;
}

/** Whether the token at `index` names a sheet (`Sheet2!A1`, the `Jan` of `Jan:Mar!A1`) rather than a cell. */
const namesSheet = (tokens: readonly FormulaToken[], index: number): boolean =>
  isOther(tokens[index + 1], "!") || (isOther(tokens[index + 1], ":") && isOther(tokens[index + 3], "!"));

/** Whether the token at `index` is a cell, or a column or row joined by `:`, past Excel's grid; a name `isName`
 *  knows (a function handed by name, `MAP(A1:A2,ATAN2)`) or one a LET or LAMBDA binds is not. */
function isOffGrid(tokens: readonly FormulaToken[], index: number, isName: (name: string) => boolean): boolean {
  const token = tokens[index];
  if (token === undefined || (token.kind !== "word" && token.kind !== "number")) return false;
  if (isOnExcelGrid(token.text)) return false;
  const kind = endKind(token.text);
  const inRange = isOther(tokens[index - 1], ":") || isOther(tokens[index + 1], ":");
  const pastGrid = (token.kind === "word" && kind === "cell") || (inRange && kind !== null);
  return pastGrid && !namesSheet(tokens, index) && !isName(token.text.toUpperCase());
}

// Knowing no names, `isOffGrid` finds every token it finds knowing some, so finding none settles a formula.
const NO_NAMES = (): boolean => false;

/** What a reference run reaching past the grid answers, read left to right as Excel reads it: #NAME? for the part past
 *  the grid, or an error literal written before it (`Sheet2!#REF!:0`); null for a run on the grid. */
function answerOfRun(tokens: readonly FormulaToken[], [first, last]: [number, number], isName: (name: string) => boolean): string | null {
  const indices = Array.from({ length: last - first + 1 }, (_, at) => first + at);
  if (!indices.some((index) => isOffGrid(tokens, index, isName))) return null;
  const decisive = indices.find((index) => tokens[index]?.kind === "error" || isOffGrid(tokens, index, isName)) ?? first;
  return tokens[decisive]?.kind === "error" ? (tokens[decisive]?.text ?? NAME_LITERAL) : NAME_LITERAL;
}

/** `body` (a formula without its `=`) with each reference that reaches past Excel's grid written as `#NAME?`;
 *  `isFunctionName` tells the functions a formula may hand by name. */
export function withOffGridReferencesAsNames(
  body: string,
  isFunctionName: (name: string) => boolean = () => false,
  tokens: readonly FormulaToken[] = formulaTokens(body, SPREADSHEET_ERRORS),
): string {
  if (!tokens.some((_, index) => isOffGrid(tokens, index, NO_NAMES))) return body;
  const binding: { names?: Set<string> } = {};
  const boundHere = (): Set<string> => (binding.names ??= boundNames(tokens.filter((token) => !isWhitespace(token))));
  const isName = (name: string): boolean => isFunctionName(name) || boundHere().has(name);
  const replacements = new Map<number, { last: number; text: string }>();
  referenceRuns(tokens).forEach(([first, last]) => {
    const text = answerOfRun(tokens, [first, last], isName);
    if (text !== null) replacements.set(first, { last, text });
  });
  return replacements.size === 0 ? body : withRunsReplaced(tokens, replacements);
}

/** Whether `text` holds a reference past Excel's grid. */
export const reachesPastGrid = (text: string): boolean => withOffGridReferencesAsNames(text) !== text;
