// A LAMBDA call's argument that draws is evaluated once, before the body, as LET binds a value (#680), where
// drawingArgument.ts permits it: every use of its parameter reads the one draw. The contract is the same arguments bound
// by LET; for a draw answering one number that is the call with the number written in, the generated check's oracle.
// Every other call reads as before. A LET binding a drawing OFFSET binds the reference it names. The generated
// check rerun with LAMBDA_DRAW_SEED=<seed>.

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

const NAMES = [
  { name: "DOUBLE", refersTo: "=LAMBDA(x,x+x)" },
  { name: "TWICE", refersTo: "=LAMBDA(f,x,f(f(x)))" },
  { name: "DOWN", refersTo: "=LAMBDA(n,IF(n<=0,0,DOWN(n-1+RAND()*0))+1)" },
  { name: "G", refersTo: "=DOUBLE(RAND())" },
  { name: "x", refersTo: "=4" },
];
/** What `formula` answers on a sheet holding the defined names above (`x` is one a parameter shadows), and how many draws it takes. */
const named = (formula: string): [CellValue, number] => {
  const { answer: value, draws } = withScriptedDraws(SCRIPT, () => {
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: 1 }], [{ v: 11 }], [{ v: `=${formula}` }]], names: NAMES }]);
    return sheet?.data[2]?.[0] ?? null;
  });
  return [value, draws];
};
const expectNamed = (cases: readonly (readonly [string, CellValue, number])[]): void =>
  cases.forEach(([formula, value, draws]) => assert.deepEqual(named(formula), [value, draws], formula));

/** A call of a LAMBDA of `count` parameters, each handed RAND(), whose body adds the first to itself. */
const wideCall = (count: number): string => {
  const params = Array.from({ length: count }, (_, at) => `_x${String(at)}`);
  return `LAMBDA(${params.join(",")},_x0+_x0)(${params.map(() => "RAND()").join(",")})`;
};

const DRAWN_FILTER = "FILTER(A1:A2,A1:A2>99,OFFSET(A1,RAND()*2,0))";

describe("a LAMBDA call's drawing argument is drawn once", () => {
  it("reads the one draw at every use of its parameter", () => {
    expectMeasured([
      ["LAMBDA(x,x+x)(RAND())", 0.6, 1],
      [`LAMBDA(x,x+x)(${DRAWN_FILTER})`, 2, 1],
      ["LAMBDA(x,x+x)(OFFSET(A1,RAND()*2,0))", 2, 1],
      ["LAMBDA(x,x+x)((OFFSET(A1,RAND()*2,0)))", 2, 1],
      ["LAMBDA(x,y,x+x+y)(RAND(),A1)", 1.6, 1],
      ["LAMBDA(x,[y],x+x)(RAND())", 0.6, 1],
      ["LAMBDA(x,(x+1)*2+x)(RAND())", 2.9, 1],
      ['LAMBDA(x,x+x)(LEN("A1")*0+RAND())', 0.6, 1],
    ]);
  });

  it("draws it in its turn, before the body's own draws, as LET does", () => {
    expectMeasured([
      ["LAMBDA(x,y,x-y)(RAND(),RAND())", -0.5, 2],
      ["LAMBDA(x,y,y+1)(RAND(),1)", 2, 1],
      ["LET(x,RAND(),y,1,y+1)", 2, 1],
    ]);
  });

  it("holds for a LAMBDA a LET binds or a defined name holds", () => {
    expectMeasured([
      ["LET(f,LAMBDA(x,x+x),f(RAND()))", 0.6, 1],
      ["LET(f,LAMBDA(x,x+x),f(f(RAND())))", 2.2, 2],
      ["LAMBDA(t,LAMBDA(x,t+x+x))(1)(RAND())", 1.6, 1],
      ["LAMBDA(x,x*1E-3+x)(RAND())", 0.3003, 1],
      ["LET(f,LAMBDA(x,1+0),z,f(RAND()),RAND())", 0.8, 2],
      [`LET(f,LAMBDA(x,x+x),f(${DRAWN_FILTER}))`, 2, 1],
    ]);
    expectNamed([
      ["DOUBLE(RAND())", 0.6, 1],
      ["DOUBLE(OFFSET(A1,RAND()*2,0))", 2, 1],
      ['DOUBLE(LEN("\\")*0+RAND())', 0.6, 1],
      ['DOUBLE(LEN("RAND()")*0)', 0, 0],
      ["LET(f,LAMBDA(x,x+x),f(RAND()))", 0.6, 1],
      ["LET(f, LAMBDA(x, x+x), f(RAND()))", 0.6, 1],
      ["LAMBDA(x, x+x)(RAND())", 0.6, 1],
    ]);
  });

  it("binds as many drawing arguments as one LET takes names", () => {
    const most = 126;
    assert.deepEqual(measured(wideCall(most)), [0.6, most]);
    assert.deepEqual(measured(wideCall(most + 1)), [1.1, 2]);
  });
});

describe("a LAMBDA call reads as before where a LET would read otherwise", () => {
  it("leaves a parameter a function or a reference operator reads, or a body answering other than a number", () => {
    expectMeasured([
      ["ISREF(LAMBDA(x,x)(OFFSET(A1,RAND(),0)))", true, 1],
      ["LAMBDA(x,IF(RAND()<0.5,x,-x))(RAND())", 0.8, 2],
      ['LAMBDA(x,x&x)(TEXT(RAND(),"0.0"))', "0.30.8", 2],
      ["LAMBDA(x,ROW(x)+ROW(x))(OFFSET(A1,RAND()*2,0))", 3, 2],
      ["LAMBDA(x,SUM(x))(RAND()>0)", 1, 1],
      ["SUM(LAMBDA(x,x>0)(RAND()))", 1, 1],
      ["LAMBDA(x,SUM((x,B1)))(RAND())", "#VALUE!", 1],
      ["LAMBDA(x,SUM(x:B3))(OFFSET(A1,RAND(),0))", "#VALUE!", 1],
      ["LET(SUM,LAMBDA(t,A1),LAMBDA(x,ISREF(x))(SUM(RAND())))", true, 0],
      ["LAMBDA(x,SUM(x))(ROWS(SAMPLE(A1:A3,1,42))>0)", 1, 0],
      ["SUM(LAMBDA(x,+x)(RAND()>0))", 1, 1],
      ["ISREF(LAMBDA(x,+x)(OFFSET(A1,RAND(),0)))", true, 1],
      ["LAMBDA(\u{20BB7}\u{20BB7}\u{20BB7},x,\u{20BB7}\u{20BB7}\u{20BB7}+1+SUM(x))(1,RAND()>0)", 3, 1],
      ["LAMBDA(x,LET(SUM,LAMBDA(t,t+10),1+x+0)+0)(SUM(RAND()))", 11.3, 1],
      ['LAMBDA(x,COUNTIF(1+x+0,">0")+0)(RAND())', 0, 1],
      ["LAMBDA(x,RAND()-x)(RAND())", -0.5, 2],
      ["LET(f,LAMBDA(x,#N/A),z,f(RAND()),RAND())", 0.3, 1],
      ["LET(f,LAMBDA(x,#DIV/0!),z,f(RAND()),RAND())", 0.3, 1],
      ["LET(f,LAMBDA(x,1E-3),z,f(RAND()),RAND())", 0.3, 1],
      ["LET(f,LAMBDA(x,0.001),z,f(RAND()),RAND())", 0.3, 1],
      ["LET(f,LAMBDA(x,(A1,B1+0)),z,f(RAND()),RAND())", 0.3, 1],
      ["LAMBDA(x,(x+1,1+x))(RAND())", "0.3+1,1+0.8", 2],
      ["LAMBDA(x,XLOOKUP(1,A1:A2,A1:A2,OFFSET(A1,RAND(),0))+x)(RAND())", 1.3, 1],
    ]);
  });

  it("leaves a call that is not the whole text it is read in", () => {
    expectMeasured([
      ["1+LAMBDA(x,x+x)(RAND())", 2.1, 2],
      ["LAMBDA(x,x+x)(RAND())+LAMBDA(y,y*2)(RAND())", 2.3, 3],
      ["LET(f,LAMBDA(x,x+x),f(RAND())*2)", 2.2, 2],
      ['SUMIF(1+LAMBDA(x,x+0)(RAND())+0,">0")', 0, 1],
      ['LET(f,LAMBDA(x,y,x+COUNTIF(y,">0")+0),f(0,f(RAND(),A1)))', 0, 1],
      ['SUMIF(LET(f,LAMBDA(x,x+x),f(RAND())),">0")', 0.7, 4],
      ['SUMIF(LAMBDA(f,f(RAND(),LAMBDA(t,t)))(LAMBDA(x,g,x+x)),">0")', 0.7, 4],
      ["1+LAMBDA(f,f(RAND(),LAMBDA(t,t)))(LAMBDA(x,g,x+x))", 2.1, 2],
      ['SUMIF(LET(f,LAMBDA(x,x+x),z,f(RAND()),z),">0")', 0.7, 4],
      ["1+LET(f,LAMBDA(x,x+x),f(RAND()))", 2.1, 2],
      ['COUNTIF(LAMBDA(x,x+0)(RAND()),">0")', 0, 1],
      ['LET(f,LAMBDA(x,x+0),COUNTIF(f(RAND()),">0"))', 0, 1],
      ["INDEX(LAMBDA(x,x+0)(RAND()+1/0),2)", "#DIV/0!", 1],
      ["COUNTBLANK(LAMBDA(x,x+0)(RAND()+1/0))", "#DIV/0!", 1],
      ['LET(f,LAMBDA(x,x+x),COUNTIF(LAMBDA(y,f(RAND()))(1),">0"))', 0, 2],
    ]);
    expectNamed([['COUNTIF(DOUBLE(RAND()),">0")', 0, 2]]);
  });
});

describe("a LAMBDA call reads as before where its argument may read otherwise", () => {
  it("leaves an argument that may answer a reference or names something a scope binds", () => {
    expectMeasured([
      ["LAMBDA(x,x+x)(XLOOKUP(99,A1:A2,A1:A2,OFFSET(A1,RAND()*2,0)))", 12, 2],
      ["LAMBDA(x,x+x)(INDEX(A1:A5,RANDBETWEEN(1,5)))", 52, 2],
      ["LAMBDA(x,y,y+0)(+INDEX(A1:A2,1+RAND()*0),RAND())", 0.3, 1],
      ["LAMBDA(x,x+x)(+RAND())", 1.1, 2],
      ["LAMBDA(x,1+0)((A1,+OFFSET(A1,RAND(),0)))", 1, 0],
      ["LAMBDA(x,1+0)((A1,RAND()+1))", 1, 0],
      ["LAMBDA(x,SUM(x)+SUM(x))((OFFSET(A1,RAND()*2,0),B1))", 16, 2],
      ["LET(y,5,LAMBDA(x,LET(y,10,x+0))(y+RAND()))", 10.3, 1],
      ["LET(x,5,LAMBDA(x,x+x)(x+RAND()))", 11.1, 2],
      ["LET(ZZZ1,5,LAMBDA(x,LET(ZZZ1,10,1+x+0)+0)(ZZZ1+RAND()))", 11.3, 1],
      ["LAMBDA(x,y,x+y)(INDEX(A1:A3,1+RAND()*2),RAND())", 1.8, 2],
    ]);
    expectNamed([["DOWN(3)", 4, 6]]);
  });
});

describe("a formula whose scope shadows a defined name reads as the cell's own formula, however it is spaced", () => {
  it("reads a drawn criterion's error, and a drawn criteria range, as the formula with no such name reads them", () => {
    expectNamed([
      ["COUNTIFS(A1,RAND(),RAND(),LET(x,1,x))", 0, 2],
      ["COUNTIFS(A1,RAND(),RAND(),LET(x, 1, x))", 0, 2],
      ["COUNTIFS(A1,RAND(),RAND(),LET(y,1,y))", 0, 2],
      ["SUMIFS(A1,A1,RAND(),RAND(),LET(x,1,x))", 0, 2],
      ["COUNTIFS(A1,RAND(),IF(RAND()<0.5,1/0,NA()),LET(x,1,x))", "#N/A", 2],
      ["COUNTIFS(A1,RAND(),RAND(),SUM(MAP({1},LAMBDA(x,x))))", 0, 2],
      ["SUMIF(RANDARRAY(2),LET(x,1,x),1/0)", "#DIV/0!", 1],
      ["SUMIF(RANDARRAY(2),LET(y,1,y),1/0)", "#DIV/0!", 1],
      ["COUNTIFS(RANDARRAY(2),LET(x,1,x),1/0,1)", "#DIV/0!", 1],
    ]);
  });
});

describe("a LAMBDA call reads as before where a LET would rebind a name", () => {
  it("leaves names a LET would rebind", () => {
    expectMeasured([
      ["LAMBDA(x,LAMBDA(y,x+y))(RAND())(1)", 1.3, 1],
      ["LAMBDA(f,f()+f())(LAMBDA(RAND()))", 1.1, 2],
      ["LAMBDA(x,x,x+x)(5,RAND())", 1.1, 2],
      ["LET(LET,LAMBDA(a,b,c,42),LAMBDA(x,x+x)(RAND()))", 1.1, 2],
      ["LET(LET,LAMBDA(a,b,c,42),f,LAMBDA(x,x+x),f(RAND()))", 1.1, 2],
      ["LET(f,LAMBDA(x,x+x),LET(LET,LAMBDA(a,b,c,42),f(RAND())))", 1.1, 2],
      ["LET(RAND,LAMBDA(A1),LAMBDA(x,ISREF(x))(RAND()))", true, 0],
    ]);
    expectNamed([["LET(LET,LAMBDA(a,b,c,42),G)", 1.1, 2]]);
  });
});

describe("a LET binding one whole drawing OFFSET binds its reference", () => {
  it("reads as the reference, drawn once", () => {
    expectMeasured([
      ["LET(a,OFFSET(A1,RAND(),0),ISREF(a))", true, 1],
      ["LET(a,(OFFSET(A1,RAND(),0)),ISREF(a))", true, 1],
      ["LET(a,OFFSET(A11,RAND(),0),PRODUCT(a,2))", 2, 1],
      ["LET(a,OFFSET(A1,RAND()*2,0),a+a)", 2, 1],
      ["LET(a,A1:OFFSET(A1,RAND()*4,0),SUM(a))", 12, 1],
    ]);
  });

  it("binds a failing one's error, and an INDIRECT's or a joined range's value as before", () => {
    expectMeasured([
      ["LET(a,OFFSET(A1,RAND()-5,0),ISREF(a))", false, 1],
      ["LET(a,OFFSET(A1,RAND()-5,0),IFERROR(a,7))", 7, 1],
      ['LET(a,INDIRECT("1:"&RANDBETWEEN(2,2)),SUM(a))', 102, 1],
      ['LET(a,INDIRECT("1:"&RANDBETWEEN(2,2)),ROWS(a))', 2, 1],
      ['LET(a,INDIRECT("1:"&RANDBETWEEN(2,2)),COLUMNS(a))', 6, 1],
      ["LET(a,OFFSET(A1,RAND(),0):A2,ISREF(a))", false, 1],
    ]);
  });
});

// RAND alone draws, so the oracle can write each drawing argument in as the number it drew (scriptedDraws.ts).
const ARGUMENTS = ["RAND()", "RAND()*3", "5", "A2", "OFFSET(A1,RAND()*2,0)", "OFFSET(A11,RAND(),0)", "-2"];
// Bodies calculating numbers with operators alone; `y*1` and `1+0` leave a parameter unread.
const BODIES = ["x+x", "x*y", "x-y+x", "(x+1)*y", "-x+y%", "x^2-y", "y*1", "1+0", "x-A1"];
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
