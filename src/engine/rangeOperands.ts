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
import { closingBrackets, innermostGroup, wrappedGroup } from "./innermostGroup";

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

/** Each bracket group's kind by its opening token, with its closing token and length to tell it from another group:
 *  a group nested in a chain is read again by every chain around it, at a cost exponential in the nesting. */
export type GroupKinds = Map<FormulaToken, GroupKind>;

interface GroupKind {
  readonly closing: FormulaToken | undefined;
  readonly length: number;
  readonly kind: OperandKind;
}

/** `tokens`, each a token object of its own: a group's kind is remembered by its opening token, which a token object
 *  standing at two places would let stand for another group. Copied only where one does. */
export const distinctTokens = (tokens: readonly FormulaToken[]): readonly FormulaToken[] =>
  new Set(tokens).size === tokens.length ? tokens : tokens.map((token) => ({ ...token }));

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
function bracketedKind(tokens: readonly FormulaToken[], group: Extent, kinds: GroupKinds): OperandKind {
  const known = knownKind(tokens, group, kinds);
  return known ?? kindsInside(tokens, group, kinds);
}

/** A group's kind as `kinds` holds it, or undefined. */
function knownKind(tokens: readonly FormulaToken[], { first, last }: Extent, kinds: GroupKinds): OperandKind | undefined {
  const opening = tokens[first];
  const known = opening === undefined ? undefined : kinds.get(opening);
  return known !== undefined && known.closing === tokens[last] && known.length === last - first ? known.kind : undefined;
}

const remember = (tokens: readonly FormulaToken[], { first, last }: Extent, kinds: GroupKinds, kind: OperandKind): OperandKind => {
  const opening = tokens[first];
  if (opening !== undefined) kinds.set(opening, { closing: tokens[last], length: last - first, kind });
  return kind;
};

/** `group`'s kind, each group inside it read first, innermost first, so that a group finds every group it holds
 *  already read and no reading goes a stack level deeper per group; a group wrapping one other takes its kind. */
function kindsInside(tokens: readonly FormulaToken[], group: Extent, kinds: GroupKinds): OperandKind {
  const closing = closingBrackets(tokens, { first: group.first - 1, last: group.last + 1 });
  readAhead(tokens, group, closing).forEach((inner) => {
    if (knownKind(tokens, inner, kinds) !== undefined) return;
    const wrapped = wrappedGroup(tokens, inner, closing);
    const kind = wrapped === undefined ? undefined : knownKind(tokens, wrapped, kinds);
    remember(tokens, inner, kinds, kind ?? groupContentKind(tokens, inner, kinds, closing));
  });
  return knownKind(tokens, group, kinds) ?? remember(tokens, group, kinds, groupContentKind(tokens, group, kinds, closing));
}

/** The groups inside `group` whose kinds its own reads, innermost first. None where it holds no `:`: with every
 *  wrapping pair read from inside, its content is no lone group, and a call is a call whatever its arguments hold. Where
 *  brackets nest, those outside every call's arguments that a chain may read; where they cross, those a chain may read
 *  through calls' arguments too, since a run read across crossed brackets reads inside calls. */
function readAhead(tokens: readonly FormulaToken[], group: Extent, closing: ReadonlyMap<number, number>): Extent[] {
  const inside = tokens.slice(group.first, group.last + 1);
  if (!inside.some((token) => isOther(token, RANGE_OPERATOR))) return [];
  if (isWellNested(inside)) return chainedGroups(tokens, group, outsideCalls(tokens, closing), false);
  return chainedGroups(
    tokens,
    group,
    [...closing].map(([first, last]) => ({ first, last })),
    true,
  );
}

/** Of the nested `pairs`, innermost first, those reached from `group` through pairs each beside a `:` or alone in the
 *  pair holding it, spaces aside, or with `throughCalls` a call's argument list. A group reached otherwise (`((A1:B2)+1)`'s
 *  inner one) decides no chain `group` holds and is read where it is met, so a calculation is not read group by group. */
function chainedGroups(tokens: readonly FormulaToken[], group: Extent, pairs: readonly Extent[], throughCalls: boolean): Extent[] {
  const open: { pair: Extent; reached: boolean }[] = [];
  const reached = pairs
    .toSorted((left, right) => left.first - right.first)
    .filter((pair) => {
      while (open.length > 0 && (open.at(-1)?.pair.last ?? Infinity) < pair.first) open.pop();
      const holder = open.at(-1);
      const isReached =
        pair.first === group.first ||
        (holder?.reached === true &&
          (besideRangeOperator(tokens, pair) || aloneIn(tokens, pair, holder.pair) || (throughCalls && tokens[pair.first - 1]?.kind === "word")));
      open.push({ pair, reached: isReached });
      return isReached;
    });
  return reached.toSorted((left, right) => left.last - right.last);
}

const besideRangeOperator = (tokens: readonly FormulaToken[], { first, last }: Extent): boolean =>
  isOther(tokens[nextSolid(tokens, first - 1, -1)], RANGE_OPERATOR) || isOther(tokens[nextSolid(tokens, last + 1, 1)], RANGE_OPERATOR);

const aloneIn = (tokens: readonly FormulaToken[], { first, last }: Extent, holder: Extent): boolean =>
  nextSolid(tokens, holder.first + 1, 1) === first && nextSolid(tokens, holder.last - 1, -1) === last;

/** The groups among the pairs in `closing` outside every call's arguments, innermost first. */
function outsideCalls(tokens: readonly FormulaToken[], closing: ReadonlyMap<number, number>): Extent[] {
  const outside: Extent[] = [];
  const skipped = { through: -1 };
  [...closing]
    .toSorted(([left], [right]) => left - right)
    .forEach(([first, last]) => {
      if (first <= skipped.through) return;
      if (tokens[first - 1]?.kind === "word") skipped.through = last;
      else outside.push({ first, last });
    });
  return outside.toSorted((left, right) => left.last - right.last);
}

/** What `bracketedKind` answers, read afresh; `closing` holds the pairs of brackets around and inside `group`. */
function groupContentKind(tokens: readonly FormulaToken[], group: Extent, kinds: GroupKinds, closing: ReadonlyMap<number, number>): OperandKind {
  const { first, last } = innermostGroup(tokens, group, closing);
  const content = tokens.slice(first + 1, last);
  const operands = wholeOperands(content, kinds);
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
function unpairedOperand(tokens: readonly FormulaToken[], extent: Extent, kinds: GroupKinds): RangeOperand {
  const token = tokens[extent.first];
  const qualified = isSheetQualified(tokens, extent);
  const spansSheets = qualified && isQuotedSpan(token);
  const sheet = qualified && !spansSheets ? (token?.text ?? null) : null;
  const base = { ...extent, namesSheet: namesSheetIn(tokens, extent), sheet, end: null, bracketed: false, spansSheets };
  if (isOther(token, "(")) return { ...base, kind: bracketedKind(tokens, extent, kinds), bracketed: true };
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
function operandRuns(tokens: readonly FormulaToken[], kinds: GroupKinds): RangeChain[] {
  const runs: RangeChain[] = [];
  let reached = -1;
  tokens.forEach((token, index) => {
    if (index <= reached || !isOther(token, RANGE_OPERATOR)) return;
    const extents = chainExtents(tokens, index);
    if (extents === undefined) return;
    reached = extents.at(-1)?.last ?? index;
    runs.push(runOf(tokens, extents, kinds));
  });
  return runs;
}

/** The run of operands at `extents`, read. */
const runOf = (tokens: readonly FormulaToken[], extents: readonly Extent[], kinds: GroupKinds): RangeChain => ({
  operands: paired(
    withSheetSpans(
      tokens,
      extents.map((extent) => unpairedOperand(tokens, extent, kinds)),
    ),
  ),
});

/** The index of the first `:` outside every bracket and array among `tokens`, or -1. */
function firstOutermostColon(tokens: readonly FormulaToken[]): number {
  let index = 0;
  while (index < tokens.length) {
    if (isOther(tokens[index], RANGE_OPERATOR)) return index;
    const opens = isOther(tokens[index], "(") || isOther(tokens[index], "{");
    const close = opens ? pairedBracket(tokens, index, 1) : index;
    if (close === -1) return -1;
    index = close + 1;
  }
  return -1;
}

/** Every range chain among `tokens`, left to right, each with its operands read. `kinds` may be shared by readings of
 *  tokens that only ever lose tokens, as dropping brackets leaves them, each a token object of its own: a group keeping
 *  its ends and length then holds what it held. */
export function rangeChains(tokens: readonly FormulaToken[], kinds?: GroupKinds): RangeChain[] {
  const runs = kinds === undefined ? operandRuns(distinctTokens(tokens), new Map()) : operandRuns(tokens, kinds);
  return runs.filter((chain) => chain.operands.length > 1);
}

/** Whether every bracket and array among `tokens` closes, and closes inside the one around it. */
export function isWellNested(tokens: readonly FormulaToken[]): boolean {
  const open: string[] = [];
  const closesInOrder = tokens.every((token) => {
    if (token.kind !== "other") return true;
    if (BRACKETS[token.text] !== undefined) open.push(token.text);
    return CLOSERS[token.text] === undefined || open.pop() === CLOSERS[token.text];
  });
  return closesInOrder && open.length === 0;
}

/** The run of operands that is the whole of `content`, if one is. Where brackets nest, the one from its first
 *  outermost `:`, since an operand starting the content holds no such `:` and a run inside brackets ends within them;
 *  read alone, it leaves the runs nested in its operands unread, which every enclosing group would read again. Where
 *  they cross, a run inside may reach past that `:` (`(SUM(A1:{):SUM(})):B2`), so every run is read in turn. */
function wholeRun(content: readonly FormulaToken[], kinds: GroupKinds): RangeChain | undefined {
  if (!isWellNested(content))
    return operandRuns(content, kinds).find((run) => run.operands[0]?.first === 0 && run.operands.at(-1)?.last === content.length - 1);
  const colon = firstOutermostColon(content);
  const extents = colon === -1 ? undefined : chainExtents(content, colon);
  if (extents === undefined || extents[0]?.first !== 0 || extents.at(-1)?.last !== content.length - 1) return undefined;
  return runOf(content, extents, kinds);
}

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
  const runs = operandRuns(distinctTokens(tokens), new Map());
  const inRuns = new Set(runs.flatMap(({ operands }) => operands.map((operand) => operand.first)));
  const fromRuns = runs
    .filter(({ operands }) => isLoneSpan(tokens, operands))
    .map(({ operands }) => ({ first: operands[0]?.first ?? 0, last: operands.at(-1)?.last ?? 0 }));
  const quoted = tokens.flatMap((_, index) => quotedSpanAt(tokens, index, inRuns) ?? []);
  return [...fromRuns, ...quoted].toSorted((left, right) => left.first - right.first);
}

/** The operands of `tokens` when the whole of them is one operand (perhaps bracketed) or one range chain, rows and
 *  columns paired; null otherwise. Spaces at either end are left out. */
function wholeOperands(tokens: readonly FormulaToken[], kinds: GroupKinds): RangeOperand[] | null {
  const start = nextSolid(tokens, 0, 1);
  const end = nextSolid(tokens, tokens.length - 1, -1);
  if (start === -1) return null;
  const content = tokens.slice(start, end + 1);
  const alone = operandStartingAt(content, 0);
  if (alone?.last === content.length - 1) return [settledKind(unpairedOperand(content, alone, kinds), false)];
  const chain = wholeRun(content, kinds);
  return chain === undefined ? null : [...chain.operands];
}

/** The operands of `tokens` when the whole of them is one reference: an operand (perhaps bracketed) or a chain of
 *  references; null otherwise. */
export function wholeReference(tokens: readonly FormulaToken[]): RangeOperand[] | null {
  const operands = wholeOperands(distinctTokens(tokens), new Map());
  return operands !== null && operands.every((operand) => operand.kind === "reference") ? operands : null;
}

/** Whether the whole of `tokens` is one range chain with an operand that is no reference: one decided by a value or an
 *  error, or waiting on a call evaluated in turn. Such an argument is evaluated, never read as a table of cells. */
export function isRangeWithNonReference(tokens: readonly FormulaToken[]): boolean {
  const operands = wholeOperands(distinctTokens(tokens), new Map());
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
  const content = distinctTokens(tokens.slice(first + 1, last));
  const operands = wholeOperands(content, new Map());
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
