import { keepsDrawnArgument, readsAlikeAgain } from "./computedRangeReads";
import type { SpreadScan } from "./drawnOperands";
import { emptyArgumentsAsRead, refusedEmptyArgument } from "./emptyArgumentRefusal";
import { parseFunctionArgs } from "./expressionText";
import { takesArgumentCount } from "./functionArity";
import { CALL_NAMES, functionRegistry, handedArguments, type FunctionDefinition } from "./registry";

/** How `liftedSpreadingDraws` scans the call `name` (`func`) written with `argsStr`, its arguments parsed once, when asked. */
export function spreadScan(name: string, func: FunctionDefinition, argsStr: string): SpreadScan {
  const parsed: { args?: string[] } = {};
  const args = (): string[] => (parsed.args ??= parseFunctionArgs(argsStr));
  return {
    names: CALL_NAMES,
    isBuiltIn: (called) => functionRegistry.isBuiltIn(called),
    keepsWhole: (text) => readsArguments(name, func, args()) && keepsDrawnArgument(name, args(), text),
    readsAgain: (text) => readsAlikeAgain(name, args(), text),
  };
}

/** Whether the call `name` (`func`) reads `writtenArgs` at all: one refusing an empty place, or given too few or too
 *  many arguments once its empty places are read, is refused before any is read. */
export const readsArguments = (name: string, func: FunctionDefinition, writtenArgs: readonly string[]): boolean =>
  refusedEmptyArgument(name, writtenArgs, func.minArgs ?? 0) === undefined &&
  takesArgumentCount(func, handedArguments(emptyArgumentsAsRead(name, writtenArgs), func).length);
