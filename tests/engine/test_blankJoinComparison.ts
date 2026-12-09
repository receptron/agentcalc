// A comparison binds looser than `&`, so a blank joined right before or after one joins as "",
// as it does at the edge of the formula: `=A1&A1=""` on a blank A1 is TRUE in Excel. The
// generated cases compare joins whose text is known by construction; a failure prints the
// seed, rerun one with BLANK_JOIN_COMPARISON_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { standsAloneInConcat } from "../../src/engine/concatOperand.ts";
import { normalizeData, SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { cellAt } from "./cellAccess.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { aloneInConcat as alone, JOINED_OPERANDS, type JoinedOperand } from "./joinedOperands.ts";

const COMPARISONS = ["=", "<>", "<", ">", "<=", ">="];
const TIGHTER = ["+", "-", "*", "/", "^", "%", ","];

describe("standsAloneInConcat beside a comparison", () => {
  it("is true for a joined operand with a comparison on its other side", () => {
    COMPARISONS.forEach((operator) => {
      assert.equal(alone(`"x"&A1${operator}""`), true, operator);
      assert.equal(alone(`""${operator}A1&"x"`), true, operator);
      assert.equal(alone(`"x" & A1 ${operator} ""`), true, operator);
      assert.equal(alone(`"x"&(A1)${operator}""`), true, operator);
      assert.equal(alone(`""${operator}((A1))&"x"`), true, operator);
    });
  });

  it("is true at either end of a chained join before a comparison", () => {
    [0, 3, 6].forEach((start) => assert.equal(standsAloneInConcat('A1&A1&A1=""', start, start + "A1".length), true, `at ${start}`));
    assert.equal(alone('A1&"x"&"y"=""'), true);
    assert.equal(alone('""="y"&"x"&A1'), true);
  });

  it("is false where the operand is compared rather than joined", () => {
    COMPARISONS.forEach((operator) => {
      assert.equal(alone(`A1${operator}"x"&"y"`), false, operator);
      assert.equal(alone(`"y"&"x"${operator}A1`), false, operator);
      assert.equal(alone(`"x"&(A1${operator}0)`), false, `a group compares it: ${operator}`);
      assert.equal(alone(`(0${operator}A1)&"x"`), false, `a group compares it: ${operator}`);
    });
  });

  it("is false where something tighter than & computes with it", () => {
    TIGHTER.forEach((operator) => {
      assert.equal(alone(`"x"&A1${operator}1=""`), false, operator);
      assert.equal(alone(`""=1${operator}A1&"x"`), false, operator);
    });
    assert.equal(alone('""="x"&-A1'), false);
    assert.equal(alone('"x"&SUM(A1)=""'), false);
  });

  it("is true for a join inside a call's argument, which a group's edge ends", () => {
    assert.equal(alone('LEN(A1&"x")'), true);
    assert.equal(alone('LEN("x"&A1)'), true);
  });

  it("is false where no & is beside it, or the text is cut short", () => {
    assert.equal(alone('A1=""'), false);
    assert.equal(alone('""<>A1'), false);
    assert.equal(standsAloneInConcat("", 0, 0), false, "no operand");
    assert.equal(alone('A1)&"x"'), false, "a bracket closed without opening");
    assert.equal(alone('"x"&(A1'), false, "a bracket opened without closing");
  });
});

// Row: A1 blank, B1 = 2, C1 = "t"; sheet T: A1 blank, B1 = 7.
const OTHER_SHEET: SheetData = { name: "T", data: normalizeData([[{ v: "" }, { v: 7 }]]) };

const calc = (formula: string): unknown => {
  const sheet: SheetData = { name: "S", data: normalizeData([[{ v: "" }, { v: 2 }, { v: "t" }, { v: formula }]]) };
  return cellAt(new SpreadsheetEngine().calculate(sheet, [sheet, OTHER_SHEET]).data, 0, 3);
};

describe("a blank joined beside a comparison", () => {
  it("joins as nothing, as in Excel", () => {
    assert.equal(calc('=A1&A1=""'), true);
    assert.equal(calc('=A1&A1<>""'), false);
    assert.equal(calc('=""=A1&A1'), true);
    assert.equal(calc('="x"&A1="x"'), true);
    assert.equal(calc('=A1&A1<=""'), true);
    assert.equal(calc('=A1&A1>="0"'), false);
    assert.equal(calc('=IF(A1&A1="",1,2)'), 1);
  });

  it("joins a blank through a sheet name, or answered by a call, the same way", () => {
    assert.equal(calc('=T!A1&T!A1=""'), true);
    assert.equal(calc(`="x"&'T'!A1="x"`), true);
    assert.equal(calc('="x"&IF(1,A1)="x"'), true);
    assert.equal(calc('="x"&INDEX(A1:C1,1,1)="x"'), true);
    assert.equal(calc('="x"&OFFSET(A1,0,0)="x"'), true);
  });

  it("still computes with a blank that an arithmetic operator takes", () => {
    assert.equal(calc('=A1&A1+1="1"'), true);
    assert.equal(calc('=A1&-A1="0"'), true);
    assert.equal(calc('=A1&A1%="0"'), true);
    assert.equal(calc('=A1&A1*B1="0"'), true);
  });

  it("compares a blank that stands as a side by itself as a blank", () => {
    assert.equal(calc('=A1="x"&A1'), false);
    assert.equal(calc('=A1=""&A1'), true);
    assert.equal(calc('="x"&(A1=0)'), "xTRUE");
  });
});

const OPERANDS: readonly JoinedOperand[] = [
  ...JOINED_OPERANDS,
  { text: "((A1))", joins: "" },
  { text: "A1/B1", joins: "0" },
  { text: "A1^2", joins: "0" },
  { text: "A1%", joins: "0" },
  { text: '""', joins: "" },
  { text: "T!A1", joins: "" },
  { text: "'T'!A1", joins: "" },
  { text: "T!B1", joins: "7" },
  { text: "IF(1,A1)", joins: "" },
  { text: "INDEX(A1:C1,1,1)", joins: "" },
  { text: "OFFSET(A1,0,0)", joins: "" },
  { text: "IF(1,A1)+1", joins: "1" },
];
const LONE_TEXTS = ["", "q", "0", "t", "1", "2t", "-2"];

// Excel orders text with a hyphen apart from the character codes, so ordering is only asked of plain text.
const PLAIN_TEXT = /^[0-9a-z]*$/;
const ORDER: Record<string, (order: number) => boolean> = {
  "=": (order) => order === 0,
  "<>": (order) => order !== 0,
  "<": (order) => order < 0,
  ">": (order) => order > 0,
  "<=": (order) => order <= 0,
  ">=": (order) => order >= 0,
};

const textOrder = (left: string, right: string): number => {
  if (left === right) return 0;
  return left < right ? -1 : 1;
};

interface Side {
  text: string;
  joins: string;
}

const loneText = (random: Random, plain: boolean): Side => {
  const text = pick(
    random,
    LONE_TEXTS.filter((candidate) => !plain || PLAIN_TEXT.test(candidate)),
  );
  return { text: `"${text}"`, joins: text };
};

const LONE_SIDE_SHARE = 0.25;
const SPACED_JOIN_SHARE = 0.3;
const BRACKETED_SIDE_SHARE = 0.25;
const FEWEST_OPERANDS = 2;
const MORE_OPERANDS = 3;

/** One side of a comparison: a text written alone, or a join of operands, perhaps in brackets. */
function side(random: Random, plain: boolean): Side {
  if (random() < LONE_SIDE_SHARE) return loneText(random, plain);
  const pool = OPERANDS.filter((operand) => !plain || PLAIN_TEXT.test(operand.joins));
  const operands = Array.from({ length: FEWEST_OPERANDS + Math.floor(random() * MORE_OPERANDS) }, () => pick(random, pool));
  const joined = operands.map((operand) => operand.text).join(random() < SPACED_JOIN_SHARE ? " & " : "&");
  return { text: random() < BRACKETED_SIDE_SHARE ? `(${joined})` : joined, joins: operands.map((operand) => operand.joins).join("") };
}

interface GeneratedCase {
  formula: string;
  expected: boolean | string;
}

const IF_SHARE = 0.2;
const NOT_SHARE = 0.4;

/** A comparison of two sides, written alone, inside IF or inside NOT, with its answer. */
function generatedCase(random: Random): GeneratedCase {
  const operator = pick(random, Object.keys(ORDER));
  const plain = operator !== "=" && operator !== "<>";
  const [left, right] = [side(random, plain), side(random, plain)];
  const answer = ORDER[operator]?.(textOrder(left.joins, right.joins));
  assert.ok(answer !== undefined, operator);
  const comparison = `${left.text}${operator}${right.text}`;
  const wrap = random();
  if (wrap < IF_SHARE) return { formula: `=IF(${comparison},"y","n")`, expected: answer ? "y" : "n" };
  if (wrap < NOT_SHARE) return { formula: `=NOT(${comparison})`, expected: !answer };
  return { formula: `=${comparison}`, expected: answer };
}

const GENERATED_CASES = 300;
const baseSeed = Number(process.env["BLANK_JOIN_COMPARISON_SEED"] ?? Date.now() % 1_000_000);

describe("joins compared over generated operands", () => {
  it(`compare the joined text, a blank joined as nothing (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach((_, caseIndex) => {
      const { formula, expected } = generatedCase(random);
      assert.equal(calc(formula), expected, `seed ${baseSeed} case ${caseIndex}: ${formula}`);
    });
  });
});
