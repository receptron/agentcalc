/**
 * Brackets that change nothing, dropped before a formula is read, so a formula answers alike with and without them.
 * A pair goes only where the same operator tree survives without it: around one literal or call, or around operators
 * that bind at least as tightly as those beside it (Excel's binary operators all group left to right, so the right
 * side's must bind more tightly). Anything else stays: a call's or reference's brackets, a pair beside a range,
 * whitespace, percent or spill, one holding a separator or whitespace at its own top level, one opening with a sign where an operator stands before
 * it, and a reference or range alone. A formula holding an unresolved `[`, a number run into a name,
 * nested braces or more than `MAX_OPERATORS` operators, or one whose dropped brackets would join their neighbours into another token, keeps every pair. Pure.
 */

import { formulaTokens, isWhitespace, type FormulaToken } from "./formulaTokens";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const PRECEDENCE: Readonly<Record<string, number>> = { "^": 4, "*": 3, "/": 3, "+": 2, "-": 2, "&": 1, "=": 0, "<": 0, ">": 0 };
const SIGNS = new Set(["+", "-"]);
const OPENERS = new Set(["(", ",", ";"]);
const CLOSERS = new Set([")", ",", ";"]);
const HOLDS_MORE_THAN_AN_OPERAND = new Set([",", ";", "@"]);
const ATOM_KINDS = new Set(["number", "text", "error"]);
/** No binary operator: what a pair holding one operand binds as. */
const OPERAND = Number.POSITIVE_INFINITY;
/** Past this many operators a formula is left as written: a flattened chain of a few hundred terms overruns the
 *  evaluator's stack where the grouped spelling does not. */
const MAX_OPERATORS = 100;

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

/** Where each pair closes: a bracket pair outside array literals by its `(`, and an array literal by its `{`. */
interface Pairs {
  readonly brackets: Map<number, number>;
  readonly braces: Map<number, number>;
}

/** The pairs of `tokens`, whose array literals the syntax check has already validated; null when its brackets or
 *  braces visibly do not pair. */
function pairsOf(tokens: readonly FormulaToken[]): Pairs | null {
  const pairs: Pairs = { brackets: new Map(), braces: new Map() };
  const open: number[] = [];
  let brace = -1;
  for (const [at, token] of tokens.entries()) {
    const text = token.kind === "other" ? token.text : "";
    if (text === "{" && brace !== -1) return null;
    if (text === "{") brace = at;
    else if (text === "}" && brace !== -1) {
      pairs.braces.set(brace, at);
      brace = -1;
    } else if (brace === -1 && text === "(") open.push(at);
    else if (brace === -1 && text === ")") {
      const start = open.pop();
      if (start === undefined) return null;
      pairs.brackets.set(start, at);
    }
  }
  return open.length === 0 && brace === -1 ? pairs : null;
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
function heldBinding(tokens: readonly FormulaToken[], open: number, close: number, pairs: Pairs, dropped: ReadonlyMap<number, number>): number | null {
  let loosest = OPERAND;
  for (let at = open + 1; at < close; at++) {
    const text = otherAt(tokens, at);
    if (text === "(" || text === "{") {
      const end = (text === "(" ? pairs.brackets : pairs.braces).get(at) ?? close;
      loosest = Math.min(loosest, dropped.get(at) ?? OPERAND);
      at = end;
    } else if (text !== null && (HOLDS_MORE_THAN_AN_OPERAND.has(text) || isWhitespace({ text }))) return null;
    else if (isBinaryAt(tokens, at)) loosest = Math.min(loosest, PRECEDENCE[text ?? ""] ?? OPERAND);
  }
  return loosest;
}

/** Whether the pair holds one operand that may stand bare anywhere: a literal, or a call. */
function holdsLoneOperand(tokens: readonly FormulaToken[], open: number, close: number, pairs: Pairs): boolean {
  const first = tokens[open + 1];
  if (close === open + 2) return first !== undefined && ATOM_KINDS.has(first.kind);
  return first?.kind === "word" && otherAt(tokens, open + 2) === "(" && pairs.brackets.get(open + 2) === close - 1;
}

/** Whether the pair at `open` stands alone inside another grouping pair, as in `((a+b))`. */
const doubled = (tokens: readonly FormulaToken[], open: number, close: number, pairs: Pairs): boolean =>
  otherAt(tokens, open - 1) === "(" && pairs.brackets.get(open - 1) === close + 1 && groups(tokens, open - 1);

/** What the pass knows so far: the pairs, the binding of each pair dropped and the first token each dropped pair holds. */
interface Pass {
  readonly tokens: readonly FormulaToken[];
  readonly pairs: Pairs;
  readonly dropped: Map<number, number>;
  readonly firsts: Map<number, string | null>;
}

/** The first token a pair holds once the pairs dropped inside it are gone. */
const firstHeld = ({ tokens, firsts }: Pass, open: number): string | null =>
  firsts.has(open + 1) ? (firsts.get(open + 1) ?? null) : otherAt(tokens, open + 1);

/** The binding a pair holds when it can go, null when it stays. A pair with no operator beside it stays (unless it
 *  stands doubled): around a whole formula it is not redundant in Excel, which does not snap a cancellation there. */
function droppedBinding(pass: Pass, open: number, close: number): number | null {
  const { tokens, pairs, dropped } = pass;
  if (!groups(tokens, open)) return null;
  const left = besideBinding(tokens, open - 1, OPENERS);
  const right = besideBinding(tokens, close + 1, CLOSERS);
  if (left === null || right === null || (left < 0 && right < 0 && !doubled(tokens, open, close, pairs))) return null;
  const isLone = holdsLoneOperand(tokens, open, close, pairs);
  const onlyPair = pairs.brackets.get(open + 1) === close - 1 ? dropped.get(open + 1) : undefined;
  const held = isLone ? OPERAND : (onlyPair ?? heldBinding(tokens, open, close, pairs, dropped));
  if (held === null) return null;
  if (held === OPERAND) return isLone || onlyPair === OPERAND ? OPERAND : null;
  const opensWithSign = SIGNS.has(firstHeld(pass, open) ?? "");
  return held > left && held >= right && !(opensWithSign && left >= 0) ? held : null;
}

/** Whether the pass may read `tokens` at all: no unresolved `[` (its text is masked, not syntax), no number run
 *  into a name (`1E-(B1*4)`, whose exponent is the operand that follows however it is spelled), and few enough
 *  operators that a chain flattened from them stays within what the evaluator's recursion reads. */
const normalizable = (tokens: readonly FormulaToken[]): boolean =>
  tokens.filter((token) => token.kind === "other" && PRECEDENCE[token.text] !== undefined).length <= MAX_OPERATORS &&
  tokens.every((token, at) => !(token.kind === "other" && token.text === "[") && !(token.kind === "word" && tokens[at - 1]?.kind === "number"));

/** Whether `text` reads as the tokens `kept`: a dropped bracket can join its neighbours into one token, as
 *  `1E-(3*4)` would become the number `1E-3`. */
function readsAsKept(text: string, kept: readonly FormulaToken[]): boolean {
  const read = formulaTokens(text, SPREADSHEET_ERRORS);
  return read.length === kept.length && read.every((token, at) => token.kind === kept[at]?.kind && token.text === kept[at]?.text);
}

/** `text` (`tokens` its tokens) with each bracket pair that changes nothing dropped; `text` itself when none does. */
export function withRedundantBracketsDropped(text: string, tokens: readonly FormulaToken[]): string {
  if (!normalizable(tokens)) return text;
  const pairs = pairsOf(tokens);
  if (pairs === null || pairs.brackets.size === 0) return text;
  const pass: Pass = { tokens, pairs, dropped: new Map(), firsts: new Map() };
  [...pairs.brackets.entries()]
    .sort(([, a], [, b]) => a - b)
    .forEach(([open, close]) => {
      const binding = droppedBinding(pass, open, close);
      if (binding === null) return;
      pass.firsts.set(open, firstHeld(pass, open));
      pass.dropped.set(open, binding);
    });
  if (pass.dropped.size === 0) return text;
  const gone = new Set([...pass.dropped.keys()].flatMap((open) => [open, pairs.brackets.get(open) ?? open]));
  const kept = tokens.filter((_, at) => !gone.has(at));
  const unbracketed = kept.map((token) => token.text).join("");
  return readsAsKept(unbracketed, kept) ? unbracketed : text;
}
