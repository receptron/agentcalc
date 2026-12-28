/**
 * A bracketed reference beside the range operator is that reference, as Excel reads it: `(A1):B2` and `A1:(B2)` are
 * `A1:B2`, `(A1:B2):C3` the range chain `A1:B2:C3`; brackets inside brackets go one pair at a time (`((A1)):B2`). A
 * bracketed call is the call, beside a sheet or not: what it answers decides (`(IF(TRUE,A1:B2)):C3` is `A1:C3`).
 * Brackets only group, so they matter only for the sheet: a range chain with an operand naming a sheet keeps them, since
 * `(Sheet2!A1):B2` leaves B2 on the formula's own sheet while `Sheet2!A1:B2` would not. A sheet named among a call's
 * arguments does not count in one shape only (`chainAsWritten`): two plain operands, one a call naming a sheet, standing
 * as a whole argument of a call reading it at once, or the whole formula, with no space, in a formula calling no LET or
 * LAMBDA. The shape is checked as each pair of brackets goes, so a chain main's one-pair-at-a-time dropping brings into
 * it (`( IF(…) )` once its brackets and spaces go) is read so too. Every other chain keeps it, safe ones included. Every range chain naming a sheet, written plainly or not, is written with its ends on their one sheet (`A1:Sheet2!B2` on Sheet2 is
 * `Sheet2!A1:B2`; `Sheet2!A1:Sheet1!B2` is #VALUE!), as is a call's answer written in beside `:` where its chain still names a sheet and the formula's own sheet is
 * known (`joinedOnSheets`). What is a
 * reference, and on which sheet, is rangeOperands.ts's to say. Pure.
 */

import { enclosingMemo, scannedEnclosing, type EnclosingMemo } from "./enclosingBracket";
import { evaluatorFormTokens } from "./evaluatorFormTokens";
import { isOnExcelGrid } from "./excelGrid";
import { endKind } from "./referenceRuns";
import { formulaTokens, isOther, isWhitespace, type FormulaToken } from "./formulaTokens";
import { chainSheet, rangeChains, wholeReference, writtenDecision, type RangeChain, type RangeOperand } from "./rangeOperands";
import { quotedSheetName } from "./sheetNameQuoting";
import { isSpreadsheetError, SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const RANGE_OPERATOR = ":";
const SHEET_MARK = "!";
const VALUE_ERROR = "#VALUE!";

const textOf = (tokens: readonly FormulaToken[]): string => tokens.map((token) => token.text).join("");

/** Whether the brackets at `first` are an invocation's arguments (`LAMBDA(x,x)(A1)`): just after a closing bracket,
 *  with no space between, since a space there is an intersection (`(A1:B3) (A1):B2`). */
export const isInvocation = (tokens: readonly FormulaToken[], first: number): boolean => isOther(tokens[first - 1], ")");

/** The nearest token after `at` that is no space, or undefined: the evaluator reads `OFFSET (A1)` as a call too. */
function tokenAfter(tokens: readonly FormulaToken[], at: number): FormulaToken | undefined {
  let index = at + 1;
  while (index < tokens.length && isWhitespace(tokens[index])) index += 1;
  return tokens[index];
}

/** Whether the word at `index` is a call: its argument list follows, after any spaces. */
const isCalled = (tokens: readonly FormulaToken[], index: number): boolean => tokens[index]?.kind === "word" && isOther(tokenAfter(tokens, index), "(");

const BINDING_CALLS = new Set(["LET", "LAMBDA"]);

/** Whether any LET or LAMBDA is called in `tokens`: a name it binds can stand for a call of anything. */
const bindsNames = (tokens: readonly FormulaToken[]): boolean =>
  tokens.some((token, index) => BINDING_CALLS.has(token.text.toUpperCase()) && isCalled(tokens, index));

/** Whether a bracketed operand of a chain goes without its brackets: one call (which may answer a reference,
 *  `(IF(TRUE,A1:B2)):C3`, written in on its sheet), or a reference in a chain naming no sheet. */
function isDroppable(operand: RangeOperand, chainNamesSheet: boolean): boolean {
  if (!operand.bracketed) return false;
  return operand.kind === "call" || (operand.kind === "reference" && !chainNamesSheet);
}

const isCellPart = (token: FormulaToken): boolean =>
  isWhitespace(token) ||
  isOther(token, "(") ||
  isOther(token, ")") ||
  token.kind === "sheet" ||
  isOther(token, SHEET_MARK) ||
  (isOnExcelGrid(token.text) && endKind(token.text) === "cell");

/** The index of the word a call operand calls, brackets around it left aside (`(IF(…))` calls IF), or -1. */
const calledAt = (tokens: readonly FormulaToken[], { first, last }: RangeOperand): number => {
  const index = tokens.slice(first, last + 1).findIndex((token) => token.kind === "word");
  return index === -1 ? -1 : first + index;
};

/** The index of the bracket closing the argument list of the call at `at`, or -1. */
function argumentsClose(tokens: readonly FormulaToken[], at: number): number {
  let depth = 0;
  // Scanned in place rather than sliced, so a call early in a long formula costs its own length.
  for (let index = at + 1; index < tokens.length; index += 1) {
    if (isOther(tokens[index], "(")) depth += 1;
    if (isOther(tokens[index], ")")) depth -= 1;
    if (isOther(tokens[index], ")") && depth === 0) return index;
  }
  return -1;
}

const isGrouping = (token: FormulaToken | undefined, bracket: string): boolean => token !== undefined && (isWhitespace(token) || isOther(token, bracket));

/** Whether the call at `at` is the whole operand: only brackets and spaces around it (not `((1:2) : OFFSET(A1))`). */
function spansOperand(tokens: readonly FormulaToken[], at: number, { first, last }: RangeOperand): boolean {
  const close = argumentsClose(tokens, at);
  if (close === -1) return false;
  return tokens.slice(first, at).every((token) => isGrouping(token, "(")) && tokens.slice(close + 1, last + 1).every((token) => isGrouping(token, ")"));
}

/** How many calls an operand's tokens hold: a name followed by its argument list. */
const callCount = (tokens: readonly FormulaToken[], { first, last }: RangeOperand): number =>
  Array.from({ length: last - first + 1 }, (_, offset) => first + offset).filter((index) => isCalled(tokens, index)).length;

// The calls a chain reads as the reference they reach, blank or not, with the argument counts each takes: a call
// written with another count is an error the chooser does not check. LET is left out: a chain naming a sheet with one
// keeps its brackets (`=SUM((Sheet2!A1):LET(y,Sheet2!B2,y))` stays #VALUE!).
const MAX_ARGUMENTS = 254;
// CHOOSE takes an index and up to 254 values.
const MAX_CHOOSE_ARGUMENTS = 255;
const READ_AS_REFERENCE: ReadonlyMap<string, (count: number) => boolean> = new Map([
  ["CHOOSE", (count: number) => count >= 2 && count <= MAX_CHOOSE_ARGUMENTS],
  ["IF", (count: number) => count === 2 || count === 3],
  ["IFS", (count: number) => count >= 2 && count <= MAX_ARGUMENTS && count % 2 === 0],
  ["SWITCH", (count: number) => count >= 3 && count <= MAX_ARGUMENTS],
  ["INDEX", (count: number) => count >= 2 && count <= 4],
  ["OFFSET", (count: number) => count >= 3 && count <= 5],
  ["INDIRECT", (count: number) => count === 1 || count === 2],
  ["IFERROR", (count: number) => count === 2],
  ["IFNA", (count: number) => count === 2],
]);

/** Whether a call operand is read where it is written: one call from READ_AS_REFERENCE and nothing else, written with
 *  arguments as `isPermittedArgumentToken` admits, its argument list ending it. */
function isPlainCall(tokens: readonly FormulaToken[], operand: RangeOperand): boolean {
  const at = calledAt(tokens, operand);
  const takes = at === -1 ? undefined : READ_AS_REFERENCE.get(tokens[at]?.text.toUpperCase() ?? "");
  if (takes === undefined || callCount(tokens, operand) !== 1 || !spansOperand(tokens, at, operand)) return false;
  const callArguments = argumentsAt(tokens, at + 2, argumentsClose(tokens, at));
  const answering = ANSWERING_POSITION.get(tokens[at]?.text.toUpperCase() ?? "") ?? (() => false);
  const count = callArguments.length;
  const permitted = callArguments.every((argument, index) =>
    argument.every((tokenAt) => isPermittedArgumentToken(tokens[tokenAt], tokens[tokenAt + 1], answering(index + 1, count))),
  );
  return permitted && takes(count) && !isOther(tokenAfter(tokens, operand.last), "(");
}

// The arguments a listed call may answer as its reference, by 1-based position and argument count; every other one
// decides which, and is held to a single value.
const ANSWERING_POSITION: ReadonlyMap<string, (position: number, count: number) => boolean> = new Map([
  ["CHOOSE", (position: number) => position >= 2],
  ["IF", (position: number) => position >= 2],
  ["IFS", (position: number) => position % 2 === 0],
  ["SWITCH", (position: number, count: number) => (position >= 3 && position % 2 === 1) || (count % 2 === 0 && position === count)],
  ["INDEX", (position: number) => position === 1],
  ["OFFSET", (position: number) => position === 1],
  ["IFERROR", () => true],
  ["IFNA", () => true],
]);

/** The token indices of each argument between `from` and `close`, split at the commas. */
function argumentsAt(tokens: readonly FormulaToken[], from: number, close: number): number[][] {
  return tokens.slice(from, close).reduce<number[][]>(
    (argumentsSoFar, token, offset) => {
      if (isOther(token, ",")) argumentsSoFar.push([]);
      else argumentsSoFar[argumentsSoFar.length - 1]?.push(from + offset);
      return argumentsSoFar;
    },
    [[]],
  );
}

const CELL_WORD = /^\$?[A-Z]{1,3}\$?\d+$/i;
const LOGICAL_WORD = /^(?:TRUE|FALSE)$/i;
const ARGUMENT_OPERATORS: ReadonlySet<string> = new Set(["!", "+", "-", "*", "/", "&", "<", ">", "=", "^", "%"]);

/** Whether a token may stand among a listed call's arguments: a cell, a sheet before `!`, TRUE or FALSE, a number, text
 *  or an error, the operators between them, and `:` in an argument the call may answer. Anything else, an array
 *  constant, a bracket, a call, a name, a space or a range that decides, may decide the call by an array or a
 *  reference checked only when calculated, so the chain keeps main's reading; this rejects some safe calls, on purpose. */
function isPermittedArgumentToken(token: FormulaToken | undefined, next: FormulaToken | undefined, answering: boolean): boolean {
  if (token === undefined) return false;
  if (token.kind === "number" || token.kind === "text" || token.kind === "error" || token.kind === "sheet") return true;
  // A cell-shaped word off the grid, such as XFE1, is a name.
  if (token.kind === "word") return (CELL_WORD.test(token.text) && isOnExcelGrid(token.text)) || LOGICAL_WORD.test(token.text) || isOther(next, "!");
  return ARGUMENT_OPERATORS.has(token.text) || (answering && token.text === ":");
}

/** Whether an operand is one the chain reads where it is written: one cell (in brackets or not, on a named sheet or not)
 *  that is no invocation's argument, or one call as `isPlainCall` permits. A range, whole rows and columns, names,
 *  literals, invocations and any other call are not. */
function isPlainOperand(tokens: readonly FormulaToken[], operand: RangeOperand): boolean {
  if (isInvocation(tokens, operand.first)) return false;
  if (operand.kind === "call") return isPlainCall(tokens, operand);
  const inside = operand.bracketed ? tokens.slice(operand.first + 1, operand.last) : tokens.slice(operand.first, operand.last + 1);
  return operand.kind === "reference" && inside.every(isCellPart);
}

/** Whether a chain is read where it is written: each operand plain. A LET name is bound, a row number paired and an
 *  invocation called only after brackets are read, so in any other chain a sheet among a call's arguments still counts. */
const isReadAsWritten = (tokens: readonly FormulaToken[], operands: readonly RangeOperand[]): boolean =>
  operands.every((operand) => isPlainOperand(tokens, operand));

const isOpening = (token: FormulaToken | undefined): boolean => isOther(token, "(") || isOther(token, ",");

// The calls a permitted chain may stand in as a whole argument: each calculates the argument at once as a reference.
// A choosing call or a catcher defers it, and a deferred chain is read without its range (`IFERROR((A2):CHOOSE(…),99)`).
const READS_AT_ONCE: ReadonlySet<string> = new Set(["ROWS", "COLUMNS", "AREAS", "SUM", "COUNT", "COUNTA", "AVERAGE", "MIN", "MAX"]);

/** Whether the tokens `first`..`last` are a whole argument of a call from READS_AT_ONCE, or the whole formula, with no
 *  space in them: no intersection, group or sheet mark stands beside the chain (`CHOOSE(…):(B12) A11:A12`,
 *  `Sheet2!(A1):(B2)`). */
function standsAlone(tokens: readonly FormulaToken[], first: number, last: number, enclosing: EnclosingMemo): boolean {
  if (tokens.slice(first, last + 1).some(isWhitespace)) return false;
  const [before, after] = [tokens[first - 1], tokens[last + 1]];
  if (!(before === undefined || isOpening(before)) || !(after === undefined || isOther(after, ")") || isOther(after, ","))) return false;
  const open = scannedEnclosing(tokens, first, enclosing);
  if (open === -1) return before === undefined && after === undefined;
  const caller = tokens[open - 1];
  return caller?.kind === "word" && READS_AT_ONCE.has(caller.text.toUpperCase());
}

/** Whether an operand names a sheet a neighbour's brackets guard against (`(Sheet2!A1):B2`). A sheet named among a
 *  call's arguments reaches no neighbour in a chain read as written: the call's reference is written in on its sheet. */
const carriesSheet = (operand: RangeOperand, asWritten: boolean): boolean => operand.namesSheet && (operand.kind !== "call" || !asWritten);

/** Whether a chain is read as written, the one shape permitted: two plain operands, one of them a call naming a sheet,
 *  as a whole argument with no space, in a formula binding no names. Any other chain keeps main's reading, safe ones
 *  included: a longer chain, a spaced call, an intersection, a group or a sheet mark beside it. */
function chainAsWritten(tokens: readonly FormulaToken[], operands: readonly RangeOperand[], { binds, enclosing }: PassContext): boolean {
  if (binds || operands.length !== 2 || !operands.some((operand) => operand.kind === "call" && operand.namesSheet)) return false;
  const [first, last] = [operands[0]?.first ?? 0, operands[1]?.last ?? 0];
  return isReadAsWritten(tokens, operands) && standsAlone(tokens, first, last, enclosing);
}

/** What one pass reads once of the whole formula: whether it binds names, and the `(` holding each token found so far
 *  (`scannedEnclosing`'s memo). */
interface PassContext {
  readonly binds: boolean;
  readonly enclosing: EnclosingMemo;
}

const passContext = (tokens: readonly FormulaToken[]): PassContext => ({ binds: bindsNames(tokens), enclosing: enclosingMemo() });

/** A chain's bracketed operands that go without their brackets, and whether the chain is read as written. */
function chainDroppable(
  tokens: readonly FormulaToken[],
  operands: readonly RangeOperand[],
  pass: PassContext,
): { asWritten: boolean; droppable: RangeOperand[] } {
  const asWritten = chainAsWritten(tokens, operands, pass);
  const namesSheet = operands.some((operand) => carriesSheet(operand, asWritten));
  return { asWritten, droppable: operands.filter((operand) => isDroppable(operand, namesSheet)) };
}

/** The tokens with `operand`'s brackets, and the spaces just inside them, left out. */
function withoutBrackets(tokens: readonly FormulaToken[], { first, last }: RangeOperand): FormulaToken[] {
  const inside = tokens.slice(first + 1, last);
  const start = inside.findIndex((token) => !isWhitespace(token));
  const end = inside.findLastIndex((token) => !isWhitespace(token));
  return [...tokens.slice(0, first), ...inside.slice(start, end + 1), ...tokens.slice(last + 1)];
}

/** The tokens with every bracket around a plain operand left out at once: a cell's grouping brackets, or those around
 *  a call outside its argument list (`((A1))` is `A1`, `((IF(…)))` is `IF(…)`). */
function withoutGrouping(tokens: readonly FormulaToken[], operand: RangeOperand): FormulaToken[] {
  const { first, last } = operand;
  const at = operand.kind === "call" ? calledAt(tokens, operand) : -1;
  const kept =
    at === -1
      ? tokens.slice(first, last + 1).filter((token) => !isGrouping(token, "(") && !isGrouping(token, ")"))
      : tokens.slice(at, argumentsClose(tokens, at) + 1);
  return [...tokens.slice(0, first), ...kept, ...tokens.slice(last + 1)];
}

/** The tokens with the brackets of every chain read as written left out at once, each operand whole, since each such
 *  chain stands alone as an argument and dropping its brackets leaves every other chain as it was; null for none. */
function withStandingDropped(tokens: readonly FormulaToken[], chains: readonly { asWritten: boolean; droppable: RangeOperand[] }[]): FormulaToken[] | null {
  const standing = chains.filter((chain) => chain.asWritten).flatMap((chain) => chain.droppable);
  if (standing.length === 0) return null;
  return standing.toReversed().reduce<FormulaToken[]>((dropped, operand) => withoutGrouping(dropped, operand), [...tokens]);
}

/** The tokens with every droppable operand's brackets left out: the chains read as written at once, the rest one pair
 *  at a time, as on main. The operands are dropped last first, so each one's place still holds. */
function withAllDropped(tokens: readonly FormulaToken[]): readonly FormulaToken[] {
  const reached: { tokens: readonly FormulaToken[]; next: readonly FormulaToken[] | null } = { tokens, next: withOnceDropped(tokens) };
  while (reached.next !== null) {
    reached.tokens = reached.next;
    reached.next = withOnceDropped(reached.next);
  }
  return reached.tokens;
}

/** The tokens after one pass of `withAllDropped`: every chain read as written at once, else the first droppable
 *  operand's brackets; null when nothing goes. */
function withOnceDropped(tokens: readonly FormulaToken[]): FormulaToken[] | null {
  const read = rangeChains(tokens);
  if (read.length === 0) return null;
  const pass = passContext(tokens);
  const chains = read.map(({ operands }) => chainDroppable(tokens, operands, pass));
  const standing = withStandingDropped(tokens, chains);
  if (standing !== null) return standing;
  const [next] = chains.flatMap((chain) => chain.droppable);
  return next === undefined ? null : withoutBrackets(tokens, next);
}

/** A formula body (no leading `=`) with each bracketed reference or call beside a range operator written without its
 *  brackets, as `chainDroppable` finds them; the same string when there is none. */
export function withRangeOperandBracketsDropped(body: string, tokens?: readonly FormulaToken[]): string {
  if (!body.includes("(") || !body.includes(RANGE_OPERATOR)) return body;
  const read = tokens ?? formulaTokens(body, SPREADSHEET_ERRORS);
  const dropped = withAllDropped(read);
  return dropped === read ? body : textOf(dropped);
}

interface Rewrite {
  readonly first: number;
  readonly last: number;
  readonly text: string;
}

/** What a chain naming a sheet is written as: its ends on their one sheet (`Sheet2!A1:B2`, every end named in a longer
 *  chain, which rangeChainBounds.ts then bounds), #VALUE! for references on two sheets, the error a value or error
 *  written in it decides; undefined to leave it as written. */
function sheetedChain(tokens: readonly FormulaToken[], chain: RangeChain, own: string | null): Rewrite | undefined {
  const { operands } = chain;
  if (!operands.some((operand) => operand.namesSheet)) return undefined;
  const text = chainText(tokens, chain, own);
  const [first, last] = [operands[0]?.first ?? 0, operands.at(-1)?.last ?? 0];
  return text === undefined || text === textOf(tokens.slice(first, last + 1)) ? undefined : { first, last, text };
}

/** A chain's text as `chainSheet` or `writtenDecision` answers it, or undefined when neither can yet. */
function chainText(tokens: readonly FormulaToken[], chain: RangeChain, own: string | null): string | undefined {
  const onSheet = chainSheet(tokens, chain, own);
  if (onSheet === "two sheets") return VALUE_ERROR;
  return onSheet === undefined ? writtenDecision(tokens, chain, own) : onSheetText(onSheet.sheet, onSheet.ends);
}

/** Ends on one sheet as one reference: the sheet once before two ends, else before each. */
const onSheetText = (sheet: string, ends: readonly string[]): string =>
  ends.length === 2 ? `${sheet}${SHEET_MARK}${ends.join(RANGE_OPERATOR)}` : ends.map((end) => `${sheet}${SHEET_MARK}${end}`).join(RANGE_OPERATOR);

/** The rewrites no other one holds, in order: swept by first token, the longer first, so a rewrite is held exactly when
 *  one before it reaches as far; two of one extent hold each other, and neither stays. */
export function outermostOf(rewrites: readonly Rewrite[]): Rewrite[] {
  const ordered = rewrites.toSorted((left, right) => left.first - right.first || right.last - left.last);
  const sameExtent = (at: number, step: number): boolean => ordered[at + step]?.first === ordered[at]?.first && ordered[at + step]?.last === ordered[at]?.last;
  const reach = { last: -1 };
  return ordered.filter((rewrite, at) => {
    const held = reach.last >= rewrite.last || sameExtent(at, 1);
    reach.last = Math.max(reach.last, rewrite.last);
    return !held && !sameExtent(at, -1);
  });
}

/** A formula body with each range chain that names a sheet written with its ends on their one sheet, or #VALUE! where
 *  its references are on two (`chainSheet`); `own` is the formula's sheet, null when unknown. The same string when
 *  there is none. */
export function withSheetedChainsWritten(body: string, own: string | null, read?: readonly FormulaToken[]): string {
  if (!body.includes(SHEET_MARK) || !body.includes(RANGE_OPERATOR)) return body;
  const tokens = read ?? formulaTokens(body, SPREADSHEET_ERRORS);
  const rewrites = rangeChains(tokens).flatMap((chain) => sheetedChain(tokens, chain, own) ?? []);
  const outermost = outermostOf(rewrites);
  if (outermost.length === 0) return body;
  const pieces: string[] = [];
  const cursor = { at: 0 };
  outermost.forEach(({ first, last, text }) => {
    pieces.push(textOf(tokens.slice(cursor.at, first)), text);
    cursor.at = last + 1;
  });
  pieces.push(textOf(tokens.slice(cursor.at)));
  return pieces.join("");
}

/** The index of the token starting at `offset` of the text `tokens` were cut from, or -1. */
function tokenAt(tokens: readonly FormulaToken[], offset: number): number {
  const at = { offset: 0 };
  return tokens.findIndex((token) => {
    const found = at.offset === offset;
    at.offset += token.text.length;
    return found;
  });
}

/** Whether the range chain holding the token at `index` names a sheet. */
const chainNamesSheetAt = (tokens: readonly FormulaToken[], index: number): boolean =>
  rangeChains(tokens).some(
    ({ operands }) => operands.some(({ first, last }) => first <= index && index <= last) && operands.some((operand) => operand.namesSheet),
  );

export interface TextSpan {
  readonly start: number;
  readonly end: number;
}

/** `text` (in the evaluator's form) with each span in `spliced`, a reference written in place of a call, that stands
 *  in a range chain mixing an operand written on a sheet or across sheets with a bare written end, written bracketed on
 *  its sheet (`own` when it names none) and those chains read as `withSheetedChainsWritten` reads them; `text` as it is
 *  when there is none. A chain whose sheet is named only inside a call (`B2:IFNA(B2,Sheet2!B2)`), or with no bare end
 *  (`IFNA(Sheet2!A2,0):Sheet2!B2`, whose catcher reads a bare reference beside it), keeps its references bare. */
export function withSplicedReferencesOnSheets(text: string, spliced: readonly TextSpan[], own: string | null): string {
  if (own === null || spliced.length === 0 || !text.includes(SHEET_MARK)) return text;
  const tokens = evaluatorFormTokens(text);
  const sheeted = sheetedChainOffsets(tokens);
  const joining = spliced.flatMap((span) => {
    const onSheet = sheeted.has(span.start) ? onOwnSheet(text.slice(span.start, span.end), own) : null;
    return onSheet === null ? [] : [{ ...span, onSheet }];
  });
  if (joining.length === 0) return text;
  const pieces: string[] = [];
  const read = joining.reduce((from, { start, end, onSheet }) => (pieces.push(text.slice(from, start), `(${onSheet})`), end), 0);
  pieces.push(text.slice(read));
  const joined = pieces.join("");
  return withSheetedChainsWritten(joined, own, evaluatorFormTokens(joined));
}

const namesSheets = (operand: RangeOperand): boolean => operand.sheet !== null || operand.spansSheets;

// A call or name left in a chain is read later (a catcher reads a bare reference beside it), so its chain is left bare.
const isSettled = ({ kind }: RangeOperand): boolean => kind !== "call" && kind !== "name";

/** The offsets of the tokens standing in a range chain that mixes an operand written on a sheet or across sheets with
 *  a bare written end, which would take that sheet, and holds no call or name; any other chain is left to read as it is. */
function sheetedChainOffsets(tokens: readonly FormulaToken[]): ReadonlySet<number> {
  const offsets: number[] = [];
  tokens.reduce((offset, token) => (offsets.push(offset), offset + token.text.length), 0);
  const sheeted = new Set<number>();
  rangeChains(tokens)
    .filter(
      ({ operands }) => operands.every(isSettled) && operands.some(namesSheets) && operands.some((operand) => operand.end !== null && !namesSheets(operand)),
    )
    .forEach(({ operands }) => operands.forEach(({ first, last }) => offsets.slice(first, last + 1).forEach((offset) => sheeted.add(offset))));
  return sheeted;
}

/** `reference` written on its sheet, `own` when it names none; null for an error or anything but a whole reference. */
function onOwnSheet(reference: string, own: string): string | null {
  const answer = formulaTokens(reference, SPREADSHEET_ERRORS);
  if (isSpreadsheetError(reference.trim()) || wholeReference(answer) === null) return null;
  return answer.some((token) => isOther(token, SHEET_MARK)) ? reference : `${quotedSheetName(own)}${SHEET_MARK}${reference}`;
}

/** `before`, the reference a call answered and `after` joined, where the reference stands in a range chain naming a
 *  sheet: written bracketed on its sheet (the formula's own, `own`, when it names none) and the chain read as
 *  `withSheetedChainsWritten` reads it. Null when the chain names no sheet, `own` is unknown, or the answer is an error.
 *  `before` and `after` are in the evaluator's form (evaluatorFormTokens.ts). */
export function joinedOnSheets(before: string, reference: string, after: string, own: string | null): string | null {
  const answer = formulaTokens(reference, SPREADSHEET_ERRORS);
  if (own === null || isSpreadsheetError(reference.trim()) || wholeReference(answer) === null) return null;
  const tokens = evaluatorFormTokens(before + reference + after);
  const at = tokenAt(tokens, before.length);
  if (at === -1 || !chainNamesSheetAt(tokens, at)) return null;
  const onSheet = answer.some((token) => isOther(token, SHEET_MARK)) ? reference : `${quotedSheetName(own)}${SHEET_MARK}${reference}`;
  const joined = `${before}(${onSheet})${after}`;
  return withSheetedChainsWritten(joined, own, evaluatorFormTokens(joined));
}
