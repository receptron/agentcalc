/**
 * Where blankChoice.ts reads a cell on a sheet the workbook lacks as filled: in the first argument, answering no table,
 * of an IFERROR that is, whole, an argument read as a reference (`argumentsAsReferences`) and answers alike again.
 * There the sheet fails nothing outside the IFERROR, so a read ahead that refuses a missing sheet looks past it. Pure:
 * which calls read their arguments as references, and which texts answer a table or alike, is injected.
 */
import { calledNamesAt } from "./answersAlike";
import { argumentStarts } from "./argumentStarts";
import { parseFunctionArgs } from "./expressionText";
import { stripOuterParens } from "./outerParens";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { callParts } from "./unionCalls";

/** What tells an IFERROR that catches: which calls read their arguments as references, and which texts answer a
 *  table or alike when read again. */
export interface CatchReaders {
  readsAsReferences: (name: string) => boolean;
  answersTable: (text: string) => boolean;
  answersAlike: (text: string) => boolean;
}

interface Span {
  start: number;
  end: number;
}

/** `arg`, itself an argument read as a reference, with the first argument of each IFERROR that catches there blanked
 *  to spaces, its length kept. */
export function withCaughtFirstArgumentsBlanked(arg: string, readers: CatchReaders): string {
  const blanked = blankedLiterals(arg);
  const arguments_ = [{ start: 0, end: arg.length }, ...calledNamesAt(blanked).flatMap((call) => argumentsRead(arg, blanked, call, readers))];
  const caught = arguments_.flatMap((span) => caughtFirstArgument(arg, span, readers) ?? []);
  return caught.reduce((text, { start, end }) => `${text.slice(0, start)}${" ".repeat(end - start)}${text.slice(end)}`, arg);
}

/** The spans of the arguments of the call named `name` at `start` in `text`, where it reads them as references. */
function argumentsRead(text: string, blanked: string, { name, start }: { name: string; start: number }, readers: CatchReaders): Span[] {
  // The evaluator calls a function only with its bracket right after the name (`SUM (…)` is no call).
  const open = blanked[start + name.length] === "(" ? start + name.length : -1;
  const close = open === -1 ? -1 : closingBracket(blanked, open);
  if (close === -1 || !readers.readsAsReferences(name.toUpperCase())) return [];
  const call = text.slice(start, close + 1);
  const starts = argumentStarts(call) ?? [];
  const args = parseFunctionArgs(call.slice(open - start + 1, -1));
  return starts.map((at, place) => ({ start: start + at, end: start + at + (args[place]?.length ?? 0) }));
}

/** The span of the first argument of the IFERROR the argument at `span` is, whole, where it catches; null otherwise. */
function caughtFirstArgument(text: string, span: Span, { answersTable, answersAlike }: CatchReaders): Span | null {
  const arg = text.slice(span.start, span.end).trim();
  const call = callParts(arg);
  const first = call?.args[0] ?? "";
  if (call?.name !== "IFERROR" || first.trim() === "" || answersTable(first.trim()) || !answersAlike(arg)) return null;
  const inner = stripOuterParens(arg);
  const firstAt = argumentStarts(inner)?.[0];
  const innerAt = text.indexOf(inner, span.start);
  return firstAt === undefined || innerAt === -1 ? null : { start: innerAt + firstAt, end: innerAt + firstAt + first.length };
}
