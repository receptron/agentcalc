/**
 * PADJUST's rules: p-values adjusted for multiple comparisons as statsmodels' `multipletests`
 * computes them, in its arithmetic. Pure.
 */

export type AdjustMethod = "bonferroni" | "sidak" | "holm" | "holm-sidak" | "simes-hochberg" | "hommel" | "bh" | "by" | "tsbh";

const METHODS: ReadonlyMap<string, AdjustMethod> = new Map([
  ["bonferroni", "bonferroni"],
  ["sidak", "sidak"],
  ["holm", "holm"],
  ["holm-sidak", "holm-sidak"],
  ["simes-hochberg", "simes-hochberg"],
  ["hochberg", "simes-hochberg"],
  ["hommel", "hommel"],
  ["bh", "bh"],
  ["fdr_bh", "bh"],
  ["by", "by"],
  ["fdr_by", "by"],
  ["fdr_tsbh", "tsbh"],
]);

/** Every name a method may be given by, in lower case. */
export const ADJUST_METHOD_NAMES: readonly string[] = [...METHODS.keys()];

export const DEFAULT_METHOD: AdjustMethod = "holm";

/** statsmodels' default alpha, which only the two-stage method's adjusted values depend on. */
export const DEFAULT_ALPHA = 0.05;

/** The method a name gives, in any case, or null for a name that is none. */
export const adjustMethod = (name: string): AdjustMethod | null => METHODS.get(name.toLowerCase()) ?? null;

const capped = (value: number): number => Math.min(value, 1);

/** Each value replaced by the extreme `pick` finds among it and those before it. */
function running(values: readonly number[], pick: (left: number, right: number) => number): number[] {
  const state = { extreme: Number.NaN };
  return values.map((value) => {
    state.extreme = Number.isNaN(state.extreme) ? value : pick(state.extreme, value);
    return state.extreme;
  });
}

/** Each value raised to the largest at or before it. */
const runningMaximum = (values: readonly number[]): number[] => running(values, Math.max);

/** Each value lowered to the smallest at or after it. */
const runningMinimumFromEnd = (values: readonly number[]): number[] => running(values.toReversed(), Math.min).toReversed();

/** Šidák's family-wise p for one p-value among `tests`: 1 − (1 − p)^tests, as statsmodels writes it. */
const sidak = (p: number, tests: number): number => -Math.expm1(tests * Math.log1p(-p));

/** How many tests remain from 0-based rank `index` of the sorted p-values to the end. */
const remaining = (sorted: readonly number[], index: number): number => sorted.length - index;

/** Holm over p-values sorted ascending: (m − i)·p(i) for 0-based i, made non-decreasing. */
const holmSorted = (sorted: readonly number[]): number[] => runningMaximum(sorted.map((p, index) => p * remaining(sorted, index)));

/** Holm-Šidák: Šidák over the m − i tests left, made non-decreasing. */
const holmSidakSorted = (sorted: readonly number[]): number[] => runningMaximum(sorted.map((p, index) => sidak(p, remaining(sorted, index))));

/** Simes-Hochberg: (m − i)·p(i), made non-decreasing from the end. */
const hochbergSorted = (sorted: readonly number[]): number[] => runningMinimumFromEnd(sorted.map((p, index) => remaining(sorted, index) * p));

/** Benjamini-Hochberg's raw values p(i) / ((i + 1)/m), divided further by `scale`, made non-decreasing from the end. */
const stepUpSorted = (sorted: readonly number[], scale: number): number[] =>
  runningMinimumFromEnd(sorted.map((p, index) => p / ((index + 1) / sorted.length / scale)));

const bhSorted = (sorted: readonly number[]): number[] => stepUpSorted(sorted, 1);

/** Benjamini-Yekutieli: Benjamini-Hochberg scaled by the harmonic sum 1 + 1/2 + … + 1/m. */
const bySorted = (sorted: readonly number[]): number[] =>
  stepUpSorted(
    sorted,
    sorted.reduce((sum, _, index) => sum + 1 / (index + 1), 0),
  );

/** How many sorted p-values Benjamini-Hochberg rejects at alpha: the largest k with p(k) ≤ (k/m)·alpha. */
const bhRejections = (sorted: readonly number[], alpha: number): number =>
  sorted.reduce((count, p, index) => (p <= ((index + 1) / sorted.length) * alpha ? index + 1 : count), 0);

/** The two-stage Benjamini-Hochberg: BH scaled by the share m₀/m of tests the first stage at alpha leaves standing. */
function twoStageSorted(sorted: readonly number[], alpha: number): number[] {
  const bh = bhSorted(sorted).map(capped);
  const rejected = bhRejections(sorted, alpha);
  if (rejected === 0 || rejected === sorted.length) return bh;
  const share = (sorted.length - rejected) / sorted.length;
  return bh.map((value) => value * share);
}

/** The smallest of m·p / j over the last m sorted p-values (j = 1 … m): Simes' p for that subset. */
const simesOfLast = (sorted: readonly number[], size: number): number =>
  sorted.slice(sorted.length - size).reduce((smallest, p, index) => Math.min(smallest, (size * p) / (index + 1)), Number.POSITIVE_INFINITY);

/** Hommel's closed procedure, as statsmodels loops it from the whole family down to pairs. */
function hommelSorted(sorted: readonly number[]): number[] {
  const sizes = Array.from({ length: Math.max(sorted.length - 1, 0) }, (_, index) => sorted.length - index);
  return sizes.reduce<number[]>((adjusted, size) => {
    const simes = simesOfLast(sorted, size);
    const firstOfLast = sorted.length - size;
    return adjusted.map((value, index) => Math.max(value, index >= firstOfLast ? simes : Math.min(size * (sorted[index] ?? 0), simes)));
  }, sorted.slice());
}

/** The step-wise adjustment, worked on the p-values in ascending order and put back in theirs. */
function stepwise(pValues: readonly number[], adjustSorted: (sorted: readonly number[]) => number[]): number[] {
  const order = pValues.map((_, index) => index).toSorted((left, right) => (pValues[left] ?? 0) - (pValues[right] ?? 0));
  const adjusted = adjustSorted(order.map((index) => pValues[index] ?? 0));
  const rankOf = new Map(order.map((index, rank) => [index, rank]));
  return pValues.map((_, index) => adjusted[rankOf.get(index) ?? 0] ?? 0);
}

const SORTED_RULES: Readonly<Record<Exclude<AdjustMethod, "bonferroni" | "sidak" | "tsbh">, (sorted: readonly number[]) => number[]>> = {
  holm: holmSorted,
  "holm-sidak": holmSidakSorted,
  "simes-hochberg": hochbergSorted,
  hommel: hommelSorted,
  bh: bhSorted,
  by: bySorted,
};

/** PADJUST: each p-value adjusted for there being as many tests as p-values, capped at 1; alpha matters only to the two-stage method. */
export function adjustedPValues(pValues: readonly number[], method: AdjustMethod, alpha: number = DEFAULT_ALPHA): number[] {
  if (method === "bonferroni") return pValues.map((p) => capped(p * pValues.length));
  if (method === "sidak") return pValues.map((p) => capped(sidak(p, pValues.length)));
  if (method === "tsbh") return stepwise(pValues, (sorted) => twoStageSorted(sorted, alpha));
  return stepwise(pValues, SORTED_RULES[method]).map(capped);
}
