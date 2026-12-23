/**
 * The partial-fraction attempts of one antiderivative: each ratio worked once, at most `max` distinct ratios offered in
 * all, a declined reading's included so that declining one frees no slot for a costlier one, and a denominator in x
 * that failed once not factored again for another numerator, so a chain of sums over one denominator costs one
 * attempt. Pure but for the slots each attempt fills.
 */

import type { RationalPolynomial } from "./rational-polynomial-math";

interface RatioParts {
  top: RationalPolynomial;
  bottom: RationalPolynomial;
}

export interface RatioSlots<Answer> {
  // By ratio: a sum read at every level of a chain is the same ratio each time.
  worked: Map<string, Answer | null>;
  offered: Set<string>;
  failedDenominators: Set<string>;
}

export const ratioSlots = <Answer>(): RatioSlots<Answer> => ({ worked: new Map(), offered: new Set(), failedDenominators: new Set() });

/** A polynomial as text, equal for equal polynomials: numerator:denominator per coefficient. */
const polynomialKey = (p: RationalPolynomial): string => p.map(({ numerator, denominator }) => `${String(numerator)}:${String(denominator)}`).join(",");
const ratioKey = (ratio: RatioParts): string => `${polynomialKey(ratio.top)}|${polynomialKey(ratio.bottom)}`;

/** Takes a slot for a ratio whose reading was declined, without working it. */
export const offerDeclined = <Answer>(slots: RatioSlots<Answer>, ratio: RatioParts): void => void slots.offered.add(ratioKey(ratio));

/** The ratio worked by `work` once, or null where the slots are spent or its denominator failed before. */
export function workedOnce<Answer>(slots: RatioSlots<Answer>, ratio: RatioParts, max: number, work: () => Answer | null): Answer | null {
  const [key, denominator] = [ratioKey(ratio), polynomialKey(ratio.bottom)];
  const known = slots.worked.get(key);
  if (known !== undefined) return known;
  const others = slots.offered.size - (slots.offered.has(key) ? 1 : 0);
  slots.offered.add(key);
  const result = others >= max || slots.failedDenominators.has(denominator) ? null : work();
  if (result === null && ratio.bottom.length > 1) slots.failedDenominators.add(denominator);
  slots.worked.set(key, result);
  return result;
}
