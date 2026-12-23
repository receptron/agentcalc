/**
 * scipy's SLSQP stops with status 6 ("Singular matrix C in LSQ subproblem") where a diagonal entry of the linearised
 * equalities' RQ factor is below machine epsilon in absolute size (lsei in slsqp.c), and with status 2 before that
 * where there are more equality rows than variables. The RQ factor here is LAPACK's dgerq2 (Householder reflectors
 * from the last row up), but its rounding is not any one BLAS's: a BLAS kernel's summation order moves a diagonal by
 * the factor's rounding, so scipy's own verdict near epsilon differs between builds. A diagonal within that rounding
 * of epsilon is counted as below it, so a row that might be singular gives an error rather than a converged point.
 * Pure.
 */

import { twoSum } from "./double-double-math";

/** sqrt(x² + y²) without overflow, as LAPACK's dlapy2. */
function hypotenuse(x: number, y: number): number {
  const larger = Math.max(Math.abs(x), Math.abs(y));
  const smaller = Math.min(Math.abs(x), Math.abs(y));
  return smaller === 0 || larger > Number.MAX_VALUE ? larger : larger * Math.sqrt(1 + (smaller / larger) ** 2);
}

// Blue's thresholds in reference dnrm2: entries between them are squared and summed as they are, without scaling.
const SMALLEST_UNSCALED = 2 ** -511;
const LARGEST_UNSCALED = 2 ** 486;

const isUnscaled = (value: number): boolean => value === 0 || (Math.abs(value) >= SMALLEST_UNSCALED && Math.abs(value) <= LARGEST_UNSCALED);

/** The Euclidean norm as reference dnrm2 takes it: the plain sum of squares where every entry is of ordinary size;
 *  scaled by the largest entry against overflow and underflow otherwise. */
function norm(values: readonly number[]): number {
  if (values.every(isUnscaled)) return Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
  const largest = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  if (largest === 0 || !Number.isFinite(largest)) return largest;
  return largest * Math.sqrt(values.reduce((sum, value) => sum + (value / largest) ** 2, 0));
}

/** share·‖values‖, the share applied to the largest entry first: finite where the norm itself passes the doubles. */
function sharedNorm(values: readonly number[], share: number): number {
  const largest = values.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  if (largest === 0 || !Number.isFinite(largest)) return share * largest;
  return share * largest * Math.sqrt(values.reduce((sum, value) => sum + (value / largest) ** 2, 0));
}

/** dlarfg on a row's first `length` entries, its last the diagonal: the reflector's tail v (its last entry 1 is
 *  implied), tau, and the diagonal it leaves. */
function reflector(row: readonly number[], length: number): { v: number[]; tau: number; diagonal: number; representable: boolean } {
  const alpha = row[length - 1] ?? 0;
  const tail = row.slice(0, length - 1);
  const tailNorm = norm(tail);
  if (tailNorm === 0) return { v: tail.map(() => 0), tau: 0, diagonal: alpha, representable: Number.isFinite(alpha) };
  const beta = -Math.sign(alpha || 1) * hypotenuse(alpha, tailNorm);
  const scale = 1 / (alpha - beta);
  // Past the largest double, α − β or β itself overflows: v rounds to 0 and τ to infinity, no orthogonal reflector.
  return { v: tail.map((value) => value * scale), tau: (beta - alpha) / beta, diagonal: beta, representable: Number.isFinite(alpha - beta) };
}

/** The weight a row above takes in the reflector (v, 1): at 0 the reflector leaves it exactly as it was. */
const reflectorWeight = (row: readonly number[], v: readonly number[]): number => [...v, 1].reduce((sum, value, j) => sum + (row[j] ?? 0) * value, 0);

/** A row above, with the reflector (v, 1) applied from the right on its first `length` entries, as dlarf (dgemv,
 *  then dger) does. */
function reflected(row: readonly number[], v: readonly number[], tau: number, length: number): number[] {
  const full = [...v, 1];
  const w = reflectorWeight(row, v);
  return row.map((value, j) => (j < length ? value + w * (-tau * (full[j] ?? 0)) : value));
}

interface RqFactor {
  reduced: number[][];
  diagonal: number[];
  rounded: boolean[];
  groups: number[];
  // Whether a reflector from below moved an entry the row's own reflector reads (at or left of its diagonal).
  spanMoved: boolean[];
  // The columns a reflector from below may have written with rounding, and the last column any of them read.
  written: Set<number>[];
  activeEnd: number[];
  // Whether every reflector was a finite orthogonal transformation.
  representable: boolean;
}

/** Whether a row's reflector is a signed swap: its diagonal entry 0 and one other entry, so v is ±1 there and τ is 1,
 *  and the row's own diagonal is that entry's size, exactly. */
function isSignedSwap(row: readonly number[], length: number, v: readonly number[], tau: number): boolean {
  const span = row.slice(0, length);
  const exactlyUnit = v.every((entry) => entry === 0 || Math.abs(entry) === 1);
  return span[length - 1] === 0 && span.filter((entry) => entry !== 0).length === 1 && tau === 1 && exactlyUnit;
}

/** Whether a signed swap moves a row above without rounding: the weight and the two entries it changes are exact sums
 *  (the products are by ±1). */
function isExactlySwapped(row: readonly number[], v: readonly number[], length: number): boolean {
  const column = v.findIndex((entry) => entry !== 0);
  const sign = v[column] ?? 0;
  const moved = (row[column] ?? 0) * sign;
  const pivot = row[length - 1] ?? 0;
  const [weight, weightError] = twoSum(moved, pivot);
  const exactSum = (p: number, q: number): boolean => Number.isFinite(p + q) && twoSum(p, q)[1] === 0;
  return Number.isFinite(weight) && weightError === 0 && exactSum(row[column] ?? 0, -weight * sign) && exactSum(pivot, -weight);
}

/** dgerq2's R for rows of at least as many entries as rows, from the last row up: each row as it stood when its own
 *  reflector was taken (its entries right of the diagonal are R's), the diagonal, and which rows any rounding reached
 *  (a reflector of its own, or one from below that moved it), and which rows had their reflector's span moved; a row no
 *  arithmetic touched is R exactly. */
function rqFactor(rows: readonly (readonly number[])[]): RqFactor {
  const columns = rows[0]?.length ?? 0;
  const work = rows.map((row) => [...row]);
  const rounded = rows.map(() => false);
  const spanMoved = rows.map(() => false);
  const written = rows.map(() => new Set<number>());
  const activeEnd = rows.map((_, at) => columns - rows.length + at);
  const diagonal: number[] = [];
  const health = { representable: true };
  work.forEach((_, fromEnd) => {
    const at = work.length - 1 - fromEnd;
    const length = columns - work.length + at + 1;
    const { v, tau, diagonal: entry, representable } = reflector(work[at] ?? [], length);
    health.representable &&= representable;
    diagonal.unshift(entry);
    if (tau === 0) return;
    const swap = isSignedSwap(work[at] ?? [], length, v, tau);
    rounded[at] ||= !swap;
    const reach = [...v, 1];
    work.slice(0, at).forEach((row, above) => {
      if (!row.some((entry, column) => entry !== 0 && (reach[column] ?? 0) !== 0)) return;
      // A weight that cancels to 0 here can round otherwise in a BLAS: the entries it would write are not exact.
      // A swap moving an entry that earlier rounding wrote carries that rounding into the prefix.
      const carriesRounding = reach.some((entry, column) => entry !== 0 && written[above]?.has(column));
      const exact = swap && !carriesRounding && isExactlySwapped(row, v, length);
      activeEnd[above] = Math.max(activeEnd[above] ?? 0, length - 1);
      const weight = reflectorWeight(row, v);
      if (weight !== 0) work[above] = reflected(row, v, tau, length);
      // dlarf scales the weight by τ before it updates the row: past the largest double that or an entry it writes
      // overflows, and scipy's reduction is no longer finite.
      health.representable &&= Number.isFinite(tau * weight) && (work[above] ?? []).every(Number.isFinite);
      if (exact) return;
      reach.forEach((entry, column) => entry !== 0 && written[above]?.add(column));
      rounded[above] = true;
      const ownDiagonal = columns - work.length + above;
      spanMoved[above] ||= reach.some((entry, column) => entry !== 0 && column <= ownDiagonal);
    });
  });
  return { reduced: work, diagonal, rounded, groups: rowGroups(rows), spanMoved, written, activeEnd, representable: health.representable };
}

// Each row's R is exact for the row moved by a few ε of its own size for each entry summed into it (a long row's small
// squares can each round away). A row's diagonal moves with the rounded rows below to first order by its weight on
// each, and to second order as their span turns, by as much as their moves divided through R's triangle.
const FACTOR_ROUNDING_SHARE = 64 * Number.EPSILON;
// θ overstates the span's actual turn by the share's margin over a reflector's rounding, so below this the turn's
// square moves a diagonal by less than a millionth of itself, and is left out.
const TURN_COUNTED = 0.01;
const ENTRY_ROUNDING_SHARE = Number.EPSILON;

/** R⁻¹ with column j times sizes[j], by back substitution from sizes[j]·eⱼ: a large row over a tiny pivot below keeps
 *  each entry finite where R⁻¹'s own would overflow. */
function sizedTriangleInverse(reduced: readonly (readonly number[])[], diagonal: readonly number[], sizes: readonly number[]): number[][] {
  const offset = (reduced[0]?.length ?? 0) - reduced.length;
  const entry = (row: number, column: number): number => (row === column ? (diagonal[row] ?? 0) : (reduced[row]?.[offset + column] ?? 0));
  const solveColumn = (unit: number): number[] => {
    const solved = diagonal.map(() => 0);
    diagonal.forEach((_, fromEnd) => {
      const row = diagonal.length - 1 - fromEnd;
      const carried = solved.reduce((sum, value, column) => (column > row ? sum + entry(row, column) * value : sum), 0);
      solved[row] = ((row === unit ? (sizes[unit] ?? 0) : 0) - carried) / (diagonal[row] ?? 0);
    });
    return solved;
  };
  const columns = diagonal.map((_, unit) => solveColumn(unit));
  return diagonal.map((_, row) => columns.map((column) => column[row] ?? 0));
}

/** Each row's group: rows that share a nonzero column, directly or through other rows. Only rows of one group can mix
 *  in the factor, so rounding in one group never reaches another's diagonals. */
function rowGroups(rows: readonly (readonly number[])[]): number[] {
  const groups = rows.map((_, index) => index);
  const offset = (rows[0]?.length ?? 0) - rows.length;
  // A row's reflector also writes its own diagonal column (the implicit 1 of v), whatever the row holds there.
  const reaches = (row: readonly number[], at: number, column: number): boolean => (row[column] ?? 0) !== 0 || column === offset + at;
  const shares = (a: readonly number[], aAt: number, b: readonly number[], bAt: number): boolean =>
    a.some((_, column) => reaches(a, aAt, column) && reaches(b, bAt, column));
  const merge = (from: number, to: number): void => groups.forEach((group, index) => (groups[index] = group === from ? to : group));
  rows.forEach((row, at) =>
    rows.slice(at + 1).forEach((other, step) => {
      const from = groups[at + 1 + step] ?? 0;
      const to = groups[at] ?? 0;
      if (from !== to && shares(row, at, other, at + 1 + step)) merge(from, to);
    }),
  );
  return groups;
}

/** The size below which row `at`'s diagonal counts as singular: epsilon, widened by the rounding of the row and of
 *  the rows below as weighted in it, and by the turn of their span. */
// Entries of the prefix no reflector wrote with rounding are exact, and the diagonal is at least their size.
function isExactlyLarge(prefix: readonly number[], written: ReadonlySet<number> | undefined, share: number): boolean {
  return norm(prefix.filter((_, column) => !written?.has(column))) * (1 - share) >= Number.EPSILON;
}

function singularBelow(rows: readonly (readonly number[])[], factor: RqFactor, sizedInverse: readonly (readonly number[])[], at: number): number {
  const { reduced, diagonal, rounded, groups, spanMoved, written, activeEnd } = factor;
  const offset = (reduced[0]?.length ?? 0) - reduced.length;
  const share = FACTOR_ROUNDING_SHARE + ENTRY_ROUNDING_SHARE * (rows[0]?.length ?? 0);
  // The row's reflector reads only entries no reflector from below moved, those at or left of its diagonal: its
  // diagonal is their own rounding alone.
  const prefix = (reduced[at] ?? []).slice(0, offset + at + 1);
  if (!spanMoved[at]) return Number.EPSILON + Math.max(sharedNorm(prefix, share), share * Number.EPSILON);
  if (isExactlyLarge(prefix, written[at], share)) return 0;
  const own = Math.max(sharedNorm((rows[at] ?? []).slice(0, (activeEnd[at] ?? 0) + 1), share), share * Number.EPSILON);
  const below = diagonal.map((_, index) => index).filter((index) => index > at);
  const roundedBelow = below.filter((j) => rounded[j] && groups[j] === groups[at]);
  const sizedColumn = (j: number): number[] => below.map((k) => sizedInverse[k]?.[j] ?? 0);
  const sizedWeight = (j: number): number => sizedColumn(j).reduce((sum, value, index) => sum + (reduced[at]?.[offset + (below[index] ?? 0)] ?? 0) * value, 0);
  const carried = roundedBelow.reduce((sum, j) => sum + Math.abs(sizedWeight(j)), 0);
  const turn = Math.min(
    1,
    roundedBelow.reduce((sum, j) => sum + norm(sizedColumn(j)), 0),
  );
  const firstOrder = (own + carried) * (turn >= TURN_COUNTED ? 1 + turn : 1);
  const turned = turn >= TURN_COUNTED ? Math.abs(diagonal[at] ?? 0) * turn * turn : 0;
  return Number.EPSILON + firstOrder + turned;
}

/** Whether there are more rows than variables (status 2), or some diagonal entry of the rows' RQ factor is below
 *  machine epsilon, or within the factor's rounding of it, or is not a number, or a reflector overflows (status 6;
 *  scipy goes on with the overflowed reflector to a singular least-squares factor, status 5). */
export function isEqualitySingular(rows: readonly (readonly number[])[]): boolean {
  if (rows.length > (rows[0]?.length ?? 0)) return true;
  const factor = rqFactor(rows);
  if (!factor.representable) return true;
  // Each column carries its row's size times the rounding share, applied before the products that could overflow.
  const share = FACTOR_ROUNDING_SHARE + ENTRY_ROUNDING_SHARE * (rows[0]?.length ?? 0);
  const sizedInverse = sizedTriangleInverse(
    factor.reduced,
    factor.diagonal,
    rows.map((row) => sharedNorm(row, share)),
  );
  return factor.diagonal.some((entry, at) => !(Math.abs(entry) >= singularBelow(rows, factor, sizedInverse, at)));
}

/** One reflector of dgerq2 applied to a row by dlarf: undefined where τ times the weight, or an entry written, passes
 *  the largest double. */
function reflectedFinitely(row: readonly number[], v: readonly number[], tau: number, length: number): number[] | undefined {
  const weight = reflectorWeight(row, v);
  if (weight === 0) return [...row];
  if (!Number.isFinite(tau * weight)) return undefined;
  const moved = reflected(row, v, tau, length);
  return moved.every(Number.isFinite) ? moved : undefined;
}

/** Whether scipy's reduction by the equalities' reflectors (lsei's dormr2 on the inequality rows) overflows on some
 *  inequality row, though every equality reflector is finite. */
export function isInequalityReductionUnrepresentable(equalities: readonly (readonly number[])[], inequalities: readonly (readonly number[])[]): boolean {
  const columns = equalities[0]?.length ?? 0;
  const work = equalities.map((row) => [...row]);
  const others: (number[] | undefined)[] = inequalities.map((row) => [...row]);
  work.forEach((_, fromEnd) => {
    const at = work.length - 1 - fromEnd;
    const length = columns - work.length + at + 1;
    const { v, tau } = reflector(work[at] ?? [], length);
    if (tau === 0) return;
    work.slice(0, at).forEach((row, above) => (work[above] = reflectedFinitely(row, v, tau, length) ?? row));
    others.forEach((row, index) => (others[index] = row && reflectedFinitely(row, v, tau, length)));
  });
  return others.some((row) => row === undefined);
}

/** Whether lsei's dtrsv, solving R·y = d column by column from the last, forms a product or a running entry past the
 *  largest double: the equalities' values `d` set against rows whose reflectors are finite (status 6 in scipy). */
export function isEqualitySolveUnrepresentable(rows: readonly (readonly number[])[], values: readonly number[]): boolean {
  if (rows.length === 0 || rows.length > (rows[0]?.length ?? 0)) return false;
  const { reduced, diagonal, representable } = rqFactor(rows);
  if (!representable) return false;
  const offset = (reduced[0]?.length ?? 0) - reduced.length;
  const solved = values.map((value) => value);
  return diagonal.some((_, fromEnd) => {
    const column = diagonal.length - 1 - fromEnd;
    solved[column] = (solved[column] ?? 0) / (diagonal[column] ?? 0);
    if (!Number.isFinite(solved[column])) return true;
    return solved.slice(0, column).some((entry, row) => {
      const product = (solved[column] ?? 0) * (reduced[row]?.[offset + column] ?? 0);
      solved[row] = entry - product;
      return !Number.isFinite(product) || !Number.isFinite(solved[row]);
    });
  });
}
