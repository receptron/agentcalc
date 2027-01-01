// A call template whose table and option draw, written in place and bound by LET, each followed by a later RAND().

import assert from "node:assert/strict";

/** A call template (`%T` the table, `%O` the option), its table's two answers, and an option that draws. */
export type DrawingCall = readonly [string, string, string, string];

/** `call` with `table` and `option` written in, then a later RAND(). */
export const writtenCall = (call: string, table: string, option: string): string => `=${call.replace("%T", table).replace("%O", option)}&"|"&RAND()`;

/** `call` with `table` and `option` bound by LET, then a later RAND(). */
export const boundCall = (call: string, table: string, option: string): string =>
  `=LET(t,${table},o,${option},${call.replace("%T", "t").replace("%O", "o")})&"|"&RAND()`;

/** Each call, its table written as `tableOf` makes it from the two answers, answers by `answerOf` as with table and
 *  option bound by LET, each failure naming the call. */
export function assertDrawnAsBound(
  calls: readonly DrawingCall[],
  tableOf: (taken: string, other: string) => string,
  answerOf: (formula: string) => unknown,
): void {
  calls.forEach(([call, taken, other, option]) => {
    const table = tableOf(taken, other);
    assert.equal(answerOf(writtenCall(call, table, option)), answerOf(boundCall(call, table, option)), call);
  });
}
