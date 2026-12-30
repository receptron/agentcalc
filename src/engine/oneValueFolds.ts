/**
 * A REDUCE that folds RAND or RANDBETWEEN from a literal answers one value, as Excel's REDUCE answers its accumulator:
 * a call handing a draw that way may answer no table. Pure.
 */
import { blankedLiterals } from "./percentOperator";
import { closingBrackets } from "./referenceCalls";

// A whole name next to its bracket: `X.REDUCE(` and `REDUCE (` are no REDUCE calls.
const REDUCE_CALL = /(?<![\w.$])REDUCE\(/gi;
const LITERAL_ARGUMENT = /\s*(?:[-+]?(?:\d+\.?\d*|\.\d+)(?:E[-+]?\d+)?|TRUE|FALSE|"[^"]*")\s*/iy;
// A draw answering one value from one-value operands; RANDARRAY answers a table.
// A name in one pair of brackets is that function, as LAMBDA's argument reading takes it.
const ONE_VALUE_DRAW_ARGUMENT = /\s*(?:RANDBETWEEN|RAND|\(\s*(?:RANDBETWEEN|RAND)\s*\))\s*/iy;
const ARGUMENTS_OF_A_FOLD = 3;

interface Span {
  readonly start: number;
  readonly end: number;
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
    found.push({ start: match.index, end: close + 1 });
  });
  return found;
}

/** `text` with each REDUCE call folding a one-value draw from a literal written as `0`, standing for its one value. */
export function withoutOneValueFolds(text: string): string {
  const folds = oneValueFoldSpans(text);
  const kept = folds.map(({ end }, at) => text.slice(end, folds[at + 1]?.start ?? text.length));
  return [text.slice(0, folds[0]?.start ?? text.length), ...kept.map((rest) => `0${rest}`)].join("");
}

// What a lone fold's text may write beside it once literals are blanked: numbers (an exponent's E), logicals, operators.
const LOGICAL_OR_EXPONENT = /TRUE|FALSE|(?<=\d)E[-+]?(?=\d)/gi;
const NAME_OR_REFERENCE_SIGN = /[A-Za-z_\\$!:#@[\]]/;

/** Whether `text` holds exactly one one-value fold and beside it only literals and operators: no call, name or
 *  reference, so calculating it draws the fold once and nothing else. */
export function isLoneFoldExpression(text: string): boolean {
  const beside = blankedLiterals(withoutOneValueFolds(text)).replace(/"_*"/g, "0").replace(LOGICAL_OR_EXPONENT, " ");
  return oneValueFoldSpans(text).length === 1 && !NAME_OR_REFERENCE_SIGN.test(beside);
}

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
