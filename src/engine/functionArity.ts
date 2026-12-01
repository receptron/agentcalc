import type { FunctionDefinition } from "./registry";

/** Whether a function can be called with `count` arguments, by its registered bounds. */
export const takesArgumentCount = ({ minArgs, maxArgs }: Pick<FunctionDefinition, "minArgs" | "maxArgs">, count: number): boolean =>
  count >= (minArgs ?? 0) && count <= (maxArgs ?? Number.POSITIVE_INFINITY);
