/**
 * A REDUCE that folds RAND or RANDBETWEEN from a literal answers one value, as Excel's REDUCE answers its accumulator:
 * a call handing a draw that way may answer no table. Pure.
 */
import { blankedLiterals } from "./percentOperator";
import { isWrittenArrayConstant } from "./arrayExpression";
import { closingBrackets } from "./referenceCalls";

// A whole name next to its bracket: `X.REDUCE(` and `REDUCE (` are no REDUCE calls.
const REDUCE_CALL = /(?<![\w.$])REDUCE\(/gi;
const LITERAL_ARGUMENT = /\s*(?:[-+]?(?:\d+\.?\d*|\.\d+)(?:E[-+]?\d+)?|TRUE|FALSE|"[^"]*")\s*/iy;
// A draw answering one value from one-value operands; RANDARRAY answers a table.
// A name in one pair of brackets is that function, as LAMBDA's argument reading takes it.
const ONE_VALUE_DRAW_ARGUMENT = /\s*(?:RANDBETWEEN|RAND|\(\s*(?:RANDBETWEEN|RAND)\s*\))\s*/iy;
const ARGUMENTS_OF_A_FOLD = 3;
// An array constant of literals only (strings blanked), which a fold steps through reading no cell.
const CONSTANT_ARGUMENT = /\s*\{(?:[\s\d.,;+\-E]|TRUE|FALSE|"_*")*\}\s*/iy;

interface Span {
  readonly start: number;
  readonly end: number;
  readonly readsCell: boolean;
}

/** The commas separating each bracket's own arguments, by the offset of its opening bracket, in one pass. */
function argumentCommas(blanked: string): Map<number, number[]> {
  const commas = new Map<number, number[]>();
  const opened: number[] = [];
  // Code units, as `closingBrackets` counts offsets.
  blanked.split("").forEach((char, at) => {
    if (char === "(" || char === "{") opened.push(at);
    if (char === "(") commas.set(at, []);
    if (char === ")" || char === "}") opened.pop();
    if (char === ",") commas.get(opened.at(-1) ?? -1)?.push(at);
  });
  return commas;
}

/** Whether `pattern` matches the whole of `text` from `start` to `end`. */
function spans(pattern: RegExp, text: string, start: number, end: number): boolean {
  pattern.lastIndex = start;
  return pattern.exec(text)?.index === start && pattern.lastIndex === end;
}

/** Whether the REDUCE call opening at `open` and closing at `close`, with argument `commas`, folds a one-value draw
 *  from a literal. */
const foldsOneValue = (blanked: string, open: number, close: number, commas: readonly number[]): boolean =>
  commas.length === ARGUMENTS_OF_A_FOLD - 1 &&
  spans(LITERAL_ARGUMENT, blanked, open + 1, commas[0] ?? -1) &&
  spans(ONE_VALUE_DRAW_ARGUMENT, blanked, (commas[1] ?? -1) + 1, close);

/** Whether a fold in `text` (`blanked`) whose argument `commas` are given steps through anything but a literal or a
 *  well-formed array constant of them. */
function stepsThroughCells(text: string, blanked: string, commas: readonly number[]): boolean {
  const [start, end] = [(commas[0] ?? -1) + 1, commas[1] ?? -1];
  const isConstant = spans(CONSTANT_ARGUMENT, blanked, start, end) && isWrittenArrayConstant(text.slice(start, end).trim());
  return !spans(LITERAL_ARGUMENT, blanked, start, end) && !isConstant;
}

/** The spans of the REDUCE calls in `text` folding a one-value draw from a literal, outermost only, in order. */
function oneValueFoldSpans(text: string): Span[] {
  const blanked = blankedLiterals(text);
  const closes = closingBrackets(blanked);
  const commas = argumentCommas(blanked);
  const found: Span[] = [];
  [...blanked.matchAll(REDUCE_CALL)].forEach((match) => {
    const open = match.index + match[0].length - 1;
    const close = closes[open] ?? -1;
    if (match.index < (found.at(-1)?.end ?? 0) || close < 0 || !foldsOneValue(blanked, open, close, commas.get(open) ?? [])) return;
    found.push({ start: match.index, end: close + 1, readsCell: stepsThroughCells(text, blanked, commas.get(open) ?? []) });
  });
  return found;
}

/** `text` with each REDUCE call folding a one-value draw from a literal written as `standIn` (`0`), standing for its one
 *  value. */
export function withoutOneValueFolds(text: string, standIn = "0"): string {
  const folds = oneValueFoldSpans(text);
  const kept = folds.map(({ end }, at) => text.slice(end, folds[at + 1]?.start ?? text.length));
  return [text.slice(0, folds[0]?.start ?? text.length), ...kept.map((rest) => `${standIn}${rest}`)].join("");
}

// What may stand beside a lone fold once literals are blanked: digits, operators, brackets, blanked text, a whole logical
// written alone and an exponent. Anything else (a letter of a name, a reference sign, a call) is refused.
const LITERALS_AND_OPERATORS = /^(?:[\s\d.+\-*/^&=<>%(){},;]|"_*"|(?<![\p{L}\p{N}_.\\])(?:TRUE|FALSE)(?![\p{L}\p{N}_.\\]|\s*\()|(?<=\d)E[-+]?(?=\d))*$/iu;
// A call written in a fold: REDUCE itself is one, so a second is a call (another fold included) within its arguments.
// A name is matched only from its first character, so a long run of blanked text is scanned once.
const CALL_OPEN = /(?<![\p{L}\p{N}_.\\])[\p{L}_\\][\p{L}\p{N}_.]*\s*\(/gu;

/** Whether `text` is one one-value fold calling nothing in its arguments, with only literals and operators beside it
 *  (`LITERALS_AND_OPERATORS`): calculating it draws the fold once and nothing else. */
export function isLoneFoldExpression(text: string): boolean {
  const [fold, ...more] = oneValueFoldSpans(text);
  if (fold === undefined || more.length > 0) return false;
  const callsInFold = blankedLiterals(text.slice(fold.start, fold.end)).match(CALL_OPEN)?.length ?? 0;
  return callsInFold === 1 && LITERALS_AND_OPERATORS.test(blankedLiterals(withoutOneValueFolds(text)));
}
/** Whether every one-value fold in `text` steps through a literal or an array constant of literals, reading no cell. */
export const foldsReadNoCell = (text: string): boolean => oneValueFoldSpans(text).every(({ readsCell }) => !readsCell);

/** Whether `text` is one REDUCE call folding a one-value draw from a literal, written whole. */
export function isOneValueFold(text: string): boolean {
  const written = text.trim();
  const [fold, ...more] = oneValueFoldSpans(written);
  return fold !== undefined && more.length === 0 && fold.start === 0 && fold.end === written.length;
}

/** `operands` that `call` lifts over, or none where every one is the call's only fold of a one-value draw from a
 *  literal and nothing else in the call may answer anew (`answersAlike` of the call, folds aside): such a call answers
 *  no table, so the call is not lifted and reads it once, as `LET` binding it does. Another draw is left lifted, as a
 *  handler may read it before the fold. */
export function withoutOnlyOneValueFolds<Operand extends { readonly kind: string; readonly text: string }>(
  call: string,
  operands: Operand[],
  answersAlike: (text: string) => boolean,
): Operand[] {
  // A second fold is left lifted: a handler may read it, as another drawing argument, before the first.
  const onlyFolds =
    operands.length === 1 && operands.every(({ kind, text }) => kind === "call" && isOneValueFold(text)) && oneValueFoldSpans(call).length === 1;
  return onlyFolds && answersAlike(withoutOneValueFolds(call)) ? [] : operands;
}
