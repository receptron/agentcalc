// Generated formula bodies (no `=`) mixing range chains with what stands beside them: cells and ranges in brackets or
// not, nested brackets, spaces, calls (choosing, catching, reading at once, binding, invoked), sheets plain and quoted,
// spans of sheets, whole rows and columns, names, errors and literals, joined by `+`, `,`, `&`, `*` or a space.

import { pick, type Random } from "./seededRandom.ts";

const SHEETS = ["", "", "", "Sheet2!", "'My Sheet'!", "Sheet1:Sheet3!", "'Jan:Mar'!", "LET!"];
// XFE and row 1048577 are off the grid, so they read as names.
const COLUMNS = ["A", "B", "$C", "XFD", "XFE"];
const ROWS = ["1", "2", "$3", "1048576", "1048577"];
const SPACES = ["", "", "", " ", "  "];
const LONE_ENDS = ["A:A", "B:C", "1:3", "$2:$2", "A", "3", "myName", "x", "TRUE", "#REF!", "#N/A", "5", '"t"', "{1,2}", "-A1", "+B2"];
const CALLS = ["IF", "CHOOSE", "INDEX", "OFFSET", "INDIRECT", "IFERROR", "IFNA", "SUM", "ROWS", "LET", "LAMBDA", "IFS", "SWITCH", "MAX"];
const JOINS = ["+", ",", " ", "&", "*"];
const MOST_ARGUMENTS = 3;
const MOST_OPERANDS = 4;
const LEAF_SHARE = 0.3;
const BRACKET_SHARE = 0.5;
const CALL_SHARE = 0.65;
const INVOCATION_SHARE = 0.7;
const CHAIN_SHARE = 0.9;

const cell = (random: Random): string => `${pick(random, COLUMNS)}${pick(random, ROWS)}`;

const leaves: readonly ((random: Random) => string)[] = [
  (random) => pick(random, SHEETS) + cell(random),
  (random) => `${pick(random, SHEETS)}${cell(random)}:${cell(random)}`,
  (random) => pick(random, LONE_ENDS),
];

const several = (random: Random, most: number, least: number, make: () => string): string[] =>
  Array.from({ length: least + Math.floor(random() * (most - least + 1)) }, make);

/** One generated expression, `depth` levels deep at most. */
export function chainFormula(random: Random, depth: number): string {
  const roll = random();
  const inner = (): string => chainFormula(random, depth - 1);
  if (depth <= 0 || roll < LEAF_SHARE) return pick(random, leaves)(random);
  if (roll < BRACKET_SHARE) return `(${pick(random, SPACES)}${inner()}${pick(random, SPACES)})`;
  if (roll < CALL_SHARE) return `${pick(random, CALLS)}${pick(random, ["", "", " "])}(${several(random, MOST_ARGUMENTS, 1, inner).join(",")})`;
  if (roll < INVOCATION_SHARE) return `LAMBDA(x,x)(${inner()})`;
  if (roll < CHAIN_SHARE) return several(random, MOST_OPERANDS, 2, inner).join(`${pick(random, SPACES)}:${pick(random, SPACES)}`);
  return `${inner()}${pick(random, JOINS)}${inner()}`;
}

const PLAIN_CELLS = ["A1", "B2", "$C$3", "Sheet2!A1", "'My Sheet'!B1"];
const SHEET_ARGUMENTS = ["Sheet2!B1", "'My Sheet'!C2", "Sheet2!A1:B2"];
const CHAIN_SPACES = ["", "", " "];
const NESTED_SHARE = 0.6;
const LONGER_SHARE = 0.2;
const MORE_TERMS_SHARE = 0.3;
const CALL_FIRST_SHARE = 0.5;
// Where a two-operand chain stands: a whole argument of a call reading it at once, the whole formula, or a place that
// is neither (a catcher, a group, a space, a sign, a binding call, an intersection, a non-first argument).
const PLACES = [
  "SUM(#)",
  "ROWS(#)",
  "MAX(A1,#)",
  "SUM(#,1)",
  "#",
  "IFERROR(#,9)",
  "SUM((#))",
  "SUM(# )",
  "-#",
  "SUM(#)+ROWS(#)",
  "LET(x,1,SUM(#))",
  "SUM(A1 #)",
  "SUM((A1)(#))",
  "SUM(MAX(A1),#)",
  "ROWS((B2),#)",
  "IF(1,A1,(SUM(#)))",
];

const callNamingSheet = (random: Random): string => {
  const onSheet = pick(random, SHEET_ARGUMENTS);
  return pick(random, [
    `IF(${pick(random, ["1", "TRUE", "A1>0"])},${pick(random, ["A1", onSheet])},${onSheet})`,
    `CHOOSE(${pick(random, ["1", "2"])},${pick(random, ["A1", onSheet])},${onSheet})`,
    `INDEX(${onSheet},1,1)`,
    `OFFSET(${onSheet},0,0)`,
    'INDIRECT("Sheet2!A1")',
    `IFERROR(${onSheet},1)`,
    `IF(1,${onSheet})`,
  ]);
};

const perhapsBracketed = (random: Random, text: string): string => (random() < NESTED_SHARE ? `(${pick(random, SPACES)}${text}${pick(random, SPACES)})` : text);

/** A cell and a call naming a sheet joined by `:`, near the one shape read as written, placed as `PLACES` permits. */
export function callChainFormula(random: Random): string {
  const ends = [
    perhapsBracketed(random, perhapsBracketed(random, pick(random, PLAIN_CELLS))),
    perhapsBracketed(random, perhapsBracketed(random, callNamingSheet(random))),
  ];
  const ordered = random() < CALL_FIRST_SHARE ? ends.toReversed() : ends;
  const longer = random() < LONGER_SHARE ? `:${pick(random, PLAIN_CELLS)}` : "";
  const chain = ordered.join(`${pick(random, CHAIN_SPACES)}:${pick(random, CHAIN_SPACES)}`) + longer;
  const placed = pick(random, PLACES).split("#").join(chain);
  return random() < MORE_TERMS_SHARE ? `${placed}+${callChainFormula(random)}` : placed;
}

// Short pieces joined side by side, so one pair's drop lands beside another chain: a bracket touching a bracket
// (`(A1)(B2)`), a reference coming to name a sheet (`B2!( B2 )`), a group becoming a call's arguments, a LET or LAMBDA
// left uncalled, and brackets left open or closed early.
const NEIGHBOURS = [
  "(A1)",
  "( B2 )",
  "((C3))",
  "Sheet2!A1",
  "(Sheet2!B1)",
  "(IF(1,A1,Sheet2!B1))",
  "IF(1,A1,Sheet2!B1)",
  "(INDEX(A1:B2,1,1))",
  "B2",
  "(A1:B2)",
  "LET",
  "LAMBDA",
  "(x)",
  "A",
  "(A)",
  "1",
  "(1)",
  "SUM((A1):B2)",
  "(A1)(B2)",
];
const NEIGHBOUR_JOINS = ["+", " ", "", ",", ":", ":", ":", ")", "(", "!", "(", " :"];
const NEIGHBOUR_WRAPS = ["#", "SUM(#)", "ROWS(#)", "LET(x,A1,#)", "IFERROR(#,1)", "(#)", "( # )", "SUM(#,1)", "#+1", "LAMBDA(y,#)(A1)"];
const MOST_NEIGHBOURS = 7;

/** Two to `MOST_NEIGHBOURS` short pieces joined side by side, in a call, a group or alone. */
export function neighbouringChainsFormula(random: Random): string {
  const pieces = several(random, MOST_NEIGHBOURS, 2, () => pick(random, NEIGHBOURS));
  const joined = pieces.reduce((text, piece) => text + pick(random, NEIGHBOUR_JOINS) + piece);
  return pick(random, NEIGHBOUR_WRAPS).replace("#", joined);
}
