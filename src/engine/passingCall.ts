// A call that passes a reference by its text alone beside `:` in a chosen answer (passingRangeChain.ts).

import { isPlainCatcher } from "./passingRangeChain";
import { plainLetReference, type TakesLetArguments } from "./plainLetReference";

const LET_CALL = /^LET\(/i;

/** Whether `call` is IFERROR or IFNA of a plain cell and a plain reference, or a LET passing a plain reference by its
 *  text (plainLetReference.ts), LET's argument count told by `takesLet`. */
export const passesByText =
  (takesLet: TakesLetArguments) =>
  (call: string): boolean =>
    isPlainCatcher(call) || (LET_CALL.test(call) && plainLetReference(call, takesLet) !== null);
