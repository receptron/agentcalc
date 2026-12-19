/**
 * Which places of a formula lie in a range chain with a bracketed operand (`(A1):IFERROR(B2,Sheet2!A1)`,
 * `(A1):D5:LET(x,B2,x)`), read from the formula as written, before any call in it is rewritten. Such a chain keeps its
 * brackets where it names a sheet, and a reference written in for a call there leaves them round one operand, so an
 * IFERROR, IFNA or LET in it is not rewritten. Operands and brackets are rangeOperands.ts's to say. Pure.
 */

import { evaluatorFormTokens } from "./evaluatorFormTokens";
import { rangeChains, type RangeChain, type RangeOperand } from "./rangeOperands";
import { isWhitespace, type FormulaToken } from "./formulaTokens";
import { isSoleReference } from "./spillCandidate";

/** Whether the place `at` of the formula lies in a range chain with a bracketed operand. */
export type InBracketedChain = (at: number) => boolean;

/** Where each token of `texts` starts, as an offset into their joined text. */
const startsOf = (texts: readonly string[]): number[] => texts.reduce<number[]>((starts, text, at) => [...starts, (starts[at] ?? 0) + text.length], [0]);

/** The span of `chain` in the formula, from its first operand's start to its last operand's end. */
function spanOf(chain: RangeChain, starts: readonly number[]): Span {
  const first = chain.operands[0]?.first ?? 0;
  const last = chain.operands.at(-1)?.last ?? 0;
  return { from: starts[first] ?? 0, to: starts[last + 1] ?? 0 };
}

interface Span {
  from: number;
  to: number;
}

/** Whether `operand` is bracketed as a grouping, not as the arguments of a name written before it past spaces
 *  (`OFFSET (A1,0,0)`, which the evaluator calls). */
function isGrouped(operand: RangeOperand, tokens: readonly FormulaToken[]): boolean {
  if (!operand.bracketed) return false;
  const before = tokens.slice(0, operand.first).findLast((token) => !isWhitespace(token));
  return before?.kind !== "word" || isSoleReference(before.text);
}

/** The spans of `formula` taken by range chains with a bracketed operand. */
function bracketedSpans(formula: string): Span[] {
  const tokens = evaluatorFormTokens(formula);
  const starts = startsOf(tokens.map((token) => token.text));
  return rangeChains(tokens)
    .filter((chain) => chain.operands.some((operand) => isGrouped(operand, tokens)))
    .map((chain) => spanOf(chain, starts));
}

/** The places of `formula` that lie in a range chain with a bracketed operand, read once it is first asked. */
export function inBracketedChain(formula: string): InBracketedChain {
  const known: { spans?: Span[] } = {};
  return (at) => {
    known.spans ??= bracketedSpans(formula);
    return known.spans.some(({ from, to }) => from <= at && at < to);
  };
}
