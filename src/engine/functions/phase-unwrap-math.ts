/**
 * numpy's `unwrap` with its defaults (discont π, period 2π): each jump between neighbours larger than π is
 * taken back by a whole number of turns, the corrections summed left to right. Pure.
 */

const TURN = 2 * Math.PI;

/** numpy's float `mod`: fmod moved into [0, divisor) for a positive divisor, +0 where it is exactly 0. */
function numpyMod(value: number, divisor: number): number {
  const remainder = value % divisor;
  if (remainder === 0) return 0;
  return remainder < 0 !== divisor < 0 ? remainder + divisor : remainder;
}

/** The correction a jump `step` needs: the step brought into [−π, π] (π where it lands on −π from above), less the step. */
function correction(step: number): number {
  if (Math.abs(step) < Math.PI) return 0;
  const brought = numpyMod(step + Math.PI, TURN) - Math.PI;
  const wrapped = brought === -Math.PI && step > 0 ? Math.PI : brought;
  return wrapped - step;
}

/** The phases unwrapped as `numpy.unwrap(phases)`; the first is kept as given, a −0 included, as numpy keeps it. */
export function unwrapped(phases: readonly number[]): number[] {
  const state = { total: 0 };
  return phases.map((phase, at) => {
    if (at === 0) return phase;
    state.total += correction(phase - (phases[at - 1] ?? 0));
    return phase + state.total;
  });
}
