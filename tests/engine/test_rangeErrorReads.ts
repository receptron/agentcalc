// A drawing calculation at a range place is settled once, where the call reads it first: the reference its choice picks,
// the error it is, or the one value it answers written in its place, as the same calculation drawing nothing reads (#597).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { drawsRandomly, settledText, settlesWhereRead, type SettlingTests } from "../../src/engine/rangeErrorReads.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { shownChart, valuesOn } from "./formulaAnswers.ts";

const STORED = { name: "S", data: [[{ v: 1 }], [{ v: 2 }], [{ v: 4 }]] };

/** What `formula` answers alone in the first cell of the formula sheet, its draws seeded as any other's there. */
const answer = (formula: string): CellValue => valuesOn([STORED], [formula])[0] ?? null;

/** `formula`'s answer, an error read as "E", and the cell's next draw after it. */
const withNextDraw = (formula: string): CellValue => answer(`=IFERROR(${formula},"E")&"|"&RAND()`);

/** The cell's draws in order, as a formula drawing nothing else sees them. */
const DRAWN = String(answer('=RAND()&"|"&RAND()&"|"&RAND()')).split("|");
const nextDrawOf = (formula: string): string | undefined => String(withNextDraw(formula)).split("|")[1];

/** How many times `name` is called while `formula` is calculated. */
function callsOf(name: string, formula: string): number {
  const definition = functionRegistry.get(name);
  assert.ok(definition);
  const calls: number[] = [];
  functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(1), definition.handler(args, context)) });
  try {
    answer(formula);
  } finally {
    functionRegistry.register(definition);
  }
  return calls.length;
}

const DRAWS = ["RANDBETWEEN(1,100)", "REDUCE(1,{100},RANDBETWEEN)", "RAND()"];
const DRAWLESS = "ABS(1)";
const failing = (draw: string): string[] => [`IF(TRUE,1/0,${draw})`, `IF(${draw}>0,1/0,1)`];

const CALLS = [
  "SUMIF(@,1)",
  "SUMIF(@,1,@)",
  "COUNTIF(@,1)",
  "COUNTIFS(@,1,@,2)",
  "SUMIF(@,1,MAP({1;2},ABS))",
  "SUMIF(@,1,NA())",
  "SUMIF(@,1,#N/A)",
  "SUMIF({1;2},1,@)",
  "COUNTIFS(ABS(1),1,@,1,@,2)",
  "COUNTBLANK(@)",
  "XLOOKUP(1,@,S!A1:A3)",
  "XLOOKUP(1,S!A1:A3,@)",
  "XMATCH(1,@,99)",
  "HAS(@,1)",
  "HASANY(@,1)",
  "OFFSET(@,0,0)",
  "ANCHORARRAY(@)",
];

describe("a range argument that draws and is an error", () => {
  DRAWS.flatMap(failing).forEach((choice) => {
    it(`fails the call with its error: ${choice}`, () => {
      CALLS.forEach((call) => assert.equal(answer(`=${call.replaceAll("@", choice)}`), "#DIV/0!", call));
    });
  });

  it("answers as the same choice drawing nothing", () => {
    failing(DRAWLESS).forEach((choice) => CALLS.forEach((call) => assert.equal(answer(`=${call.replaceAll("@", choice)}`), "#DIV/0!", call)));
  });

  it("fails with the error it is, not the one a later range place is", () => {
    const failed = "IF(TRUE,1/0,RAND())";
    ["SUMIF(@,1,IF(TRUE,NA(),{1;2}))", "SUMIF(@,1,INDEX(S!A1:A2,99))", "SUMIF(@,1,1/0)"].forEach((call) =>
      assert.equal(answer(`=${call.replaceAll("@", failed)}`), "#DIV/0!", call),
    );
    assert.equal(answer("=SUMIF(IF(TRUE,NA(),RAND()),1,1/0)"), "#N/A");
    assert.equal(answer("=COUNTIFS(IF(TRUE,NA(),RAND()),1,1/0,1)"), "#N/A");
  });

  it("is not evaluated behind an earlier argument's error", () => {
    assert.equal(withNextDraw("MATCH(NA(),RAND(),0)"), `E|${DRAWN[0]}`);
    assert.equal(withNextDraw("MATCH(NA(),IF(TRUE,1/0,RAND()),0)"), `E|${DRAWN[0]}`);
  });

  it("keeps a chart or Database call's error, with the chart the cell shows unchanged", () => {
    ["SPARKLINE(RANDBETWEEN(1,100))", "DSUM(RANDBETWEEN(1,100),1,1)"].forEach((called) =>
      assert.equal(answer(`=COUNTIF(IF(TRUE,1/0,${called}),1)`), "#DIV/0!", called),
    );
    assert.deepEqual(shownChart("=IF(COUNTIF(IF(RAND()>2,1/0,SPARKLINE({1,2})),1)=0,SPARKLINE({5,6}))"), [5, 6]);
  });
});

describe("a range argument that draws and is no error", () => {
  it("draws once for each place it is written at", () => {
    ["COUNTIF(@,1)", "COUNTBLANK(@)", "COUNTBLANK(IFERROR(RAND(),1))"].forEach((call) =>
      assert.equal(nextDrawOf(call.replaceAll("@", "IF(RAND()>2,1/0,1)")), DRAWN[1], call),
    );
    ["SUMIF(@,1,@)", "COUNTIFS(@,1,@,1)"].forEach((call) => assert.equal(nextDrawOf(call.replaceAll("@", "IF(RAND()>2,1/0,1)")), DRAWN[2], call));
  });

  it("fails whole where it names a missing sheet", () => {
    assert.equal(answer("=SUMIF(IF(TRUE,1,Nope!A1+RAND()),1)"), "#REF!");
  });

  it("decides a choice whose condition draws once, each condition drawing once", () => {
    assert.equal(callsOf("RAND", "=COUNTIF(IF(RAND()<2,IF(RAND()<2,1/0,2),3),1)"), 2);
    assert.equal(answer("=COUNTIF(IF(RAND()<2,IF(RAND()<2,1/0,2),3),1)"), "#DIV/0!");
  });

  it("reads as the same choice drawing nothing", () => {
    const picks = ['"a"', '"A1"', '""', "TRUE", '"#N/A"', "0.1+0.2", "S!A1", "S!A1:A3", "S!A1:A3*1"];
    const calls = [
      'COUNTIF(@,"a")',
      'COUNTIF(@,"A1")',
      'COUNTIF(@,"")',
      "COUNTIF(@,TRUE)",
      'COUNTIF(@,"#N/A")',
      "COUNTIF(@,0.3)",
      'SUMIF(@,">0")',
      "COUNTBLANK(@)",
    ];
    picks.forEach((pick) =>
      calls.forEach((call) => {
        const written = (condition: string): string => `=${call.replaceAll("@", `IF(${condition}<2,${pick},1/0)`)}`;
        assert.deepEqual(answer(written("RAND()")), answer(written(DRAWLESS)), `${call} picking ${pick}`);
      }),
    );
  });
});

describe("nested calls reading a drawing argument", () => {
  const nested = (depth: number, wrap: (inner: string) => string, innermost: string): string =>
    Array.from({ length: depth }).reduce<string>((inner) => wrap(inner), innermost);
  const DEPTHS = [1, 2, 3, 4, 5];
  const WRAPS = [
    (inner: string) => `COUNTIF(${inner},1)`,
    (inner: string) => `SUMIF(${inner},1)`,
    (inner: string) => `SUMIF(${inner},1,${inner})`,
    (inner: string) => `COUNTBLANK(${inner})`,
  ];
  const INNERMOST = ["IF(RANDBETWEEN(1,100)>50,{1;2},{4;2})", "IF(RANDBETWEEN(1,100)>50,1,2)", "IF(RANDBETWEEN(1,100)>50,1/0,2)"];

  it("calls each draw written at most once, however deep", () => {
    INNERMOST.forEach((innermost) =>
      WRAPS.forEach((wrap) =>
        DEPTHS.forEach((depth) => {
          const formula = `=${nested(depth, wrap, innermost)}`;
          assert.ok(callsOf("RANDBETWEEN", formula) <= formula.split("RANDBETWEEN").length - 1, formula);
        }),
      ),
    );
  });
});

describe("which range arguments are settled where they are read", () => {
  const tests: SettlingTests = {
    decidedAhead: (inner) => !drawsRandomly(inner),
    answersTable: (inner) => inner.startsWith("{"),
    isRangeChain: (inner) => inner.includes(":"),
    namesMissingSheet: (inner) => inner.includes("Nope!"),
  };

  it("tells a draw called or handed to a helper by name", () => {
    ["RAND()", "IF(TRUE,1,RANDBETWEEN(1,2))", "REDUCE(1,{100},RANDBETWEEN)", "randarray(2)"].forEach((text) => assert.equal(drawsRandomly(text), true, text));
    ["NOW()", "TODAY()", "ABS(1)", '"RAND()"', "RANDOMIZE(1)", "MYRAND()"].forEach((text) => assert.equal(drawsRandomly(text), false, text));
  });

  it("settles a drawing calculation that is no reference, union, table or range chain", () => {
    ["IF(TRUE,1/0,RAND())", "(RAND())"].forEach((arg) => assert.equal(settlesWhereRead(arg, tests), true, arg));
    ["", "A1", "(A1,B1)", "ABS(1)", "{1;2}+RAND()", "A1:INDEX(B1:B2,RAND())", "IF(TRUE,1,Nope!A1+RAND())"].forEach((arg) =>
      assert.equal(settlesWhereRead(arg, tests), false, arg),
    );
  });

  it("writes a settlement as the reference, the error or the value it read as", () => {
    const written = (value: CellValue): string | null => (typeof value === "number" ? String(value) : null);
    assert.equal(settledText({ kind: "reference", text: "S!A1" }, written), "S!A1");
    assert.equal(settledText({ kind: "error", code: "#N/A" }, written), "#N/A");
    assert.equal(settledText({ kind: "value", value: 2 }, written), "2");
    assert.equal(settledText({ kind: "value", value: true }, written), null);
    assert.equal(settledText({ kind: "unsettled" }, written), null);
  });
});
