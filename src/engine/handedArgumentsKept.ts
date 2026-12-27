/**
 * An argument as the evaluator hands it to a call's handler, kept once a pick (chosenArgument.ts) has handed it: the
 * call evaluated after the pick declines takes that decision rather than deciding again. A handing lives in the frame of
 * the formula evaluation it was made in, so another evaluation of the same text (a LAMBDA called again) decides anew;
 * outside every frame nothing is kept.
 */

type Hand = () => string;

const frames: (Map<string, string> | null)[] = [];

/** `calculate`'s answer with a frame of its own for the handings made while it runs, dropped after. */
export function withHandedArgumentsKept<Answer>(calculate: () => Answer): Answer {
  frames.push(null);
  try {
    return calculate();
  } finally {
    frames.pop();
  }
}

/** The frame holding `key`, innermost first. */
const frameHolding = (key: string): Map<string, string> | undefined => frames.findLast((frame) => frame?.has(key) === true) ?? undefined;

/** What `hand` answers for the argument keyed `key`, kept in the innermost frame for the call's own evaluation. */
export function handedForPick(key: string, hand: Hand): string {
  const known = frameHolding(key)?.get(key);
  if (known !== undefined || frames.length === 0) return known ?? hand();
  const handed = hand();
  const innermost = frames.length - 1;
  const kept = frames[innermost] ?? new Map<string, string>();
  frames[innermost] = kept.set(key, handed);
  return handed;
}

/** What a pick handed for the argument keyed `key`, taken once, or `hand`'s answer where no pick handed it. */
export function handedForCall(key: string, hand: Hand): string {
  const frame = frameHolding(key);
  const known = frame?.get(key);
  if (known === undefined) return hand();
  frame?.delete(key);
  return known;
}
