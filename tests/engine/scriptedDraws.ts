// Draws counted in the run that answers: RAND answers a script, RANDBETWEEN and RANDARRAY their own seeded numbers.

import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";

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
