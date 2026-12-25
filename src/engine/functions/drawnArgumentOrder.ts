/**
 * A lookup reads its options (a match type, a column, a mode) before the table it searches, but Excel calculates every
 * argument in written order, as LET binds them. A drawing argument the evaluator keeps for the call
 * (`drawnArgumentKeys`) is drawn at its first reading and that draw serves every later one, so reading it at its place
 * in written order is all it takes for the draws to come out in that order.
 */
import { drawnArgumentKeys, keptKey } from "../computedRangeReads";
import type { FunctionContext } from "../registry";

/** Reads, through `context`, argument `at` when the call keeps its draw; a failure is kept as the value it reads as. */
type DrawnArgumentReading = (at: number) => void;

/** How the call reads each kept drawing argument at its place; an argument it does not keep is left to its own reading,
 *  as reading it here would draw it once more. */
export function drawnArgumentReading(args: readonly string[], context: FunctionContext): DrawnArgumentReading {
  const kept = drawnArgumentKeys(context.functionName, args);
  const read = context.evaluateKeepingBlanks;
  if (kept.size === 0 || !read) return () => undefined;
  return (at) => {
    const arg = args[at];
    if (arg !== undefined && kept.has(keptKey(arg))) read(arg);
  };
}

/** Reads every kept drawing argument from `from` on, in written order. */
export function readDrawnArgumentsFrom(args: readonly string[], context: FunctionContext, from: number): void {
  const reading = drawnArgumentReading(args, context);
  args.forEach((_, at) => at >= from && reading(at));
}
