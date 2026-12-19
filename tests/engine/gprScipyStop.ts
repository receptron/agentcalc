// What a GPR fit promises about where it stops: where the engine's projected BFGS stops, replayed from the fit's own
// objective, box and start, with the scipy rule it reports holding there (scipyStopRules.ts).

import { fittingBox, fittingStart, negativeLikelihood, type HeldSettings } from "../../src/engine/functions/gp-fitting-math.ts";
import { asScikitLearnKeepsThem, type Adjustable, type KernelKind } from "../../src/engine/functions/gp-kernel-math.ts";
import type { Matrix } from "../../src/engine/functions/matrix-math.ts";
import type { Box } from "../../src/engine/functions/nelder-mead-math.ts";
import { ruleHolds } from "./scipyStopRules.ts";
import { projectedBfgs, type ProjectedBfgsResult, type ValueAndGradient } from "../../src/engine/functions/projected-bfgs-math.ts";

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

/** Why the replayed stop breaks scipy's rules; null where the rule it reports holds at the point it reports. */
export function brokenStop(table: FittingTable): string | null {
  const { objective, box, stop } = replayedStop(table);
  const there = objective([...stop.x]).value;
  if (there !== stop.value) return `${stop.stop}: value ${stop.value} is ${there} at its point`;
  return ruleHolds(stop, objective, box) ? null : `${stop.stop} does not hold at ${JSON.stringify(stop.x)}`;
}
