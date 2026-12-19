// What a GPR fit promises about where it stops: where the engine's projected BFGS stops by scipy's L-BFGS-B rules,
// with the rule it reports holding there. Each rule is re-checked here from the values and gradient alone.

import { fittingBox, fittingStart, negativeLikelihood, type HeldSettings } from "../../src/engine/functions/gp-fitting-math.ts";
import { asScikitLearnKeepsThem, type Adjustable, type KernelKind } from "../../src/engine/functions/gp-kernel-math.ts";
import type { Matrix } from "../../src/engine/functions/matrix-math.ts";
import type { Box } from "../../src/engine/functions/nelder-mead-math.ts";
import { projectedBfgs, type ProjectedBfgsResult, type ValueAndGradient } from "../../src/engine/functions/projected-bfgs-math.ts";

// scipy's L-BFGS-B defaults: gtol on the projected gradient, and ftol, factr 1e7 times ε.
const GRADIENT_TOLERANCE = 1e-5;
const DECREASE_TOLERANCE = 1e7 * Number.EPSILON;
// The value every free hyperparameter starts from, and Matérn's ν when it is left out.
const UNFITTED = 1;
const DEFAULT_NU = 1.5;

/** A table whose every hyperparameter is left out, as GPR fits it. */
export interface FittingTable {
  kind: KernelKind;
  points: Matrix;
  values: number[];
}

/** The hyperparameters GPR holds and fits when all are left out: Matérn's ν held, the rest free, in theta order. */
export function heldWhenLeftOut(kind: KernelKind): HeldSettings {
  const settings = asScikitLearnKeepsThem({
    kind,
    amplitude: UNFITTED,
    lengthScale: UNFITTED,
    shape: kind === "matern" ? DEFAULT_NU : UNFITTED,
    noise: UNFITTED,
  });
  const shape: Adjustable[] = kind === "rational_quadratic" ? ["shape"] : [];
  const free: Adjustable[] = ["amplitude", ...shape, "lengthScale", "noise"];
  return { settings, free };
}

/** The search GPR runs on a table, replayed. */
export interface Replay {
  held: HeldSettings;
  objective: (logs: number[]) => ValueAndGradient;
  box: Box;
  stop: ProjectedBfgsResult;
}

/** The search GPR runs on the table, replayed: its stop, the objective and the box. */
export function replayedStop(table: FittingTable): Replay {
  const held = heldWhenLeftOut(table.kind);
  const objective = negativeLikelihood(held, table.points, table.values);
  const box = fittingBox(held);
  return { held, objective, box, stop: projectedBfgs(objective, fittingStart(held), box) };
}

/** The largest step, in any coordinate, that a gradient step of −g would take before the box stops it. */
export const projectedSlope = (x: readonly number[], gradient: readonly number[], box: Box): number =>
  gradient.reduce((size, slope, i) => {
    const room = slope < 0 ? Math.max((x[i] ?? 0) - (box.upper[i] ?? Infinity), slope) : Math.min((x[i] ?? 0) - (box.lower[i] ?? -Infinity), slope);
    return Math.max(size, Math.abs(room));
  }, 0);

const isFtolStop = (stop: ProjectedBfgsResult): boolean =>
  stop.previousValue !== null && stop.previousValue - stop.value <= DECREASE_TOLERANCE * Math.max(Math.abs(stop.previousValue), Math.abs(stop.value), 1);

/** Whether the rule the stop reports holds there: gtol on the projected gradient, ftol on the last step, or, for an
 *  unsettled stop (a failed line search, a budget), the projected gradient still past gtol. */
export function ruleHolds(stop: ProjectedBfgsResult, gradient: readonly number[], box: Box): boolean {
  const slope = projectedSlope(stop.x, gradient, box);
  if (stop.stop === "gtol") return stop.settled && slope <= GRADIENT_TOLERANCE;
  if (stop.stop === "ftol") return stop.settled && isFtolStop(stop);
  return !stop.settled && slope > GRADIENT_TOLERANCE;
}

/** Why the replayed stop breaks scipy's rules; null where the rule it reports holds at the point it reports. */
export function brokenStop(table: FittingTable): string | null {
  const { objective, box, stop } = replayedStop(table);
  const there = objective([...stop.x]);
  if (there.value !== stop.value) return `${stop.stop}: value ${stop.value} is ${there.value} at its point`;
  return ruleHolds(stop, there.gradient, box) ? null : `${stop.stop} does not hold at ${JSON.stringify(stop.x)}`;
}
