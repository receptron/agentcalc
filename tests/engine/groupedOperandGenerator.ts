// Generated operands of a range chain: references, values, errors, calls and names, perhaps signed, joined by `:`,
// arithmetic, a comma or a space, and grouped in one or more bracket pairs with spaces perhaps just inside each.

import { pick, type Random } from "./seededRandom.ts";

const LEAVES = [
  "A1",
  "$B$2",
  "A:B",
  "1:3",
  "B",
  "3",
  "Sheet2!A1",
  "'My Sheet'!B2",
  "Sheet1:Sheet3!A1",
  "5",
  '"x"',
  "TRUE",
  "#N/A",
  "{1,2}",
  "IF(1,A2,Sheet2!A1)",
  "OFFSET(A1,0,0)",
  "CHOOSE(1,A1,B2)",
  "NAME1",
  "A1:B2",
  "LAMBDA(x,x)(A1)",
];
const SPACES = ["", "", "", " ", "  "];
const SIGNS = ["-", "+", "--", "-+-"];
const JOINS = [":", ":", " : ", "+", ",", " "];
const CALLS = ["ROWS", "SUM", "IFERROR", "IF", "INDEX"];
const MOST_PAIRS = 4;
const MOST_JOINED = 3;
const LEAF_SHARE = 0.3;
const GROUP_SHARE = 0.6;
const SIGN_SHARE = 0.7;
const JOIN_SHARE = 0.85;
const SECOND_ARGUMENT_SHARE = 0.5;

/** `text` in `pairs` bracket pairs, spaces perhaps just inside each. */
export function grouped(random: Random, text: string, pairs: number): string {
  return Array.from({ length: pairs }).reduce<string>((inner) => `(${pick(random, SPACES)}${inner}${pick(random, SPACES)})`, text);
}

const pairsUpTo = (random: Random, most: number): number => 1 + Math.floor(random() * most);

/** One generated operand, `depth` levels of grouping, signs, joins and calls deep at most. */
export function groupedOperand(random: Random, depth: number): string {
  const roll = random();
  const inner = (): string => groupedOperand(random, depth - 1);
  if (depth <= 0 || roll < LEAF_SHARE) return pick(random, LEAVES);
  if (roll < GROUP_SHARE) return grouped(random, inner(), pairsUpTo(random, MOST_PAIRS));
  if (roll < SIGN_SHARE) return `${pick(random, SIGNS)}${inner()}`;
  if (roll < JOIN_SHARE) return Array.from({ length: 1 + pairsUpTo(random, MOST_JOINED - 1) }, inner).join(pick(random, JOINS));
  const second = random() < SECOND_ARGUMENT_SHARE ? "" : `,${inner()}`;
  return `${pick(random, CALLS)}(${inner()}${second})`;
}
