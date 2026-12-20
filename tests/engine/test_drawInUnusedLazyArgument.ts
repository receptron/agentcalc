// A draw in a reference call inside an argument read only when needed (XLOOKUP's if_not_found, FILTER's if_empty,
// ISOMITTED's) is taken only when that argument is read (#349). The generated check: a formula holding such a call in an
// argument not read, its draws leaving its value as it is, answers as its spelling with each draw written as its value.
// Rerun with LAZY_DRAW_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { isSpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const DRAWS = 4;
const SEPARATOR = "|";
const TRIALS = 150;
const SEED = Number(process.env["LAZY_DRAW_SEED"] ?? Date.now() % 1_000_000);

/** The first draws of a formula's calculation, in order. */
const draws = (): number[] =>
  String(answer(`=${Array.from({ length: DRAWS }, () => "RAND()").join(`&"${SEPARATOR}"&`)}`))
    .split(SEPARATOR)
    .map(Number);

/** For each formula, how many draws its calculation takes before a RAND() written after it. */
function expectDrawsBefore(cases: readonly (readonly [string, number])[]): void {
  const sequence = draws();
  cases.forEach(([formula, count]) => {
    const next = Number(
      String(answer(`=${formula}&"${SEPARATOR}"&RAND()`))
        .split(SEPARATOR)
        .at(-1),
    );
    assert.equal(sequence.indexOf(next), count, formula);
  });
}

describe("a draw in an argument read only when needed", () => {
  it("is not taken when the argument is not read", () => {
    expectDrawsBefore([
      ["XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0))", 0],
      ["XLOOKUP(1,{1,2},{1,2},A1:OFFSET(A1,RAND(),0))", 0],
      ["XLOOKUP(11,A1:A2,A1:A2,A1:INDEX(A1:A3,RAND()*2+1))", 0],
      ['XLOOKUP(1,A1:A2,A1:A2,INDIRECT("A"&RANDBETWEEN(1,3)))', 0],
      ["XLOOKUP(1,A1:A2,A1:A2,TRIMRANGE(OFFSET(A1,RAND(),0,3)))", 0],
      ["XLOOKUP(1,A1:A2,A1:A2,XLOOKUP(99,B1:B2,B1:B2,OFFSET(A1,RAND(),0)))", 0],
      ["(1+XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))", 0],
      ["FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0))", 0],
      ["FILTER({1;2},{TRUE;FALSE},OFFSET(A1,RAND(),0))", 0],
      ["ISOMITTED(OFFSET(A1,RAND(),0))", 0],
      ["ISOMITTED(A1:INDEX(A1:A3,RAND()*2+1))", 0],
    ]);
  });

  it("is taken once when the argument is read", () => {
    expectDrawsBefore([
      ["XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND(),0))", 1],
      ["FILTER(A1:A2,A1:A2>100,OFFSET(A1,RAND(),0))", 1],
      ["XLOOKUP(99,A1:A2,A1:A2,XLOOKUP(99,B1:B2,B1:B2,OFFSET(A1,RAND(),0)))", 1],
    ]);
  });

  it("is read ahead as before inside another call's argument, which may read its holder ahead or as a reference", () => {
    expectDrawsBefore([
      ["SUM(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0)))", 1],
      ["ROWS(XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0)))", 1],
      ["XLOOKUP(99,A1:A2,A1:A2,XLOOKUP(2,B1:B2,B1:B2,OFFSET(A1,RAND(),0)))", 1],
    ]);
    [
      ["=COUNTBLANK(XLOOKUP(NA(),A1:A2,A1:A2,OFFSET(S!A1,INT(RAND()*0)+2,0)))", "#N/A"],
      ["=ROWS(XLOOKUP(99,A1:A2,A1:A2,A1:OFFSET(A1,RAND()*0+2,0)))", 3],
      ["=TYPE(XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,0,0,NOW()*0+3)))", 64],
      ["=AREAS(XLOOKUP(1,A1:A2,A1:A2,A1:OFFSET(A1,RAND()*0+1,0)))", 1],
    ].forEach(([formula, expected]) => assert.equal(answer(String(formula)), expected, String(formula)));
  });

  it("is read ahead as before when whether the argument is read cannot be told ahead", () => {
    const [first] = draws();
    const ahead = Math.trunc((first ?? 0) * 2) === 1 ? 11 : 1;
    assert.equal(answer("=XLOOKUP(INT(RAND()*0)+99,A1:A2,A1:A2,OFFSET(A1,INT(RAND()*2),0))"), ahead);
    assert.equal(answer("=FILTER(A1:A2,A1:A2>INT(RAND()*0)+100,OFFSET(A1,INT(RAND()*2),0))"), ahead);
    expectDrawsBefore([
      // MAP takes two draws, then the fallback one.
      ["FILTER(A1:A2,MAP({1;1},{1;1},RANDBETWEEN),OFFSET(A1,RAND(),0))", 3],
    ]);
  });
});

describe("deciding whether an argument read only when needed is read", () => {
  it("is read ahead as before when deciding would draw, as a seed left out does, and the decision takes no draw", () => {
    expectDrawsBefore([
      ["XLOOKUP(1+0*SUM(LHS(1,1)),A1:A2,A1:A2,OFFSET(A1,NOW()*0,0))", 1],
      ["XLOOKUP(1+0*SUM(SAMPLE(A1:A2,1)),A1:A2,A1:A2,OFFSET(A1,NOW()*0,0))", 1],
      ['XLOOKUP(1+0*SUM(RANDOM.DRAW("normal",{0,1},1)),A1:A2,A1:A2,OFFSET(A1,NOW()*0,0))', 1],
      ["XLOOKUP(1+0*SUM(LHS(1,1,7)),A1:A2,A1:A2,OFFSET(A1,RAND(),0))", 0],
      // Deciding at the draw the resolver has reached would hold a fallback the lookup, drawing later, reads.
      ["XLOOKUP(SUM(LHS(1,1)),{0.5},{100},OFFSET(A1,RAND()*2,0),1)", 2],
      ["XLOOKUP(1+0*SUM(LHS(1,1)),A1:A2,A1:A2,OFFSET(A1,NOW()*0,0))&ROWS(OFFSET(A1,0,0,RAND()*0+1))", 2],
    ]);
    assert.equal(answer("=XLOOKUP(SUM(LHS(1,1)),{0.2},{100},OFFSET(A1,NOW()*0,0),1)"), answer("=XLOOKUP(SUM(LHS(1,1)),{0.2},{100},A1,1)"));
  });

  it("tells a found cell equal to the marker from the argument read", () => {
    expectDrawsBefore([
      ['XLOOKUP(1,{1},{"agentcalc:argument read when needed"},OFFSET(A1,RAND(),0))', 0],
      ['FILTER({"agentcalc:argument read when needed"},{TRUE},OFFSET(A1,RAND(),0))', 0],
      ['XLOOKUP(1,{1},{"agentcalc:argument read when needed, again"},OFFSET(A1,RAND(),0))', 0],
      ['XLOOKUP({1;99},{1},{"agentcalc:argument read when needed"},OFFSET(A1,RAND(),0))', 1],
      ['XLOOKUP({1;2},{1;2},{"agentcalc:argument read when needed";"agentcalc:argument read when needed, again"},OFFSET(A1,RAND(),0))', 0],
    ]);
  });

  it("decides on the other arguments as resolved so far: a reference call drawing in them is resolved first", () => {
    expectDrawsBefore([["XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0),OFFSET(A1,RAND()*0,0)-1)", 1]]);
  });

  it("decides as the holder's own evaluation does: computed ranges and unary plus", () => {
    [
      ["=XLOOKUP(99,A1:A2,A1:OFFSET(A1,1,0),OFFSET(A1,RAND()*0+2,0))", 21],
      ["=XLOOKUP(99,A1:A2,A1:INDEX(A1:A2,2),INDEX(A1:A3,3+0*RAND()))", 21],
      ["=XLOOKUP(+A11,{0;1},A1:A2,OFFSET(A1,RAND()*0+1,0))", 11],
    ].forEach(([formula, expected]) => assert.equal(answer(String(formula)), expected, String(formula)));
  });
});

// A number spelled plainly, and with a draw or the clock that leaves its value as it is.
const DRAWN: readonly ((k: number) => string)[] = [(k) => `RAND()*0+${k}`, (k) => `RANDBETWEEN(${k},${k})`, (k) => `NOW()*0+${k}`, (k) => `INT(RAND()*0)+${k}`];

interface Spelling {
  readonly drawn: string;
  readonly plain: string;
}

function referenceCall(random: Random): Spelling {
  const k = pick(random, [0, 1, 2, 3]);
  const [drawn, base] = [pick(random, DRAWN)(k), pick(random, ["A1", "B2", "S!A1"])];
  const shape = pick(random, [
    (n: string) => `OFFSET(${base},${n},0)`,
    (n: string) => `OFFSET(A1,0,0,${n}+1)`,
    (n: string) => `INDIRECT("A"&${n}+1)`,
    (n: string) => `A1:INDEX(A1:A12,${n}+1)`,
    (n: string) => `A1:OFFSET(A1,${n},0)`,
    (n: string) => `(S!A1):OFFSET(A1,${n},0)`,
    (n: string) => `INDEX(A1:C12,${n}+1,1)`,
    (n: string) => `TRIMRANGE(OFFSET(A1,${n},0,3))`,
    (n: string) => `OFFSET(A1,${n},0):B2`,
  ]);
  return { drawn: shape(drawn), plain: shape(String(k)) };
}

function holding(random: Random, call: Spelling): Spelling {
  // Each holder reads no argument it holds the call in: a value found, a row kept, an error before the fallback.
  const [found, mode] = [pick(random, ["1", "11", "NA()", "1/0"]), pick(random, ["0", "-1", "1"])];
  const holder = pick(random, [
    (inner: string) => `XLOOKUP(${found},A1:A2,A1:A2,${inner})`,
    (inner: string) => `XLOOKUP(${found},{1,11},{1,11},${inner})`,
    (inner: string) => `XLOOKUP(${found},A1:A2,A1:A2,${inner},${mode})`,
    (inner: string) => `XLOOKUP(${found},A1:A3,A1:A2,${inner})`,
    (inner: string) => `FILTER(A1:A2,A1:A2>0,${inner})`,
    (inner: string) => `XLOOKUP(${found},A1:A2,A1:A2,FILTER(B1:B2,B1:B2>0,${inner}))`,
    (inner: string) => `ISOMITTED(${inner})`,
  ]);
  const operand = pick(random, [(body: string) => body, (body: string) => `(${body})`, (body: string) => `${body}&"|"`, (body: string) => `1+(${body})`]);
  const spelled = (inner: string): string => `=${operand(holder(inner))}`;
  return { drawn: spelled(call.drawn), plain: spelled(call.plain) };
}

describe("generated: a draw that leaves its value as it is", () => {
  it(`takes no draw and answers as the formula spelled without it when the argument holding it is not read (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    const [first] = draws();
    Array.from({ length: TRIALS }, () => holding(random, referenceCall(random))).forEach(({ drawn, plain }) => {
      const value = answer(drawn);
      assert.deepEqual(value, answer(plain), `seed ${SEED}: ${drawn}`);
      // An error answered is the whole formula's, so no draw after it shows.
      if (isSpreadsheetError(value)) return;
      const next = String(answer(`${drawn}&"${SEPARATOR}"&RAND()`))
        .split(SEPARATOR)
        .at(-1);
      assert.equal(Number(next), first, `seed ${SEED}: ${drawn} takes a draw`);
    });
  });
});
