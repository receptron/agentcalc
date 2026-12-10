// A backtracking matcher for the patterns the runaway test generates, counting its steps. It tries
// alternatives and repeats in the order JavaScript's RegExp does (greedy, the empty-repeat rule of
// the spec), so its step count is the work of that search on any machine.

interface Repeat {
  min: number;
  max: number;
}
type Shape = { kind: "start" } | { kind: "end" } | { kind: "character"; matches: (char: string) => boolean } | { kind: "group"; alternatives: Item[][] };
type Item = Shape & Repeat;

const UNBOUNDED = Number.POSITIVE_INFINITY;
const QUANTIFIER = /^(?:\{(\d+)(,(\d*))?\}|[*+?])/;
const ATOM = /^(?:\\p\{[^}]+\}|\\.|\[[^\]]*\]|.)/u;
const GROUP_OPEN = "(?:";

/** The repeat written at the start of `rest`, and how many characters it takes. */
function repeatAt(rest: string): Repeat & { length: number } {
  const found = QUANTIFIER.exec(rest);
  if (!found) return { min: 1, max: 1, length: 0 };
  const simple: Record<string, Repeat> = { "*": { min: 0, max: UNBOUNDED }, "+": { min: 1, max: UNBOUNDED }, "?": { min: 0, max: 1 } };
  const braced = (): Repeat => ({ min: Number(found[1]), max: found[2] === undefined ? Number(found[1]) : found[3] ? Number(found[3]) : UNBOUNDED });
  return { ...(simple[found[0]] ?? braced()), length: found[0].length };
}

/** One atom (`a`, `\d`, `[ab]`, `\p{L}`) as a test of one character, as the pattern's flags read it. */
function characterTest(atom: string): (char: string) => boolean {
  const whole = new RegExp(`^(?:${atom})$`, "u");
  const known = new Map<string, boolean>();
  return (char) => known.get(char) ?? known.set(char, whole.test(char)).get(char) ?? false;
}

interface Parsed {
  alternatives: Item[][];
  end: number;
}

/** The alternatives of `source` from `start` to the `)` that closes them, or its end. */
function alternativesFrom(source: string, start: number): Parsed {
  const alternatives: Item[][] = [[]];
  const at = { index: start };
  while (at.index < source.length && source[at.index] !== ")") {
    if (source[at.index] === "|") {
      alternatives.push([]);
      at.index += 1;
      continue;
    }
    const item = itemAt(source, at.index);
    alternatives[alternatives.length - 1]?.push(item.item);
    at.index = item.end;
  }
  return { alternatives, end: at.index };
}

/** The item at `index` with its repeat, and where it ends. */
function itemAt(source: string, index: number): { item: Item; end: number } {
  const shaped = shapeAt(source, index);
  const repeat = repeatAt(source.slice(shaped.end));
  return { item: { ...shaped.shape, min: repeat.min, max: repeat.max }, end: shaped.end + repeat.length };
}

function shapeAt(source: string, index: number): { shape: Shape; end: number } {
  if (source.startsWith(GROUP_OPEN, index)) {
    const inner = alternativesFrom(source, index + GROUP_OPEN.length);
    return { shape: { kind: "group", alternatives: inner.alternatives }, end: inner.end + 1 };
  }
  if (source[index] === "^") return { shape: { kind: "start" }, end: index + 1 };
  if (source[index] === "$") return { shape: { kind: "end" }, end: index + 1 };
  const atom = ATOM.exec(source.slice(index))?.[0] ?? source.charAt(index);
  return { shape: { kind: "character", matches: characterTest(atom) }, end: index + atom.length };
}

/** Thrown when a search passes its budget of steps. */
export class StepBudgetExceeded extends Error {}

type Continuation = (position: number) => boolean;

interface Search {
  text: string[];
  steps: number;
  budget: number;
}

function step(search: Search): void {
  search.steps += 1;
  if (search.steps > search.budget) throw new StepBudgetExceeded(`more than ${search.budget} steps`);
}

function sequence(search: Search, items: Item[], index: number, position: number, next: Continuation): boolean {
  const item = items[index];
  if (!item) return next(position);
  return repeated(search, item, 0, position, (after) => sequence(search, items, index + 1, after, next));
}

/** `item` matched `count` times so far: one more first while it may (an extra one may not be empty), then what follows. */
function repeated(search: Search, item: Item, count: number, position: number, next: Continuation): boolean {
  step(search);
  const more =
    count < item.max && once(search, item, position, (after) => !(count >= item.min && after === position) && repeated(search, item, count + 1, after, next));
  return more || (count >= item.min && next(position));
}

function once(search: Search, item: Item, position: number, next: Continuation): boolean {
  step(search);
  if (item.kind === "start") return position === 0 && next(position);
  if (item.kind === "end") return position === search.text.length && next(position);
  if (item.kind === "group") return item.alternatives.some((alternative) => sequence(search, alternative, 0, position, next));
  const char = search.text[position];
  return char !== undefined && item.matches(char) && next(position + 1);
}

/** The steps a backtracking search for every match of `pattern` in `text` takes, as `matchAll` with
 *  the `gu` flags looks: from each position until a match, then on from where it ended. */
export function backtrackingSteps(pattern: string, text: string, budget: number): { steps: number; matches: number } {
  const items = alternativesFrom(pattern, 0).alternatives;
  const search: Search = { text: [...text], steps: 0, budget };
  const found = { matches: 0, from: 0 };
  while (found.from <= search.text.length) {
    const start = found.from;
    const end = { at: -1 };
    const matched = items.some((alternative) => sequence(search, alternative, 0, start, (position) => ((end.at = position), true)));
    if (matched) found.matches += 1;
    found.from = matched && end.at > start ? end.at : start + 1;
  }
  return { steps: search.steps, matches: found.matches };
}
