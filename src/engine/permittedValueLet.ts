/**
 * The LET calls a range reader may read once at a range place (computedRangeReads.ts), said as what is PERMITTED: one
 * whole LET written, its literals and errors blanked, only in numbers, array constants of no word, operators, brackets
 * no deeper than MAX_BRACKET_DEPTH, commas and words, no word spaced from its bracket and no LET beside other text inside
 * it; a drawing call only as the whole value of one of the outer LET's names; every
 * called word a call `isPermittedCall` allows, and every bare word a name a LET binds where it is written (its own
 * declaration, or a use after that binding's value). Anything else is refused, so some formulas that would read rightly
 * keep the old reading: an outer name, a cell, a sheet, a reference call, a callback or a name run into a number. Pure.
 */

import { MAX_BRACKET_DEPTH } from "./drawingFallback";

// A number, its exponent included, with no word or dot run on after it (`1A1` and `.A2` are cells, not numbers).
const NUMBER = /(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?(?![\w.])/iy;
const WORD = /[A-Z_][\w.]*/iy;
const SPACE = /\s+/y;
const PUNCTUATION = /[-+*/^&=<>%,()]/y;
// An array constant holding no word, so no name: its commas and semicolons stay inside it.
const ARRAY_CONSTANT = /\{[^{}A-Z_]*\}/iy;
// A word that may read as a cell or an R1C1 reference, off the grid or a lone R or C included: refused as a bound name.
const CELL_WORD = /^(?:[A-Z]{1,3}\d+|R\d*C?\d*|C\d*)$/i;
// Calls that draw, permitted only as the whole value of one of the outer LET's names, so each draws once per read.
const DRAWING_CALLS = /^(?:RAND|RANDBETWEEN|RANDARRAY)$/i;
// Calls whose arguments are no plain values: a callback's names, or a reference answered from text or a reference.
const REFUSED_CALLS = /^(?:LAMBDA|INDIRECT|OFFSET|INDEX)$/i;

interface Token {
  kind: "word" | "other";
  text: string;
}
type Item = { kind: "word"; name: string } | { kind: "call"; name: string; args: Item[][] } | { kind: "group"; args: Item[][] } | { kind: "other" };

const TOKEN_PATTERNS: readonly [RegExp, Token["kind"] | null][] = [
  [SPACE, null],
  [NUMBER, "other"],
  [ARRAY_CONSTANT, "other"],
  [WORD, "word"],
  [PUNCTUATION, "other"],
];

/** `text`'s tokens, spaces dropped, or null where some text is none the grammar permits or a word is spaced from its
 *  bracket (`LOG10 (1)`, which the evaluator calls no function). */
function tokensOf(text: string): Token[] | null {
  const tokens: Token[] = [];
  const scan = { at: 0, spacedWord: false };
  while (scan.at < text.length) {
    const found = TOKEN_PATTERNS.map(([pattern, kind]) => {
      pattern.lastIndex = scan.at;
      return { match: pattern.exec(text)?.[0], kind };
    }).find(({ match }) => match !== undefined);
    if (found?.match === undefined || (scan.spacedWord && found.match === "(")) return null;
    scan.spacedWord = found.kind === null ? tokens.at(-1)?.kind === "word" : false;
    if (found.kind !== null) tokens.push({ kind: found.kind, text: found.match });
    scan.at += found.match.length;
  }
  return tokens;
}

/** The items of `tokens` from `at` up to a closing bracket or the end, split at top-level commas, and where it stopped. */
function argumentsFrom(tokens: readonly Token[], start: number): { args: Item[][]; next: number } | null {
  const args: Item[][] = [[]];
  const scan = { at: start };
  for (let token = tokens[scan.at]; token !== undefined && token.text !== ")"; token = tokens[scan.at]) {
    if (token.text === ",") args.push([]);
    const item = token.text === "," ? { item: null, next: scan.at + 1 } : itemAt(tokens, scan.at);
    if (item === null) return null;
    if (item.item !== null) args[args.length - 1]?.push(item.item);
    scan.at = item.next;
  }
  return { args, next: scan.at };
}

/** The item starting at `at`: a call, a bracket group, a bare word or another token. */
function itemAt(tokens: readonly Token[], at: number): { item: Item | null; next: number } | null {
  const token = tokens[at];
  const opens = token?.kind === "word" && tokens[at + 1]?.text === "(";
  if (token?.text === "(" || opens) {
    const inner = argumentsFrom(tokens, at + (opens ? 2 : 1));
    if (inner === null || tokens[inner.next]?.text !== ")") return null;
    const item: Item = token.text === "(" ? { kind: "group", args: inner.args } : { kind: "call", name: token.text.toUpperCase(), args: inner.args };
    return { item, next: inner.next + 1 };
  }
  if (token?.text === ")") return null;
  return { item: token?.kind === "word" ? { kind: "word", name: token.text.toUpperCase() } : { kind: "other" }, next: at + 1 };
}

interface Rules {
  isPermittedCall: (name: string) => boolean;
  isBuiltIn: (name: string) => boolean;
}

/** Whether every item in `items` is permitted where the names in `visible` are bound: a LET inside only as the whole of
 *  its argument or bracket, since a range reader around a LET beside other text may read it more than once. */
const permittedItems = (items: readonly Item[], visible: ReadonlySet<string>, rules: Rules): boolean =>
  items.every((item) => !(isLetCall(item) && items.length > 1) && permittedItem(item, visible, rules));

const isLetCall = (item: Item): boolean => item.kind === "call" && item.name === "LET";

function permittedItem(item: Item, visible: ReadonlySet<string>, rules: Rules): boolean {
  if (item.kind === "other") return true;
  if (item.kind === "word") return visible.has(item.name);
  if (item.kind === "group") return item.args.length === 1 && permittedItems(item.args[0] ?? [], visible, rules);
  if (item.name === "LET") return permittedLet(item.args, visible, rules, false);
  return (
    !REFUSED_CALLS.test(item.name) &&
    !DRAWING_CALLS.test(item.name) &&
    rules.isPermittedCall(item.name) &&
    item.args.every((arg) => permittedItems(arg, visible, rules))
  );
}

/** Whether a LET's `args` are permitted: each name one word spelled as no cell or built-in, each value read with the
 *  names bound before it (in the `outer` LET, a value may be one whole draw), and the body with all of them. */
function permittedLet(args: readonly Item[][], visible: ReadonlySet<string>, rules: Rules, outer: boolean): boolean {
  if (args.length < 3 || args.length % 2 === 0) return false;
  const bound = new Set(visible);
  const pairs = Array.from({ length: (args.length - 1) / 2 }, (_, index): [Item[], Item[]] => [args[2 * index] ?? [], args[2 * index + 1] ?? []]);
  const pairsPermitted = pairs.every(([declared, value]) => {
    const [name] = declared;
    if (declared.length !== 1 || name?.kind !== "word" || CELL_WORD.test(name.name) || rules.isBuiltIn(name.name)) return false;
    const valuePermitted = (outer && isWholeDraw(value, bound, rules)) || permittedItems(value, bound, rules);
    bound.add(name.name);
    return valuePermitted;
  });
  return pairsPermitted && permittedItems(args[args.length - 1] ?? [], bound, rules);
}

/** Whether `value` is one drawing call whose own arguments are permitted. */
function isWholeDraw(value: readonly Item[], visible: ReadonlySet<string>, rules: Rules): boolean {
  const [draw] = value;
  return value.length === 1 && draw?.kind === "call" && DRAWING_CALLS.test(draw.name) && draw.args.every((arg) => permittedItems(arg, visible, rules));
}

/** How deep `tokens`' brackets nest at most. */
const deepestBracket = (tokens: readonly Token[]): number =>
  tokens.reduce(
    (scan, { text }) => {
      const depth = scan.depth + (text === "(" ? 1 : text === ")" ? -1 : 0);
      return { depth, deepest: Math.max(scan.deepest, depth) };
    },
    { depth: 0, deepest: 0 },
  ).deepest;

/** Whether `words` (a whole argument, literals and errors blanked) is one LET call the rules permit. */
export function isPermittedValueLet(words: string, rules: Rules): boolean {
  const tokens = tokensOf(words);
  // The reading below recurses once per bracket, so a deeper text is refused before it.
  if (tokens === null || tokens[0]?.text.toUpperCase() !== "LET" || deepestBracket(tokens) > MAX_BRACKET_DEPTH) return false;
  const parsed = itemAt(tokens, 0);
  return parsed?.item?.kind === "call" && parsed.next === tokens.length && permittedLet(parsed.item.args, new Set(), rules, true);
}
