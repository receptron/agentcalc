/**
 * The range arguments whose error is found only where the call reads them. A calculation that may draw is not evaluated
 * ahead of the call (`SUMIF(IF(TRUE,1/0,RAND()),1)`), and when it answers one value the range readers would read it as
 * no cells; the reading evaluates it once instead and fails with the error it is, as the same choice drawing nothing
 * fails ahead of the call. Every range place after it waits for its reading too, so an error there does not come first.
 */
import { stripOuterParens } from "./outerParens";
import { blankedLiterals } from "./percentOperator";
import { rangeArgumentPlaces } from "./rangeArguments";
import { isUnion } from "./referenceAreas";
import { isSoleReference } from "./spillCandidate";

/** What deciding whether an argument's error waits for the call's reading asks. */
export interface ErrorReadTests {
  /** Whether the argument is evaluated ahead of the call for its error (`RangeReading.decidedAhead`). */
  readonly decidedAhead: (inner: string) => boolean;
  /** Whether the argument may answer a table, which the range readers evaluate themselves. */
  readonly answersTable: (inner: string) => boolean;
}

/** Whether the range readers read `inner` as no cells, so its error is found only by evaluating it: no reference, union
 *  or table, and no range operator, as a range ending at a call is read as a range (valueCallRangeEnd.ts). */
const readAsNoCells = (inner: string, tests: ErrorReadTests): boolean =>
  inner !== "" && !isSoleReference(inner) && !blankedLiterals(inner).includes(":") && !tests.answersTable(inner);

const innerOf = (arg: string): string => (isUnion(arg.trim()) ? "" : stripOuterParens(arg.trim()).trim());

/** The arguments of `name`'s call, as `key` writes them, whose error waits for the call's reading: from the first
 *  range place read as no cells that is not decided ahead, every range place read as no cells. */
export const errorReadKeys = (name: string, args: readonly string[], tests: ErrorReadTests, key: (arg: string) => string): ReadonlySet<string> => {
  const places = rangeArgumentPlaces(name, args.length).map((place) => innerOf(args[place] ?? ""));
  const first = places.findIndex((inner) => readAsNoCells(inner, tests) && !tests.decidedAhead(inner));
  return new Set(
    first === -1
      ? []
      : places
          .slice(first)
          .filter((inner) => readAsNoCells(inner, tests))
          .map(key),
  );
};

/** Whether the reading of `key` checks its error: it is one of `keys`, or no reference and part of one, the branch a
 *  choice among them was decided to (`COUNTBLANK` reads `IF(RAND()>2,1,#N/A)` as `#N/A` once it has drawn). */
export const checksErrorWhereRead = (key: string, keys: ReadonlySet<string>): boolean =>
  keys.has(key) || (key !== "" && !isSoleReference(key) && !isUnion(key) && [...keys].some((written) => written.includes(key)));
