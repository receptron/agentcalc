// Draws counted in the run that answers: RAND (or one named function) answers a script, the other draws their own
// seeded numbers.

import assert from "node:assert/strict";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import type { FormulaValue } from "../../src/engine/types.ts";

const DRAWING = ["RAND", "RANDBETWEEN", "RANDARRAY"];

/** What `run` answers while RAND answers `script` in turn (0 past its end), and how many draws it took. */
export function withScriptedDraws<T>(script: readonly number[], run: () => T): { answer: T; draws: number } {
  const originals = DRAWING.flatMap((name) => functionRegistry.get(name) ?? []);
  const queue = [...script];
  const taken = { count: 0 };
  const counted = (definition: FunctionDefinition): FunctionDefinition => ({
    ...definition,
    handler: (args, context) => {
      taken.count += 1;
      return definition.name === "RAND" ? (queue.shift() ?? 0) : definition.handler(args, context);
    },
  });
  originals.forEach((definition) => functionRegistry.register(counted(definition)));
  try {
    return { answer: run(), draws: taken.count };
  } finally {
    originals.forEach((definition) => functionRegistry.register(definition));
  }
}

/** What `run` answers while the function `name` answers `script` in turn (0 past its end), and how many times it was called. */
export function withScriptedFunction<T>(name: string, script: readonly FormulaValue[], run: () => T): { answer: T; draws: number } {
  const original = functionRegistry.get(name);
  assert.ok(original, name);
  const queue = [...script];
  const drawn = { count: 0 };
  functionRegistry.register({ ...original, handler: () => ((drawn.count += 1), queue.shift() ?? 0) });
  try {
    return { answer: run(), draws: drawn.count };
  } finally {
    functionRegistry.register(original);
  }
}

/** What `run` answers while RAND answers `script` round and round (0 for an empty script), and how many draws it took. */
export function withCyclingRand<T>(script: readonly number[], run: () => T): { answer: T; draws: number } {
  const rand = functionRegistry.get("RAND");
  assert.ok(rand);
  const taken = { count: 0 };
  functionRegistry.register({ ...rand, handler: () => ((taken.count += 1), script[(taken.count - 1) % script.length] ?? 0) });
  try {
    return { answer: run(), draws: taken.count };
  } finally {
    functionRegistry.register(rand);
  }
}
