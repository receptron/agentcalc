/**
 * Whether a LAMBDA call's argument draws where it is evaluated (`RAND()`, `OFFSET(A1,RAND(),0)`), so the call binds it
 * once, as LET binds a value, and every use of its parameter reads the one draw. Pure.
 */

import { blankedLiterals } from "./percentOperator";

// The calls that take the formula's next random numbers where they are written.
const DRAWING_CALL = /(?<![\p{L}\p{N}_.\\])(?:RAND|RANDBETWEEN|RANDARRAY|SAMPLE|LHS|RANDOM\.DRAW)\s*\(/iu;

/** Whether `text` calls a drawing function outside its literals. */
export const callsDraw = (text: string): boolean => DRAWING_CALL.test(blankedLiterals(text));
