/**
 * Evaluating a formula ahead of its own evaluation, to decide something about it, without changing what the calculation
 * then does: such an evaluation reads no formula or spilled cell and no cell a table still to be calculated may reach,
 * so it sets off no calculation, probes no table and records no read.
 */

/** Thrown when an evaluation ahead would read a formula or spilled cell, or a cell a pending table may reach: doing so
 *  there could calculate, probe or record out of turn. */
export class SpeculativeReadRefused extends Error {
  constructor() {
    super("A cell was read ahead of the formula's own evaluation that only its turn may read");
    this.name = "SpeculativeReadRefused";
  }
}

/** The evaluations ahead under way in a calculation. */
export interface Speculation {
  depth: number;
  refused: boolean;
}

export const newSpeculation = (): Speculation => ({ depth: 0, refused: false });

/** What an evaluation ahead answered; undefined, refused, when it reached a cell it may not read. */
export interface SpeculativeAnswer<T> {
  readonly answer: T | undefined;
  readonly refused: boolean;
}

/** How an evaluation ahead is run. */
export type Speculate = <T>(evaluate: () => T) => SpeculativeAnswer<T>;

/** Whether reads are being made ahead, so no formula or spilled cell may be read and no pending table reached. */
export const speculating = (speculation: Speculation): boolean => speculation.depth > 0;

/** Marks the evaluation ahead refused and stops it; the mark stays even where a caller swallows the throw. */
export function refuseSpeculativeRead(speculation: Speculation): never {
  speculation.refused = true;
  throw new SpeculativeReadRefused();
}

/** `evaluate` run ahead under `speculation`: refused once it reaches a cell it may not read, whatever it then answered.
 *  Any other throw is passed on. */
export function speculatively<T>(speculation: Speculation, evaluate: () => T): SpeculativeAnswer<T> {
  const outerRefused = speculation.refused;
  speculation.refused = false;
  speculation.depth += 1;
  try {
    const answer = evaluate();
    return speculation.refused ? { answer: undefined, refused: true } : { answer, refused: false };
  } catch (failure) {
    if (speculation.refused || failure instanceof SpeculativeReadRefused) return { answer: undefined, refused: true };
    throw failure;
  } finally {
    speculation.depth -= 1;
    speculation.refused = speculating(speculation) && (outerRefused || speculation.refused);
  }
}
