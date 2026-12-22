/**
 * P(X ≤ h, Y ≤ k) for a standard bivariate normal with correlation r, by Genz's BVNU (Drezner & Wesolowsky's
 * integral over the correlation, by Gauss-Legendre rules of 6, 12 or 20 points as |r| grows, and for |r| near 1
 * an expansion about the singular case): about 1E-15 absolute. Pure.
 */

import { normalCdf } from "./distribution-math";

const TWO_PI = 2 * Math.PI;

/** Half of a Gauss-Legendre rule on [−1, 1]: the positive nodes and their weights. */
interface HalfRule {
  nodes: readonly number[];
  weights: readonly number[];
}

// numpy.polynomial.legendre.leggauss(n), the positive half.
const SIX_POINTS: HalfRule = {
  nodes: [0.9324695142031519, 0.6612093864662645, 0.2386191860831969],
  weights: [0.17132449237917027, 0.3607615730481387, 0.46791393457269104],
};
const TWELVE_POINTS: HalfRule = {
  nodes: [0.9815606342467192, 0.9041172563704748, 0.7699026741943047, 0.5873179542866175, 0.3678314989981802, 0.1252334085114689],
  weights: [0.04717533638651141, 0.10693932599531907, 0.16007832854334642, 0.20316742672306573, 0.2334925365383546, 0.2491470458134027],
};
const TWENTY_POINTS: HalfRule = {
  nodes: [
    0.993128599185095, 0.9639719272779138, 0.912234428251326, 0.8391169718222188, 0.7463319064601508, 0.636053680726515, 0.5108670019508271,
    0.37370608871541955, 0.22778585114164507, 0.07652652113349734,
  ],
  weights: [
    0.017614007139150893, 0.040601429800386446, 0.06267204833410879, 0.08327674157670471, 0.1019301198172407, 0.1181945319615186, 0.1316886384491769,
    0.1420961093183824, 0.14917298647260424, 0.15275338713072628,
  ],
};

// Genz's bands of |r|: the six-point rule below the first, twelve below the second, twenty above; from the third
// up the integrand is too sharp and the singular expansion is used.
const SIX_POINTS_BELOW = 0.3;
const TWELVE_POINTS_BELOW = 0.75;
const EXPANSION_FROM = 0.925;
// Genz's cut-off: a term with an exponent below this is far under the answer's absolute accuracy.
const NEGLIGIBLE_EXPONENT = -100;

/** The rule's nodes as points of [0, 2] (1 ∓ x) with their weights, the form Genz's sums take. */
function shiftedRule(absR: number): { nodes: number[]; weights: number[] } {
  const rule = absR < SIX_POINTS_BELOW ? SIX_POINTS : absR < TWELVE_POINTS_BELOW ? TWELVE_POINTS : TWENTY_POINTS;
  return {
    nodes: [...rule.nodes.map((x) => 1 - x), ...rule.nodes.map((x) => 1 + x)],
    weights: [...rule.weights, ...rule.weights],
  };
}

const sumOver = (weights: readonly number[], term: (at: number) => number): number => weights.reduce((total, weight, at) => total + weight * term(at), 0);

/** P(X > h, Y > k) for |r| below EXPANSION_FROM: Φ(−h)Φ(−k) plus the integral over the correlation from 0 to r. */
function moderateUpper(h: number, k: number, r: number): number {
  const { nodes, weights } = shiftedRule(Math.abs(r));
  const halfSquares = (h * h + k * k) / 2;
  const halfAngle = Math.asin(r) / 2;
  const integral = sumOver(weights, (at) => {
    const sine = Math.sin(halfAngle * (nodes[at] ?? 0));
    return Math.exp((sine * h * k - halfSquares) / (1 - sine * sine));
  });
  return (integral * halfAngle) / TWO_PI + normalCdf(-h) * normalCdf(-k);
}

/** The terms of Genz's expansion for |r| near 1, with k's sign already turned to make r positive. */
interface Expansion {
  hk: number;
  oneLessSquare: number;
  gapSquare: number;
  c: number;
  d: number;
}

function expansionOf(h: number, k: number, r: number): Expansion {
  const hk = h * k;
  return { hk, oneLessSquare: 1 - r * r, gapSquare: (h - k) ** 2, c: (4 - hk) / 8, d: (12 - hk) / 80 };
}

/** The closed part of the expansion: the leading term and the singular case's contribution. */
function expansionHead({ hk, oneLessSquare, gapSquare, c, d }: Expansion): number {
  const a = Math.sqrt(oneLessSquare);
  const exponent = -(gapSquare / oneLessSquare + hk) / 2;
  const lead =
    exponent > NEGLIGIBLE_EXPONENT
      ? a * Math.exp(exponent) * (1 - (c * (gapSquare - oneLessSquare) * (1 - d * gapSquare)) / 3 + c * d * oneLessSquare ** 2)
      : 0;
  if (!(hk > NEGLIGIBLE_EXPONENT)) return lead;
  const b = Math.sqrt(gapSquare);
  const tail = Math.sqrt(TWO_PI) * normalCdf(-b / a);
  return lead - Math.exp(-hk / 2) * tail * b * (1 - (c * gapSquare * (1 - d * gapSquare)) / 3);
}

/** The remainder of the expansion, integrated by the twenty-point rule. */
function expansionRemainder({ hk, oneLessSquare, gapSquare, c, d }: Expansion): number {
  const { nodes, weights } = shiftedRule(1);
  const half = Math.sqrt(oneLessSquare) / 2;
  return sumOver(weights, (at) => {
    const xs = (half * (nodes[at] ?? 0)) ** 2;
    const exponent = -(gapSquare / xs + hk) / 2;
    if (!(exponent > NEGLIGIBLE_EXPONENT)) return 0;
    const rs = Math.sqrt(1 - xs);
    const ep = Math.exp((-(hk / 2) * xs) / (1 + rs) ** 2) / rs;
    return half * Math.exp(exponent) * (ep - (1 + c * xs * (1 + 5 * d * xs)));
  });
}

/** P(X > h, Y > k) for |r| from EXPANSION_FROM up to (not including) 1. */
function strongUpper(h: number, k: number, r: number): number {
  const turned = r < 0 ? -k : k;
  const expansion = expansionOf(h, turned, Math.abs(r));
  const singularPart = -(expansionHead(expansion) + expansionRemainder(expansion)) / TWO_PI;
  if (r > 0) return singularPart + normalCdf(-Math.max(h, turned));
  if (h >= turned) return -singularPart;
  const between = h < 0 ? normalCdf(turned) - normalCdf(h) : normalCdf(-h) - normalCdf(-turned);
  return between - singularPart;
}

/** P(X > h, Y > k), r strictly between −1 and 1. */
function bivariateNormalUpper(h: number, k: number, r: number): number {
  if (r === 0) return normalCdf(-h) * normalCdf(-k);
  const p = Math.abs(r) < EXPANSION_FROM ? moderateUpper(h, k, r) : strongUpper(h, k, r);
  return Math.min(1, Math.max(0, p));
}

/** P(X ≤ h, Y ≤ k) for standard normals with correlation r, −1 < r < 1. */
export const bivariateNormalCdf = (h: number, k: number, r: number): number => bivariateNormalUpper(-h, -k, r);
