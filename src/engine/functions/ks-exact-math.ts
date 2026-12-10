/**
 * Two exact ways to P(Dₙ ≤ d) for the two-sided one-sample Kolmogorov-Smirnov statistic, ported from
 * scipy/stats/_ksstats.py: Durbin's matrix as Marsaglia, Tsang and Wang compute it (`_kolmogn_DMTW`)
 * and Pomeranz's recursion (`_kolmogn_Pomeranz`). Both keep their numbers in range by rescaling with
 * 2^±128 and carry the power of two aside, as scipy does.
 */

const SCALE_EXPONENT = 128;
const SCALE_UP = 2 ** SCALE_EXPONENT;
const SCALE_DOWN = 2 ** -SCALE_EXPONENT;

type Matrix = number[][];

const identity = (size: number): Matrix =>
  Array.from({ length: size }, (_row, row) => Array.from({ length: size }, (_column, column) => (row === column ? 1 : 0)));

/** t₀ = 1, tₘ = next(tₘ₋₁, m), for m below `count`. */
function recurrence(count: number, next: (previous: number, m: number) => number): number[] {
  const terms = [1];
  Array.from({ length: Math.max(count - 1, 0) }, (_term, at) => at + 1).forEach((m) => terms.push(next(terms[m - 1] ?? 1, m)));
  return terms.slice(0, count);
}

function product(left: Matrix, right: Matrix): Matrix {
  const size = left.length;
  return left.map((row) => Array.from({ length: size }, (_, column) => row.reduce((sum, value, at) => sum + value * (right[at]?.[column] ?? 0), 0)));
}

/** Durbin's m × m matrix H for k = ⌈nd⌉, h = k − nd, m = 2k − 1. */
function durbinMatrix(k: number, h: number): Matrix {
  const m = 2 * k - 1;
  const factorials = recurrence(m + 1, (previous, j) => previous / j);
  const firstColumn = Array.from({ length: m }, (_, j) => (1 - h ** (j + 1)) * (factorials[j + 1] ?? 0));
  firstColumn[m - 1] = (1 + Math.max(2 * h - 1, 0) ** m - 2 * h ** m) * (factorials[m] ?? 0);
  return Array.from({ length: m }, (_row, row) =>
    Array.from({ length: m }, (_column, column) => {
      if (row === m - 1) return firstColumn[m - 1 - column] ?? 0;
      if (column === 0) return firstColumn[row] ?? 0;
      return row - column + 1 >= 0 ? (factorials[row - column + 1] ?? 0) : 0;
    }),
  );
}

/** Hⁿ by squaring, H rescaled by 2⁻¹²⁸ whenever its centre grows past 2¹²⁸; the power of two set aside. */
function scaledPower(matrix: Matrix, n: number, centre: number): { power: Matrix; exponent: number } {
  const state = { power: identity(matrix.length), base: matrix, exponent: 0, baseExponent: 0, left: n };
  while (state.left > 0) {
    if (state.left % 2 === 1) {
      state.power = product(state.power, state.base);
      state.exponent += state.baseExponent;
    }
    state.base = product(state.base, state.base);
    state.baseExponent *= 2;
    if (Math.abs(state.base[centre]?.[centre] ?? 0) > SCALE_UP) {
      state.base = state.base.map((row) => row.map((value) => value / SCALE_UP));
      state.baseExponent += SCALE_EXPONENT;
    }
    state.left = Math.floor(state.left / 2);
  }
  return { power: state.power, exponent: state.exponent };
}

/** P(Dₙ ≤ d) from the centre of Hⁿ times n!/nⁿ, as `_kolmogn_DMTW`. */
export function durbinCdf(n: number, d: number): number {
  if (d >= 1) return 1;
  if (n * d <= 0.5) return 0;
  const k = Math.ceil(n * d);
  const { power, exponent } = scaledPower(durbinMatrix(k, k - n * d), n, k - 1);
  const state = { p: power[k - 1]?.[k - 1] ?? 0, exponent };
  for (let i = 1; i <= n; i += 1) {
    state.p = (i * state.p) / n;
    if (Math.abs(state.p) < SCALE_DOWN) {
      state.p *= SCALE_UP;
      state.exponent -= SCALE_EXPONENT;
    }
  }
  return state.exponent === 0 ? state.p : state.p * 2 ** state.exponent;
}

// ---------------------------------------------------------------- Pomeranz

interface PomeranzShape {
  n: number;
  whole: number;
  ceilFraction: number;
  roundFraction: number;
}

/** The columns row i of Pomeranz's recursion keeps, as `_pomeranz_compute_j1j2`. */
function rowSpan(i: number, { n, whole, ceilFraction, roundFraction }: PomeranzShape): [number, number] {
  const [half, odd] = [Math.floor((i + 1) / 2), (i + 1) % 2 === 0];
  const ends = (): [number, number] => {
    if (i === 0) return [-whole - ceilFraction - 1, whole + ceilFraction - 1];
    if (!odd) return [half - 1 - whole - 1, half + whole + roundFraction - 1];
    if (half === n + 1) return [n - whole - ceilFraction - 1, n + whole + ceilFraction - 1];
    return [half - 1 - whole - roundFraction - 1, half + whole - 1 + ceilFraction - 1];
  };
  const [first, last] = ends();
  return [Math.max(first + 2, 0), Math.min(last, n)];
}

/** (step/n)^m / m! for m below `count`. */
const scaledPowers = (step: number, count: number): number[] => recurrence(count, (previous, m) => (previous * step) / m);

/** The next row: the convolution of the kept part of `previous` with `powers`, the columns the row keeps. */
function nextRow(previous: number[], previousStart: number, from: number, span: [number, number], powers: number[]): number[] {
  const length = span[1] - from + 1;
  const row = Array.from({ length: previous.length }, () => 0);
  if (length <= 0) return row;
  Array.from({ length: span[1] - span[0] + 1 }, (_, offset) => span[0] - from + offset).forEach((at, offset) => {
    const terms = Array.from({ length: at + 1 }, (_, q) => q).filter((q) => q < length && at - q < length);
    row[offset] = terms.reduce((sum, q) => sum + (previous[from - previousStart + q] ?? 0) * (powers[at - q] ?? 0), 0);
  });
  return row;
}

/** Row i's powers: g/n for the first and last rows, then 2g/n and (1 − 2g)/n in turn, as scipy picks them. */
function powersOf(i: number, n: number, fraction: number, count: number): number[] {
  const gap = Math.min(fraction, 1 - fraction);
  if (i === 1 || i === 2 * n + 1) return scaledPowers(gap / n, count);
  return scaledPowers(i % 2 === 1 ? (2 * gap) / n : (1 - 2 * gap) / n, count);
}

/** The recursion's last row and where it starts, its numbers kept above 2⁻¹²⁸ and the power of two set aside. */
function pomeranzRows(shape: PomeranzShape, fraction: number): { row: number[]; start: number; exponent: number } {
  const count = 2 * (shape.whole + 1);
  const state = { row: Array.from({ length: count }, (_, at): number => (at === 0 ? 1 : 0)), start: 0, exponent: 0, span: rowSpan(0, shape) };
  for (let i = 1; i < 2 * shape.n + 2; i += 1) {
    const from = state.span[0];
    state.span = rowSpan(i, shape);
    const row = nextRow(state.row, state.start, from, state.span, powersOf(i, shape.n, fraction, count));
    const largest = row.reduce((most, value) => Math.max(most, value), -Infinity);
    const rescale = largest > 0 && largest < SCALE_DOWN;
    if (state.span[1] - from + 1 > 0) state.start += state.span[0] - from;
    state.row = rescale ? row.map((value) => value * SCALE_UP) : row;
    state.exponent -= rescale ? SCALE_EXPONENT : 0;
  }
  return state;
}

/** P(Dₙ ≤ d) by Pomeranz's recursion, as `_kolmogn_Pomeranz`. */
export function pomeranzCdf(n: number, d: number): number {
  const t = n * d;
  const whole = Math.floor(t);
  const fraction = t - whole;
  const shape = { n, whole, ceilFraction: fraction > 0 ? 1 : 0, roundFraction: fraction > 0.5 ? 1 : 0 };
  const { row, start, exponent } = pomeranzRows(shape, fraction);
  const state = { answer: row[n - start] ?? 0, exponent };
  for (let m = 1; m <= n; m += 1) {
    if (Math.abs(state.answer) > SCALE_UP) {
      state.answer *= SCALE_DOWN;
      state.exponent += SCALE_EXPONENT;
    }
    state.answer *= m;
  }
  return state.exponent === 0 ? state.answer : state.answer * 2 ** state.exponent;
}
