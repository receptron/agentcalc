/**
 * e^x K0(x) and e^x K1(x) from the integral e^x K_ν(x) = ∫_0^∞ e^(−2x sinh²(t/2)) cosh(νt) dt
 * (DLMF 10.32.9), summed by the trapezoidal rule. The integrand is even, analytic in a strip and
 * decays doubly exponentially, so the rule converges exponentially as the step shrinks
 * (Trefethen & Weideman, "The exponentially convergent trapezoidal rule", SIAM Review 56, 2014). Pure.
 */

// The step is this many widths 1/√x of the integrand's peak; smaller costs nodes, larger loses digits near x = 2.
const STEP_PER_WIDTH = 0.2;
// Nodes stop where the exponent 2x sinh²(t/2) reaches this, so every dropped term is below e^(−tail).
const TAIL_EXPONENT = 45;
// The node t = 0, where the integrand is 1 for both orders, counts half: the rule over the whole line sees it once.
const HALF_NODE_AT_ZERO = 0.5;

/** Nodes t = step, 2·step, … up to where 2x sinh²(t/2) reaches TAIL_EXPONENT. */
function positiveNodes(x: number, step: number): number[] {
  const lastNode = 2 * Math.asinh(Math.sqrt(TAIL_EXPONENT / 2 / x));
  return Array.from({ length: Math.ceil(lastNode / step) }, (_, index) => (index + 1) * step);
}

/** e^x K0(x) and e^x K1(x) for x ≥ 2; below that the step grows too coarse for full precision. */
export function scaledK01ByIntegral(x: number): { k0: number; k1: number } {
  const rootX = Math.sqrt(x);
  const step = STEP_PER_WIDTH / rootX;
  const sums = positiveNodes(x, step).reduce(
    (total, t) => {
      // √x · sinh(t/2) stays near 1 at every node, where x · sinh² alone could overflow or go subnormal.
      const widths = rootX * Math.sinh(t / 2);
      const weight = Math.exp(-2 * widths * widths);
      return { k0: total.k0 + weight, k1: total.k1 + weight * Math.cosh(t) };
    },
    { k0: HALF_NODE_AT_ZERO, k1: HALF_NODE_AT_ZERO },
  );
  return { k0: step * sums.k0, k1: step * sums.k1 };
}
