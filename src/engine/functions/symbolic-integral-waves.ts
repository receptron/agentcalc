/**
 * INTEG.TEXT's rule for EXP, SINH or COSH of a linear u times SIN or COS of a linear v, in any order, alone or times an
 * exact polynomial, by parts twice (exp-trig-integral-math.ts): EXP(u)·(S(x)·SIN(v) + C(x)·COS(v)) for EXP, and
 * COSH(u)·(…) + SINH(u)·(…) of the same shape for SINH and COSH. Pure: it only builds expressions with the writer it is
 * given.
 */

import { expTrigPolynomials, hyperbolicTrigPolynomials, type HyperbolicName, type TrigName, type WavePair } from "./exp-trig-integral-math";
import type { Fraction } from "./rational-math";
import type { RationalPolynomial } from "./rational-polynomial-math";
import { balancedSum, type ExactWriter } from "./symbolic-exact-writer";
import type { Expr } from "./symbolic-expression";
import { fractionExpr, written } from "./symbolic-integral-table";

export interface WaveProductTools {
  algebra: ExactWriter;
  polynomial: (p: RationalPolynomial) => Expr | null;
  slopeOf: (u: Expr) => Fraction | null;
  /** The factors not taken, multiplied, as an exact nonzero polynomial ([1] when none are left); else null. */
  rest: (varying: Expr[], taken: (k: number) => boolean) => RationalPolynomial | null;
}

type GrowthName = "EXP" | HyperbolicName;

interface LinearFactor<Name extends string> {
  name: Name;
  u: Expr;
  slope: Fraction;
}

interface WaveFactors {
  growth: LinearFactor<GrowthName>;
  wave: LinearFactor<TrigName>;
  p: RationalPolynomial;
}

export const callName = (node: Expr): string | null => (node.kind === "call" ? node.name.toUpperCase() : null);

export const isTrigName = (name: string | null): name is TrigName => name === "SIN" || name === "COS";

const isGrowthName = (name: string | null): name is GrowthName => name === "EXP" || name === "SINH" || name === "COSH";

/** name(u) of a linear u, for a name accepts takes; else null. */
function linearFactor<Name extends string>(
  tools: WaveProductTools,
  node: Expr | undefined,
  accepts: (name: string | null) => name is Name,
): LinearFactor<Name> | null {
  const name = node === undefined ? null : callName(node);
  const [u] = node?.kind === "call" && node.args.length === 1 ? node.args : [];
  const slope = u === undefined ? null : tools.slopeOf(u);
  return !accepts(name) || u === undefined || slope === null ? null : { name, u, slope };
}

/** One EXP, SINH or COSH and one SIN or COS of linear arguments among the factors, the rest an exact polynomial; else null. */
function waveFactorsOf(tools: WaveProductTools, varying: Expr[]): WaveFactors | null {
  const growths = varying.flatMap((node, k) => (isGrowthName(callName(node)) ? [k] : []));
  const waves = varying.flatMap((node, k) => (isTrigName(callName(node)) ? [k] : []));
  const [g] = growths;
  const [t] = waves;
  if (growths.length !== 1 || waves.length !== 1 || g === undefined || t === undefined) return null;
  const growth = linearFactor(tools, varying[g], isGrowthName);
  const wave = linearFactor(tools, varying[t], isTrigName);
  const p = tools.rest(varying, (k) => k === g || k === t);
  return growth === null || wave === null || p === null ? null : { growth, wave, p };
}

/** S(x)·SIN(v) + C(x)·COS(v), each part left out when its polynomial is 0; null past 10^15. */
function wavesExpr(tools: WaveProductTools, v: Expr, { sine, cosine }: WavePair): Expr | null {
  const { algebra } = tools;
  const parts = [
    { kind: "SIN", factor: sine },
    { kind: "COS", factor: cosine },
  ].filter(({ factor }) => factor.length > 0);
  const terms = parts.map(({ kind, factor }) => {
    const [constant] = factor;
    const scale = factor.length === 1 && constant !== undefined ? fractionExpr(algebra, constant) : tools.polynomial(factor);
    return scale === null ? null : algebra.multiply(scale, algebra.call(kind, v));
  });
  const known = terms.filter((term): term is Expr => term !== null);
  return known.length === terms.length && known.length > 0 ? balancedSum(algebra, known) : null;
}

/** COSH(u)·(…) + SINH(u)·(…), a part left out where both its polynomials are 0; null past 10^15. */
function hyperbolicWaves(tools: WaveProductTools, { growth, wave, p }: WaveFactors, hyperbolic: HyperbolicName): Expr | null {
  const parts = hyperbolicTrigPolynomials(p, growth.slope, wave.slope, wave.name, hyperbolic);
  if (parts === null || written(parts.norm) === null) return null;
  const { algebra } = tools;
  const pieces = [
    { kind: "COSH", pair: parts.cosh },
    { kind: "SINH", pair: parts.sinh },
  ].filter(({ pair }) => pair.sine.length > 0 || pair.cosine.length > 0);
  const terms = pieces.map(({ kind, pair }) => {
    const waves = wavesExpr(tools, wave.u, pair);
    return waves === null ? null : algebra.multiply(algebra.call(kind, growth.u), waves);
  });
  const known = terms.filter((term): term is Expr => term !== null);
  return known.length === terms.length && known.length > 0 ? balancedSum(algebra, known) : null;
}

/** ∫p·g(u)·SIN(v) or ∫p·g(u)·COS(v) for g among EXP, SINH and COSH, the factors in any order; else null. */
export function growthWaveProduct(tools: WaveProductTools, varying: Expr[]): Expr | null {
  const factors = waveFactorsOf(tools, varying);
  if (factors === null) return null;
  const { growth, wave, p } = factors;
  if (growth.name !== "EXP") return hyperbolicWaves(tools, factors, growth.name);
  const parts = expTrigPolynomials(p, growth.slope, wave.slope, wave.name);
  const waves = parts === null || written(parts.norm) === null ? null : wavesExpr(tools, wave.u, parts);
  return waves === null ? null : tools.algebra.multiply(tools.algebra.call("EXP", growth.u), waves);
}
