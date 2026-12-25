/**
 * Which choosing calls that may answer a table answer the operand they pick, so that a call reading one at a range
 * place may take the pick in its place (rangeSettlement.ts). Pure: the table test is injected.
 */
import { stripOuterParens } from "./outerParens";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { parseFunctionArgs } from "./expressionText";
import { mayNameReference } from "./rangeArguments";

// A choosing call deciding by its conditions alone: its chosen operand is read only once it is chosen.
const CHOOSES_BY_CONDITION = /^(IF|IFS|CHOOSE|SWITCH)\s*\(/i;
const REDUCE_CALL = /\bREDUCE\s*\(/gi;
const LITERAL = /^(?:[-+]?(?:\d+\.?\d*|\.\d+)(?:E[-+]?\d+)?|TRUE|FALSE|"(?:[^"]|"")*")$/i;
// A draw answering one value from one-value operands, so a REDUCE over it from a literal answers one value.
const ONE_VALUE_DRAW = /^(?:RAND|RANDBETWEEN)$/i;

interface ChoosingCall {
  readonly name: string;
  readonly args: string[];
}

/** The arguments of the whole choosing call `text` deciding by its conditions, by name, or null for any other text. */
function choosingCall(text: string): ChoosingCall | null {
  const inner = stripOuterParens(text.trim()).trim();
  const name = CHOOSES_BY_CONDITION.exec(inner)?.[1]?.toUpperCase();
  const open = inner.indexOf("(");
  if (name === undefined || closingBracket(blankedLiterals(inner), open) !== inner.length - 1) return null;
  return { name, args: parseFunctionArgs(inner.slice(open + 1, -1)) };
}

/** Whether the argument at `place` of a choosing call `name` with `count` arguments is one it may answer with. */
function isBranch(name: string, place: number, count: number): boolean {
  if (name === "IF" || name === "CHOOSE") return place > 0;
  if (name === "IFS") return place % 2 === 1;
  return place > 0 && (place % 2 === 0 || place === count - 1);
}

/** Whether `args` of a REDUCE call fold a one-value draw from a literal: it answers one value whatever it folds over. */
const foldsOneValue = (args: readonly string[]): boolean =>
  args.length === 3 && LITERAL.test(args[0]?.trim() ?? "") && ONE_VALUE_DRAW.test(args[2]?.trim() ?? "");

/** `text` with each REDUCE call folding a one-value draw from a literal written as `0`, the one value it answers. */
export function withoutOneValueFolds(text: string): string {
  const blanked = blankedLiterals(text);
  const spans = [...blanked.matchAll(REDUCE_CALL)].flatMap((match) => {
    const open = match.index + match[0].length - 1;
    const close = closingBracket(blanked, open);
    return close > open && foldsOneValue(parseFunctionArgs(text.slice(open + 1, close))) ? [{ start: match.index, end: close + 1 }] : [];
  });
  return spans.reduceRight((written, { start, end }) => (end <= written.length ? `${written.slice(0, start)}0${written.slice(end)}` : written), text);
}

/** The rows and columns of an array constant written as `text` (`{1,2;3,4}` is "2x2"), or null for any other text. */
function constantShape(text: string): string | null {
  const blanked = blankedLiterals(text.trim());
  if (!/^\{[^{}]*\}$/.test(blanked)) return null;
  const rows = blanked.slice(1, -1).split(";");
  return `${rows.length}x${rows[0]?.split(",").length ?? 0}`;
}

/** Whether every branch is an array constant of one shape, which a one-cell table condition spreads to that shape. */
function alikeConstants(branches: readonly string[]): boolean {
  const shapes = new Set(branches.map(constantShape));
  return shapes.size === 1 && !shapes.has(null);
}

/** Whether a choosing call that may answer a table answers the operand it picks, unchanged: no condition of it, or of
 *  a choice it may pick, may answer a table of more than one cell, and a one-cell one only beside branches answering
 *  no table or constants of one shape (a table condition spreads the call over its branches), and no branch may name
 *  a reference, which the readers read as one. */
export function picksAsOperand(text: string, answersTable: (text: string) => boolean): boolean {
  const call = choosingCall(text);
  if (call === null) return false;
  const branches = call.args.filter((_, place) => isBranch(call.name, place, call.args.length));
  const conditions = call.args.filter((_, place) => !isBranch(call.name, place, call.args.length));
  if (conditions.some((condition) => answersTable(withoutOneValueFolds(condition)))) return false;
  if (conditions.some(answersTable) && !branches.every((branch) => !answersTable(branch)) && !alikeConstants(branches)) return false;
  return branches.every((branch) => (choosingCall(branch) === null ? !mayNameReference(branch) : picksAsOperand(branch, answersTable)));
}
