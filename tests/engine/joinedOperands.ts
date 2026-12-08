// Operands of `&` written with the text Excel joins for each, on a row where A1 is blank,
// B1 holds 2 and C1 holds "t", and a check of the operand rule by reference name.

import assert from "node:assert/strict";
import { standsAloneInConcat } from "../../src/engine/concatOperand.ts";

/** standsAloneInConcat for the first occurrence of `ref` in `expr`. */
export const aloneInConcat = (expr: string, ref = "A1"): boolean => {
  const start = expr.indexOf(ref);
  assert.ok(start >= 0, `${ref} is in ${expr}`);
  return standsAloneInConcat(expr, start, start + ref.length);
};

export interface JoinedOperand {
  text: string;
  joins: string;
}

export const JOINED_OPERANDS: readonly JoinedOperand[] = [
  { text: "A1", joins: "" },
  { text: "(A1)", joins: "" },
  { text: " A1 ", joins: "" },
  { text: "A1+1", joins: "1" },
  { text: "A1*B1", joins: "0" },
  { text: "-A1", joins: "0" },
  { text: "(A1-B1)", joins: "-2" },
  { text: "B1", joins: "2" },
  { text: "C1", joins: "t" },
  { text: '"q"', joins: "q" },
  { text: "Z9", joins: "" },
];
