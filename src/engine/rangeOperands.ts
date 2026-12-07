/**
 * What each operand of Excel's range operator `:` is, as written. Excel reads the operands of a range chain left to
 * right and the first that is no reference decides: an error is the answer, any other value (a number, text, a
 * logical, an array, a calculation) makes the range #VALUE!. When every operand is a reference (a cell, two rows or
 * two columns, perhaps on a named sheet or a span of sheets, perhaps in brackets) the answer is the area they bound.
 * A call or a name is known only once evaluated, so it decides nothing here. Pure.
 */

import { isOther, isWhitespace, type FormulaToken } from "./formulaTokens";
import { endKind, type EndKind } from "./referenceRuns";
import { isOnExcelGrid } from "./excelGrid";

/** What an operand is: a `call` or a `name` is read when the formula is evaluated. */
export type OperandKind = "reference" | "literal" | "error" | "calculation" | "call" | "name";

export interface RangeOperand {
  /** The operand's first and last token, its brackets, sign and sheet included. */
  readonly first: number;
  readonly last: number;
  readonly kind: OperandKind;
  /** Whether a sheet is named anywhere in it (`Sheet2!A1`, `(Sheet2!A1)`, `OFFSET(Sheet2!A1,0,0)`). */
  readonly namesSheet: boolean;
  /** What a written end is (`B2` a cell, a paired `B` a column); null for anything else. */
  readonly end: EndKind | null;
  readonly bracketed: boolean;
}

/** Operands joined by `:`, two at least. */
export interface RangeChain {
  readonly operands: readonly RangeOperand[];
}

interface Extent {
  first: number;
  last: number;
}

const BRACKETS: Readonly<Record<string, string>> = { "(": ")", "{": "}" };
const CLOSERS: Readonly<Record<string, string>> = { ")": "(", "}": "{" };
const SIGNS: ReadonlySet<string> = new Set(["+", "-"]);
// An operator that makes a bracketed expression a value: arithmetic, joining, comparing, percent.
const VALUE_OPERATORS: ReadonlySet<string> = new Set(["+", "-", "*", "/", "^", "&", "=", "<", ">", "%"]);
const LOGICAL = /^(?:TRUE|FALSE)$/i;
const RANGE_OPERATOR = ":";
const SHEET_MARK = "!";

const isNamePart = (token: FormulaToken | undefined): boolean => token?.kind === "word" || token?.kind === "sheet";
const isEnd = (token: FormulaToken | undefined): boolean =>
  token !== undefined && (token.kind === "word" || token.kind === "number" || token.kind === "error" || token.kind === "text");

/** The index of the bracket pairing with the one at `from`, scanning by `step`, or -1. */
function pairedBracket(tokens: readonly FormulaToken[], from: number, step: 1 | -1): number {
  const opening = tokens[from]?.text ?? "";
  const closing = (step === 1 ? BRACKETS : CLOSERS)[opening];
  if (tokens[from]?.kind !== "other" || closing === undefined) return -1;
  const depth = { value: 0 };
  const indices = Array.from({ length: step === 1 ? tokens.length - from : from + 1 }, (_, offset) => from + offset * step);
  const found = indices.find((index) => {
    if (isOther(tokens[index], opening)) depth.value++;
    if (isOther(tokens[index], closing)) depth.value--;
    return depth.value === 0;
  });
  return found ?? -1;
}

/** The first token from `at` on, by `step`, that is no space, or -1. */
function nextSolid(tokens: readonly FormulaToken[], at: number, step: 1 | -1): number {
  let index = at;
  while (index >= 0 && index < tokens.length && isWhitespace(tokens[index] ?? { text: "" })) index += step;
  return index >= 0 && index < tokens.length ? index : -1;
}

/** The operand ending at the token `last`: a bracket group, a call, an array, or an end perhaps after `Sheet!`. */
function operandEndingAt(tokens: readonly FormulaToken[], last: number): Extent | undefined {
  const token = tokens[last];
  if (isOther(token, ")") || isOther(token, "}")) {
    const open = pairedBracket(tokens, last, -1);
    if (open === -1) return undefined;
    return { first: isOther(token, ")") && tokens[open - 1]?.kind === "word" ? open - 1 : open, last };
  }
  if (!isEnd(token)) return undefined;
  return isOther(tokens[last - 1], SHEET_MARK) && isNamePart(tokens[last - 2]) ? { first: last - 2, last } : { first: last, last };
}

/** The operand starting at the token `first`: signs and what they sign, a bracket group, an array, a call, or an end
 *  perhaps after `Sheet!`. */
function operandStartingAt(tokens: readonly FormulaToken[], first: number): Extent | undefined {
  const token = tokens[first];
  if (token?.kind === "other" && SIGNS.has(token.text)) {
    const signed = operandStartingAt(tokens, first + 1);
    return signed === undefined ? undefined : { first, last: signed.last };
  }
  if (isOther(token, "(") || isOther(token, "{")) {
    const close = pairedBracket(tokens, first, 1);
    return close === -1 ? undefined : { first, last: close };
  }
  if (token?.kind === "word" && isOther(tokens[first + 1], "(")) {
    const close = pairedBracket(tokens, first + 1, 1);
    return close === -1 ? undefined : { first, last: close };
  }
  if (isNamePart(token) && isOther(tokens[first + 1], SHEET_MARK) && isEnd(tokens[first + 2])) return { first, last: first + 2 };
  return isEnd(token) ? { first, last: first } : undefined;
}

/** The extents of the chain whose first `:` is at `colon`, or undefined when an operand beside it is unreadable. */
function chainExtents(tokens: readonly FormulaToken[], colon: number): Extent[] | undefined {
  const before = nextSolid(tokens, colon - 1, -1);
  const left = before === -1 ? undefined : operandEndingAt(tokens, before);
  if (left === undefined) return undefined;
  const extents: Extent[] = [left];
  let at = colon;
  while (at !== -1 && isOther(tokens[at], RANGE_OPERATOR)) {
    const start = nextSolid(tokens, at + 1, 1);
    const right = start === -1 ? undefined : operandStartingAt(tokens, start);
    if (right === undefined) return extents.length > 1 ? extents : undefined;
    extents.push(right);
    at = nextSolid(tokens, right.last + 1, 1);
  }
  return extents;
}

const namesSheetIn = (tokens: readonly FormulaToken[], { first, last }: Extent): boolean =>
  tokens.slice(first, last + 1).some((token) => token.kind === "sheet" || isOther(token, SHEET_MARK));

/** What a lone end is before pairing: a cell on the grid, a row or column that pairs or else is a number or name, a
 *  literal, an error, or a name. */
function endOperandKind(token: FormulaToken, sheetNamed: boolean): { kind: OperandKind; end: EndKind | null } {
  if (token.kind === "error") return { kind: "error", end: null };
  if (token.kind === "text" || (!sheetNamed && token.kind === "word" && LOGICAL.test(token.text))) return { kind: "literal", end: null };
  const end = isOnExcelGrid(token.text) ? endKind(token.text) : null;
  if (end === "cell") return { kind: "reference", end };
  return { kind: token.kind === "number" ? "literal" : "name", end };
}

/** The value operators standing outside every bracket among `tokens`. */
function hasTopLevelValueOperator(tokens: readonly FormulaToken[]): boolean {
  const depth = { value: 0 };
  return tokens.some((token) => {
    if (isOther(token, "(") || isOther(token, "{")) depth.value++;
    if (isOther(token, ")") || isOther(token, "}")) depth.value--;
    return depth.value === 0 && token.kind === "other" && VALUE_OPERATORS.has(token.text);
  });
}

/** What a bracket group's content is: the operand or chain it holds wholly, else a calculation when a value operator
 *  stands at its top, else a name (a union, an intersection: read when evaluated). */
function bracketedKind(tokens: readonly FormulaToken[], { first, last }: Extent): OperandKind {
  const content = tokens.slice(first + 1, last);
  const operands = wholeOperands(content);
  if (operands === null) return hasTopLevelValueOperator(content) ? "calculation" : "name";
  const [only] = operands;
  return operands.length === 1 && only !== undefined ? only.kind : chainAsOperandKind({ operands });
}

/** A chain standing as one operand: a reference when every operand is, else what its deciding operand makes it
 *  (a value there makes it the #VALUE! a calculation evaluates to). */
function chainAsOperandKind(chain: RangeChain): OperandKind {
  const deciding = decidingOperand(chain);
  if (deciding === undefined) return "reference";
  return deciding.kind === "literal" ? "calculation" : deciding.kind;
}

/** An operand's kind before rows and columns are paired: what a bracket group, array, signed value, call or end is. */
function unpairedOperand(tokens: readonly FormulaToken[], extent: Extent): RangeOperand {
  const token = tokens[extent.first];
  const base = { ...extent, namesSheet: namesSheetIn(tokens, extent), end: null, bracketed: false };
  if (isOther(token, "(")) return { ...base, kind: bracketedKind(tokens, extent), bracketed: true };
  if (isOther(token, "{")) return { ...base, kind: "literal" };
  if (token?.kind === "other") return { ...base, kind: signedKind(tokens, extent) };
  if (isOther(tokens[extent.first + 1], "(")) return { ...base, kind: "call" };
  const endToken = tokens[extent.last];
  return endToken === undefined ? { ...base, kind: "name" } : { ...base, ...endOperandKind(endToken, extent.last > extent.first) };
}

/** A signed operand: a literal when the signs stand before a number, else a calculation. */
function signedKind(tokens: readonly FormulaToken[], { first, last }: Extent): OperandKind {
  const signed = tokens.slice(first, last + 1).filter((token) => !(token.kind === "other" && SIGNS.has(token.text)) && !isWhitespace(token));
  return signed.length === 1 && signed[0]?.kind === "number" ? "literal" : "calculation";
}

/** An operand once pairing is known: a row or column end is a reference only when paired. */
const settledKind = (operand: RangeOperand, isPaired: boolean): RangeOperand =>
  operand.end === null || operand.end === "cell" ? operand : { ...operand, kind: isPaired ? "reference" : operand.kind, end: isPaired ? operand.end : null };

/** Whether `operand` is a span's first sheet (`Jan` of `Jan:Mar!A1`): a lone name (no cell, no logical) before an end on a sheet. */
function startsSheetSpan(tokens: readonly FormulaToken[], operand: RangeOperand, next: RangeOperand): boolean {
  const lone = operand.first === operand.last && isNamePart(tokens[operand.first]) && operand.kind === "name" && operand.end !== "cell";
  const onSheet = next.last === next.first + 2 && isOther(tokens[next.first + 1], SHEET_MARK);
  return lone && onSheet;
}

/** The operands with each span of sheets (`Sheet1:Sheet3!A1`) read as the one operand it is. */
function withSheetSpans(tokens: readonly FormulaToken[], operands: readonly RangeOperand[]): RangeOperand[] {
  const merged: RangeOperand[] = [];
  operands.forEach((operand, index) => {
    const previous = operands[index - 1];
    if (previous !== undefined && merged.at(-1) === previous && startsSheetSpan(tokens, previous, operand))
      merged[merged.length - 1] = { ...operand, first: previous.first };
    else merged.push(operand);
  });
  return merged;
}

/** The operands with rows and columns paired, left to right: two ends of one kind make an area, a lone one does not. */
function paired(operands: readonly RangeOperand[]): RangeOperand[] {
  const settled: RangeOperand[] = [];
  operands.forEach((operand, index) => {
    if (settled.length > index) return;
    const next = operands[index + 1];
    const pairs = next !== undefined && operand.end !== null && operand.end !== "cell" && next.end === operand.end;
    settled.push(settledKind(operand, pairs));
    if (pairs) settled.push(settledKind(next, true));
  });
  return settled;
}

/** Each run of operands joined by `:` among `tokens`, left to right, with its operands read; a span of sheets read as
 *  one operand may leave a run of one. */
function operandRuns(tokens: readonly FormulaToken[]): RangeChain[] {
  const runs: RangeChain[] = [];
  let reached = -1;
  tokens.forEach((token, index) => {
    if (index <= reached || !isOther(token, RANGE_OPERATOR)) return;
    const extents = chainExtents(tokens, index);
    if (extents === undefined) return;
    reached = extents.at(-1)?.last ?? index;
    runs.push({
      operands: paired(
        withSheetSpans(
          tokens,
          extents.map((extent) => unpairedOperand(tokens, extent)),
        ),
      ),
    });
  });
  return runs;
}

/** Every range chain among `tokens`, left to right, each with its operands read. */
export const rangeChains = (tokens: readonly FormulaToken[]): RangeChain[] => operandRuns(tokens).filter((chain) => chain.operands.length > 1);

/** The run of operands that is the whole of `content`, if one is. */
const wholeRun = (content: readonly FormulaToken[]): RangeChain | undefined =>
  operandRuns(content).find((each) => each.operands[0]?.first === 0 && each.operands.at(-1)?.last === content.length - 1);

/** The first operand of `chain` that is no reference: it decides the range's answer. Undefined when all are references. */
export const decidingOperand = (chain: RangeChain): RangeOperand | undefined => chain.operands.find((operand) => operand.kind !== "reference");

/** The operands of `tokens` when the whole of them is one operand (perhaps bracketed) or one range chain, rows and
 *  columns paired; null otherwise. Spaces at either end are left out. */
function wholeOperands(tokens: readonly FormulaToken[]): RangeOperand[] | null {
  const start = nextSolid(tokens, 0, 1);
  const end = nextSolid(tokens, tokens.length - 1, -1);
  if (start === -1) return null;
  const content = tokens.slice(start, end + 1);
  const alone = operandStartingAt(content, 0);
  if (alone?.last === content.length - 1) return [settledKind(unpairedOperand(content, alone), false)];
  const chain = wholeRun(content);
  return chain === undefined ? null : [...chain.operands];
}

/** The operands of `tokens` when the whole of them is one reference: an operand (perhaps bracketed) or a chain of
 *  references; null otherwise. */
export function wholeReference(tokens: readonly FormulaToken[]): RangeOperand[] | null {
  const operands = wholeOperands(tokens);
  return operands !== null && operands.every((operand) => operand.kind === "reference") ? operands : null;
}

/** Whether the whole of `tokens` is one range chain with an operand that is no reference: one decided by a value or an
 *  error, or waiting on a call evaluated in turn. Such an argument is evaluated, never read as a table of cells. */
export function isRangeWithNonReference(tokens: readonly FormulaToken[]): boolean {
  const operands = wholeOperands(tokens);
  return operands !== null && operands.length > 1 && decidingOperand({ operands }) !== undefined;
}

/** Which token indices stand inside a call's argument list. */
export function insideCalls(tokens: readonly FormulaToken[]): boolean[] {
  const inside: boolean[] = Array.from({ length: tokens.length }, () => false);
  tokens.forEach((token, index) => {
    if (token.kind !== "word" || !isOther(tokens[index + 1], "(")) return;
    const close = pairedBracket(tokens, index + 1, 1);
    const last = close === -1 ? tokens.length - 1 : close - 1;
    inside.fill(true, index + 2, last + 1);
  });
  return inside;
}
