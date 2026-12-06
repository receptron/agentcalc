/**
 * How a COUNTIF-family criteria treats a blank cell and a formula's empty text (`=""`), which Excel tells
 * apart: `"="` matches only the blank, `"<>"` only the empty text, `""` both, and a pattern of `*` alone
 * matches the empty text (it is text) but never a blank. Any other criteria treats both as its matcher
 * treats `""`. `<>` stays the exact negation of `=`. Pure.
 */
import { hasWildcard } from "./textFold";

/** A criteria's answer for a blank cell and for a cell holding a formula's empty text. */
export interface BlankReadings {
  blank: boolean;
  emptyText: boolean;
}

const EQUATING = new Set(["=", "=="]);
const NEGATING = new Set(["<>", "!="]);

/** A criteria's leading comparison operator and what it compares against. */
export const CRITERIA_OPERATOR = /^([><=!]+)(.+)$/;

/** The text a criteria compares cells against and whether it negates the comparison; null for an ordering. */
function equalityBody(criteria: string): { body: string; negated: boolean } | null {
  const [, op, body] = CRITERIA_OPERATOR.exec(criteria) ?? [];
  if (op === undefined || body === undefined) return { body: criteria, negated: false };
  if (EQUATING.has(op)) return { body, negated: false };
  return NEGATING.has(op) ? { body, negated: true } : null;
}

/** The criteria's answers, given `matchesEmpty`: what its matcher answers for "". */
export function blankReadings(criteria: string, matchesEmpty: boolean): BlankReadings {
  if (criteria === "=") return { blank: true, emptyText: false };
  if (criteria === "<>") return { blank: false, emptyText: true };
  const equality = equalityBody(criteria);
  if (!equality) return { blank: matchesEmpty, emptyText: matchesEmpty };
  const equalsEmpty = matchesEmpty !== equality.negated;
  const equalsBlank = equalsEmpty && !hasWildcard(equality.body);
  return { blank: equalsBlank !== equality.negated, emptyText: matchesEmpty };
}
