/**
 * LFILTER and FILTFILT: scipy.signal's lfilter and sosfilt (direct form II transposed, in scipy's order
 * of operations), and filtfilt and sosfiltfilt with their defaults: the series extended at each end by
 * its odd reflection, run forward from the steady state of its first value, then backward from that of
 * the last, and the extension cut off. Pure.
 */

import { NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

/** One filter: numerator b and denominator a, or a cascade of second-order sections (rows of b₀ b₁ b₂ 1 a₁ a₂). */
export type DigitalFilter = { b: number[]; a: number[] } | { sections: number[][] };

const SECTION_WIDTH = 6;
const PAD_TAPS = 3;

const sumOf = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);
const at = (values: readonly number[], index: number): number => values[index] ?? 0;
const padTo = (values: readonly number[], length: number): number[] => [...values, ...Array.from({ length: length - values.length }, () => 0)];

/** b and a divided by a₀ and padded to one length; null when a₀ is 0, as lfilter refuses it. */
function normalised(b: readonly number[], a: readonly number[]): { b: number[]; a: number[] } | null {
  const leading = at(a, 0);
  if (leading === 0 || a.length === 0 || b.length === 0) return null;
  const length = Math.max(a.length, b.length);
  return { b: padTo(b, length).map((value) => value / leading), a: padTo(a, length).map((value) => value / leading) };
}

/** lfilter's direct form II transposed run from state `state` (length one less than b), as scipy orders its sums. */
function directForm(b: readonly number[], a: readonly number[], x: readonly number[], initial: readonly number[]): number[] {
  const state = [...initial];
  return x.map((value) => {
    const y = at(state, 0) + at(b, 0) * value;
    state.forEach((_, n) => {
      state[n] = n + 1 < state.length ? at(state, n + 1) + value * at(b, n + 1) - y * at(a, n + 1) : value * at(b, n + 1) - y * at(a, n + 1);
    });
    return y;
  });
}

/** sosfilt's run through every section in turn, each from its own two-value state. */
function sectionsRun(sections: readonly number[][], x: readonly number[], initial: readonly number[][]): number[] {
  return sections.reduce<number[]>(
    (input, row, s) => {
      const [b0 = 0, b1 = 0, b2 = 0, , a1 = 0, a2 = 0] = row;
      const state = [at(initial[s] ?? [], 0), at(initial[s] ?? [], 1)];
      return input.map((value) => {
        const y = b0 * value + at(state, 0);
        state[0] = b1 * value - a1 * y + at(state, 1);
        state[1] = b2 * value - a2 * y;
        return y;
      });
    },
    [...x],
  );
}

const validSections = (sections: readonly number[][]): boolean => sections.length > 0 && sections.every((row) => row.length === SECTION_WIDTH && row[3] === 1);

/** LFILTER: the filter run from rest; #NUM! for a₀ = 0 or sections whose a₀ is not 1. */
export function runFilter(filter: DigitalFilter, x: readonly number[]): number[] | SpreadsheetError {
  if ("sections" in filter) return validSections(filter.sections) ? sectionsRun(filter.sections, x, []) : NUM_ERROR;
  const coefficients = normalised(filter.b, filter.a);
  if (coefficients === null) return NUM_ERROR;
  return directForm(
    coefficients.b,
    coefficients.a,
    x,
    Array.from({ length: coefficients.b.length - 1 }, () => 0),
  );
}

/** lfilter_zi: the state at which a unit step passes through unchanged; null for a pole at z = 1. */
export function steadyState(b: readonly number[], a: readonly number[]): number[] | null {
  const coefficients = normalised(b, a);
  if (coefficients === null || sumOf(coefficients.a) === 0) return null;
  const level = sumOf(coefficients.b) / sumOf(coefficients.a);
  const excess = coefficients.b.map((value, i) => value - level * at(coefficients.a, i));
  return excess.map((_, i) => sumOf(excess.slice(i))).slice(1);
}

/** sosfilt_zi: each section's steady state, scaled by the gain of the sections before it. */
function sectionsSteadyState(sections: readonly number[][]): number[][] | null {
  const built = sections.reduce<{ states: (number[] | null)[]; scale: number }>(
    ({ states, scale }, row) => {
      const [b, a] = [row.slice(0, 3), row.slice(3)];
      const state = steadyState(b, a);
      return { states: [...states, state === null ? null : state.map((value) => value * scale)], scale: (scale * sumOf(b)) / sumOf(a) };
    },
    { states: [], scale: 1 },
  );
  const { states } = built;
  return states.every((state) => state !== null) ? states.filter((state) => state !== null) : null;
}

/** odd_ext: `edge` points before and after, 2·x₀ − x_k and 2·x_last − x_(last−k). */
function oddExtension(x: readonly number[], edge: number): number[] {
  const [first, last] = [at(x, 0), at(x, x.length - 1)];
  const before = Array.from({ length: edge }, (_, k) => 2 * first - at(x, edge - k));
  const after = Array.from({ length: edge }, (_, k) => 2 * last - at(x, x.length - 2 - k));
  return [...before, ...x, ...after];
}

/** A run forward and back from steady states scaled to each pass's first value, the padding cut off. */
function forwardBackward(x: readonly number[], edge: number, run: (series: readonly number[], scale: number) => number[]): number[] {
  const extended = oddExtension(x, edge);
  const forward = run(extended, at(extended, 0));
  const backward = run(forward.toReversed(), at(forward, forward.length - 1)).toReversed();
  return backward.slice(edge, backward.length - edge);
}

/** sosfiltfilt's pad length: 3 · (2·sections + 1 − the sections that are first order at both ends). */
function sectionsPad(sections: readonly number[][]): number {
  const firstOrder = Math.min(sections.filter((row) => row[2] === 0).length, sections.filter((row) => row[5] === 0).length);
  return PAD_TAPS * (2 * sections.length + 1 - firstOrder);
}

function sectionsForwardBackward(sections: number[][], x: readonly number[]): number[] | SpreadsheetError {
  if (!validSections(sections)) return NUM_ERROR;
  const edge = sectionsPad(sections);
  if (x.length <= edge) return NA_ERROR;
  const states = sectionsSteadyState(sections);
  if (states === null) return NUM_ERROR;
  return forwardBackward(x, edge, (series, scale) =>
    sectionsRun(
      sections,
      series,
      states.map((state) => state.map((value) => value * scale)),
    ),
  );
}

/** FILTFILT: zero-phase filtering; a series no longer than the pad length is #N/A, as scipy refuses it,
 *  and a₀ = 0, sections whose a₀ is not 1 or a pole at z = 1 #NUM!. */
export function filterForwardBackward(filter: DigitalFilter, x: readonly number[]): number[] | SpreadsheetError {
  if ("sections" in filter) return sectionsForwardBackward(filter.sections, x);
  const coefficients = normalised(filter.b, filter.a);
  if (coefficients === null) return NUM_ERROR;
  const edge = PAD_TAPS * Math.max(filter.a.length, filter.b.length);
  if (x.length <= edge) return NA_ERROR;
  const state = steadyState(filter.b, filter.a);
  if (state === null) return NUM_ERROR;
  return forwardBackward(x, edge, (series, scale) =>
    directForm(
      coefficients.b,
      coefficients.a,
      series,
      state.map((value) => value * scale),
    ),
  );
}
