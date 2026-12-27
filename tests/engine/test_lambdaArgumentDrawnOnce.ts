// A LAMBDA call's argument that draws is evaluated once, before the body, as LET binds a value (#680), where the body
// answers a value (drawingArgument.ts): every use of its parameter reads the one draw, and a drawing reference stays a
// reference. A LET binding a drawing OFFSET or INDIRECT binds the reference it names. The generated check rerun with
// LAMBDA_DRAW_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { pick, seededRandom } from "./seededRandom.ts";
import type { CellValue } from "../../src/engine/types.ts";

const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];
const measured = (formula: string, script: readonly number[] = SCRIPT): [CellValue, number] => {
  const { answer: value, draws } = withScriptedDraws(script, () => answer(`=${formula}`));
  return [value, draws];
};
const expectMeasured = (cases: readonly (readonly [string, CellValue, number])[]): void =>
  cases.forEach(([formula, value, draws]) => assert.deepEqual(measured(formula), [value, draws], formula));

const DRAWN_FILTER = "FILTER(A1:A2,A1:A2>99,OFFSET(A1,RAND()*2,0))";

describe("a LAMBDA call's drawing argument is drawn once", () => {
  it("reads the one draw at every use of its parameter", () => {
    expectMeasured([
      ["LAMBDA(x,x+x)(RAND())", 0.6, 1],
      [`LAMBDA(x,x+x)(${DRAWN_FILTER})`, 2, 1],
      ['LAMBDA(x,x&x)(TEXT(RAND(),"0.0"))', "0.30.3", 1],
      ["LAMBDA(x,y,x+x+y)(RAND(),A1)", 1.6, 1],
      ["LAMBDA(x,[y],x+x+N(ISOMITTED(y)))(RAND())", 1.6, 1],
      ["LAMBDA(x,x+x)((RAND()))", 0.6, 1],
    ]);
  });

  it("draws it in its turn, before the body's own draws, as LET does", () => {
    expectMeasured([
      ["LAMBDA(x,RAND()-x)(RAND())", 0.5, 2],
      ["LAMBDA(x,y,x-y)(RAND(),RAND())", -0.5, 2],
      ["LAMBDA(x,y,y+1)(RAND(),1)+RAND()", 2.8, 2],
      ["LET(x,RAND(),y,1,y+1)+RAND()", 2.8, 2],
    ]);
  });

  it("keeps a drawing reference a reference", () => {
    expectMeasured([
      ["LAMBDA(x,x+x)(OFFSET(A1,RAND()*2,0))", 2, 1],
      ["LAMBDA(x,x+x)((OFFSET(A1,RAND()*2,0)))", 2, 1],
      ["LAMBDA(x,ISREF(x))(OFFSET(A1,RAND()*2,0))", true, 1],
      ["LAMBDA(x,ROW(x)+ROW(x))(OFFSET(A1,RAND()*2,0))", 2, 1],
      ["LAMBDA(x,ROWS(x))(OFFSET(A1:A3,RAND(),0))", 3, 1],
      ["LAMBDA(x,PRODUCT(x,2))(OFFSET(A11,RAND(),0))", 2, 1],
    ]);
  });

  it("holds for a LAMBDA a LET binds", () => {
    expectMeasured([
      ["LET(f,LAMBDA(x,x+x),f(RAND()))", 0.6, 1],
      [`LET(f,LAMBDA(x,x+x),f(${DRAWN_FILTER}))`, 2, 1],
    ]);
  });

  it("holds for a LAMBDA a defined name holds, its recursion too", () => {
    const names = [
      { name: "DOUBLE", refersTo: "=LAMBDA(x,x+x)" },
      { name: "TWICE", refersTo: "=LAMBDA(f,x,f(f(x)))" },
      { name: "FACT", refersTo: "=LAMBDA(n,IF(n<=1,1,n*FACT(n-1)))" },
    ];
    const named = (formula: string): [CellValue, number] => {
      const { answer: value, draws } = withScriptedDraws(SCRIPT, () => {
        const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: 1 }], [{ v: 11 }], [{ v: `=${formula}` }]], names }]);
        return sheet?.data[2]?.[0] ?? null;
      });
      return [value, draws];
    };
    assert.deepEqual(named("DOUBLE(RAND())"), [0.6, 1]);
    assert.deepEqual(named("DOUBLE(OFFSET(A1,RAND()*2,0))"), [2, 1]);
    assert.deepEqual(named("TWICE(DOUBLE,RAND())"), [1.2, 1]);
    assert.deepEqual(named('DOUBLE(LEN("\\")*0+RAND())'), [0.6, 1]);
    assert.deepEqual(named('DOUBLE(LEN("RAND()")*0)'), [0, 0]);
  });

  it("binds as many drawing arguments as one LET takes names", () => {
    const most = 126;
    const call = (count: number): string => {
      const params = Array.from({ length: count }, (_, at) => `_x${String(at)}`);
      return `LAMBDA(${params.join(",")},_x0+_x0)(${params.map(() => "RAND()").join(",")})`;
    };
    assert.deepEqual(measured(call(most)), [0.6, most]);
    assert.deepEqual(measured(call(most + 1)), [1.1, 2]);
  });
});

describe("a LAMBDA call is inlined as written where a LET would read it otherwise", () => {
  it("leaves a body or an argument that may answer a reference as before", () => {
    expectMeasured([
      ["ISREF(LAMBDA(x,x)(OFFSET(A1,RAND(),0)))", true, 1],
      ["LAMBDA(x,IF(RAND()<0.5,x,-x))(RAND())", 0.8, 2],
      ["LAMBDA(x,x+x)(XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND()*2,0)))", 12, 2],
      ["LAMBDA(x,x+x)(INDEX(A1:A5,RANDBETWEEN(1,5)))", 52, 2],
      ["LAMBDA(x,SUM(x)+SUM(x))((OFFSET(A1,RAND()*2,0),B1))", 16, 2],
    ]);
  });

  it("leaves names a LET would rebind as before", () => {
    expectMeasured([
      ["LAMBDA(x,LAMBDA(y,x+y))(RAND())(1)", 1.3, 1],
      ["LAMBDA(f,f()+f())(LAMBDA(RAND()))", 1.1, 2],
      ["LET(x,5,LAMBDA(x,x+x)(x+RAND()))", 11.1, 2],
      ["LAMBDA(x,x,x+x)(5,RAND())", 1.1, 2],
      ["LET(LET,LAMBDA(a,b,c,42),LAMBDA(x,x+x)(RAND()))", 1.1, 2],
      ["LET(LET,LAMBDA(a,b,c,42),f,LAMBDA(x,x+x),f(RAND()))", 1.1, 2],
      ["LET(RAND,LAMBDA(A1),LAMBDA(x,ISREF(x))(RAND()))", true, 0],
    ]);
  });
});

describe("a LET binding a drawing reference call binds its reference", () => {
  it("reads as the reference, drawn once", () => {
    expectMeasured([
      ["LET(a,OFFSET(A1,RAND(),0),ISREF(a))", true, 1],
      ["LET(a,(OFFSET(A1,RAND(),0)),ISREF(a))", true, 1],
      ["LET(a,OFFSET(A11,RAND(),0),PRODUCT(a,2))", 2, 1],
      ["LET(a,OFFSET(A1,RAND()*2,0),a+a)", 2, 1],
      ['LET(a,INDIRECT("A"&RANDBETWEEN(2,2)),ROW(a))', 2, 1],
      ["LET(a,A1:OFFSET(A1,RAND()*4,0),SUM(a))", 12, 1],
    ]);
  });

  it("binds a failing one's error", () => {
    expectMeasured([
      ["LET(a,OFFSET(A1,RAND()-5,0),ISREF(a))", false, 1],
      ["LET(a,OFFSET(A1,RAND()-5,0),IFERROR(a,7))", 7, 1],
    ]);
  });
});

// RAND alone draws, so the oracle can write each drawing argument in as the number it drew (scriptedDraws.ts).
const ARGUMENTS = ["RAND()", "RAND()*3", "5", "A2", "OFFSET(A1,RAND()*2,0)", "OFFSET(A11,RAND(),0)", "-2"];
// Bodies answering values, as a LET's answer is read; `y*1` and `1+0` leave a parameter unread.
const BODIES = ["x+x", "x*y", "x-y+x", "IF(x>y,x,y)+0", "x&y&x", "ISREF(x)", "PRODUCT(x,2)+y", "ROW(y)+y", "y*1", "1+0", "RAND()-x"];
const GENERATED_CALLS = 60;
const SCRIPT_LENGTH = 4;
// A literal past 15 significant digits is read rounded, so the script's numbers are short enough to write in exactly.
const SCRIPT_SCALE = 1e6;
const baseSeed = Number(process.env["LAMBDA_DRAW_SEED"] ?? Date.now() % 1_000_000);
const DRAW = "RAND()";

/** `argument` with its draws written in as the script's next numbers, from `at`. */
const drawnIn = (argument: string, script: readonly number[], at: number): string =>
  argument.split(DRAW).reduce((text, piece, index) => `${text}${String(script[at + index - 1] ?? 0)}${piece}`);

/** What a call reads with each drawing argument drawn first, in the order written, and written in as what it drew. */
function drawnFirst(body: string, args: readonly string[], script: readonly number[]): [CellValue, number] {
  const counts = args.map((argument) => argument.split(DRAW).length - 1);
  const starts = counts.map((_, index) => counts.slice(0, index).reduce((sum, count) => sum + count, 0));
  const written = args.map((argument, index) => drawnIn(argument, script, starts[index] ?? 0));
  const drawn = counts.reduce((sum, count) => sum + count, 0);
  const [value, laterDraws] = measured(`LAMBDA(x,y,${body})(${written.join(",")})`, script.slice(drawn));
  return [value, drawn + laterDraws];
}

describe(`a LAMBDA call reads as its drawing arguments drawn first (seed ${baseSeed})`, () => {
  it("over generated bodies, arguments and scripts", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CALLS }).forEach(() => {
      const [body, args] = [pick(random, BODIES), [pick(random, ARGUMENTS), pick(random, ARGUMENTS)]];
      const script = Array.from({ length: SCRIPT_LENGTH }, () => Math.round(random() * SCRIPT_SCALE) / SCRIPT_SCALE);
      const formula = `LAMBDA(x,y,${body})(${args.join(",")})`;
      assert.deepEqual(measured(formula, script), drawnFirst(body, args, script), `seed ${baseSeed}: ${formula}`);
    });
  });
});
