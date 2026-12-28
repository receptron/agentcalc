/**
 * The held values (`LET.VALUE(n)`) whose text answers no table where it is written: no array, range or call that may
 * answer one stands in it, and the value is not a table. A choosing function they decide is not lifted over its
 * arguments, as it would not be with that text written in place (registry.ts, `liftedOperands`). Of those, the ones
 * holding a number, text or logical are lift-free: no lift reads them, so a call over them alone lifts nothing.
 */

const oneValueHolds = new Set<number>();
const liftFreeHolds = new Set<number>();
const liftFreeSuspended = { depth: 0 };
const HELD_VALUE_CALL = /^\s*LET\.VALUE\(\s*(\d+)\s*\)\s*$/i;
const HELD_VALUE_CALLS = /(?<![\w.$])LET\.VALUE\(\s*(\d+)\s*\)/gi;

/** Marks the held value numbered `number` as answering one value. */
export const markOneValueHold = (number: number): void => {
  oneValueHolds.add(number);
};

/** Marks the held value numbered `number`, already marked as answering one value, as one that no lift reads. */
export const markLiftFreeHold = (number: number): void => {
  liftFreeHolds.add(number);
};

/** Takes the lift-free mark from each held value in `written`, which a hold that is not lift-free was calculated from:
 *  a lift reading one of them beside that hold would otherwise read part of the binding as written in place. */
export const revokeLiftFreeHoldsIn = (written: string): void => {
  [...written.matchAll(HELD_VALUE_CALLS)].forEach(([, number]) => liftFreeHolds.delete(Number(number)));
};

/** Forgets the marks of the held value numbered `number`, once it is released. */
export const releaseOneValueHold = (number: number): void => {
  oneValueHolds.delete(number);
  liftFreeHolds.delete(number);
};

/** Whether `text` is nothing but a held value marked as answering one value. */
export function isOneValueHold(text: string): boolean {
  const match = HELD_VALUE_CALL.exec(text);
  return match !== null && oneValueHolds.has(Number(match[1]));
}

/** Whether `text` is nothing but a held value a lift skips, as no lift reads its text written in place. */
export function isLiftFreeHold(text: string): boolean {
  const match = HELD_VALUE_CALL.exec(text);
  return liftFreeSuspended.depth === 0 && match !== null && liftFreeHolds.has(Number(match[1]));
}

/** `read`'s answer with every lift reading the held values it would without lift-free holds. */
export function withLiftFreeHoldsLifted<T>(read: () => T): T {
  liftFreeSuspended.depth += 1;
  try {
    return read();
  } finally {
    liftFreeSuspended.depth -= 1;
  }
}

/** `text` with each held value marked as answering one value written as `0`, which stands for one value as its own text
 *  written in place would, so a calculation over it answers a table only where that text would. */
export const withOneValueHoldsWritten = (text: string): string =>
  text.replace(HELD_VALUE_CALLS, (call, number: string) => (oneValueHolds.has(Number(number)) ? "0" : call));
