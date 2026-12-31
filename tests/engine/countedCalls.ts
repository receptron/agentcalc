// Calls of registered functions counted while a run calculates, each function still answering as it does.

import assert from "node:assert/strict";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";

/** What `run` answers, and how many times the functions named `names` were called while it ran. */
export function withCountedCalls<T>(names: string | readonly string[], run: () => T): { answer: T; calls: number } {
  const originals = [names].flat().map((name) => {
    const definition = functionRegistry.get(name);
    assert.ok(definition, name);
    return definition;
  });
  const taken = { count: 0 };
  const counted = (definition: FunctionDefinition): FunctionDefinition => ({
    ...definition,
    handler: (args, context) => ((taken.count += 1), definition.handler(args, context)),
  });
  originals.forEach((definition) => functionRegistry.register(counted(definition)));
  try {
    return { answer: run(), calls: taken.count };
  } finally {
    originals.forEach((definition) => functionRegistry.register(definition));
  }
}
