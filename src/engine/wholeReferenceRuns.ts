/**
 * The written reference runs that are each a whole range chain, rewritten: a run naming a sheet that is only part of
 * a longer chain (beside a call, brackets, a sign or text) is left for the chain, read operand by operand
 * (rangeOperands.ts). Pure.
 */

import { isOther, type FormulaToken } from "./formulaTokens";
import { isSheetRunInLongerChain, rangeChains, type RangeChain } from "./rangeOperands";
import { referenceRuns, withRunsReplaced } from "./referenceRuns";

/** `tokens` joined back with each whole run written as `rewrite` answers it (null leaves it); null when none is. */
export function withWholeRunsRewritten(tokens: readonly FormulaToken[], rewrite: (run: readonly FormulaToken[]) => string | null): string | null {
  const read: { chains?: RangeChain[] } = {};
  const chains = (): RangeChain[] => (read.chains ??= rangeChains(tokens));
  const replacements = new Map<number, { last: number; text: string }>();
  referenceRuns(tokens).forEach(([first, last]) => {
    const run = tokens.slice(first, last + 1);
    const namesSheet = run.some((token) => isOther(token, "!"));
    const text = namesSheet && isSheetRunInLongerChain(tokens, chains(), [first, last]) ? null : rewrite(run);
    if (text !== null) replacements.set(first, { last, text });
  });
  return replacements.size === 0 ? null : withRunsReplaced(tokens, replacements);
}
