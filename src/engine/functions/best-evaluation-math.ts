/**
 * An objective that remembers the lowest finite value it has been asked for, and where, so a search that ends
 * elsewhere (a line search that fails after a better trial, a restart) loses no point it evaluated. No I/O.
 */

import type { ValueAndGradient } from "./projected-bfgs-math";

/** A point and the objective's value there. */
export interface Evaluated {
  x: readonly number[];
  value: number;
}

export interface TrackedObjective {
  watched: (x: number[]) => ValueAndGradient;
  best: () => Evaluated;
}

/** `f`, watched from `start`: each evaluation with a finite value below the best so far becomes the best. */
export function trackingBest(f: (x: number[]) => ValueAndGradient, start: Evaluated): TrackedObjective {
  const kept = { best: start };
  const watched = (x: number[]): ValueAndGradient => {
    const answer = f(x);
    if (Number.isFinite(answer.value) && answer.value < kept.best.value) kept.best = { x: [...x], value: answer.value };
    return answer;
  };
  return { watched, best: () => kept.best };
}
