/**
 * A bracketed reference beside the range operator is that reference, as Excel reads it: `(A1):B2` and `A1:(B2)`
 * are `A1:B2`, `(A1:B2):C3` the range chain `A1:B2:C3`; brackets inside brackets go one pair at a time (`((A1)):B2`).
 * A sheet named anywhere in the range chain keeps them, since `(Sheet2!A1):B2` leaves B2 on the formula's own sheet
 * while `Sheet2!A1:B2` would not; so does a bracketed value or calculation in it (`(A1+0):(B2)`). Pure.
 */

import { formulaTokens, isOther, isWhitespace, type FormulaToken } from "./formulaTokens";
import { stripOuterParens } from "./outerParens";
import { isSoleReference } from "./spillCandidate";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const RANGE_OPERATOR = ":";
const SHEET_MARK = "!";
const FORWARD = 1;
const BACKWARD = -1;
// What a range chain is written with: cells, rows, columns, names, sheet names, their `!`, and `:` itself.
const OPERAND_KINDS: ReadonlySet<string> = new Set(["word", "number", "sheet", "error"]);
// A `(` right after one of these opens a call's arguments, or stands where no operand can start.
const CALL_BEFORE_KINDS: ReadonlySet<string> = new Set(["word", "number", "sheet", "text", "error"]);

type Step = typeof FORWARD | typeof BACKWARD;

interface Group {
  open: number;
  close: number;
}

const isChainToken = (token: FormulaToken | undefined): boolean =>
  token !== undefined && (OPERAND_KINDS.has(token.kind) || isOther(token, SHEET_MARK) || isOther(token, RANGE_OPERATOR));

const namesSheet = (tokens: readonly FormulaToken[]): boolean => tokens.some((token) => token.kind === "sheet" || isOther(token, SHEET_MARK));

/** The index of the bracket pairing with the one at `from`, scanning by `step`, or -1. */
function pairedBracket(tokens: readonly FormulaToken[], from: number, step: Step): number {
  const [opening, closing] = step === FORWARD ? ["(", ")"] : [")", "("];
  const depth = { value: 0 };
  const indices = Array.from({ length: step === FORWARD ? tokens.length - from : from + 1 }, (_, offset) => from + offset * step);
  const found = indices.find((index) => {
    if (isOther(tokens[index], opening)) depth.value++;
    if (isOther(tokens[index], closing)) depth.value--;
    return depth.value === 0;
  });
  return found ?? -1;
}

const textOf = (tokens: readonly FormulaToken[]): string => tokens.map((token) => token.text).join("");

/** Whether `inside` (a bracket group's content) is one reference naming no sheet, perhaps in more brackets. */
const holdsOneReference = (inside: readonly FormulaToken[]): boolean => !namesSheet(inside) && isSoleReference(stripOuterParens(textOf(inside)));

interface Chain {
  readonly tokens: FormulaToken[];
  /** The content of each bracketed operand in it, a call's arguments left out. */
  readonly bracketed: FormulaToken[][];
}

/** The range chain on the `step` side of the token at `from`: reference tokens, `:` and bracket groups (bracketed
 *  operands, a call's name and arguments) up to the first other token. */
function chainBeside(tokens: readonly FormulaToken[], from: number, step: Step): Chain {
  const opening = step === FORWARD ? "(" : ")";
  const chain: Chain = { tokens: [], bracketed: [] };
  let at = from + step;
  while (at >= 0 && at < tokens.length) {
    const paired = isOther(tokens[at], opening) ? pairedBracket(tokens, at, step) : -1;
    if (paired === -1 && !isChainToken(tokens[at])) break;
    const end = paired === -1 ? at : paired;
    const [first, last] = [Math.min(at, end), Math.max(at, end)];
    chain.tokens.push(...tokens.slice(first, last + 1));
    if (paired !== -1 && tokens[first - 1]?.kind !== "word") chain.bracketed.push(tokens.slice(first + 1, last));
    at = end + step;
  }
  return chain;
}

/** Whether a chain beside a dropped bracket lets it go: no sheet named, and every bracketed operand one reference
 *  (a bracketed value or calculation is read by the range operator's value rule, brackets and all). */
const leavesBracketsDroppable = ({ tokens, bracketed }: Chain): boolean => !namesSheet(tokens) && bracketed.every(holdsOneReference);

/** Whether `group` (a `(` and its `)`) holds one reference naming no sheet, stands beside a `:` in a range chain
 *  `leavesBracketsDroppable` accepts on both sides, and is no call's argument list. */
function isDroppable(tokens: readonly FormulaToken[], { open, close }: Group): boolean {
  const before = tokens[open - 1];
  if (before !== undefined && (CALL_BEFORE_KINDS.has(before.kind) || isOther(before, ")"))) return false;
  if (!holdsOneReference(tokens.slice(open + 1, close))) return false;
  if (!isOther(before, RANGE_OPERATOR) && !isOther(tokens[close + 1], RANGE_OPERATOR)) return false;
  return leavesBracketsDroppable(chainBeside(tokens, open, BACKWARD)) && leavesBracketsDroppable(chainBeside(tokens, close, FORWARD));
}

/** The first bracket group `isDroppable` accepts, or undefined. */
function droppableGroup(tokens: readonly FormulaToken[]): Group | undefined {
  const groups = tokens.flatMap((token, open): Group[] => (isOther(token, "(") ? [{ open, close: pairedBracket(tokens, open, FORWARD) }] : []));
  return groups.find((group) => group.close !== -1 && isDroppable(tokens, group));
}

/** The tokens with `group`'s brackets, and the spaces just inside them, left out. */
function withoutBrackets(tokens: readonly FormulaToken[], { open, close }: Group): FormulaToken[] {
  const inside = tokens.slice(open + 1, close);
  const first = inside.findIndex((token) => !isWhitespace(token));
  const last = inside.findLastIndex((token) => !isWhitespace(token));
  return [...tokens.slice(0, open), ...inside.slice(first, last + 1), ...tokens.slice(close + 1)];
}

/** A formula body (no leading `=`) with each bracketed reference beside a range operator written without its
 *  brackets, as `isDroppable` decides; the same string when there is none. */
export function withRangeOperandBracketsDropped(body: string, tokens?: readonly FormulaToken[]): string {
  if (!body.includes("(") || !body.includes(RANGE_OPERATOR)) return body;
  let read: readonly FormulaToken[] = tokens ?? formulaTokens(body, SPREADSHEET_ERRORS);
  let group = droppableGroup(read);
  if (group === undefined) return body;
  while (group !== undefined) {
    read = withoutBrackets(read, group);
    group = droppableGroup(read);
  }
  return textOf(read);
}
