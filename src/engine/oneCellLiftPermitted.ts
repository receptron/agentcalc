import { evaluatesAlike } from "./answersAlike";
import { functionRegistry } from "./registry";

/** Whether a call written as `callText` may answer only its first cell over a one-cell array: it calls only built-in
 *  functions that answer alike each time. One that draws, samples or reads the clock reads as it always did, since
 *  telling a table it spilled from one it answers takes the draws it would take again. */
export const permitsOneCellLift = (callText: string): boolean => evaluatesAlike(callText, (name) => functionRegistry.isBuiltIn(name));
