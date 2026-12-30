// The readers that read a chosen range chain (passingRangeChain.ts) as the range it bounds, and the arguments they may.

import { blankedLiterals } from "./percentOperator";
import { NAME_CHARACTERS } from "./nameCharacters";
import { answersAnew } from "./answersAlike";
import { SAMPLERS } from "./streamSeedSlot";

// Each reads its arguments' cells in order and nothing else of them: no filtering, counting from the text, or reading
// another argument first.
const READERS = new Set(["SUM", "AVERAGE", "MIN", "MAX", "COUNT", "AND", "OR", "XOR"]);

const NAME_RUN = new RegExp(`[${NAME_CHARACTERS}]+`, "gu");

/** Whether the function the evaluator calls as `name` reads a chosen range chain as the range it bounds. */
export const readsChosenRangeChains = (name: string): boolean => READERS.has(name.toUpperCase());

/** Whether `text` writes the name of a function that draws, samples or reads the clock anywhere outside its literals,
 *  called, handed by name or bound: each evaluation may answer anew. */
export const writesDrawingName = (text: string): boolean =>
  Array.from(blankedLiterals(text).matchAll(NAME_RUN)).some(([run]) => answersAnew(run) || SAMPLERS.has(run.toUpperCase()));
