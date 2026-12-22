/**
 * Which bracketed operands beside `:` lose a pair of brackets together in one pass, so that the result is the one
 * dropping a single pair a pass, the first droppable each time, reaches: a pass costs the formula's length, and one
 * pair a pass made a long formula cost its square or more. A pair goes with others only where no other drop can change
 * whether it goes, and its own drop changes no other. Pure.
 */

import { isOther, isWhitespace, type FormulaToken } from "./formulaTokens";
import { isWellNested, type RangeOperand } from "./rangeOperands";

/** A chain's operands, and those of them whose brackets go. */
export interface DroppableChain {
  readonly operands: readonly RangeOperand[];
  readonly droppable: readonly RangeOperand[];
}

const SHEET_MARK = "!";
const OPERATORS = ["+", "-", "*", "/", "^", "&", "=", "<", ">"];
// What may stand just outside a pair batched with others: the operand's reading, and its neighbour's, then stay as
// they are once the pair goes. A `#`, a `!`, a word or a bracket there would join what the brackets held
// (`#(A1)`, `B2!(B2)`, `(A1)(B2)`).
const BEFORE_BATCHED: ReadonlySet<string> = new Set([":", ",", "(", ...OPERATORS]);
const AFTER_BATCHED: ReadonlySet<string> = new Set([":", ",", ")", "%", ...OPERATORS]);
// What may stand beside a chain batched with another chain: an operator, a comma or the end of the formula.
const SEPARATORS: ReadonlySet<string> = new Set([",", "%", ...OPERATORS]);

/** The operands whose brackets go in one pass: every droppable one in a formula naming no sheet, where whether an
 *  operand goes never turns, unless one has a neighbour `BEFORE_BATCHED` or `AFTER_BATCHED` leaves out; else the first,
 *  and every one in a term naming no sheet and holding no such operand, and, where no operand has such a neighbour,
 *  those `chainBatch` takes of the first chain with one and, unless names are bound, of each chain `isolatedChains`
 *  finds. */
export function droppedTogether(tokens: readonly FormulaToken[], chains: readonly DroppableChain[], binds: boolean): RangeOperand[] {
  const withDroppable = chains.filter((chain) => chain.droppable.length > 0);
  const droppable = withDroppable.flatMap((chain) => chain.droppable);
  const joining = droppable.filter((operand) => !hasBatchedNeighbours(tokens, operand)).map((operand) => operand.first);
  if (joining.length === 0 && !tokens.some(namesSheetToken)) return droppable;
  const free = inFreeTerm(tokens, new Set(joining));
  const isolated = binds || joining.length > 0 ? new Set<DroppableChain>() : isolatedChains(tokens, chains);
  const batched = withDroppable.flatMap((chain, index) => {
    if (free(spanOf(chain))) return [...chain.droppable];
    if (joining.length > 0) return [];
    return index === 0 || isolated.has(chain) ? chainBatch(chain.droppable) : [];
  });
  const [first] = droppable;
  return first === undefined || batched.includes(first) ? batched : [first, ...batched];
}

interface Frame {
  term: number;
  groups: number;
  namesSheet: boolean;
}

/** Whether a span lies in one free term: one naming no sheet, holding no operand starting at an index in `joining`, and
 *  inside no term holding one, whose drop may make a pair around it a call's arguments (`( B2 )(SUM((A1):B2))`). A term
 *  is the formula, a call's argument list, or a group holding a comma or operator, parted at each comma and operator
 *  outside the groups within it, and holds the pairs in it. A drop in a free term leaves every reading outside it as it
 *  was, as one in a formula naming no sheet does. No term is free where brackets cross or stay open. */
function inFreeTerm(tokens: readonly FormulaToken[], joining: ReadonlySet<number>): (span: Span) => boolean {
  if (!isWellNested(tokens)) return () => false;
  const terms: Terms = { sheeted: [false], joined: [false], outer: [-1] };
  const frames: Frame[] = [{ term: 0, groups: 0, namesSheet: false }];
  const reading = { frames, terms, framing: framingOpens(tokens), joining };
  const termOf = tokens.map((_, index) => readTerm(tokens, index, reading));
  const blocked: boolean[] = [];
  terms.joined.forEach((joined, term) => blocked.push(joined || blocked[terms.outer[term] ?? -1] === true));
  return ({ first, last }) => termOf[first] === termOf[last] && terms.sheeted[termOf[first] ?? 0] === false && blocked[termOf[first] ?? 0] === false;
}

/** Per term: whether it names a sheet, whether it holds a joining operand, and the term its pair stands in. */
interface Terms {
  readonly sheeted: boolean[];
  readonly joined: boolean[];
  readonly outer: number[];
}

/** The opening brackets whose pair holds terms of its own: a call's, and a group's with a comma or operator outside
 *  the groups within it, which makes it a calculation or a union whose brackets never go. */
function framingOpens(tokens: readonly FormulaToken[]): Set<number> {
  const framing = new Set<number>();
  const open: { at: number; parted: boolean }[] = [];
  tokens.forEach((token, index) => {
    if (isOther(token, "(") || isOther(token, "{")) open.push({ at: index, parted: false });
    const top = open.at(-1);
    if (top !== undefined && token.kind === "other" && TERM_SEPARATORS.has(token.text)) top.parted = true;
    const closed = isOther(token, ")") ? open.pop() : undefined;
    if (isOther(token, "}")) open.pop();
    if (closed !== undefined && (closed.parted || tokens[closed.at - 1]?.kind === "word")) framing.add(closed.at);
  });
  return framing;
}

interface TermReading {
  readonly frames: Frame[];
  readonly terms: Terms;
  readonly framing: ReadonlySet<number>;
  readonly joining: ReadonlySet<number>;
}

const MARK: FormulaToken = { kind: "other", text: SHEET_MARK };

/** The term the token at `index` stands in, reading it into `frames`, the pairs holding terms of their own open there.
 *  An operand starting in `joining` marks its term as joined, and as a sheet does. */
function readTerm(tokens: readonly FormulaToken[], index: number, { frames, terms, framing, joining }: TermReading): number {
  const frame = frames.at(-1) ?? { term: 0, groups: 0, namesSheet: false };
  if (joining.has(index)) terms.joined[withSheetRead(MARK, frame, terms)] = true;
  const token = tokens[index];
  if (token === undefined || token.kind !== "other" || token.text === SHEET_MARK) return withSheetRead(token, frame, terms);
  if (framing.has(index)) frames.push({ term: newTerm(terms, frame.term), groups: 0, namesSheet: false });
  else if (token.text === "(" || token.text === "{") frame.groups += 1;
  else if ((token.text === ")" || token.text === "}") && frame.groups > 0) frame.groups -= 1;
  else if (token.text === ")") return closedCall(frames, terms);
  else if (frame.groups === 0 && TERM_SEPARATORS.has(token.text)) frame.term = newTerm(terms, terms.outer[frame.term] ?? -1);
  return frame.term;
}

const TERM_SEPARATORS: ReadonlySet<string> = new Set([",", ...OPERATORS]);

/** A new term standing in the term `outer`. */
function newTerm(terms: Terms, outer: number): number {
  terms.joined.push(false);
  terms.outer.push(outer);
  return terms.sheeted.push(false) - 1;
}

/** The term of a token, marking it, and its argument list, as naming a sheet where the token does. */
function withSheetRead(token: FormulaToken | undefined, frame: Frame, terms: Terms): number {
  if (token !== undefined && namesSheetToken(token)) {
    terms.sheeted[frame.term] = true;
    frame.namesSheet = true;
  }
  return frame.term;
}

/** The term of a framing pair's closing bracket: the one the pair stands in, which names a sheet where the pair's terms do. */
function closedCall(frames: Frame[], terms: Terms): number {
  const closed = frames.pop();
  const outer = frames.at(-1) ?? { term: 0, groups: 0, namesSheet: false };
  if (closed?.namesSheet === true) withSheetRead(MARK, outer, terms);
  return outer.term;
}

/** A chain's first droppable operand and each call among the rest: a call stays a call without its brackets, where a
 *  reference may come to name a sheet and so keep its neighbours' brackets. */
function chainBatch([first, ...rest]: readonly RangeOperand[]): RangeOperand[] {
  return first === undefined ? [] : [first, ...rest.filter((operand) => operand.kind === "call")];
}

const namesSheetToken = (token: FormulaToken): boolean => token.kind === "sheet" || isOther(token, SHEET_MARK);

const standsIn = (token: FormulaToken | undefined, permitted: ReadonlySet<string>): boolean =>
  token === undefined || isWhitespace(token) || (token.kind === "other" && permitted.has(token.text));

/** Whether what stands just outside an operand's brackets permits batching its pair. */
const hasBatchedNeighbours = (tokens: readonly FormulaToken[], { first, last }: RangeOperand): boolean =>
  standsIn(tokens[first - 1], BEFORE_BATCHED) && standsIn(tokens[last + 1], AFTER_BATCHED);

interface Span {
  readonly first: number;
  readonly last: number;
}

const spanOf = ({ operands }: DroppableChain): Span => ({ first: operands[0]?.first ?? 0, last: operands.at(-1)?.last ?? 0 });

/** The chains no other chain holds, meets or touches, with a separator or a call's bracket beside them: a drop
 *  elsewhere then leaves such a chain's reading as it was, and its own drop every other chain's. A group's bracket
 *  would not do, since a drop before it can make it a call's (`(A1):(B2)((C3):D4)`). */
function isolatedChains(tokens: readonly FormulaToken[], chains: readonly DroppableChain[]): Set<DroppableChain> {
  const reached = reachedSpans(chains.map(spanOf));
  return new Set(chains.filter((chain, index) => !reached[index] && separatedSpan(tokens, spanOf(chain))));
}

/** Whether a call's opening bracket, a separator or the start stands before a span, and a closing bracket, a separator
 *  or the end after it, spaces aside. A group's opening bracket does where the same stands before the group. */
function separatedSpan(tokens: readonly FormulaToken[], { first, last }: Span): boolean {
  const after = solidBeside(tokens, last, 1);
  return separatedBefore(tokens, first) && (isSeparator(tokens[after], after !== last + 1) || isOther(tokens[after], ")"));
}

/** Whether a call's opening bracket, a separator or the start stands before the token at `first`, spaces aside, or a
 *  group's opening bracket with the same before it. */
function separatedBefore(tokens: readonly FormulaToken[], first: number): boolean {
  const at = { before: solidBeside(tokens, first, -1), spaced: false };
  at.spaced = at.before !== first - 1;
  while (isOther(tokens[at.before], "(") && tokens[at.before - 1]?.kind !== "word") {
    const next = solidBeside(tokens, at.before, -1);
    at.spaced = next !== at.before - 1;
    at.before = next;
  }
  return isOther(tokens[at.before], "(") || isSeparator(tokens[at.before], at.spaced);
}

/** The index of the first token past `index` by `step` that is no space; past either end when there is none. */
function solidBeside(tokens: readonly FormulaToken[], index: number, step: 1 | -1): number {
  const at = { index: index + step };
  while (isSpace(tokens[at.index])) at.index += step;
  return at.index;
}

/** Whether a token is a separator or the formula's end; after a space a `%` is not, the space intersecting what it follows. */
const isSeparator = (token: FormulaToken | undefined, spaced = false): boolean =>
  token === undefined || (token.kind === "other" && SEPARATORS.has(token.text) && !(spaced && token.text === "%"));

/** For each span, whether another holds, meets or touches it, found in order of first token: an earlier one reaches it
 *  when it ends at or after the token before it, a later one when it starts at or before the token after it. */
export function reachedSpans(spans: readonly Span[]): boolean[] {
  const order = spans.map((_, index) => index).toSorted((left, right) => (spans[left]?.first ?? 0) - (spans[right]?.first ?? 0));
  const reached: boolean[] = spans.map(() => false);
  const furthest = { last: -Infinity };
  order.forEach((index, at) => {
    const { first, last } = spans[index] ?? { first: 0, last: 0 };
    const next = spans[order[at + 1] ?? -1];
    reached[index] = furthest.last >= first - 1 || (next !== undefined && next.first <= last + 1);
    furthest.last = Math.max(furthest.last, last);
  });
  return reached;
}

/** The tokens with the indices in `dropped` left out. */
export const withoutIndices = (tokens: readonly FormulaToken[], dropped: ReadonlySet<number>): FormulaToken[] =>
  tokens.filter((_, index) => !dropped.has(index));

/** The indices of an operand's brackets and the spaces just inside them. */
export function bracketIndices(tokens: readonly FormulaToken[], { first, last }: Span): number[] {
  const indices = [first, last];
  for (let index = first + 1; index < last && isWhitespace(tokens[index]); index += 1) indices.push(index);
  for (let index = last - 1; index > first && isWhitespace(tokens[index]); index -= 1) indices.push(index);
  return indices;
}

const isSpace = (token: FormulaToken | undefined): boolean => token !== undefined && isWhitespace(token);
