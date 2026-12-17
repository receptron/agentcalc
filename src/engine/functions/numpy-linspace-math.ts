/**
 * numpy 2.5.5's `linspace(start, stop, num)` over vectors of starts and stops, step for step: one row per
 * sample, one column per start. numpy decides between `y * step` and `y / div * delta` once for the whole
 * array, so one column whose step is zero changes how every column is computed.
 */

/** `num` rows from each start to its stop, the last row exactly the stops when there are two or more. */
export function linspaceColumns(starts: readonly number[], stops: readonly number[], count: number): number[][] {
  const div = count - 1;
  const deltas = starts.map((start, column) => (stops[column] ?? start) - start);
  const steps = deltas.map((delta) => delta / div);
  const anyStepZero = div > 0 && steps.some((step) => step === 0);
  const offset = (at: number, column: number): number => {
    if (div <= 0) return at * (deltas[column] ?? 0);
    return anyStepZero ? (at / div) * (deltas[column] ?? 0) : at * (steps[column] ?? 0);
  };
  return Array.from({ length: count }, (_row, at) =>
    starts.map((start, column) => (at === div && div > 0 ? (stops[column] ?? start) : offset(at, column) + start)),
  );
}
