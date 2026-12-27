/**
 * A reader's argument that is, whole, an IFERROR call answering alike each time, its first argument answering no table,
 * catches the #REF! of a reference there to a sheet the workbook lacks (blankChoice.ts reads such a cell as filled):
 * such a sheet then fails nothing outside it. Pure: whether a text answers a table, and alike, is injected.
 */
import { callParts } from "./unionCalls";

/** What tells an IFERROR that catches: whether a text may answer a table, and whether it answers alike again. */
export interface CatchReaders {
  answersTable: (text: string) => boolean;
  answersAlike: (text: string) => boolean;
}

/** `arg` without the first argument of the IFERROR call it is, where that call catches as `CatchReaders` tell; `arg`
 *  as written otherwise. */
export function withCaughtFirstArgumentDropped(arg: string, { answersTable, answersAlike }: CatchReaders): string {
  const call = callParts(arg.trim());
  const [first, ...rest] = call?.args ?? [];
  if (call?.name !== "IFERROR" || first === undefined || first.trim() === "") return arg;
  return answersTable(first.trim()) || !answersAlike(arg.trim()) ? arg : `IFERROR(,${rest.join(",")})`;
}
