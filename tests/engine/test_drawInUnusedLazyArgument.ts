// A draw in a reference call inside an argument read only when needed (XLOOKUP's if_not_found, FILTER's if_empty,
// ISOMITTED's) is taken only when that argument is read (#349). The generated check: a formula whose draws do not change
// its value answers as its spelling with each draw written as its value. Rerun with LAZY_DRAW_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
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
      ["XLOOKUP(99,A1:A2,A1:A2,XLOOKUP(2,B1:B2,B1:B2,OFFSET(A1,RAND(),0)))", 0],
      ["SUM(FILTER(A1:A2,A1:A2>0,OFFSET(A1,RAND(),0)))", 0],
      ["SUM(FILTER({1;2},{TRUE;FALSE},OFFSET(A1,RAND(),0)))", 0],
      ["ISOMITTED(OFFSET(A1,RAND(),0))", 0],
      ["ISOMITTED(A1:INDEX(A1:A3,RAND()*2+1))", 0],
    ]);
  });

  it("is taken once when the argument is read, and when the call fails before reading it, none", () => {
    expectDrawsBefore([
      ["XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND(),0))", 1],
      ["SUM(FILTER(A1:A2,A1:A2>100,OFFSET(A1,RAND(),0)))", 1],
      ["XLOOKUP(99,A1:A2,A1:A2,XLOOKUP(99,B1:B2,B1:B2,OFFSET(A1,RAND(),0)))", 1],
      ["ISERROR(XLOOKUP(1,A1:A3,A1:A2,OFFSET(A1,RAND(),0)))", 0],
      ['ISERROR(FILTER(A1:A2,{"x";TRUE},OFFSET(A1,RAND(),0)))', 0],
    ]);
  });

  it("is read ahead as before when the other arguments draw, so whether the argument is read cannot be told ahead", () => {
    const [first] = draws();
    const ahead = Math.trunc((first ?? 0) * 2) === 1 ? 11 : 1;
    assert.equal(answer("=XLOOKUP(INT(RAND()*0)+99,A1:A2,A1:A2,OFFSET(A1,INT(RAND()*2),0))"), ahead);
    assert.equal(answer("=SUM(FILTER(A1:A2,A1:A2>INT(RAND()*0)+100,OFFSET(A1,INT(RAND()*2),0)))"), ahead);
  });

  it("keeps the reference of an argument read: ranges ending in the call, and the call itself", () => {
    [
      ["=ROWS(XLOOKUP(99,A1:A2,A1:A2,A1:OFFSET(A1,RAND()*0+2,0)))", 3],
      ["=ROWS(XLOOKUP(99,A1:A2,A1:A2,A1:INDEX(A1:A12,RANDBETWEEN(3,3))))", 3],
      ["=TYPE(XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,0,0,NOW()*0+3)))", 64],
      ["=ISREF(XLOOKUP(99,A1:A2,A1:A2,A1:OFFSET(A1,TODAY()*0+1,0)))", true],
      ["=SUM(FILTER(A1:A2,A1:A2>100,(S!A1):OFFSET(A1,RAND()*0+1,0)))", 12],
    ].forEach(([formula, expected]) => assert.equal(answer(String(formula)), expected, String(formula)));
  });

  it("does not stop XLOOKUP answering the reference it finds", () => {
    [
      ["=AREAS(XLOOKUP(1,A1:A2,A1:A2,NOW()))", 1],
      ['=CELL("address",XLOOKUP(11,A1:A2,A1:A2,INDEX(A1:C12,RANDBETWEEN(4,4),1)))', "$A$2"],
      ["=ISREF(XLOOKUP(2,A1:A2,A1:A2,RAND()))", false],
      ["=ISREF(XLOOKUP(11,A1:A2,A1:A2,RAND()))", true],
      ["=IF(TRUE,ISREF(XLOOKUP(11,A1:A2,A1:A2,RAND())))", true],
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
  const [found, bound, mode] = [pick(random, ["1", "99", "11", "2", "E12", "NA()"]), pick(random, ["0", "100"]), pick(random, ["0", "-1", "1"])];
  const holder = pick(random, [
    (inner: string) => `XLOOKUP(${found},A1:A2,A1:A2,${inner})`,
    (inner: string) => `XLOOKUP(${found},{1,2},{1,2},${inner})`,
    (inner: string) => `XLOOKUP(${found},A1:A2,A1:A2,${inner},${mode})`,
    (inner: string) => `XLOOKUP(${found},A1:A3,A1:A2,${inner})`,
    (inner: string) => `XLOOKUP({1;99},A1:A2,A1:A2,${inner})`,
    (inner: string) => `FILTER(A1:A2,A1:A2>${bound},${inner})`,
    (inner: string) => `XLOOKUP(${found},A1:A2,A1:A2,FILTER(B1:B2,B1:B2>${bound},${inner}))`,
    (inner: string) => `ISOMITTED(${inner})`,
    (inner: string) => inner,
  ]);
  const consumer = pick(random, ["ROWS", "SUM", "ISREF", "COUNTA", "AREAS", "TYPE", "COLUMNS", "", 'CELL("address",']);
  const spelled = (inner: string): string => {
    const body = holder(inner);
    if (consumer === "") return `=${body}`;
    return consumer.endsWith(",") ? `=${consumer}${body})` : `=${consumer}(${body})`;
  };
  return { drawn: spelled(call.drawn), plain: spelled(call.plain) };
}

describe("generated: a draw that leaves its value as it is", () => {
  it(`answers as the formula spelled without it (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: TRIALS }, () => holding(random, referenceCall(random))).forEach(({ drawn, plain }) =>
      assert.deepEqual(answer(drawn), answer(plain), `seed ${SEED}: ${drawn}`),
    );
  });
});
