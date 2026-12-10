/**
 * Whether a pattern can backtrack without end. JavaScript's RegExp has no time limit and the engine
 * calculates synchronously, so `^(a+)+$` against many a's and a b freezes the page. The shape behind it:
 * a part repeated more than once whose matches can be split between repeats in more than one way — a
 * piece of varying length in it can take what follows that piece (`(a+)+`, `(\w+\s?)*`, `(.*a){9}`), or
 * two of its alternatives start alike (`(a|ab)+`, or `(?:(?:\d?|,?)a)+`, where both can match nothing). A
 * separator the piece cannot take (`(\d+\.)+`) settles where each repeat ends.
 */

/** Characters a set is tried against: printable ASCII, the common white space and a few beyond, and
 *  (added per pattern) every character the pattern writes or names by its code. */
const BASE_PROBE = [..."\t\n\r", ...Array.from({ length: 0x7f - 0x20 }, (_, offset) => String.fromCharCode(0x20 + offset)), ..." éßあ漢😀"];

type CharacterSet = ReadonlySet<string>;
const EMPTY: CharacterSet = new Set();
const UNBOUNDED = Number.POSITIVE_INFINITY;

interface Repeat {
  min: number;
  max: number;
}
type NodeShape = { kind: "characters"; set: CharacterSet } | { kind: "position" } | { kind: "group"; alternatives: PatternNode[][]; looksAround: boolean };
type PatternNode = Repeat & NodeShape;

/** The steps the check has taken: each node it visits, and each character a set operation touches. A
 *  test passes its own to see that the work grows with the pattern's length and no faster. */
export interface Work {
  steps: number;
}

function union(sets: CharacterSet[], work: Work): CharacterSet {
  work.steps += sets.reduce((count, set) => count + set.size, 0);
  return new Set(sets.flatMap((set) => [...set]));
}

function overlaps(a: CharacterSet, b: CharacterSet, work: Work): boolean {
  work.steps += a.size;
  return [...a].some((char) => b.has(char));
}

/** What may follow a node: layers read together, so a follow set grows by adding to its top layer and
 *  never copies the ones below. They grow in number with nesting, not with a sequence's length. */
type Follow = readonly CharacterSet[];
const NO_FOLLOW: Follow = [];

function overlapsFollow(set: CharacterSet, follow: Follow, work: Work): boolean {
  work.steps += set.size * follow.length;
  return [...set].some((char) => follow.some((layer) => layer.has(char)));
}

interface Reading {
  flags: string;
  probe: string[];
  /** Every probe character: what an atom no probe character matches is taken to share with anything. */
  every: CharacterSet;
  work: Work;
}

const HEX = 16;
const CODE_ESCAPE = /\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2}))/g;

/** The probe for `source`: the base characters, the ones it writes, and the ones its escapes name. */
function readingOf(source: string, flags: string, work: Work): Reading {
  const named = [...source.matchAll(CODE_ESCAPE)].map((match) => String.fromCodePoint(parseInt(match[1] ?? match[2] ?? match[3] ?? "0", HEX)));
  const probe = [...new Set([...BASE_PROBE, ...source, ...named])];
  work.steps += source.length + probe.length;
  return { flags, probe, every: new Set(probe), work };
}

/** The probe characters one atom (`a`, `\d`, `[^x]`, `.`) matches, or all of them when it matches
 *  none (a script or class the probe misses), so an overlap is never missed. */
function setOf(atom: string, reading: Reading): CharacterSet {
  try {
    const whole = new RegExp(`^(?:${atom})$`, reading.flags);
    reading.work.steps += reading.probe.length;
    const matched = reading.probe.filter((char) => whole.test(char));
    return matched.length > 0 ? new Set(matched) : reading.every;
  } catch {
    return reading.every;
  }
}

/** The quantifier at `index` (`*`, `+`, `?`, `{n}`, `{n,}`, `{n,m}`, each lazy or not) and its length. */
function quantifierAt(source: string, index: number): Repeat & { length: number } {
  const brace = /^\{(\d+)(,(\d*))?\}/.exec(source.slice(index));
  const simple: Record<string, Repeat> = { "*": { min: 0, max: UNBOUNDED }, "+": { min: 1, max: UNBOUNDED }, "?": { min: 0, max: 1 } };
  const repeat = brace
    ? { min: Number(brace[1]), max: brace[2] === undefined ? Number(brace[1]) : brace[3] ? Number(brace[3]) : UNBOUNDED }
    : simple[source[index] ?? ""];
  if (!repeat) return { min: 1, max: 1, length: 0 };
  const length = brace ? brace[0].length : 1;
  return { ...repeat, length: length + (source[index + length] === "?" ? 1 : 0) };
}

/** The length of the escape at `index`: `\u{…}`, `\p{…}`, `\k<…>`, `\uXXXX`, `\xHH`, `\cX`, or two characters. */
function escapeLength(source: string, index: number): number {
  const rest = source.slice(index);
  const braced = /^\\[uPpk][{<][^}>]*[}>]/.exec(rest) ?? /^\\u[0-9a-fA-F]{4}/.exec(rest) ?? /^\\x[0-9a-fA-F]{2}/.exec(rest) ?? /^\\c[A-Za-z]/.exec(rest);
  return braced ? braced[0].length : 2;
}

/** The length of the character class at `index`, through its closing `]`. */
function classLength(source: string, index: number): number {
  const step = (at: number): number => (source[at] === "\\" ? at + escapeLength(source, at) : at + 1);
  const close = (at: number): number => (at >= source.length || source[at] === "]" ? at : close(step(at)));
  return close(step(index)) + 1 - index;
}

const POSITIONS = new Set(["^", "$", "\\b", "\\B"]);
const BACKREFERENCE = /^\\(?:[1-9]|k<)/;

/** The atom at `index` without its quantifier: a node and how many characters it took. */
function atomAt(source: string, index: number, reading: Reading): { node: NodeShape; length: number } {
  const length = atomLength(source, index);
  const text = source.slice(index, index + length);
  if (POSITIONS.has(text)) return { node: { kind: "position" }, length };
  return { node: { kind: "characters", set: BACKREFERENCE.test(text) ? reading.every : setOfAtom(text, reading) }, length };
}

/** A character written as itself is its own set (and its other case's, ignoring case), with no probe to
 *  try; anything else is tried against the probe. */
function setOfAtom(text: string, reading: Reading): CharacterSet {
  if (text.startsWith("\\") || text.startsWith("[") || text === ".") return setOf(text, reading);
  return reading.flags.includes("i") ? new Set([text, text.toLowerCase(), text.toUpperCase()]) : new Set([text]);
}

/** The length of the atom at `index`: a class, an escape, or one character (a whole code point). */
function atomLength(source: string, index: number): number {
  if (source[index] === "[") return classLength(source, index);
  if (source[index] === "\\") return escapeLength(source, index);
  return String.fromCodePoint(source.codePointAt(index) ?? 0).length;
}

const LOOKAROUND = /^\(\?(?:=|!|<=|<!)/;
const GROUP_PREFIX = /^\((?:\?:|\?<[^>=!]+>|\?=|\?!|\?<=|\?<!)?/;

/** The alternatives from `index` to the `)` that closes them (or the end), and where that is. */
function alternativesFrom(source: string, start: number, reading: Reading): { alternatives: PatternNode[][]; end: number } {
  const alternatives: PatternNode[][] = [[]];
  const state = { index: start };
  while (state.index < source.length && source[state.index] !== ")") {
    if (source[state.index] === "|") {
      alternatives.push([]);
      state.index += 1;
      continue;
    }
    const item = itemAt(source, state.index, reading);
    alternatives[alternatives.length - 1]?.push(item.node);
    state.index += item.length;
  }
  return { alternatives, end: state.index };
}

/** The item at `index`: an atom or a bracketed group, with the quantifier after it. */
function itemAt(source: string, index: number, reading: Reading): { node: PatternNode; length: number } {
  reading.work.steps += 1;
  const prefix = source[index] === "(" ? (GROUP_PREFIX.exec(source.slice(index))?.[0] ?? "(") : "";
  const inner = prefix ? alternativesFrom(source, index + prefix.length, reading) : null;
  const atom = inner ? null : atomAt(source, index, reading);
  const node: NodeShape = inner
    ? { kind: "group", alternatives: inner.alternatives, looksAround: LOOKAROUND.test(prefix) }
    : (atom?.node ?? { kind: "position" });
  const quantifiedLength = inner ? inner.end + 1 - index : (atom?.length ?? 1);
  const quantifier = quantifierAt(source, index + quantifiedLength);
  return { node: { ...node, min: quantifier.min, max: quantifier.max }, length: quantifiedLength + quantifier.length };
}

const consumes = (node: PatternNode): boolean => !(node.kind === "position" || (node.kind === "group" && node.looksAround));

function nullable(node: PatternNode, work: Work): boolean {
  work.steps += 1;
  if (node.min === 0 || !consumes(node)) return true;
  return node.kind === "group" && node.alternatives.some((sequence) => sequence.every((inner) => nullable(inner, work)));
}

type GroupNode = Extract<PatternNode, { kind: "group" }>;

/** A node's own characters, or for a group the union of the sets `ofGroup` gives; none for a position
 *  or a lookaround, which take no character. */
function setOfNode(node: PatternNode, work: Work, ofGroup: (group: GroupNode) => CharacterSet[]): CharacterSet {
  work.steps += 1;
  if (!consumes(node)) return EMPTY;
  if (node.kind !== "group") return node.kind === "characters" ? node.set : EMPTY;
  return union(ofGroup(node), work);
}

/** Every character `node` can take. */
const charactersOf = (node: PatternNode, work: Work): CharacterSet =>
  setOfNode(node, work, (group) => group.alternatives.flat().map((inner) => charactersOf(inner, work)));

/** The characters `nodes` can start with: each node's while the ones before it can match nothing. */
function firstOfSequence(nodes: PatternNode[], work: Work): CharacterSet {
  const reached = nodes.findIndex((node) => !nullable(node, work));
  return union(
    nodes.slice(0, reached === -1 ? nodes.length : reached + 1).map((node) => firstOf(node, work)),
    work,
  );
}

function firstOf(node: PatternNode, work: Work): CharacterSet {
  return setOfNode(node, work, (group) => group.alternatives.map((sequence) => firstOfSequence(sequence, work)));
}

/** Whether two of `sets` share a character: each against all before it, gathered as it goes. */
function alike(sets: CharacterSet[], work: Work): boolean {
  const seen = new Set<string>();
  return sets.some((set) => {
    if (overlaps(set, seen, work)) return true;
    work.steps += set.size;
    set.forEach((char) => seen.add(char));
    return false;
  });
}

/** Whether two alternatives start alike. In a group that must match, one that can match nothing also
 *  starts with what follows the group (`(?:a|)a` splits as `(?:a|aa)` does), so it starts alike with
 *  another that can take that, and two such start alike (each with no character). Not in a group that
 *  may match nothing (`?`, `*`), where a repeat that took nothing is dropped. */
function alternativesStartAlike(alternatives: PatternNode[][], min: number, follow: Follow, work: Work): boolean {
  const firsts = alternatives.map((sequence) => firstOfSequence(sequence, work));
  if (alike(firsts, work)) return true;
  if (min === 0) return false;
  const empty = alternatives.map((sequence) => sequence.every((node) => nullable(node, work)));
  const emptyCount = empty.filter(Boolean).length;
  return emptyCount > 1 || (emptyCount === 1 && firsts.some((first, index) => !empty[index] && overlapsFollow(first, follow, work)));
}

/** Whether a node can end in more than one place: its length varies (`a+`, `a?`, `a{1,3}`) and it can
 *  take what follows it (inside a repeat, the next repeat's start included). */
const slides = (node: PatternNode, follow: Follow, work: Work): boolean =>
  consumes(node) && node.min !== node.max && overlapsFollow(charactersOf(node, work), follow, work);

/** How many ways `nodes`, with `followAfter` after them, can split a match: the count of pieces that
 *  can slide, each one multiplying the ways to split by the text's length, or UNBOUNDED once a piece
 *  slides inside a repeat, where the ways grow with the text without limit. */
function slidingIn(nodes: PatternNode[], followAfter: Follow, repeated: boolean, work: Work): number {
  return nodes.reduceRight((run, node) => (run.count === UNBOUNDED ? run : runBefore(node, run, repeated, work)), runOver(followAfter, 0)).count;
}

/** Nodes from the right that can all match nothing: the starts they gather (the top layer of what
 *  follows the node before them, on what follows the run), and the count of the nodes after. */
interface Run {
  count: number;
  gathered: Set<string>;
  follow: Follow;
}

function runOver(below: Follow, count: number): Run {
  const gathered = new Set<string>();
  return { count, gathered, follow: [gathered, ...below] };
}

/** The run once `node` is scored against what follows it: its start joins the run, or, when it must
 *  take a character, begins a new one. */
function runBefore(node: PatternNode, run: Run, repeated: boolean, work: Work): Run {
  const count = run.count + slidingAt(node, run.follow, repeated, work);
  const first = firstOf(node, work);
  if (!nullable(node, work)) return runOver([first], count);
  work.steps += first.size;
  first.forEach((char) => run.gathered.add(char));
  return { ...run, count };
}

/** The same for one node: a sliding piece (UNBOUNDED inside a repeat), alternatives starting alike
 *  inside a repeat, and what is inside a group, where a group matched more than once is followed by
 *  its own start too. */
function slidingAt(node: PatternNode, follow: Follow, repeated: boolean, work: Work): number {
  work.steps += 1;
  const own = slides(node, follow, work) ? (repeated ? UNBOUNDED : 1) : 0;
  if (node.kind !== "group" || own === UNBOUNDED) return own;
  const again = node.max > 1;
  const inside = again ? [firstOf(node, work), ...follow] : follow;
  if ((repeated || again) && alternativesStartAlike(node.alternatives, node.min, inside, work)) return UNBOUNDED;
  return node.alternatives.reduce((count, sequence) => count + slidingIn(sequence, inside, repeated || again, work), own);
}

/** Pieces that can slide outside any repeat, as `\d+\d+` or `.*a.*a`, at most: each multiplies the
 *  work by the text's length, so a few are quick and many (`a?a?a?…` against many a's) are not. */
const MAX_SLIDING_PIECES = 3;

/** Whether the JavaScript pattern `source` (one RegExp accepts with `flags`) can backtrack without end.
 *  A pattern nested too deeply to walk is taken to: the check must answer, and such a pattern is no
 *  formula's. */
export function backtracksWithoutEnd(source: string, flags: string, work: Work = { steps: 0 }): boolean {
  try {
    const reading = readingOf(source, flags.includes("i") ? "ui" : "u", work);
    const pieces = alternativesFrom(source, 0, reading).alternatives.map((sequence) => slidingIn(sequence, NO_FOLLOW, false, work));
    return pieces.some((count) => count > MAX_SLIDING_PIECES);
  } catch {
    return true;
  }
}
