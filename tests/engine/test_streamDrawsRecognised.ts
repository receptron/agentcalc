// SAMPLE, RANDOM.DRAW and LHS draw from the sheet's random stream when their seed is left out, so an argument calling
// one is read once, as the same argument bound by LET (#228).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";

const SEPARATOR = "|";
const DRAWS_SEEN = 40;
const FIRST_DRAWS = String(answer(`=${Array.from({ length: DRAWS_SEEN }, () => "RAND()").join(`&"${SEPARATOR}"&`)}`)).split(SEPARATOR);

/** What `formula` (no `=`) answers, and the draw a RAND() after it takes, read past an error the formula answers. */
function measured(formula: string): [unknown, number] {
  const written = String(answer(`=ISERROR(${formula})&"${SEPARATOR}"&RAND()`));
  const draw = FIRST_DRAWS.indexOf(written.slice(written.lastIndexOf(SEPARATOR) + 1));
  assert.ok(draw >= 0, `the draw after ${formula} is among the first ${DRAWS_SEEN}`);
  return [answer(`=${formula}`), draw];
}

const STREAM_DRAWS = ["SAMPLE(A1:A10,3)", "LHS(1,3)", 'RANDOM.DRAW("normal",{0,1},3)', "SAMPLE({1;2;3;4;5},3)"];
// Each reads its argument where a reading ahead, a lookup or a range reader would read it again.
const READERS = [
  "XLOOKUP(1,A1:A3,$)",
  "ROWS($)",
  'SUMIF($,">0")',
  "SUM(TRIMRANGE($))",
  "SUM($)",
  "INDEX($,2)",
  "SUM(FILTER($,$>0))",
  "MATCH(1,$,0)",
  "COUNT(SORT($))",
  "AGGREGATE(9,6,$)",
];

/** `reader` with `draw` written at each `$`, beside the same with each written place bound by its own LET name. */
function withAndBound(reader: string, draw: string): [string, string] {
  const places = reader.split("$").length - 1;
  const names = Array.from({ length: places }, (_, index) => `v_${index + 1}`);
  const bound = { next: 0 };
  const body = reader.replace(/\$/g, () => names[bound.next++] ?? "");
  return [reader.replaceAll("$", draw), `LET(${names.map((name) => `${name},${draw}`).join(",")},${body})`];
}

describe("a stream draw in an argument", () => {
  it("answers and draws as the argument bound by LET", () => {
    READERS.forEach((reader) =>
      STREAM_DRAWS.forEach((draw) => {
        const [formula, bound] = withAndBound(reader, draw);
        assert.deepEqual(measured(formula), measured(bound), formula);
      }),
    );
  });

  it("is read once by TRIMRANGE, whose result a call indexes", () => {
    const sample = "SAMPLE({1;2;3;4;5},2)";
    assert.deepEqual(measured(`INDEX(TRIMRANGE(${sample}),2)`), measured(`LET(t,${sample},INDEX(TRIMRANGE(t),2))`));
    assert.deepEqual(measured(`ROWS(TRIMRANGE(${sample}))`), measured(`LET(t,${sample},ROWS(TRIMRANGE(t)))`));
  });

  it("spills from TRIMRANGE as the argument bound by LET", () => {
    const sample = "SAMPLE({1;2;3;4;5},2)";
    assert.deepEqual(spilled(`=TRIMRANGE(${sample})`), spilled(`=LET(t,${sample},TRIMRANGE(t))`));
  });

  it("answers as before with a seed given, which draws nothing", () => {
    assert.deepEqual(measured("ROWS(SAMPLE(A1:A10,3,7))"), [3, 0]);
    assert.deepEqual(measured('ROWS(RANDOM.DRAW("normal",{0,1},3,7))'), [3, 0]);
    assert.deepEqual(measured("SUM(LHS(1,3,7))"), measured("LET(t,LHS(1,3,7),SUM(t))"));
  });

  // Recorded on main before the samplers counted as draws: a seeded call is read ahead there as before.
});

describe("a sampler the stream rule leaves as on main", () => {
  it("keeps main's answers where a seeded call is read ahead", () => {
    const cases: readonly (readonly [string, unknown])[] = [
      ["EDATE(ROWS(LHS(1,3,7)),TRUE)", "#VALUE!"],
      ["ISBLANK(IF(ROWS(LHS(1,3,7)),A11,A1))", true],
      ["ROW(XLOOKUP(ROWS(LHS(1,3,7)),{1;2;3},B1:B3))", 3],
      ['ROW(XLOOKUP(ROWS(RANDOM.DRAW("normal",{0,1},3,7)),{1;2;3},B1:B3))', 3],
      ["ROW(XLOOKUP(ROWS(SAMPLE(A1:A10,3,A1)),{1;2;3},B1:B3))", 3],
      ["SUMIF(SAMPLE(A1:A3,4,7),1,#REF!)", "#NUM!"],
      ["EDATE(LET(lhs,LAMBDA(x,x),lhs(3)),TRUE)", "#VALUE!"],
      ["EDATE(LET(sample,LAMBDA(x,x),sample(ROWS(SAMPLE(A1:A3,1,7)))),TRUE)", "#VALUE!"],
    ];
    cases.forEach(([formula, expected]) => assert.deepEqual(measured(formula), [expected, 0], formula));
  });

  it("keeps main's error and draw beside a bound name spelled as a sampler", () => {
    ["SUMIF(LET(lhs,1,ROWS(SAMPLE(A1:A3,1,7))),1,RAND()/0)", "SUMIF(LET(lhs,1,lhs),1,RAND()/0)", "SUMIF(LET(sample,1,sample),1,RAND()/0)"].forEach((formula) =>
      assert.deepEqual(measured(formula), ["#DIV/0!", 1], formula),
    );
  });

  it("keeps main's #NAME? for sampler text the evaluator never calls", () => {
    ["SUMIF(LHS (1,3),1)", "COUNTIF(LHS (1,3),1)", "SUMIF(1LHS(1,3),1)", "COUNTIF(1.LHS(1,3),1)", "OFFSET(1LHS(1,3),0,0)"].forEach((formula) =>
      assert.deepEqual(measured(formula), ["#NAME?", 0], formula),
    );
  });

  // The whole cell answers the refusal, so no later RAND() in it is read.
  it("keeps main's refusal of a sampler in an array constant, with a count it refuses, or inside a call refused so", () => {
    [
      "SUMIF({LHS(1,3)},1,#REF!)",
      "XLOOKUP(1,LHS(1),#REF!)",
      "OFFSET({SAMPLE(A1:A3,1)},0,0)",
      "OFFSET(SAMPLE(1),0,0)",
      "SUMIF(ROWS(LHS(1,3),1),1)",
      'COUNTIF(ROWS(RANDOM.DRAW("normal",{0,1},3),1),1)',
      "XLOOKUP(1,ROWS(SAMPLE(A1:A3,2),1),#REF!)",
      "ANCHORARRAY(ROWS(LHS(1,3),1))",
      "SUMIF(LHS(LHS(1,3)),1,#REF!)",
      "OFFSET(LHS(LHS(1,3)),0,0)",
    ].forEach((formula) => assert.equal(answer(`=${formula}`), "#ERROR!", formula));
  });
});

describe("a sampler written in the forms the evaluator reads once", () => {
  it("reads a sampler with a trailing empty argument the evaluator drops once, as LET does", () => {
    ["LHS(1,3,,)", 'RANDOM.DRAW("normal",{0,1},3,,)', "SAMPLE(A1:A10,3,,TRUE,1,)"].forEach((draw) =>
      assert.deepEqual(measured(`INDEX(${draw},1)`), measured(`LET(t,${draw},INDEX(t,1))`), draw),
    );
  });

  it("reads a sampler before a refused empty ToolPak place once, as LET does", () => {
    ["EDATE", "GCD"].forEach((call) =>
      assert.deepEqual(measured(`INDEX(${call}(ROWS(LHS(1,3)),),1)`), measured(`LET(t,LHS(1,3),INDEX(${call}(ROWS(t),),1))`), call),
    );
  });

  it("reads a sampler under a call written as part of a longer name once, as LET does", () => {
    ["1ROWS", "1.ROWS"].forEach((call) => assert.deepEqual(measured(`INDEX(${call}(LHS(1,3),1),1)`), measured(`LET(t,LHS(1,3),INDEX(${call}(t,1),1))`), call));
  });

  it("reads a sampler in a binding's value once, whatever the bound name is spelled", () => {
    const once = measured("LET(s,SAMPLE(A1:A10,3),INDEX(s,1))");
    assert.deepEqual(measured("LET(sample,INDEX(SAMPLE(A1:A10,3),1),sample)"), once);
    assert.deepEqual(measured("LET(s,INDEX(SAMPLE(A1:A10,3),1),s)"), once);
  });

  it("counts a seed slot written empty as left out", () => {
    assert.deepEqual(measured("ROWS(SAMPLE(A1:A10,3,))"), measured("LET(t,SAMPLE(A1:A10,3,),ROWS(t))"));
    assert.deepEqual(measured("XLOOKUP(1,A1:A3,LHS(1,3, ))"), measured("LET(t,LHS(1,3, ),XLOOKUP(1,A1:A3,t))"));
  });
});

/** The column `formula` spills down from A1 of a sheet holding nothing else. */
function spilled(formula: string): unknown[] {
  const { data } = new SpreadsheetEngine().calculate({ name: "S", data: [[{ v: formula }]] });
  return data.map((row) => row[0]);
}
