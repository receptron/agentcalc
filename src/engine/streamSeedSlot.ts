/**
 * Whether a written call of a sampler draws from the sheet's random stream: as `seedArg` reads it, the seed
 * draws from the stream when its slot is absent or empty, whatever else the slot could hold. Only a call the
 * evaluator dispatches counts: one standing outside an array constant with an argument count it accepts.
 */

interface Sampler {
  seed: number;
  minArgs: number;
  maxArgs: number;
}

// Zero-based seed slots, as each handler passes them to `seedArg`, and the counts each definition accepts.
export const SAMPLERS: ReadonlyMap<string, Sampler> = new Map([
  ["SAMPLE", { seed: 2, minArgs: 2, maxArgs: 5 }],
  ["RANDOM.DRAW", { seed: 3, minArgs: 3, maxArgs: 4 }],
  ["LHS", { seed: 2, minArgs: 2, maxArgs: 3 }],
]);

/** One literal-blanked text's brackets: where each `(` or `{` closes (-1 when it does not), and each position's
 *  depth in array-constant braces. */
export interface BracketScan {
  closes: readonly number[];
  constantDepths: readonly number[];
}

export function scanBrackets(blanked: string): BracketScan {
  const closes: number[] = [];
  const constantDepths: number[] = [];
  const open: number[] = [];
  const braces = { depth: 0 };
  blanked.split("").forEach((char, at) => {
    closes.push(-1);
    if (char === "{") braces.depth += 1;
    constantDepths.push(braces.depth);
    if (char === "(" || char === "{") open.push(at);
    if (char === ")" || char === "}") closes[open.pop() ?? at] = at;
    if (char === "}") braces.depth = Math.max(0, braces.depth - 1);
  });
  return { closes, constantDepths };
}

/** The `[from, to)` spans of the top-level arguments of the call whose `(` is at `open`, nested groups jumped by
 *  `closes`; undefined when the call is unclosed. */
export function argumentSpans(blanked: string, open: number, closes: readonly number[]): [number, number][] | undefined {
  const close = closes[open] ?? -1;
  if (close <= open) return undefined;
  const spans: [number, number][] = [];
  const cursor = { at: open + 1, from: open + 1 };
  while (cursor.at < close) {
    const char = blanked[cursor.at];
    const nestedClose = char === "(" || char === "{" ? (closes[cursor.at] ?? -1) : -1;
    if (char === ",") spans.push([cursor.from, cursor.at]);
    if (char === ",") cursor.from = cursor.at + 1;
    cursor.at = nestedClose > cursor.at ? nestedClose + 1 : cursor.at + 1;
  }
  spans.push([cursor.from, close]);
  return spans;
}

const SPACES = /\s*/uy;

/** Whether `blanked` holds only spaces from `from` to `to`, read up to its first other character. */
function isBlankSpan(blanked: string, [from, to]: [number, number]): boolean {
  SPACES.lastIndex = from;
  SPACES.test(blanked);
  return SPACES.lastIndex >= to;
}

/** Whether the call of `name` whose `(` is at `open` in literal-blanked text is a sampler the evaluator dispatches
 *  with its seed left out. */
export function samplesUnseeded(name: string, blanked: string, open: number, scan: BracketScan): boolean {
  const sampler = SAMPLERS.get(name.toUpperCase());
  if (sampler === undefined || (scan.constantDepths[open] ?? 0) > 0) return false;
  const spans = argumentSpans(blanked, open, scan.closes);
  if (spans === undefined || spans.length < sampler.minArgs || spans.length > sampler.maxArgs) return false;
  const seed = spans[sampler.seed];
  return seed === undefined || isBlankSpan(blanked, seed);
}

/** Whether the evaluator refuses a call of `name` for its arguments, of which those written empty are `true`. */
export type RefusesCall = (name: string, writtenEmpty: readonly boolean[]) => boolean;

/** For each position of literal-blanked text, how many of `calls` (each name with its `(` right after it) the
 *  evaluator refuses before reading their arguments surround it. */
export function refusedCoverage(blanked: string, scan: BracketScan, calls: readonly { name: string; start: number }[], refuses: RefusesCall): number[] {
  const steps = new Array<number>(blanked.length + 1).fill(0);
  calls.forEach(({ name, start }) => {
    const open = start + name.length;
    const spans = blanked[open] === "(" ? argumentSpans(blanked, open, scan.closes) : undefined;
    if (
      spans === undefined ||
      !refuses(
        name,
        spans.map((span) => isBlankSpan(blanked, span)),
      )
    )
      return;
    steps[open + 1] = (steps[open + 1] ?? 0) + 1;
    steps[scan.closes[open] ?? open] = (steps[scan.closes[open] ?? open] ?? 0) - 1;
  });
  steps.reduce((total, step, at) => (steps[at] = total + step), 0);
  return steps;
}
