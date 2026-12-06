// Generated formulas at the edges of Excel's grammar and grid: operators and separators Excel refuses
// (`1**2`, `1,2`), references past column XFD or row 1048576, and the valid spellings beside them
// (`1++2`, `XFD1048576`, a LET name past the grid) that must read as before.

import { expression } from "./formulaGenerator.ts";
import { pick, type Random } from "./seededRandom.ts";

export const REFUSED_OPERATORS = ["**", "&&", "==", "!=", "//", "^^", "=<", "><", "=>"];
export const REFUSED_SEPARATORS = [",", ";"];

export const OFF_GRID_REFERENCES = [
  "XFE1",
  "$XFE$1",
  "xfe1",
  "A1048577",
  "A$1048577",
  "A0",
  "ZZZZ2",
  "Sheet2!XFE1",
  "'My Sheet'!A1048577",
  "A1:XFE1",
  "A1:A1048577",
  "A1:Sheet2",
  "Sheet2!A1:XFE2",
  "XFE:XFE",
  "A:XFE",
  "1048577:1048577",
  "0:1",
];

// Valid formulas beside the refused and off-grid ones: each reads in Excel, and must here as it did before.
export const VALID_EDGES = [
  "1++2",
  "1--2",
  "1%%",
  "-A1",
  "A1<>B1",
  "A1<=B1",
  "A1>=B1",
  "SUM((A1,B1))",
  "SUM(A1,,B1)",
  "{1,2;3,4}",
  '"**,;"',
  "XFD1048576",
  "SUM(A1:XFD1)",
  "SUM(A1:A1048576)",
  "SUM(XFD:XFD)",
  "SUM(1048576:1048576)",
  "LET(abcd1,1,abcd1+1)",
  "LAMBDA(xfe1,xfe1*2)(3)",
  "LOG10(100)",
  "MAP({1,4},SQRT)",
  "Sheet2!A1",
  "'My Sheet'!B2",
];

export type StrictKind = "refused" | "offGrid" | "valid";

export interface StrictCase {
  kind: StrictKind;
  formula: string;
}

const refused = (random: Random): string => {
  const spelling = random() < 0.5 ? pick(random, REFUSED_OPERATORS) : pick(random, REFUSED_SEPARATORS);
  const pair = `${expression(random, 2)}${spelling}${expression(random, 2)}`;
  return random() < 0.5 || REFUSED_SEPARATORS.includes(spelling) ? pair : `IF(${pair},1,0)`;
};

/** One formula body (no `=`) of `kind`, its operands drawn from the general generator. */
export function strictCase(random: Random, kind: StrictKind = pick(random, ["refused", "offGrid", "valid"])): StrictCase {
  if (kind === "refused") return { kind, formula: refused(random) };
  if (kind === "offGrid") return { kind, formula: pick(random, OFF_GRID_REFERENCES) };
  return { kind, formula: pick(random, VALID_EDGES) };
}
