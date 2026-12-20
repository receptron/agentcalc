/**
 * Evaluating a formula ahead of its own evaluation, to decide something about it, without changing what the calculation
 * then does: such an evaluation may read only cells already calculated, and when asked, leaves no trace of its reads.
 */

/** Thrown when an evaluation ahead reaches a cell not yet calculated: calculating it there would do so out of turn. */
export class SpeculativeReadRefused extends Error {
  constructor() {
    super("A cell not yet calculated was read ahead of the formula's own evaluation");
    this.name = "SpeculativeReadRefused";
  }
}

/** The evaluations ahead under way in a calculation. */
export interface Speculation {
  depth: number;
  quiet: number;
  refused: boolean;
}

export const newSpeculation = (): Speculation => ({ depth: 0, quiet: 0, refused: false });

/** What an evaluation ahead answered; undefined, refused, when it reached a cell not yet calculated. */
export interface SpeculativeAnswer<T> {
  readonly answer: T | undefined;
  readonly refused: boolean;
}

/** How an evaluation ahead is run: `quiet` leaves its reads out of the loop finding. */
export type Speculate = <T>(evaluate: () => T, quiet: boolean) => SpeculativeAnswer<T>;

/** Whether reads are being made ahead, so a cell not yet calculated must not be calculated. */
export const speculating = (speculation: Speculation): boolean => speculation.depth > 0;

/** Whether reads are left out of the loop finding. */
export const readsQuietly = (speculation: Speculation): boolean => speculation.quiet > 0;

/** Marks the evaluation ahead refused and stops it; the mark stays even where a caller swallows the throw. */
export function refuseSpeculativeRead(speculation: Speculation): never {
  speculation.refused = true;
  throw new SpeculativeReadRefused();
}

/** `evaluate` run ahead under `speculation`: refused once it reaches a cell not yet calculated, whatever it then
 *  answered. Any other throw is passed on. */
export function speculatively<T>(speculation: Speculation, evaluate: () => T, quiet: boolean): SpeculativeAnswer<T> {
  const outerRefused = speculation.refused;
  speculation.refused = false;
  speculation.depth += 1;
  speculation.quiet += quiet ? 1 : 0;
  try {
    const answer = evaluate();
    return speculation.refused ? { answer: undefined, refused: true } : { answer, refused: false };
  } catch (failure) {
    if (speculation.refused || failure instanceof SpeculativeReadRefused) return { answer: undefined, refused: true };
    throw failure;
  } finally {
    speculation.depth -= 1;
    speculation.quiet -= quiet ? 1 : 0;
    speculation.refused = outerRefused || speculation.refused;
  }
}
