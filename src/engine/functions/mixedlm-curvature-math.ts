/**
 * The derivatives of MixedLM's profile log-likelihood over θ, the lower-triangle entries of Ψ (an
 * off-diagonal entry standing for both of its places), each group's dV/dθ_a being D_a = Z E_a Zᵀ. With W =
 * V⁻¹, r the residuals at β̂, u = Wr, qf = Σ rᵀWr, A = Σ XᵀWX and fac the scale's degrees of freedom:
 *   ∂ℓ/∂θ_a = −½ Σ tr(W D_a) − ½ fac q_a / qf − ½ tr(A⁻¹A_a) [REML]
 *   ∂²ℓ/∂θ_a∂θ_b = ½ Σ tr(W D_b W D_a) − ½ fac (q_ab / qf − q_a q_b / qf²) − ½ (tr(A⁻¹A_ab) − tr(A⁻¹A_a A⁻¹A_b)) [REML]
 * with q_a = −Σ uᵀD_a u, q_ab = 2 Σ (D_b u)ᵀ W (D_a u), A_a = −Σ (WX)ᵀD_a(WX), A_ab = Σ P_bᵀWP_a + P_aᵀWP_b
 * (P_a = D_a WX). The (β, β) block is −fac A / qf and the (θ, β) block −fac Σ (WX)ᵀD_a u / qf: together the
 * Hessian statsmodels' MixedLM.hessian answers. Pure.
 */

import { dot, transpose } from "./linear-algebra-math";
import { type Matrix } from "./matrix-math";
import { scaleDegrees, residuals, type MixedDesign, type Profile } from "./mixedlm-likelihood-math";

/** The gradient and Hessian over θ, and the full Hessian over (β, θ). */
export interface Curvature {
  gradient: number[];
  hessian: Matrix;
  full: Matrix;
}

/** The sums over the groups the derivatives are made of. */
interface Sums {
  traces: number[];
  traceProducts: Matrix;
  quadratics: number[];
  quadraticProducts: Matrix;
  informations: Matrix[];
  informationProducts: Matrix[][];
  crosses: Matrix;
}

const zeros = (rows: number, cols: number): Matrix => Array.from({ length: rows }, () => Array.from({ length: cols }, () => 0));
const added = (left: Matrix, right: Matrix): Matrix => left.map((row, i) => row.map((value, j) => value + (right[i]?.[j] ?? 0)));
const product = (left: Matrix, right: Matrix): Matrix => left.map((row) => transpose(right).map((column) => dot(row, column)));
const times = (matrix: Matrix, vector: readonly number[]): number[] => matrix.map((row) => dot(row, vector));
const traceOf = (matrix: Matrix): number => matrix.reduce((sum, row, i) => sum + (row[i] ?? 0), 0);

/** The lower-triangle positions (i, j), j ≤ i, row by row: θ's order, as statsmodels packs cov_re. */
export const lowerPairs = (size: number): [number, number][] =>
  Array.from({ length: size }, (_, i) => Array.from({ length: i + 1 }, (_cell, j): [number, number] => [i, j])).flat();

/** D_a = Z E_a Zᵀ for the pair (i, j). */
function derivativeOf(zs: Matrix, [i, j]: [number, number]): Matrix {
  return zs.map((left) => zs.map((right) => (left[i] ?? 0) * (right[j] ?? 0) + (i === j ? 0 : (left[j] ?? 0) * (right[i] ?? 0))));
}

/** One group's share of the sums. */
function groupSums(piece: Profile["pieces"][number], beta: readonly number[], pairs: readonly [number, number][]): Sums {
  const w = piece.vInverse;
  const u = times(w, residuals(piece, beta));
  const wx = product(w, piece.xs);
  const ds = pairs.map((pair) => derivativeOf(piece.zs, pair));
  const wds = ds.map((d) => product(w, d));
  const dus = ds.map((d) => times(d, u));
  const ps = ds.map((d) => product(d, wx));
  const wxT = transpose(wx);
  return {
    traces: wds.map(traceOf),
    traceProducts: wds.map((wda) => wds.map((wdb) => traceOf(product(wdb, wda)))),
    quadratics: dus.map((du) => -dot(u, du)),
    quadraticProducts: dus.map((dua) => dus.map((dub) => 2 * dot(dub, times(w, dua)))),
    informations: ps.map((p) => product(wxT, p).map((row) => row.map((value) => -value))),
    informationProducts: ps.map((pa) => ps.map((pb) => added(product(transpose(pb), product(w, pa)), product(transpose(pa), product(w, pb))))),
    crosses: dus.map((du) => times(wxT, du)),
  };
}

function addSums(left: Sums, right: Sums): Sums {
  return {
    traces: left.traces.map((value, a) => value + (right.traces[a] ?? 0)),
    traceProducts: added(left.traceProducts, right.traceProducts),
    quadratics: left.quadratics.map((value, a) => value + (right.quadratics[a] ?? 0)),
    quadraticProducts: added(left.quadraticProducts, right.quadraticProducts),
    informations: left.informations.map((matrix, a) => added(matrix, right.informations[a] ?? [])),
    informationProducts: left.informationProducts.map((row, a) => row.map((matrix, b) => added(matrix, right.informationProducts[a]?.[b] ?? []))),
    crosses: added(left.crosses, right.crosses),
  };
}

function emptySums(count: number, width: number): Sums {
  return {
    traces: Array.from({ length: count }, () => 0),
    traceProducts: zeros(count, count),
    quadratics: Array.from({ length: count }, () => 0),
    quadraticProducts: zeros(count, count),
    informations: Array.from({ length: count }, () => zeros(width, width)),
    informationProducts: Array.from({ length: count }, () => Array.from({ length: count }, () => zeros(width, width))),
    crosses: zeros(count, width),
  };
}

/** The restricted likelihood's terms in A: tr(A⁻¹A_a) and tr(A⁻¹A_ab) − tr(A⁻¹A_a A⁻¹A_b); zero under ML. */
function restrictedTerms(sums: Sums, informationInverse: Matrix, reml: boolean): { first: number[]; second: Matrix } {
  const count = sums.traces.length;
  if (!reml) return { first: Array.from({ length: count }, () => 0), second: zeros(count, count) };
  const scaled = sums.informations.map((matrix) => product(informationInverse, matrix));
  return {
    first: scaled.map(traceOf),
    second: scaled.map((sa, a) =>
      scaled.map((sb, b) => traceOf(product(informationInverse, sums.informationProducts[a]?.[b] ?? [])) - traceOf(product(sa, sb))),
    ),
  };
}

/** The curvature of the profile at Ψ of `size` random effects, A⁻¹ given. */
export function curvatureAt(design: MixedDesign, profile: Profile, informationInverse: Matrix, size: number): Curvature {
  const pairs = lowerPairs(size);
  const width = design.xs[0]?.length ?? 0;
  const sums = profile.pieces.map((piece) => groupSums(piece, profile.beta, pairs)).reduce(addSums, emptySums(pairs.length, width));
  const [fac, qf] = [scaleDegrees(design), profile.quadratic];
  const restricted = restrictedTerms(sums, informationInverse, design.reml);
  const gradient = sums.traces.map((trace, a) => -trace / 2 - (fac * (sums.quadratics[a] ?? 0)) / qf / 2 - (restricted.first[a] ?? 0) / 2);
  const hessian = sums.traceProducts.map((row, a) =>
    row.map((trace, b) => {
      const quadratic = (sums.quadraticProducts[a]?.[b] ?? 0) / qf - ((sums.quadratics[a] ?? 0) * (sums.quadratics[b] ?? 0)) / qf ** 2;
      return trace / 2 - (fac * quadratic) / 2 - (restricted.second[a]?.[b] ?? 0) / 2;
    }),
  );
  const fixed = profile.information.map((row) => row.map((value) => (-fac * value) / qf));
  const crosses = sums.crosses.map((row) => row.map((value) => (-fac * value) / qf));
  const full = [...fixed.map((row, i) => row.concat(crosses.map((cross) => cross[i] ?? 0))), ...crosses.map((cross, a) => cross.concat(hessian[a] ?? []))];
  return { gradient, hessian, full };
}
