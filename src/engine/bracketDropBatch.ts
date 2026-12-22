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
const AFTER_BATCHED: ReadonlySet<string> = new Set([":", ",", ")", ...OPERATORS]);
// What may stand beside a chain batched with another chain: an operator, a comma or the end of the formula.
const SEPARATORS: ReadonlySet<string> = new Set([",", "%", ...OPERATORS]);

/** The operands whose brackets go in one pass: the first droppable alone when one has a neighbour `BEFORE_BATCHED` or
 *  `AFTER_BATCHED` leaves out; else every droppable one in a formula naming no sheet, where whether an operand goes
 *  never turns; else every one in a term naming no sheet, and those `chainBatch` takes of the first chain with one and,
 *  unless names are bound, of each chain `isolatedChains` finds. */
export function droppedTogether(tokens: readonly FormulaToken[], chains: readonly DroppableChain[], binds: boolean): RangeOperand[] {
  const withDroppable = chains.filter((chain) => chain.droppable.length > 0);
  const droppable = withDroppable.flatMap((chain) => chain.droppable);
  if (!droppable.every((operand) => hasBatchedNeighbours(tokens, operand))) return droppable.slice(0, 1);
  if (!tokens.some(namesSheetToken)) return droppable;
  const isolated = binds ? new Set<DroppableChain>() : isolatedChains(tokens, chains);
  const unsheeted = inSheetFreeTerm(tokens);
  return withDroppable.flatMap((chain, index) => {
    if (unsheeted(spanOf(chain))) return [...chain.droppable];
    return index === 0 || isolated.has(chain) ? chainBatch(chain.droppable) : [];
  });
}

interface Frame {
  term: number;
  groups: number;
  namesSheet: boolean;
}

/** Whether a span lies in one term naming no sheet: the formula, a call's argument list, or a group holding a comma or
 *  operator, parted at each comma and operator outside the groups within it, a term holding the pairs in it. A drop in such a term leaves every
 *  reading outside it as it was, as one in a formula naming no sheet does. Every span is outside one where brackets
 *  cross or stay open. */
function inSheetFreeTerm(tokens: readonly FormulaToken[]): (span: Span) => boolean {
  if (!isWellNested(tokens)) return () => false;
  const sheeted: boolean[] = [false];
  const frames: Frame[] = [{ term: 0, groups: 0, namesSheet: false }];
  const framing = framingOpens(tokens);
  const termOf = tokens.map((_, index) => readTerm(tokens, index, { frames, sheeted, framing }));
  return ({ first, last }) => termOf[first] === termOf[last] && sheeted[termOf[first] ?? 0] === false;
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
  readonly sheeted: boolean[];
  readonly framing: ReadonlySet<number>;
}

/** The term the token at `index` stands in, reading it into `frames`, the pairs holding terms of their own open there. */
function readTerm(tokens: readonly FormulaToken[], index: number, { frames, sheeted, framing }: TermReading): number {
  const token = tokens[index];
  const frame = frames.at(-1) ?? { term: 0, groups: 0, namesSheet: false };
  if (token === undefined || token.kind !== "other" || token.text === SHEET_MARK) return withSheetRead(token, frame, sheeted);
  if (framing.has(index)) frames.push({ term: newTerm(sheeted), groups: 0, namesSheet: false });
  else if (token.text === "(" || token.text === "{") frame.groups += 1;
  else if ((token.text === ")" || token.text === "}") && frame.groups > 0) frame.groups -= 1;
  else if (token.text === ")") return closedCall(frames, sheeted);
  else if (frame.groups === 0 && TERM_SEPARATORS.has(token.text)) frame.term = newTerm(sheeted);
  return frame.term;
}

const TERM_SEPARATORS: ReadonlySet<string> = new Set([",", ...OPERATORS]);

const newTerm = (sheeted: boolean[]): number => sheeted.push(false) - 1;

/** The term of a token, marking it, and its argument list, as naming a sheet where the token does. */
function withSheetRead(token: FormulaToken | undefined, frame: Frame, sheeted: boolean[]): number {
  if (token !== undefined && namesSheetToken(token)) {
    sheeted[frame.term] = true;
    frame.namesSheet = true;
  }
  return frame.term;
}

/** The term of a framing pair's closing bracket: the one the pair stands in, which names a sheet where the pair's terms do. */
function closedCall(frames: Frame[], sheeted: boolean[]): number {
  const closed = frames.pop();
  const outer = frames.at(-1) ?? { term: 0, groups: 0, namesSheet: false };
  if (closed?.namesSheet === true) withSheetRead({ kind: "other", text: SHEET_MARK }, outer, sheeted);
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
 *  or the end after it. */
function separatedSpan(tokens: readonly FormulaToken[], { first, last }: Span): boolean {
  const opensCall = isOther(tokens[first - 1], "(") && tokens[first - 2]?.kind === "word";
  const after = tokens[last + 1];
  return (opensCall || isSeparator(tokens[first - 1])) && (isSeparator(after) || isOther(after, ")"));
}

const isSeparator = (token: FormulaToken | undefined): boolean => token === undefined || (token.kind === "other" && SEPARATORS.has(token.text));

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
