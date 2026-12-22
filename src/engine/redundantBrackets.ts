/**
 * Brackets that change nothing, dropped before a formula is read, so a formula answers alike with and without them.
 * A pair goes only where the same operator tree survives without it: around one literal or call, or around operators
 * that bind at least as tightly as those beside it (Excel's binary operators all group left to right, so the right
 * side's must bind more tightly). Anything else stays: a call's or reference's brackets, a pair beside a range, space,
 * percent or spill, one holding a separator or space, one opening with a sign where an operator stands before
 * it, and a reference or range alone. Pure.
 */

import type { FormulaToken } from "./formulaTokens";

const PRECEDENCE: Readonly<Record<string, number>> = { "^": 4, "*": 3, "/": 3, "+": 2, "-": 2, "&": 1, "=": 0, "<": 0, ">": 0 };
const SIGNS = new Set(["+", "-"]);
const OPENERS = new Set(["(", ",", ";"]);
const CLOSERS = new Set([")", ",", ";"]);
const HOLDS_MORE_THAN_AN_OPERAND = new Set([",", ";", " ", "@"]);
const ATOM_KINDS = new Set(["number", "text", "error"]);
/** No binary operator: what a pair holding one operand binds as. */
const OPERAND = Number.POSITIVE_INFINITY;

const otherAt = (tokens: readonly FormulaToken[], at: number): string | null => {
  const token = tokens[at];
  return token?.kind === "other" ? token.text : null;
};

const OPERAND_ENDS = new Set([")", "%", "#", "}"]);

const endsOperand = (token: FormulaToken | undefined): boolean => token !== undefined && (token.kind !== "other" || OPERAND_ENDS.has(token.text));

/** Whether the token at `at` is a binary operator: an operator after an operand, or the second character of `<=`,
 *  `>=` or `<>`. A sign anywhere else is a sign. */
function isBinaryAt(tokens: readonly FormulaToken[], at: number): boolean {
  const text = otherAt(tokens, at);
  if (text === null || PRECEDENCE[text] === undefined) return false;
  if (endsOperand(tokens[at - 1])) return true;
  const before = otherAt(tokens, at - 1);
  return (before === "<" || before === ">") && (text === "=" || text === ">") && isBinaryAt(tokens, at - 1);
}

/** The bracket pairs of `tokens` outside array literals, by their `(`, each to its `)`; null when they do not pair. */
function bracketPairs(tokens: readonly FormulaToken[]): Map<number, number> | null {
  const pairs = new Map<number, number>();
  const open: number[] = [];
  let braces = 0;
  for (const [at, token] of tokens.entries()) {
    const text = token.kind === "other" ? token.text : "";
    if (text === "{" || text === "}") braces += text === "{" ? 1 : -1;
    else if (braces === 0 && text === "(") open.push(at);
    else if (braces === 0 && text === ")") {
      const start = open.pop();
      if (start === undefined) return null;
      pairs.set(start, at);
    }
  }
  return open.length === 0 && braces === 0 ? pairs : null;
}

/** Whether the pair at `open` groups: it stands where an operand starts, not after a name or another operand. */
function groups(tokens: readonly FormulaToken[], open: number): boolean {
  if (open === 0) return true;
  const before = otherAt(tokens, open - 1);
  return before !== null && (OPENERS.has(before) || PRECEDENCE[before] !== undefined);
}

/** The tightest binding of what stands beside a pair: the operator's, -1 for none, null where the pair must stay. */
function besideBinding(tokens: readonly FormulaToken[], at: number, ends: ReadonlySet<string>): number | null {
  const text = at < 0 || at >= tokens.length ? "" : otherAt(tokens, at);
  if (text === "" || (text !== null && ends.has(text))) return -1;
  if (text === null || PRECEDENCE[text] === undefined || !isBinaryAt(tokens, at)) return null;
  return PRECEDENCE[text] ?? null;
}

/** The loosest binding among the binary operators a pair holds at its top level (`OPERAND` for none), counting those
 *  of pairs already dropped inside it; null when it holds more than an operand chain. */
function heldBinding(
  tokens: readonly FormulaToken[],
  open: number,
  close: number,
  pairs: ReadonlyMap<number, number>,
  dropped: ReadonlyMap<number, number>,
): number | null {
  let loosest = OPERAND;
  for (let at = open + 1; at < close; at++) {
    const text = otherAt(tokens, at);
    if (text === "(" || text === "{") {
      const end = text === "(" ? (pairs.get(at) ?? close) : closingBrace(tokens, at);
      loosest = Math.min(loosest, dropped.get(at) ?? OPERAND);
      at = end;
    } else if (text !== null && HOLDS_MORE_THAN_AN_OPERAND.has(text)) return null;
    else if (isBinaryAt(tokens, at)) loosest = Math.min(loosest, PRECEDENCE[text ?? ""] ?? OPERAND);
  }
  return loosest;
}

function closingBrace(tokens: readonly FormulaToken[], open: number): number {
  const end = tokens.findIndex((token, at) => at > open && token.kind === "other" && token.text === "}");
  return end === -1 ? tokens.length : end;
}

/** Whether the pair holds one operand that may stand bare anywhere: a literal, or a call. */
function holdsLoneOperand(tokens: readonly FormulaToken[], open: number, close: number, pairs: ReadonlyMap<number, number>): boolean {
  const first = tokens[open + 1];
  if (close === open + 2) return first !== undefined && ATOM_KINDS.has(first.kind);
  return first?.kind === "word" && otherAt(tokens, open + 2) === "(" && pairs.get(open + 2) === close - 1;
}

/** Whether the pair at `open` stands alone inside another grouping pair, as in `((a+b))`. */
const doubled = (tokens: readonly FormulaToken[], open: number, close: number, pairs: ReadonlyMap<number, number>): boolean =>
  otherAt(tokens, open - 1) === "(" && pairs.get(open - 1) === close + 1 && groups(tokens, open - 1);

/** The first token a pair holds once the pairs dropped inside it are gone. */
function firstHeld(tokens: readonly FormulaToken[], open: number, dropped: ReadonlyMap<number, number>): string | null {
  const at = tokens.findIndex((_, index) => index > open && !(otherAt(tokens, index) === "(" && dropped.has(index)));
  return otherAt(tokens, at);
}

/** The binding a pair holds when it can go, null when it stays. A pair with no operator beside it stays (unless it
 *  stands doubled): around a whole formula it is not redundant in Excel, which does not snap a cancellation there. */
function droppedBinding(
  tokens: readonly FormulaToken[],
  open: number,
  close: number,
  pairs: ReadonlyMap<number, number>,
  dropped: ReadonlyMap<number, number>,
): number | null {
  if (!groups(tokens, open)) return null;
  const left = besideBinding(tokens, open - 1, OPENERS);
  const right = besideBinding(tokens, close + 1, CLOSERS);
  if (left === null || right === null || (left < 0 && right < 0 && !doubled(tokens, open, close, pairs))) return null;
  const onlyPair = pairs.get(open + 1) === close - 1 ? dropped.get(open + 1) : undefined;
  const held = holdsLoneOperand(tokens, open, close, pairs) ? OPERAND : (onlyPair ?? heldBinding(tokens, open, close, pairs, dropped));
  if (held === null) return null;
  if (held === OPERAND) return holdsLoneOperand(tokens, open, close, pairs) || onlyPair === OPERAND ? OPERAND : null;
  const opensWithSign = SIGNS.has(firstHeld(tokens, open, dropped) ?? "");
  return held > left && held >= right && !(opensWithSign && left >= 0) ? held : null;
}

/** `text` (`tokens` its tokens) with each bracket pair that changes nothing dropped; `text` itself when none does. */
export function withRedundantBracketsDropped(text: string, tokens: readonly FormulaToken[]): string {
  const pairs = bracketPairs(tokens);
  if (pairs === null || pairs.size === 0) return text;
  const dropped = new Map<number, number>();
  [...pairs.entries()]
    .sort(([, a], [, b]) => a - b)
    .forEach(([open, close]) => {
      const binding = droppedBinding(tokens, open, close, pairs, dropped);
      if (binding !== null) dropped.set(open, binding);
    });
  if (dropped.size === 0) return text;
  const gone = new Set([...dropped.keys()].flatMap((open) => [open, pairs.get(open) ?? open]));
  return tokens.map((token, at) => (gone.has(at) ? "" : token.text)).join("");
}
