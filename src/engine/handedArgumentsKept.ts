/**
 * A call's arguments as the evaluator hands them to its handler, kept for the cell being calculated once a pick
 * (chosenArgument.ts) has handed them: the call evaluated after the pick declines takes that decision rather than
 * deciding again. One frame per cell, as cells nest deep; outside any frame nothing is kept.
 */

type Hand = () => string[];

const frame: { kept: Map<string, readonly string[]> | null } = { kept: null };

/** `calculate`'s answer with handed arguments kept for this cell only, the enclosing cell's restored after. */
export function withHandedArgumentsKept<Answer>(calculate: () => Answer): Answer {
  const enclosing = frame.kept;
  frame.kept = new Map();
  try {
    return calculate();
  } finally {
    frame.kept = enclosing;
  }
}

/** What `hand` answers for the call keyed `key`, kept for the call's own evaluation; a pick asking again reads it. */
export function handedForPick(key: string, hand: Hand): string[] {
  const kept = frame.kept;
  if (kept === null) return hand();
  const known = kept.get(key);
  if (known !== undefined) return [...known];
  const handed = hand();
  kept.set(key, handed);
  return [...handed];
}

/** What a pick handed for the call keyed `key`, taken once, or `hand`'s answer where no pick handed it. */
export function handedForCall(key: string, hand: Hand): string[] {
  const known = frame.kept?.get(key);
  if (known === undefined) return hand();
  frame.kept?.delete(key);
  return [...known];
}
