/**
 * A REDUCE that folds RAND or RANDBETWEEN from a literal answers one value, as Excel's REDUCE answers its accumulator:
 * a call handing a draw that way may answer no table. Pure.
 */
import { blankedLiterals } from "./percentOperator";
import { closingBrackets } from "./referenceCalls";
import { parseFunctionArgs } from "./expressionText";

const REDUCE_CALL = /\bREDUCE\s*\(/gi;
const LITERAL = /^(?:[-+]?(?:\d+\.?\d*|\.\d+)(?:E[-+]?\d+)?|TRUE|FALSE|"(?:[^"]|"")*")$/i;
// A draw answering one value from one-value operands; RANDARRAY answers a table.
const ONE_VALUE_DRAW = /^(?:RAND|RANDBETWEEN)$/i;

interface Span {
  readonly start: number;
  readonly end: number;
}

/** Whether `args` of a REDUCE call fold a one-value draw from a literal. */
const foldsOneValue = (args: readonly string[]): boolean =>
  args.length === 3 && LITERAL.test(args[0]?.trim() ?? "") && ONE_VALUE_DRAW.test(args[2]?.trim() ?? "");

/** The spans of the REDUCE calls in `text` folding a one-value draw from a literal, outermost only, in order. */
function oneValueFoldSpans(text: string): Span[] {
  const blanked = blankedLiterals(text);
  const closes = closingBrackets(blanked);
  return [...blanked.matchAll(REDUCE_CALL)].reduce<Span[]>((spans, match) => {
    const open = match.index + match[0].length - 1;
    const close = closes[open] ?? -1;
    const inside = spans.some(({ end }) => match.index < end);
    if (inside || close < 0 || !foldsOneValue(parseFunctionArgs(text.slice(open + 1, close)))) return spans;
    return [...spans, { start: match.index, end: close + 1 }];
  }, []);
}

/** `text` with each REDUCE call folding a one-value draw from a literal written as `0`, standing for its one value. */
export function withoutOneValueFolds(text: string): string {
  const spans = oneValueFoldSpans(text);
  const kept = spans.map(({ end }, at) => text.slice(end, spans[at + 1]?.start ?? text.length));
  return [text.slice(0, spans[0]?.start ?? text.length), ...kept.map((rest) => `0${rest}`)].join("");
}
