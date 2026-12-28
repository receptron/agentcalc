/**
 * The held values (`LET.VALUE(n)`) whose text answers no table where it is written: no array, range or call that may
 * answer one stands in it, and the value is not a table. A choosing function they decide is not lifted over its
 * arguments, as it would not be with that text written in place (registry.ts, `liftedOperands`).
 */

const oneValueHolds = new Set<number>();
const failedHolds = new Set<number>();
const HELD_VALUE_CALL = /^\s*LET\.VALUE\(\s*(\d+)\s*\)\s*$/i;
const HELD_VALUE_CALLS = /(?<![\w.$])LET\.VALUE\(\s*(\d+)\s*\)/gi;

/** Marks the held value numbered `number` as answering one value. */
export const markOneValueHold = (number: number): void => {
  oneValueHolds.add(number);
};

/** Marks the held value numbered `number` as an error. */
export const markFailedHold = (number: number): void => {
  failedHolds.add(number);
};

/** Forgets the marks of the held value numbered `number`, once it is released. */
export const releaseOneValueHold = (number: number): void => {
  oneValueHolds.delete(number);
  failedHolds.delete(number);
};

/** Whether `text` is nothing but a held value marked as answering one value. */
export function isOneValueHold(text: string): boolean {
  const match = HELD_VALUE_CALL.exec(text);
  return match !== null && oneValueHolds.has(Number(match[1]));
}

/** Whether `text` is a held value marked as answering one value that is no error: a lift skips it, while a held error
 *  is still read where a lift would read it, so a draw beside it is taken as before. */
export function isLiftFreeHold(text: string): boolean {
  const match = HELD_VALUE_CALL.exec(text);
  return match !== null && oneValueHolds.has(Number(match[1])) && !failedHolds.has(Number(match[1]));
}

/** `text` with each held value marked as answering one value written as `0`, which stands for one value as its own text
 *  written in place would, so a calculation over it answers a table only where that text would. */
export const withOneValueHoldsWritten = (text: string): string =>
  text.replace(HELD_VALUE_CALLS, (call, number: string) => (oneValueHolds.has(Number(number)) ? "0" : call));
