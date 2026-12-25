/**
 * Whether a written call of a sampler draws from the sheet's random stream: as `seedArg` reads it, the seed
 * draws from the stream when its slot is absent or empty, whatever else the slot could hold.
 */

// Zero-based seed slots, as each handler passes them to `seedArg`.
const SEED_SLOTS: ReadonlyMap<string, number> = new Map([
  ["SAMPLE", 2],
  ["RANDOM.DRAW", 3],
  ["LHS", 2],
]);

/** The trimmed top-level arguments of the call whose `(` is at `open` in literal-blanked text; an unclosed call loses its last. */
export function topLevelArguments(blanked: string, open: number): string[] {
  const state = { depth: 0, from: open + 1 };
  const parts: string[] = [];
  blanked
    .slice(open)
    .split("")
    .every((char, offset) => {
      if (char === "(" || char === "{") state.depth += 1;
      else if (char === ")" || char === "}") state.depth -= 1;
      const endsPart = state.depth === 0 || (state.depth === 1 && char === ",");
      if (endsPart && offset > 0) {
        parts.push(blanked.slice(state.from, open + offset).trim());
        state.from = open + offset + 1;
      }
      return state.depth > 0;
    });
  return parts;
}

/** Whether the call of `name` whose `(` is at `open` in literal-blanked text is a sampler left unseeded. */
export function samplesUnseeded(name: string, blanked: string, open: number): boolean {
  const slot = SEED_SLOTS.get(name.toUpperCase());
  if (slot === undefined) return false;
  const args = topLevelArguments(blanked, open);
  return slot >= args.length || args[slot] === "";
}
