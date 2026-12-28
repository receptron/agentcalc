/**
 * An argument as the evaluator hands it to a call's handler, kept once a pick (chosenArgument.ts) has handed it, for the
 * call's own evaluation after a declined pick: that evaluation takes the decision rather than deciding again. Only an
 * evaluation opened directly inside the one the pick ran in takes it, once; picks in the same evaluation share it, one
 * in any other evaluation hands anew, and each cell's calculation keeps its handings apart, a nested workbook's included.
 * A key names the whole call, so only a call written alike in that evaluation shares a handing.
 */

interface Kept {
  readonly key: string;
  readonly handed: string;
  readonly depth: number;
}

export interface Handings {
  depth: number;
  kept: Kept[];
}

const handings: { current: Handings } = { current: { depth: 0, kept: [] } };

/** Gives the cell being calculated handings of its own, answering the enclosing cell's for `leaveCellHandings`. */
export function enterCellHandings(): Handings {
  const enclosing = handings.current;
  handings.current = { depth: 0, kept: [] };
  return enclosing;
}

/** Restores the enclosing cell's handings `enterCellHandings` answered. */
export function leaveCellHandings(enclosing: Handings): void {
  handings.current = enclosing;
}

/** Opens one formula evaluation, answering its handings for `leaveHandedEvaluation`; entered and left in the caller's
 *  own frame, as a wrapper's frames would repeat for every cell a chain of cells reads. */
export function enterHandedEvaluation(): Handings {
  const now = handings.current;
  now.depth += 1;
  return now;
}

/** Closes the evaluation `enterHandedEvaluation` opened, the handings its picks kept dropped. */
export function leaveHandedEvaluation(now: Handings): void {
  now.depth -= 1;
  now.kept = now.kept.filter((kept) => kept.depth <= now.depth);
}

/** What `hand` answers for the argument keyed `key`, handed once in this evaluation and kept for the call's own
 *  evaluation should the pick decline. */
export function handedForPick(key: string, hand: () => string): string {
  const now = handings.current;
  const known = now.kept.find((kept) => kept.key === key && kept.depth === now.depth);
  if (known !== undefined) return known.handed;
  const handed = hand();
  now.kept = [...now.kept, { key, handed, depth: now.depth }];
  return handed;
}

/** What a pick in the enclosing evaluation handed for the argument keyed `key`, taken once, or `hand`'s answer. */
export function handedForCall(key: string, hand: () => string): string {
  const now = handings.current;
  const found = now.kept.find((kept) => kept.key === key && kept.depth === now.depth - 1);
  if (found === undefined) return hand();
  now.kept = now.kept.filter((kept) => kept !== found);
  return found.handed;
}
