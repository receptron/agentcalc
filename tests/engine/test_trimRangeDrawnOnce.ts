// TRIMRANGE's range that draws is decided once (#226): a choice in it takes its draws as the same range bound by LET
// does, and a range that draws nothing is read as before. Rerun the generated part with TRIM_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["TRIM_SEED"] ?? Date.now() % 100000);
const TRIALS = 120;
const LEAF_SHARE = 0.25;
const MAX_DEPTH = 2;
const SEPARATOR = "|";
// main's answer and draws: the mode draws ahead of the pick, which the LET form draws first.
const MAIN_ORDER_SAMPLE = ["72", 2];
const DRAWS_SEEN = 20;
const FIRST_DRAWS = String(answer(`=${Array.from({ length: DRAWS_SEEN }, () => "RAND()").join(`&"${SEPARATOR}"&`)}`)).split(SEPARATOR);

/** What `formula` (no `=`) answers, an error as "E", and how many draws it takes before a RAND() after it. */
function measured(formula: string): [string, number] {
  const written = String(answer(`=IFERROR(${formula},"E")&"${SEPARATOR}"&RAND()`));
  const at = written.lastIndexOf(SEPARATOR);
  return [written.slice(0, at), FIRST_DRAWS.indexOf(written.slice(at + 1))];
}

/** `outer` applied to TRIMRANGE of `range`, and to TRIMRANGE of `range` bound by LET. */
const withAndBound = (outer: (inner: string) => string, range: string, modes = ""): [string, string] => [
  outer(`TRIMRANGE(${range}${modes})`),
  `LET(t,${range},${outer(`TRIMRANGE(t${modes})`)})`,
];

const ARRAY_LEAVES = ["SEQUENCE(3)", '{1;2;""}', '""', "1", "RAND()"];
const RANGE_LEAVES = ["A1:A12", "A1:B12", "C3:F12", "A11:A12", "Sheet2!A1:B3"];
const CONDITIONS = ["RAND()<0.5", "RAND()>0.5", "RANDBETWEEN(0,1)=1", "TRUE", "FALSE"];

/** A choosing call over arrays and ranges, nested up to MAX_DEPTH, its deciding arguments perhaps drawing. */
function choice(random: Random, depth = 0): string {
  if (depth >= MAX_DEPTH || random() < LEAF_SHARE) return pick(random, [...ARRAY_LEAVES, ...RANGE_LEAVES]);
  const [first, second] = [choice(random, depth + 1), choice(random, depth + 1)];
  return pick(random, [
    `IF(${pick(random, CONDITIONS)},${first},${second})`,
    `CHOOSE(${pick(random, ["RANDBETWEEN(1,2)", "1", "2"])},${first},${second})`,
    `IFS(${pick(random, CONDITIONS)},${first},TRUE,${second})`,
    `SWITCH(${pick(random, ["RANDBETWEEN(1,2)", "1"])},1,${first},${second})`,
  ]);
}

const OUTERS: ((inner: string) => string)[] = [
  (inner) => `ROWS(${inner})`,
  (inner) => `COLUMNS(${inner})`,
  (inner) => `SUM(${inner})`,
  (inner) => `COUNTA(${inner})`,
  (inner) => `INDEX(${inner},1,1)`,
];

describe("TRIMRANGE of a range that draws", () => {
  it("takes a choice's draws once, as the range bound by LET does", () => {
    [
      ["IF(RAND()<2,SEQUENCE(3),1)", "6", 1],
      ['IF(RAND()<2,{1;2;""},1)', "3", 1],
      ["CHOOSE(RANDBETWEEN(1,1),SEQUENCE(3),1)", "6", 1],
      ["SWITCH(RANDBETWEEN(1,1),1,SEQUENCE(3),1)", "6", 1],
      ["IFS(RAND()<2,SEQUENCE(3),TRUE,1)", "6", 1],
      ["IF(RAND()<2,IF(RAND()<2,SEQUENCE(3),1),1)", "6", 2],
    ].forEach(([range, sum, draws]) => {
      const [formula, bound] = withAndBound((inner) => `SUM(${inner})`, String(range));
      assert.deepEqual(measured(formula), measured(bound), formula);
      assert.deepEqual(measured(formula), [sum, draws], formula);
    });
  });

  it("takes a picked operand's draws as the LET form, ahead of a mode that draws", () => {
    [
      ["IF(TRUE,SAMPLE({1;2;3;4;5},2),RAND())", ""],
      ["IF(TRUE,MAP({1;1},{100;100},RANDBETWEEN),RAND())", ""],
      ["IF(TRUE,SAMPLE(A1:A5,2),RAND())", ""],
      ["IF(TRUE,MAP(A1:A2,B1:B2,RANDBETWEEN),RAND())", ""],
      ["IF(TRUE,MAP(A1:A2,B1:B2,RANDBETWEEN),RAND())", ",RAND()"],
      ["IF(RAND()<2,RAND(),1)", ",RAND()"],
    ].forEach(([range = "", modes]) => {
      const [formula, bound] = withAndBound((inner) => `SUM(${inner})`, range, modes);
      assert.deepEqual(measured(formula), measured(bound), formula);
    });
  });

  it("reads the whole range, as before, for a pick with a range operator, ahead of a mode that draws", () => {
    assert.deepEqual(measured("SUM(TRIMRANGE(IF(TRUE,SAMPLE(A1:A5,2),RAND()),RAND()))"), MAIN_ORDER_SAMPLE);
  });

  it("answers a range decided to an error with that error, ahead of a mode it refuses", () => {
    assert.equal(answer("=SUM(TRIMRANGE(IFS(RAND()>2,1),4))"), answer("=LET(t,IFS(RAND()>2,1),SUM(TRIMRANGE(t,4)))"));
    assert.equal(answer("=SUM(TRIMRANGE(SWITCH(RAND(),2,1),4))"), answer("=LET(t,SWITCH(RAND(),2,1),SUM(TRIMRANGE(t,4)))"));
    assert.equal(String(answer("=SUM(TRIMRANGE(IFS(RAND()>2,1),4))")), "#N/A");
  });

  it("trims a reference a drawing choice picks as that reference", () => {
    assert.deepEqual(measured("ROWS(TRIMRANGE(IF(RAND()<2,A1:A12,1)))"), ["10", 1]);
    assert.deepEqual(measured("ROWS(TRIMRANGE(CHOOSE(RANDBETWEEN(2,2),1,A1:B12),2))"), ["10", 1]);
    assert.deepEqual(measured("ROWS(TRIMRANGE(SWITCH(RAND()<2,TRUE,LET(t,A1:B12,t),1)))"), ["10", 1]);
  });

  it("reads a range that draws nothing as before", () => {
    assert.deepEqual(measured("ROWS(TRIMRANGE(A1:A12))"), ["10", 0]);
    assert.deepEqual(measured("ROWS(TRIMRANGE(IF(TRUE,A1:B12)))"), ["10", 0]);
    assert.deepEqual(measured("SUM(TRIMRANGE(IF(TRUE,SEQUENCE(3),1)))"), ["6", 0]);
  });

  it("takes as many draws as the range bound by LET, with its answer where every leaf is an array (generated)", () => {
    const random = seededRandom(SEED);
    Array.from({ length: TRIALS }).forEach(() => {
      const range = choice(random);
      const [formula, bound] = withAndBound(pick(random, OUTERS), range, pick(random, ["", ",1", ",2", ",3,1", ",0", ",RANDBETWEEN(1,3)"]));
      const [ours, theirs] = [measured(formula), measured(bound)];
      const where = `${formula} (TRIM_SEED=${SEED})`;
      assert.equal(ours[1], theirs[1], where);
      if (!RANGE_LEAVES.some((leaf) => range.includes(leaf))) assert.equal(ours[0], theirs[0], where);
    });
  });
});
