/**
 * What each operand of Excel's range operator `:` is, as written. Excel reads the operands of a range chain left to
 * right and the first that is no reference decides: an error is the answer, any other value (a number, text, a
 * logical, an array, a calculation) makes the range #VALUE!. When every operand is a reference (a cell, two rows or
 * two columns, perhaps on a named sheet or a span of sheets, perhaps in brackets) the answer is the area they bound.
 * A call or a name is known only once evaluated, so it decides nothing here. Pure.
 */

import { mayStartSheetSpan } from "./sheetSpanStart";
import { isOther, isWhitespace, type FormulaToken } from "./formulaTokens";
import { endKind, type EndKind } from "./referenceRuns";
import { isOnExcelGrid } from "./excelGrid";
import { sameSheetName, unquotedSheetName } from "./sheetNames";
import { innermostGroup } from "./innermostGroup";

/** A group spanning fewer tokens than this is read again rather than remembered: reading it costs little more. */
const REMEMBERED_SPAN = 16;

/** What an operand is: a `call` or a `name` is read when the formula is evaluated. */
export type OperandKind = "reference" | "literal" | "error" | "calculation" | "call" | "name";

export interface RangeOperand {
  /** The operand's first and last token, its brackets, sign and sheet included. */
  readonly first: number;
  readonly last: number;
  readonly kind: OperandKind;
  /** Whether a sheet is named anywhere in it (`Sheet2!A1`, `(Sheet2!A1)`, `OFFSET(Sheet2!A1,0,0)`). */
  readonly namesSheet: boolean;
  /** The sheet written before its end, as written (`Sheet2` of `Sheet2!A1`); null for any other operand. */
  readonly sheet: string | null;
  /** What a written end is (`B2` a cell, a paired `B` a column); null for anything else. */
  readonly end: EndKind | null;
  readonly bracketed: boolean;
  /** Whether it is a span of sheets (`Sheet1:Sheet3!A1`), the same reference on several sheets. */
  readonly spansSheets: boolean;
}

/** Operands joined by `:`, two at least. */
export interface RangeChain {
  readonly operands: readonly RangeOperand[];
}

export interface Extent {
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
// A word right after a `#` the tokenizer did not read as an error (`#GETTING_DATA`) is part of that error, no operand.
const ERROR_MARK = "#";
const VALUE_ERROR = "#VALUE!";

const isNamePart = (token: FormulaToken | undefined): boolean => token?.kind === "word" || token?.kind === "sheet";
// A quoted sheet name holding a `:` outside doubled quotes is a span of sheets (`'Jan:Mar'!A1`).
const QUOTED_SPAN = /^'(?:[^':]|'')+:(?:[^':]|'')+'$/;
/** Whether `token` is a quoted span of sheets (`'Jan:Mar'`): no sheet name holds a `:`. */
export const isQuotedSpan = (token: FormulaToken | undefined): boolean => token?.kind === "sheet" && QUOTED_SPAN.test(token.text);
const isEnd = (token: FormulaToken | undefined): boolean =>
  token !== undefined && (token.kind === "word" || token.kind === "number" || token.kind === "error" || token.kind === "text");

/** The index of the bracket pairing with the one at `from`, scanning by `step`, or -1. */
function pairedBracket(tokens: readonly FormulaToken[], from: number, step: 1 | -1): number {
  const opening = tokens[from]?.text ?? "";
  const closing = (step === 1 ? BRACKETS : CLOSERS)[opening];
  if (tokens[from]?.kind !== "other" || closing === undefined) return -1;
  let depth = 0;
  // A scan that stops at the pair, so reading every operand of a long chain costs its length, not its square.
  for (let index = from; index >= 0 && index < tokens.length; index += step) {
    if (isOther(tokens[index], opening)) depth++;
    if (isOther(tokens[index], closing)) depth--;
    if (depth === 0) return index;
  }
  return -1;
}

/** The kinds of the large groups read so far, by the index of their `(` in the tokens the map started on, and `base`,
 *  where the tokens a read holds start in them. A group can be read again by the chains around it (by every level of a
 *  left nest), so `rangeChains` and `wholeReference` keep one map for all the formula's chains; other readers start one
 *  per top-level group's content (`kinds` undefined until then). */
interface Reading {
  readonly kinds: Map<number, OperandKind> | undefined;
  readonly base: number;
  /** Where `operandRuns` starts looking for a `:` (`wholeRunStart`); kept here so the recursive call takes no argument more than main's. */
  readonly from?: number;
}

/** A reading without a map: `base` only keys the map, so one reading serves every slice. */
const TOP_READING: Reading = { kinds: undefined, base: 0 };

/** The reading of the slice of `reading`'s tokens starting at `offset`. */
const sliceReading = (reading: Reading, offset: number): Reading =>
  reading.kinds === undefined ? reading : { kinds: reading.kinds, base: reading.base + offset };

/** The reading of a group's content `length` tokens long, the slice of `reading`'s tokens starting at `offset`; content
 *  too short to hold a group worth remembering starts no map. */
function contentReading(reading: Reading, offset: number, length: number): Reading {
  if (reading.kinds === undefined && length <= REMEMBERED_SPAN) return reading;
  return reading.kinds === undefined ? { kinds: new Map(), base: 0 } : { kinds: reading.kinds, base: reading.base + offset };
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
  if (!isEnd(token) || isOther(tokens[last - 1], ERROR_MARK)) return undefined;
  return isOther(tokens[last - 1], SHEET_MARK) && isNamePart(tokens[last - 2]) ? { first: last - 2, last } : { first: last, last };
}

/** The operand starting at the token `first`: signs and what they sign, a bracket group, an array, a call, or an end
 *  perhaps after `Sheet!`. */
function operandStartingAt(tokens: readonly FormulaToken[], first: number): Extent | undefined {
  const unsigned = { at: first };
  while (tokens[unsigned.at]?.kind === "other" && SIGNS.has(tokens[unsigned.at]?.text ?? "")) unsigned.at += 1;
  const operand = unsignedOperandAt(tokens, unsigned.at);
  return operand === undefined ? undefined : { first, last: operand.last };
}

/** The operand starting at the token `first`, which is no sign: a bracket group, an array, a call, or an end perhaps
 *  after `Sheet!`. */
function unsignedOperandAt(tokens: readonly FormulaToken[], first: number): Extent | undefined {
  const token = tokens[first];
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

/** A quoted sheet name at `at` that starts a span of sheets (`'Jan':'Mar'!A1`): the operand after `colon` names its
 *  sheet. Undefined otherwise. */
function quotedSpanStart(tokens: readonly FormulaToken[], at: number, colon: number): Extent | undefined {
  const start = nextSolid(tokens, colon + 1, 1);
  const right = start === -1 ? undefined : operandStartingAt(tokens, start);
  const startsSpan = tokens[at]?.kind === "sheet" && right !== undefined && isSheetQualified(tokens, right);
  return startsSpan ? { first: at, last: at } : undefined;
}

/** The extents of the chain whose first `:` is at `colon`, or undefined when an operand beside it is unreadable. */
function chainExtents(tokens: readonly FormulaToken[], colon: number): Extent[] | undefined {
  const before = nextSolid(tokens, colon - 1, -1);
  const left = before === -1 ? undefined : (operandEndingAt(tokens, before) ?? quotedSpanStart(tokens, before, colon));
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

/** Whether an extent is a sheet's name, `!` and an end (`Sheet2!A1`). */
const isSheetQualified = (tokens: readonly FormulaToken[], { first, last }: Extent): boolean =>
  last === first + 2 && isNamePart(tokens[first]) && isOther(tokens[first + 1], SHEET_MARK);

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
function bracketedKind(tokens: readonly FormulaToken[], group: Extent, reading: Reading): OperandKind {
  const { first, last } = innermostGroup(tokens, group);
  const content = tokens.slice(first + 1, last);
  const kind = contentKind(content, wholeOperands(content, contentReading(reading, first + 1, content.length)));
  // A group starts at a `(` and ends at its partner, so its first token names it.
  if (group.last - group.first >= REMEMBERED_SPAN) reading.kinds?.set(reading.base + group.first, kind);
  return kind;
}

/** What a group's content is, from the operands it holds wholly (null for none). */
function contentKind(content: readonly FormulaToken[], operands: readonly RangeOperand[] | null): OperandKind {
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
function unpairedOperand(tokens: readonly FormulaToken[], extent: Extent, reading: Reading): RangeOperand {
  const token = tokens[extent.first];
  const qualified = isSheetQualified(tokens, extent);
  const spansSheets = qualified && isQuotedSpan(token);
  const sheet = qualified && !spansSheets ? (token?.text ?? null) : null;
  const base = { ...extent, namesSheet: namesSheetIn(tokens, extent), sheet, end: null, bracketed: false, spansSheets };
  if (isOther(token, "(")) return { ...base, kind: reading.kinds?.get(reading.base + extent.first) ?? bracketedKind(tokens, extent, reading), bracketed: true };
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

/** Whether two operands side by side are the two ends of rows or columns (`A:C`, `1:3`). */
const pairs = (operand: RangeOperand, next: RangeOperand | undefined): next is RangeOperand =>
  next !== undefined && operand.end !== null && operand.end !== "cell" && next.end === operand.end;

/** The indices of the operands that end a pair of rows or columns, pairing left to right. */
function pairEnds(operands: readonly RangeOperand[]): Set<number> {
  const ends = new Set<number>();
  operands.forEach((operand, index) => {
    if (!ends.has(index) && pairs(operand, operands[index + 1])) ends.add(index + 1);
  });
  return ends;
}

/** Whether `operand` is a span's first sheet (`Jan` of `Jan:Mar!A1`): a lone name, TRUE or FALSE (no cell) before an end on a sheet. */
function startsSheetSpan(tokens: readonly FormulaToken[], operand: RangeOperand, next: RangeOperand): boolean {
  const token = tokens[operand.first];
  const lone = operand.first === operand.last && isNamePart(token) && mayStartSheetSpan({ ...operand, text: token?.text ?? "" });
  const onSheet = next.last === next.first + 2 && isOther(tokens[next.first + 1], SHEET_MARK);
  return lone && onSheet;
}

/** The operands with each span of sheets (`Sheet1:Sheet3!A1`) read as the one operand it is. A name that ends a pair
 *  of columns starts none (`A:B:Sheet2!C1` is the columns A:B joined to `Sheet2!C1`), as Excel reads `A:B` first. */
function withSheetSpans(tokens: readonly FormulaToken[], operands: readonly RangeOperand[]): RangeOperand[] {
  const merged: RangeOperand[] = [];
  const endsPair = pairEnds(operands);
  operands.forEach((operand, index) => {
    const previous = operands[index - 1];
    if (previous !== undefined && merged.at(-1) === previous && !endsPair.has(index - 1) && startsSheetSpan(tokens, previous, operand))
      merged[merged.length - 1] = { ...operand, first: previous.first, sheet: null, spansSheets: true };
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
    const isPair = pairs(operand, next);
    settled.push(settledKind(operand, isPair));
    if (isPair) settled.push(settledKind(next, true));
  });
  return settled;
}

/** Each run of operands joined by `:` among `tokens`, left to right, with its operands read; a span of sheets read as
 *  one operand may leave a run of one. */
function operandRuns(tokens: readonly FormulaToken[], reading: Reading): RangeChain[] {
  const runs: RangeChain[] = [];
  // Loops, not forEach and map: a chain nested in an operand recurses through here, and each callback is a frame a level.
  for (let index = reading.from ?? 0; index < tokens.length; index += 1) {
    const extents = isOther(tokens[index], RANGE_OPERATOR) ? chainExtents(tokens, index) : undefined;
    if (extents === undefined) continue;
    const operands: RangeOperand[] = [];
    for (const extent of extents) operands.push(unpairedOperand(tokens, extent, reading));
    runs.push({ operands: paired(withSheetSpans(tokens, operands)) });
    index = extents.at(-1)?.last ?? index;
  }
  return runs;
}

/** Every range chain among `tokens`, left to right, each with its operands read. */
export const rangeChains = (tokens: readonly FormulaToken[]): RangeChain[] =>
  operandRuns(tokens, formulaReading(tokens)).filter((chain) => chain.operands.length > 1);

/** One memo for all of a formula's chains; none for a formula too short to hold a group worth remembering. */
const formulaReading = (tokens: readonly FormulaToken[]): Reading => (tokens.length <= REMEMBERED_SPAN ? TOP_READING : { kinds: new Map(), base: 0 });

/** Whether `run` is the whole of tokens `length` long. */
const isWholeRun = (run: RangeChain, length: number): boolean => run.operands[0]?.first === 0 && run.operands.at(-1)?.last === length - 1;

/** The first operand of `chain` that is no reference: it decides the range's answer. Undefined when all are references. */
export const decidingOperand = (chain: RangeChain): RangeOperand | undefined => chain.operands.find((operand) => operand.kind !== "reference");

/** Whether a run of operands is a span of sheets standing alone: the span, or the span and the end of its own area. */
const isLoneSpan = (tokens: readonly FormulaToken[], [span, end, ...rest]: readonly RangeOperand[]): boolean =>
  span?.spansSheets === true && rest.length === 0 && (end === undefined || (end.kind === "reference" && isAreaEnd(tokens, end, span)));

/** A quoted span of sheets standing at `index` with no `:` beside it (`'Jan:Mar'!A1`), as an extent, or undefined. */
function quotedSpanAt(tokens: readonly FormulaToken[], index: number, inRuns: ReadonlySet<number>): Extent | undefined {
  if (inRuns.has(index) || !isQuotedSpan(tokens[index]) || !isOther(tokens[index + 1], SHEET_MARK) || !isEnd(tokens[index + 2])) return undefined;
  return { first: index, last: index + 2 };
}

/** Every span of sheets among `tokens` standing alone, not joined by `:` to another operand: its first and last token.
 *  A span joined to more is its chain's to answer (`chainSheet`). */
export function loneSheetSpans(tokens: readonly FormulaToken[]): Extent[] {
  const runs = operandRuns(tokens, TOP_READING);
  const inRuns = new Set(runs.flatMap(({ operands }) => operands.map((operand) => operand.first)));
  const fromRuns = runs
    .filter(({ operands }) => isLoneSpan(tokens, operands))
    .map(({ operands }) => ({ first: operands[0]?.first ?? 0, last: operands.at(-1)?.last ?? 0 }));
  const quoted = tokens.flatMap((_, index) => quotedSpanAt(tokens, index, inRuns) ?? []);
  return [...fromRuns, ...quoted].toSorted((left, right) => left.first - right.first);
}

/** Where the scan for a run covering all of `content` may start: past its first operand `alone`, a bracket group whose
 *  kind `reading` already holds, when no `{` or `}` stands in it, since a run begun inside a group whose brackets all
 *  pair inside it starts after its first token and ends inside it; else at the start, as the scan that fills the
 *  memo inner group first and so keeps the stack shallow. */
function wholeRunStart(content: readonly FormulaToken[], alone: Extent | undefined, reading: Reading): number {
  if (alone === undefined || !isOther(content[0], "(") || reading.kinds?.has(reading.base) !== true) return 0;
  const crosses = content.slice(0, alone.last + 1).some((token) => isOther(token, "{") || isOther(token, "}"));
  return crosses ? 0 : alone.last + 1;
}

/** `reading` for the scan of `content` for the run covering it, starting where `wholeRunStart` says. */
const runReading = (content: readonly FormulaToken[], alone: Extent | undefined, reading: Reading): Reading => ({
  kinds: reading.kinds,
  base: reading.base,
  from: wholeRunStart(content, alone, reading),
});

/** The operands of `tokens` when the whole of them is one operand (perhaps bracketed) or one range chain, rows and
 *  columns paired; null otherwise. Spaces at either end are left out. */
function wholeOperands(tokens: readonly FormulaToken[], reading: Reading): RangeOperand[] | null {
  const start = nextSolid(tokens, 0, 1);
  const end = nextSolid(tokens, tokens.length - 1, -1);
  if (start === -1) return null;
  const content = tokens.slice(start, end + 1);
  const alone = operandStartingAt(content, 0);
  if (alone?.last === content.length - 1) return [settledKind(unpairedOperand(content, alone, sliceReading(reading, start)), false)];
  // Read here rather than in a helper: a chain nested in its operand recurses through this frame once per level.
  const chain = operandRuns(content, runReading(content, alone, sliceReading(reading, start))).find((run) => isWholeRun(run, content.length));
  return chain === undefined ? null : [...chain.operands];
}

/** The operands of `tokens` when the whole of them is one reference: an operand (perhaps bracketed) or a chain of
 *  references; null otherwise. */
export function wholeReference(tokens: readonly FormulaToken[]): RangeOperand[] | null {
  const operands = wholeOperands(tokens, formulaReading(tokens));
  return operands !== null && operands.every((operand) => operand.kind === "reference") ? operands : null;
}

/** Whether the whole of `tokens` is one range chain with an operand that is no reference: one decided by a value or an
 *  error, or waiting on a call evaluated in turn. Such an argument is evaluated, never read as a table of cells. */
export function isRangeWithNonReference(tokens: readonly FormulaToken[]): boolean {
  const operands = wholeOperands(tokens, TOP_READING);
  return operands !== null && operands.length > 1 && decidingOperand({ operands }) !== undefined;
}

/** The operands of the whole of `tokens` when it is one range chain waiting on a call: its first operand that is no
 *  reference is a call, which only its answer, evaluated in turn, can settle. Null otherwise. */
export function wholeChainAwaitingCall(tokens: readonly FormulaToken[]): readonly RangeOperand[] | null {
  const operands = wholeOperands(tokens, formulaReading(tokens));
  return operands !== null && operands.length > 1 && decidingOperand({ operands })?.kind === "call" ? operands : null;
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

/** One end of a range chain and the sheet it is on, as written; null for the formula's own sheet. */
interface SheetedEnd {
  readonly sheet: string | null;
  readonly text: string;
}

/** The sheet a chain's references are on and their ends; `two sheets` when references before the deciding operand
 *  are on two, or a span of sheets is joined to more than its area's end; undefined while an operand is a call, a
 *  name, a value or a lone span of sheets, or the sheet is unknown. */
export type ChainSheet = { readonly sheet: string; readonly ends: readonly string[] } | "two sheets" | undefined;

interface ReadEnds {
  ends: SheetedEnd[];
  /** Whether every operand was read: false from the first that is no written or bracketed reference. */
  complete: boolean;
}

/** Whether `operand` is a bare end (`B2`, `B`) of the kind `previous` ends with, so the two write one area. */
const isAreaEnd = (tokens: readonly FormulaToken[], operand: RangeOperand, previous: RangeOperand): boolean =>
  operand.first === operand.last && !operand.bracketed && endKind(tokens[operand.first]?.text ?? "") === endKind(tokens[previous.last]?.text ?? "");

/** Whether `operand` is a bare end (`B2`, `B`) that ends the area `previous` starts on a named sheet (`Sheet2!A1:B2`). */
function endsAreaOf(tokens: readonly FormulaToken[], operand: RangeOperand, previous: RangeOperand | undefined, startsArea: boolean): boolean {
  if (!startsArea || previous?.sheet === null || previous === undefined) return false;
  return isAreaEnd(tokens, operand, previous);
}

/** Whether a span of sheets stands, among the references before `chain`'s deciding operand, joined to more than the
 *  end of its area (`Sheet2:Sheet3!A1:B2:C3`, `A1:Sheet2:Sheet3!B2`): a span stands alone, so the range is #VALUE!.
 *  A span alone before it leaves the deciding operand to answer (`Sheet2:Sheet3!A1:#N/A` is #N/A). */
function joinsSpan(tokens: readonly FormulaToken[], { operands }: RangeChain): boolean {
  const deciding = operands.findIndex((operand) => operand.kind !== "reference");
  const joined = deciding === -1 ? operands : operands.slice(0, deciding);
  const spanAt = joined.findIndex((operand) => operand.spansSheets);
  if (spanAt === -1 || joined.length === 1) return false;
  const [span, end] = joined;
  return !(joined.length === 2 && spanAt === 0 && span !== undefined && end !== undefined && isAreaEnd(tokens, end, span));
}

/** The ends of a bracketed reference: those of what it holds, read as a chain of its own; null when unreadable. */
function bracketedEnds(tokens: readonly FormulaToken[], operand: RangeOperand): SheetedEnd[] | null {
  const { first, last } = innermostGroup(tokens, operand);
  const content = tokens.slice(first + 1, last);
  const operands = wholeOperands(content, TOP_READING);
  const start = nextSolid(content, 0, 1);
  if (operands === null) return null;
  const read = sheetedEnds(content.slice(start), operands);
  return read.complete ? read.ends : null;
}

/** The ends of one reference operand, `areaSheet` the sheet an area begun before it puts a bare end on. */
function operandEnds(tokens: readonly FormulaToken[], operand: RangeOperand, areaSheet: string | null): SheetedEnd[] | null {
  if (operand.kind !== "reference") return null;
  if (operand.bracketed) return bracketedEnds(tokens, operand);
  const text = tokens[operand.last]?.text ?? "";
  if (operand.sheet !== null) return [{ sheet: operand.sheet, text }];
  return operand.first === operand.last ? [{ sheet: areaSheet, text }] : null;
}

/** The ends of `operands` (read from `tokens`) with their sheets, left to right, up to the first that is no written or
 *  bracketed reference. A bare end after a written `Sheet2!A1` of its kind ends that area, on that sheet. */
function sheetedEnds(tokens: readonly FormulaToken[], operands: readonly RangeOperand[]): ReadEnds {
  const read: ReadEnds = { ends: [], complete: true };
  let startsArea = false;
  operands.every((operand, index) => {
    const previous = operands[index - 1];
    const closesArea = endsAreaOf(tokens, operand, previous, startsArea);
    const ends = operandEnds(tokens, operand, closesArea ? (previous?.sheet ?? null) : null);
    if (ends === null) read.complete = false;
    else read.ends.push(...ends);
    startsArea = !closesArea && operand.sheet !== null;
    return ends !== null;
  });
  return read;
}

/** The sheet each end is on, the formula's own (`own`, null when unknown) for an end naming none. */
const sheetsOf = (ends: readonly SheetedEnd[], own: string | null): (string | null)[] =>
  ends.map((end) => (end.sheet === null ? own : unquotedSheetName(end.sheet)));

/** The one sheet `chain`'s references are on, as Excel reads a chain operand by operand: a written `Sheet2!A1` on
 *  Sheet2, a bracketed reference where what it holds is, a bare end on the formula's own sheet `own` (null when
 *  unknown) unless it ends an area begun on a named sheet. References on two sheets before the deciding operand make
 *  the range #VALUE!, as does a span of sheets joined to more than its area's end. */
export function chainSheet(tokens: readonly FormulaToken[], chain: RangeChain, own: string | null): ChainSheet {
  if (joinsSpan(tokens, chain)) return "two sheets";
  const { ends, complete } = sheetedEnds(tokens, chain.operands);
  const sheets = sheetsOf(ends, own).filter((sheet): sheet is string => sheet !== null);
  if (sheets.length < ends.length) return undefined;
  const [first = ""] = sheets;
  if (sheets.some((sheet) => !sameSheetName(sheet, first))) return "two sheets";
  const [written] = ends.flatMap((end) => (end.sheet === null ? [] : [end.sheet]));
  if (!complete || written === undefined) return undefined;
  return { sheet: written, ends: ends.map((end) => end.text) };
}

/** What a chain `chainSheet` leaves undecided answers when a value or an error written in it decides: #VALUE! for a
 *  value (`5:Sheet2!B2`), the error itself (`A1:Sheet2!#REF!`) when every reference before it is on a known sheet
 *  (`chainSheet` has answered two of them). Undefined when a call, a name or a calculation decides, the deciding operand
 *  is bracketed, or a sheet is unknown (`own` null). */
export function writtenDecision(tokens: readonly FormulaToken[], chain: RangeChain, own: string | null): string | undefined {
  const deciding = decidingOperand(chain);
  if (deciding === undefined || deciding.bracketed) return undefined;
  if (deciding.kind === "literal") return VALUE_ERROR;
  if (deciding.kind !== "error") return undefined;
  const { ends, complete } = sheetedEnds(tokens, chain.operands.slice(0, chain.operands.indexOf(deciding)));
  return complete && sheetsOf(ends, own).every((sheet) => sheet !== null) ? tokens[deciding.last]?.text : undefined;
}
