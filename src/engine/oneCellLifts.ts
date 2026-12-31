/**
 * How many times an expression over one-cell arrays was taken element by element only because its shape was asked for
 * (arrayEvaluation.ts). A read that took none answers as the same read not asking for the shape.
 */

const lifts = { count: 0 };

/** Notes one such expression. */
export const noteOneCellLift = (): void => {
  lifts.count += 1;
};

/** How many have been noted so far. */
export const oneCellLiftCount = (): number => lifts.count;
