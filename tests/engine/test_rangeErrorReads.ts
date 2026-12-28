// A drawing calculation at a range place is settled once, where the call reads it first: the reference its choice picks,
// the error it is, or the one value it answers written in its place, as the same calculation drawing nothing reads (#597).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { alikeBesideDraws, drawsRandomly, settledText, settlesWhereRead, type SettlingTests } from "../../src/engine/rangeErrorReads.ts";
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
  DRAWS.flatMap(failing).forEach((choice) =>
    CALLS.forEach((call) => {
      it(`fails the call with its error: ${call} with ${choice}`, () => assert.equal(answer(`=${call.replaceAll("@", choice)}`), "#DIV/0!"));
    }),
  );

  it("draws only where its condition does, once, however many places fail", () => {
    ["RANDBETWEEN(1,100)", "RAND()"].forEach((draw) => {
      const name = draw.slice(0, draw.indexOf("("));
      const [dead, live] = failing(draw);
      CALLS.forEach((call) => {
        assert.equal(callsOf(name, `=${call.replaceAll("@", dead ?? "")}`), 0, `${call} with ${dead}`);
        assert.equal(callsOf(name, `=${call.replaceAll("@", live ?? "")}`), 1, `${call} with ${live}`);
      });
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

  it("fails with its error where a dead branch draws at a range's end", () => {
    ["COUNTIF(IF(TRUE,1/0,SUM(B1:RAND())),1)", "COUNTIF(IF(TRUE,1/0,SUM(B1: RAND())),1)", "COUNTBLANK(IF(TRUE,1/0,SUM(B1:RAND())))"].forEach((formula) => {
      assert.equal(answer(`=${formula}`), "#DIV/0!", formula);
      assert.equal(callsOf("RAND", `=${formula}`), 0, formula);
    });
  });
});

describe("a range argument that draws and is an error, beside charts and other calls", () => {
  it("keeps a chart or Database call's error, with the chart the cell shows unchanged", () => {
    ["SPARKLINE(RANDBETWEEN(1,100))", "DSUM(RANDBETWEEN(1,100),1,1)"].forEach((called) =>
      assert.equal(answer(`=COUNTIF(IF(TRUE,1/0,${called}),1)`), "#DIV/0!", called),
    );
    assert.deepEqual(shownChart("=IF(COUNTIF(IF(RAND()>2,1/0,SPARKLINE({1,2})),1)=0,SPARKLINE({5,6}))"), [5, 6]);
    ["SPARKLINE(RANDBETWEEN(1,100))", "DSUM(RANDBETWEEN(1,100),1,1)"].forEach((called) => {
      const name = called.slice(0, called.indexOf("("));
      assert.equal(callsOf(name, `=COUNTIF(IF(TRUE,1/0,${called}),1)`), 0, called);
      assert.equal(callsOf("RANDBETWEEN", `=COUNTIF(IF(TRUE,1/0,${called}),1)`), 0, called);
    });
    assert.equal(callsOf("SPARKLINE", "=COUNTIF(IF(RAND()>2,1,SPARKLINE({1,2})),1)"), 1);
    assert.equal(callsOf("SPARKLINE", "=COUNTIF(IF(RAND()<2,1,SPARKLINE({1,2})),1)"), 0);
  });

  it("calculates a chart read before it once", () => {
    ["XLOOKUP(SPARKLINE({1,2}),RAND(),RAND(),42)", "MATCH(SPARKLINE({1,2}),RAND(),0)", "MATCH(SPARKLINE({1,2}),IF(TRUE,1/0,RAND()),0)"].forEach((formula) =>
      assert.equal(callsOf("SPARKLINE", `=${formula}`), 1, formula),
    );
  });

  it("fails with a calculation's error whose choice evaluates a range", () => {
    assert.equal(answer("=COUNTIF(IF(SUM(B1:B2)>-1,1/0,RAND()),1)"), "#DIV/0!");
    assert.equal(answer("=COUNTIF(IF(RAND()>0,1,2)/0,1)"), "#DIV/0!");
    assert.equal(callsOf("RAND", "=COUNTIF(IF(RAND()>0,1,2)/0,1)"), 1);
    assert.equal(callsOf("RAND", "=COUNTIF(IF(SUM(B1:B2)>-1,1/0,RAND()),1)"), 0);
  });

  it("fails with its error beside an error written in another branch", () => {
    ["COUNTIF(IF(RAND()<2,1/0,#VALUE!),1)", "SUMIF(IF(RAND()<2,1/0,#REF!),1)"].forEach((formula) => {
      assert.equal(answer(`=${formula}`), "#DIV/0!", formula);
      assert.equal(callsOf("RAND", `=${formula}`), 1, formula);
    });
  });

  it("is settled behind an earlier argument handing a pure function to a helper", () => {
    ["COUNTIFS(S!A1,SUM(MAP({1},ABS)),RAND()/0,1)", "COUNTIFS(SUM(MAP({1;2},ABS)),1,IF(RAND()>0,1/0,1),1)"].forEach((formula) => {
      assert.equal(answer(`=${formula}`), "#DIV/0!", formula);
      assert.equal(callsOf("RAND", `=${formula}`), 1, formula);
    });
  });
});

describe("a range argument that draws and is an error, beside earlier arguments", () => {
  it("is read as written beside the clock or an unknown name, as its drawless form is", () => {
    ["COUNTIF(IF(RAND()<2,1/0,NOW()),1)", "COUNTIF(IF(RAND()<2,1/0,TODAY()),1)", "SUMIF(IF(RAND()<2,1/0,BAD()),1)"].forEach((formula) =>
      assert.equal(answer(`=${formula}`), answer(`=${formula.replace("RAND()", "0.25")}`), formula),
    );
  });

  it("leaves a chart in an earlier condition to draw first, as main reads it", () => {
    [
      ["COUNTIFS(S!A1,SPARKLINE({1,2}),RAND()/0,1)", "#VALUE!"],
      ["SUMIF(S!A1,SPARKLINE({1,2}),RAND()/0)", 0],
      ["COUNTIFS(B1,B1:SPARKLINE({1,2}),RAND()/0,1)", "#VALUE!"],
      ["COUNTIFS(B1,SUM(B1: SPARKLINE({1,2})),RAND()/0,1)", "#VALUE!"],
      ["COUNTIFS(B1,SUM(B1:SPARKLINE({1,2}))+LET(SPARKLINE,1,1),RAND()/0,1)", "#VALUE!"],
      ["COUNTIFS(B1,SUM(B1:SPARKLINE({1,2}))+SUM(MAP({1},LAMBDA(SPARKLINE,1))),RAND()/0,1)", "#VALUE!"],
    ].forEach(([formula, expected]) => {
      assert.equal(answer(`=${formula}`), expected, String(formula));
      assert.equal(callsOf("SPARKLINE", `=${formula}`), 1, String(formula));
      assert.equal(callsOf("RAND", `=${formula}`), 0, String(formula));
    });
  });

  it("leaves a chart called before a LET binds its name to draw first, as main reads it", () => {
    const formula = "=COUNTIFS(B1,LET(x,SUM(B1:SPARKLINE({1,2})),SPARKLINE,1,x),RAND()/0,1)";
    assert.equal(answer(formula), "#VALUE!");
    assert.equal(callsOf("RAND", formula), 0);
  });

  it("is settled behind an earlier argument binding a name", () => {
    ["COUNTIFS(SUM(MAP({1},LAMBDA(x,x))),1,RAND()/0,1)", "COUNTIFS(S!A1,SUM(MAP({1},LAMBDA(x,x))),RAND()/0,1)"].forEach((formula) => {
      assert.equal(answer(`=${formula}`), "#DIV/0!", formula);
      assert.equal(callsOf("RAND", `=${formula}`), 1, formula);
    });
  });
});

describe("a range argument that draws, beside an earlier lookup value", () => {
  it("calculates a lookup value handing a pure function to a helper once", () => {
    ["MATCH(SUM(MAP({1},ABS)),RAND(),0)", "XLOOKUP(SUM(MAP({1},ABS)),RAND(),RAND(),42)"].forEach((formula) =>
      ["MAP", "ABS"].forEach((name) => assert.equal(callsOf(name, `=${formula}`), 1, `${name} in ${formula}`)),
    );
    assert.equal(callsOf("RAND", "=MATCH(SUM(MAP({1},ABS)),RAND(),0)"), 1);
    const mayAnswerTable = "IF(TRUE,ABS(1),{1;2})";
    [`MATCH(${mayAnswerTable},RAND()+SUM(MAP({2},SIGN)),0)`, `XLOOKUP(${mayAnswerTable},RAND(),RAND(),SUM(MAP({2},SIGN)))`].forEach((formula) =>
      assert.equal(callsOf("ABS", `=${formula}`), 2, formula),
    );
  });

  it("fails with an earlier lookup value's error, calculated once, drawing nothing", () => {
    [
      "MATCH(NA(),RAND(),0)",
      "XMATCH(NA(),RAND())",
      "VLOOKUP(NA(),RAND(),1)",
      "HLOOKUP(NA(),RAND(),1)",
      "LOOKUP(NA(),RAND())",
      "XLOOKUP(NA(),RAND(),RAND())",
    ].forEach((formula) => {
      assert.equal(answer(`=${formula}`), "#N/A", formula);
      assert.equal(callsOf("NA", `=${formula}`), 1, formula);
      assert.equal(callsOf("RAND", `=${formula}`), 0, formula);
    });
    assert.equal(callsOf("ABS", "=MATCH(ABS(1)/0,RAND(),0)"), 1);
  });
});

describe("a range argument that draws and is no error", () => {
  it("draws once for each place it is written at", () => {
    ["COUNTIF(@,1)", "COUNTBLANK(@)", "COUNTBLANK(IFERROR(RAND(),1))"].forEach((call) =>
      assert.equal(nextDrawOf(call.replaceAll("@", "IF(RAND()>2,1/0,1)")), DRAWN[1], call),
    );
    ["SUMIF(@,1,@)", "COUNTIFS(@,1,@,1)"].forEach((call) => assert.equal(nextDrawOf(call.replaceAll("@", "IF(RAND()>2,1/0,1)")), DRAWN[2], call));
  });

  it("is read as before where it names a missing sheet, whose qualifier the readers inspect", () => {
    assert.equal(answer("=SUMIF(IF(TRUE,1,Nope!A1+RAND()),1)"), "#REF!");
    assert.equal(callsOf("RAND", "=SUMIF(IF(TRUE,1,Nope!A1+RAND()),1)"), 0);
  });

  it("is settled where it names only sheets the workbook has, as the same calculation naming its own sheet's cell", () => {
    ["=COUNTIF(IF(TRUE,1,@+RAND()),1)", "=COUNTIF(IF(TRUE,1/0,@+RAND()),1)", "=SUMIF(IF(RAND()>2,1,1/0+@),1)"].forEach((formula) => {
      const [named, own] = [formula.replaceAll("@", "S!A1"), formula.replaceAll("@", "B1")];
      assert.deepEqual(answer(named), answer(own), named);
      assert.equal(callsOf("RAND", named), callsOf("RAND", own), named);
    });
  });

  it("keeps the decision of a choice whose condition evaluates a range", () => {
    assert.equal(answer("=INDEX(IF(RAND()+SUM(B1:B2)<0.5,1,2),1)"), Number(DRAWN[0]) < 0.5 ? 1 : 2);
    assert.equal(callsOf("RAND", "=INDEX(IF(RAND()+SUM(B1:B2)<0.5,1,2),1)"), 1);
    const nested = [1, 2, 3, 4, 5].reduce<string[]>((levels) => [...levels, `COUNTBLANK(IF(SUM(B1:B2)+${levels.at(-1) ?? "RAND()"}>=0,1,2))`], []);
    nested.forEach((formula) => assert.equal(callsOf("RAND", `=${formula}`), 1, formula));
  });

  it("draws once under ROWS and COLUMNS", () => {
    ["ROWS(IF(RAND()>0.5,1,2))", "COLUMNS(IF(RAND()>0.5,1,2))"].forEach((formula) => assert.equal(callsOf("RAND", `=${formula}`), 1, formula));
  });

  it("decides a choice whose condition draws once, each condition drawing once", () => {
    assert.equal(callsOf("RAND", "=COUNTIF(IF(RAND()<2,IF(RAND()<2,1/0,2),3),1)"), 2);
    assert.equal(answer("=COUNTIF(IF(RAND()<2,IF(RAND()<2,1/0,2),3),1)"), "#DIV/0!");
  });

  it("reads as the same choice drawing nothing", () => {
    const picks = ['"a"', '"A1"', '""', "TRUE", '"#N/A"', "0.1+0.2", "B1", "B1:B3*1"];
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

describe("a call lifted over an array with a drawing range argument", () => {
  const DRAWN_RANGE = "IF(RAND()<0.4,1/0,1)";
  const drawnFirst = (formula: string): string => formula.replace("RAND()", DRAWN[0] ?? "");

  it("answers COUNTIF over written criteria as its range drawn once reads, with one draw (#628)", () => {
    [
      `SUM(COUNTIF(${DRAWN_RANGE},{1;2}))`,
      `COUNTIF(${DRAWN_RANGE},{1,2})`,
      "SUM(COUNTIF(IF(RAND()<0,1/0,1),{1;2}))",
      "SUM(COUNTIF(IF(RAND()<2,NA(),1),{1;2}))",
    ].forEach((formula) => {
      assert.deepEqual([answer(`=${formula}`), callsOf("RAND", `=${formula}`)], [answer(`=${drawnFirst(formula)}`), 1], formula);
    });
  });

  it("answers a drawless choice's error with no draw", () => {
    assert.deepEqual([answer("=SUM(COUNTIF(IF(TRUE,1/0,RAND()),{1;2}))"), callsOf("RAND", "=SUM(COUNTIF(IF(TRUE,1/0,RAND()),{1;2}))")], ["#DIV/0!", 0]);
  });

  it("reads any other range or criteria as before", () => {
    [
      [`SUM(COUNTIF(${DRAWN_RANGE},SORT({1;2})))`, 0, 0],
      [`SUM(COUNTIF(${DRAWN_RANGE},{1;2}+RAND()))`, 0, 2],
      ["SUM(COUNTIF(RAND(),{1;2}))", 0, 0],
      ["SUM(COUNTIF(IF(RAND()<0.4,S!A1,1),{1;2}))", 1, 1],
    ].forEach(([formula, expected, draws]) => {
      assert.deepEqual([answer(`=${formula}`), callsOf("RAND", `=${formula}`)], [expected, draws], String(formula));
    });
  });

  it("leaves a COUNTIF evaluated for another lifted call's elements as before, and draws anew in each LAMBDA call", () => {
    [
      [`SUM(IFERROR(XMATCH({1;2},COUNTIF(${DRAWN_RANGE},{1;2})),0))`, 0, 0],
      [`SUM(MAP({1;2},LAMBDA(v,SUM(COUNTIF(${DRAWN_RANGE},{1;2})))))`, "#DIV/0!", 2],
      [`SUM(IFERROR(COUNTIF(${DRAWN_RANGE},{1;2}),5))`, 10, 1],
    ].forEach(([formula, expected, draws]) => {
      assert.deepEqual([answer(`=${formula}`), callsOf("RAND", `=${formula}`)], [expected, draws], String(formula));
    });
  });

  it("answers as before where it was right: one criterion, and a range read once", () => {
    [`COUNTIF(${DRAWN_RANGE},1)`, `COUNTIF(${DRAWN_RANGE},{1})`].forEach((formula) => {
      assert.deepEqual([answer(`=${formula}`), callsOf("RAND", `=${formula}`)], [answer(`=${drawnFirst(formula)}`), 1], formula);
    });
  });

  it("draws no more for each level it is nested", () => {
    const nested = [1, 2, 3].reduce<string[]>((formulas, level) => [...formulas, `SUM(IFERROR(XMATCH({1;2},${formulas[level - 1] ?? "RAND()"}),0))`], []);
    nested.forEach((formula) => assert.equal(callsOf("RAND", `=${formula}`), callsOf("RAND", "=SUM(IFERROR(XMATCH({1;2},RAND()),0))"), formula));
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

  it("calls each draw written once, however deep", () => {
    INNERMOST.forEach((innermost) =>
      WRAPS.forEach((wrap) =>
        DEPTHS.forEach((depth) => {
          const formula = `=${nested(depth, wrap, innermost)}`;
          const written = formula.split("RANDBETWEEN").length - 1;
          const calls = callsOf("RANDBETWEEN", formula);
          // An error at the innermost level fails the outer call before its later places are read.
          if (innermost.includes("1/0")) assert.ok(calls >= 1 && calls <= written, formula);
          else assert.equal(calls, written, formula);
        }),
      ),
    );
  });
});

describe("which range arguments are settled where they are read", () => {
  const tests: SettlingTests = {
    decidedAhead: (inner) => !drawsRandomly(inner),
    decidedBesideDraws: (inner) => alikeBesideDraws(inner, (name) => name !== "BAD"),
    answersTable: (inner) => inner.startsWith("{"),
    isRangeChain: (inner) => inner.includes(":"),
    namesUnknownSheet: (inner) => inner.includes("!A1"),
  };

  it("tells a draw called or handed to a helper by name", () => {
    ["RAND()", "IF(TRUE,1,RANDBETWEEN(1,2))", "REDUCE(1,{100},RANDBETWEEN)", "randarray(2)", "SUM(B1:RAND())"].forEach((text) =>
      assert.equal(drawsRandomly(text), true, text),
    );
    ["NOW()", "TODAY()", "ABS(1)", '"RAND()"', "RANDOMIZE(1)", "MYRAND()"].forEach((text) => assert.equal(drawsRandomly(text), false, text));
  });

  it("settles a drawing calculation that is no reference, union, table or range chain", () => {
    ["IF(TRUE,1/0,RAND())", "(RAND())"].forEach((arg) => assert.equal(settlesWhereRead(arg, tests), true, arg));
    [
      "",
      "A1",
      "(A1,B1)",
      "ABS(1)",
      "{1;2}+RAND()",
      "IF(RAND()<2,1/0,NOW())",
      "IF(RAND()<2,1/0,BAD())",
      "A1:INDEX(B1:B2,RAND())",
      "IF(TRUE,1,S!A1+RAND())",
      "IF(TRUE,1/0,'My Sheet'!A1+RAND())",
    ].forEach((arg) => assert.equal(settlesWhereRead(arg, tests), false, arg));
  });

  it("tells a calculation answering alike apart from its draws", () => {
    const isBuiltIn = (name: string): boolean => name !== "BAD";
    ["RAND()", "IF(TRUE,1,RANDBETWEEN(1,2))", "ABS(1)", '"NOW()"'].forEach((text) => assert.equal(alikeBesideDraws(text, isBuiltIn), true, text));
    ["NOW()+RAND()", "IF(RAND()<2,1,TODAY())", "BAD(RAND())"].forEach((text) => assert.equal(alikeBesideDraws(text, isBuiltIn), false, text));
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
