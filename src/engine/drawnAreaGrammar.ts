/**
 * Whether an INDEX area, as a cell formula reads it, is a scalar expression calling one draw that no choice can skip:
 * numbers, arithmetic and comparison operators, brackets and a few scalar functions called with the arguments they take,
 * one of them `RAND` or `RANDBETWEEN`, read whatever any `IF` or `CHOOSE` decides. Such an area draws once, or fails
 * before its draw (`MOD(1/0,RAND())`) and then fails alike at every reading, drawing nothing. The grammar is permitted,
 * not inferred: text, names, references, arrays, `&`, `@`, `:` and anything else are refused. Pure.
 */

// Each permitted function and the fewest and most arguments it takes.
const ARITY: ReadonlyMap<string, readonly [number, number]> = new Map([
  ["RAND", [0, 0]],
  ["RANDBETWEEN", [2, 2]],
  ["INT", [1, 1]],
  ["ABS", [1, 1]],
  ["TRUNC", [1, 2]],
  ["ROUND", [2, 2]],
  ["ROUNDUP", [2, 2]],
  ["ROUNDDOWN", [2, 2]],
  ["MOD", [2, 2]],
  ["IF", [2, 3]],
  ["CHOOSE", [2, 254]],
]);
const DRAWS = new Set(["RAND", "RANDBETWEEN"]);
// Calls whose arguments after the first are read only where chosen.
const CHOOSING = new Set(["IF", "CHOOSE"]);
const BINARY = new Set(["+", "-", "*", "/", "^", "<", ">", "=", "<=", ">=", "<>"]);
const SIGNS = new Set(["+", "-"]);
// Deeper brackets are refused rather than read, keeping the recursive reading within the stack.
const MOST_NESTING = 64;
const NUMBER = /^\d+(?:\.\d+)?%?$/;
// Spaces, a number, a function name before its `(`, or an operator or bracket; anything else stops the reading.
const TOKEN = /\s+|\d+(?:\.\d+)?%?|[A-Za-z][A-Za-z.]*(?=\()|<=|>=|<>|[-+*/^<>=(),]/y;

/** The reading of an area's tokens: where it is, how many draws it called, and how many of those a choice may skip. */
interface AreaReading {
  readonly tokens: readonly string[];
  at: number;
  draws: number;
  skippable: number;
}

/** `text`'s tokens without spaces, or null when a character is no permitted token. */
function areaTokens(text: string): string[] | null {
  const tokens: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(text);
    if (match === null || TOKEN.lastIndex === at) return null;
    if (match[0].trim() !== "") tokens.push(match[0]);
  }
  return tokens;
}

/** Reads one expression: operands joined by binary operators. `chosen` says a choice may skip it. */
function readExpression(reading: AreaReading, chosen: boolean): boolean {
  if (!readOperand(reading, chosen)) return false;
  while (BINARY.has(reading.tokens[reading.at] ?? "")) {
    reading.at += 1;
    if (!readOperand(reading, chosen)) return false;
  }
  return true;
}

/** Reads one operand: signs, then a number, a bracketed expression or a permitted call. */
function readOperand(reading: AreaReading, chosen: boolean): boolean {
  while (SIGNS.has(reading.tokens[reading.at] ?? "")) reading.at += 1;
  const token = reading.tokens[reading.at] ?? "";
  reading.at += 1;
  if (NUMBER.test(token)) return true;
  if (token === "(") return readExpression(reading, chosen) && reading.tokens[reading.at++] === ")";
  return readCall(reading, token.toUpperCase(), chosen);
}

/** Reads a call of `name` from its `(`, counting a draw, with as many arguments as it takes. */
function readCall(reading: AreaReading, name: string, chosen: boolean): boolean {
  const [fewest, most] = ARITY.get(name) ?? [];
  if (fewest === undefined || most === undefined || reading.tokens[reading.at++] !== "(") return false;
  if (DRAWS.has(name)) {
    reading.draws += 1;
    if (chosen) reading.skippable += 1;
  }
  const count = readArguments(reading, CHOOSING.has(name), chosen);
  return count !== null && count >= fewest && count <= most;
}

/** Reads a call's arguments up to its `)`, those after the first chosen where `choosing`; how many, or null. */
function readArguments(reading: AreaReading, choosing: boolean, chosen: boolean): number | null {
  if (reading.tokens[reading.at] === ")") {
    reading.at += 1;
    return 0;
  }
  const counted = { arguments: 0 };
  do {
    if (!readExpression(reading, chosen || (choosing && counted.arguments > 0))) return null;
    counted.arguments += 1;
  } while (reading.tokens[reading.at++] === ",");
  return reading.tokens[reading.at - 1] === ")" ? counted.arguments : null;
}

/** Whether `text` nests round brackets no deeper than a recursive reading of it may safely follow. */
export function nestsShallowly(text: string): boolean {
  const depth = { current: 0, most: 0 };
  Array.from(text).forEach((character) => {
    depth.current += character === "(" ? 1 : character === ")" ? -1 : 0;
    depth.most = Math.max(depth.most, depth.current);
  });
  return depth.most <= MOST_NESTING;
}

/** How deeply `tokens` nest brackets at most. */
const deepestNesting = (tokens: readonly string[]): number =>
  tokens.reduce(
    (depth, token) => {
      const current = depth.current + (token === "(" ? 1 : token === ")" ? -1 : 0);
      return { current, most: Math.max(depth.most, current) };
    },
    { current: 0, most: 0 },
  ).most;

/** Whether `area` is a permitted scalar expression calling one draw that no choice skips. */
export function callsOneDrawUnskipped(area: string): boolean {
  const tokens = areaTokens(area);
  if (tokens === null || tokens.length === 0 || deepestNesting(tokens) > MOST_NESTING) return false;
  const reading: AreaReading = { tokens, at: 0, draws: 0, skippable: 0 };
  return readExpression(reading, false) && reading.at === tokens.length && reading.draws === 1 && reading.skippable === 0;
}
