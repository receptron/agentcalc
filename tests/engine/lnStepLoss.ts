/**
 * Where LN's plain recurrence first rounds a product or quotient below the normal doubles, judged exactly: before that
 * step the plain coefficients are what the engine answers.
 */
import { dividedBy, minus, rationalOf, times, type Rational } from "./exactRational.ts";

const SMALLEST_NORMAL = 2 ** -1022;

const isSame = (x: Rational, y: Rational): boolean => minus(x, y).numerator === 0n;

/** Whether a rounded product or quotient differs from the exact one below the normal doubles. */
const lostBelowNormal = (rounded: number, exact: Rational): boolean => Math.abs(rounded) < SMALLEST_NORMAL && !isSame(rationalOf(rounded), exact);

/** Whether plain step k rounded a product j·l_j·a_(k−j), its sum's quotient by k or its quotient by a₀ below the normal
 *  doubles, judged exactly. */
function stepLoses(a: readonly number[], plain: readonly number[], k: number): boolean {
  const term = (j: number): number => j * (plain[j] ?? 0);
  const products = Array.from({ length: k - 1 }, (_, i) => i + 1).some((j) => {
    const factor = a[k - j] ?? 0;
    return factor !== 0 && term(j) !== 0 && lostBelowNormal(term(j) * factor, times(rationalOf(term(j)), rationalOf(factor)));
  });
  const stepSum = Array.from({ length: k - 1 }, (_, i) => i + 1).reduce((total, j) => total + term(j) * (a[k - j] ?? 0), 0);
  const numerator = (a[k] ?? 0) - stepSum / k;
  const quotients =
    (stepSum !== 0 && lostBelowNormal(stepSum / k, dividedBy(rationalOf(stepSum), rationalOf(k)))) ||
    (numerator !== 0 && lostBelowNormal(numerator / (a[0] ?? 1), dividedBy(rationalOf(numerator), rationalOf(a[0] ?? 1))));
  return products || quotients;
}

/** The first step k > 0 at which LN's plain recurrence loses digits below the normal doubles, or -1 when none does. */
export const firstLnLoss = (a: readonly number[], plain: readonly number[]): number => plain.findIndex((_, k) => k > 0 && stepLoses(a, plain, k));
