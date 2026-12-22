/**
 * LMOMENTS: the sample L-moments of a sample as scipy.stats.lmoment defines them, λₖ₊₁ = Σᵣ p*ₖᵣ bᵣ over the
 * probability-weighted moments bᵣ = (1/n) Σⱼ C(j, r)/C(n − 1, r) x₍ⱼ₎ of the sorted sample (j from 0); from the third
 * on, divided by λ₂ when standardized (the L-moment ratios). Pure.
 *
 * Summed as written, the alternating binomial weights cancel away the higher orders' digits; the same sum is taken
 * here as (1/n) Σⱼ (−1)ᵏ Qₖ(j) x₍ⱼ₎, Qₖ the discrete Legendre (Hahn) polynomials from their three-term recurrence,
 * over the sample shifted and scaled into [0, 1] (or [−1, 1] where its range overflows), so that a shift or a scale
 * of the sample cannot overflow or cancel.
 */

import { compensatedSum } from "./multivariate-sample-math";
import { numpyMean, numpySum } from "./numpy-sum";

/** Q₀ … Q_{count−1} at j = 0 … last (Hahn polynomials with α = β = 0, Q₀ = 1, Q₁ = 1 − 2j/last). */
function hahnRows(last: number, count: number): number[][] {
  const positions = Array.from({ length: last + 1 }, (_, j) => j);
  const rows = [positions.map(() => 1)];
  if (count > 1 && last > 0) rows.push(positions.map((j) => 1 - (2 * j) / last));
  const steps = Math.max(0, Math.min(count, last + 1) - 2);
  Array.from({ length: steps }, (_, i) => i + 1).forEach((k) => {
    const up = ((k + 1) * (last - k)) / (2 * (2 * k + 1));
    const down = (k * (k + last + 1)) / (2 * (2 * k + 1));
    const [previous = [], current = []] = [rows[k - 1], rows[k]];
    rows.push(positions.map((j) => ((up + down - j) * (current[j] ?? 0) - down * (previous[j] ?? 0)) / up));
  });
  return rows;
}

/** The frame the sample is scaled into: from its least value over its range, or, where the range overflows, from
 *  its centre over its half range; the unit is what raw L-moments are multiplied back by. */
function frameOf(first: number, last: number): { origin: number; unit: number } {
  const range = last - first;
  return Number.isFinite(range) ? { origin: first, unit: range } : { origin: first / 2 + last / 2, unit: last / 2 - first / 2 };
}

/** λ₁: the sample's own mean (scipy's b₀) where its sum is finite, else the frame's origin plus the compensated mean
 *  of the offsets from it. */
function meanOf(sorted: readonly number[], origin: number): number {
  const n = sorted.length;
  const sum = numpySum(sorted);
  return Number.isFinite(sum) ? sum / n : origin + compensatedSum(sorted.map((value) => (value - origin) / n));
}

/** The L-moments of a sorted sample that is not constant, in the frame's units, with the unit and λ₁. */
function scaledMoments(sorted: readonly number[], count: number): { scaled: number[]; unit: number; mean: number } {
  const { origin, unit } = frameOf(sorted[0] ?? 0, sorted[sorted.length - 1] ?? 0);
  const scaled = sorted.map((value) => (value - origin) / unit);
  const moments = hahnRows(sorted.length - 1, count).map((weights, k) => (-1) ** k * numpyMean(scaled.map((z, j) => z * (weights[j] ?? 0))));
  return { scaled: moments, unit, mean: meanOf(sorted, origin) };
}

/** A sample's first `count` L-moments, ratios over λ₂ taken in scaled units so that the scale cannot overflow them. */
function momentsOf(sorted: readonly number[], count: number, standardize: boolean): number[] {
  const [first = 0, last = 0] = [sorted[0], sorted[sorted.length - 1]];
  if (first === last) return [first, ...Array.from({ length: count - 1 }, (_, k) => (standardize && k >= 1 ? Number.NaN : 0))];
  const { scaled, unit, mean } = scaledMoments(sorted, count);
  return scaled.map((moment, k) => {
    if (k === 0) return mean;
    return standardize && k >= 2 ? moment / (scaled[1] ?? 0) : unit * moment;
  });
}

/** The first `count` L-moments (ratios from the third when `standardize`); an order past the sample's size is NaN, as
 *  scipy answers it, and a constant sample's higher L-moments are 0 (their ratios 0/0, NaN). */
export function lMoments(values: readonly number[], count: number, standardize: boolean): number[] {
  const sorted = values.toSorted((a, b) => a - b);
  const moments = momentsOf(sorted, count, standardize);
  return Array.from({ length: count }, (_, k) => (k < sorted.length ? (moments[k] ?? Number.NaN) : Number.NaN));
}
