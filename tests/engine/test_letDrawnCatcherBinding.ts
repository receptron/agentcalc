// A LET name bound to IFERROR or IFNA whose first argument draws and which falls back to a reference written answers
// as its first argument bound by a name of its own just before it (#915): the fallback stays a reference, with the
// draws of that two-step form in the same order.
// The generated check rerun with LET_DRAWN_CATCHER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { drawnCatcherParts } from "../../src/engine/drawnCatcher.ts";
import { functionRegistry, isFunctionValueName } from "../../src/engine/registry.ts";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];
const measured = (formula: string, script: readonly number[] = SCRIPT): [unknown, number] => {
  const { answer: value, draws } = withScriptedDraws(script, () => answer(`=${formula}`));
  return [value, draws];
};
const READER = { isBuiltIn: (name: string) => functionRegistry.isBuiltIn(name), isFunctionName: isFunctionValueName };

describe("the issue's formula", () => {
  it("reads the fallback cell as a range end, from one draw", () => {
    assert.deepEqual(measured("LET(d,IFERROR(RANDBETWEEN(2,1),A11),SUM(d:A12))"), [0, 1]);
    assert.deepEqual(measured("LET(d,IFERROR(RANDBETWEEN(2,1),A11),SUM(d:A12))"), measured("LET(h,RANDBETWEEN(2,1),d,IFERROR(h,A11),SUM(d:A12))"));
  });

  it("answers as the catcher written in place and as one whose first argument draws nothing", () => {
    assert.deepEqual(measured("SUM(IFERROR(RANDBETWEEN(2,1),A11):A12)"), [0, 1]);
    assert.deepEqual(measured("LET(d,IFERROR(1/0,A11),SUM(d:A12))"), [0, 0]);
  });
});

const CATCHERS = ["IFERROR", "IFNA", "iferror"];
const FIRSTS = [
  "RANDBETWEEN(2,1)",
  "RAND()",
  "RAND()/0",
  "RAND()*0+NA()",
  "RANDARRAY(2)",
  "RANDARRAY(0)",
  "IF(RAND()<0.5,A11,A1)",
  "INDEX(A1:A3,RANDBETWEEN(1,3))",
  "OFFSET(A1,RANDBETWEEN(0,1),0)",
  "1/(RAND()<0)",
  "NORM.INV(RAND(),0,-1)",
  "NA()*RAND()",
  "LET(t,RAND(),t/0)",
  "XLOOKUP(9,A1:A3,B1:B3,RAND())",
  "NOW()/0",
  "IF(RAND()<0.5,A11:A12,#N/A)",
  "IFERROR(RAND()/0,A11)",
  "IFNA(IFERROR(RANDBETWEEN(2,1),A11:A12),B2)",
  "RAND()+RAND()",
];
const FALLBACKS = ["A11", "A11:A12", "A1", "Sheet2!A1", "A1:B2", "$A$11", "A1:A2:A3", "D$11", "A11:B$11", "B$11:B12"];
// Names spelled as a fallback's column, which a fallback must keep as written.
const NAMES = ["d", "b", "a"];
// Names bound before the catcher, written into its first argument as into a name of its own.
const EARLIER = ["", "f,LAMBDA(t,t-t),", "q,RAND(),", "f,LAMBDA(t,t-t),q,RAND(),"];
const EARLIER_FIRSTS = ["f(RAND()/0)", "q/0", "IF(q<2,A11,A1)", "f(q)/0", "IFERROR(f(RAND()/0),A11)"];
const CALCULATIONS = ["SUM(d:A12)", "d", "ISREF(d)&y", "ROWS(d)&y", "ISBLANK(d)&y", "SUM(d)+y", 'IFERROR(AREAS(d),"a")&y', "SUM(A1:d)", "COUNTA(d:A12)&y"];
const GENERATED_FORMULAS = 150;
const baseSeed = Number(process.env["LET_DRAWN_CATCHER_SEED"] ?? Date.now() % 1_000_000);

describe(`a drawing catcher bound by LET answers as its first argument bound just before it (seed ${baseSeed})`, () => {
  it("over generated catchers, first arguments, fallbacks, calculations and draws", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_FORMULAS }).forEach(() => {
      const [catcher, fallback, name, earlier] = [pick(random, CATCHERS), pick(random, FALLBACKS), pick(random, NAMES), pick(random, EARLIER)];
      const first = pick(random, earlier === "" ? FIRSTS : [...FIRSTS, ...EARLIER_FIRSTS]);
      const calculation = pick(random, CALCULATIONS).replace(/\bd\b/g, name);
      const script = Array.from({ length: SCRIPT.length }, () => random());
      const formula = `LET(${earlier}${name},${catcher}(${first},${fallback}),y,RAND(),${calculation})`;
      const bound = `LET(${earlier}h_,${first},${name},${catcher}(h_,${fallback}),y,RAND(),${calculation})`;
      assert.deepEqual(measured(formula, script), measured(bound, script), `seed ${baseSeed}: ${formula}`);
    });
  });
});

describe("a drawing catcher bound by LET answers as the two-step form (#963 review 1)", () => {
  it("keeps a fallback whose column is spelled as the name, its row fixed, as written", () => {
    assert.deepEqual(measured("LET(d,IFERROR(RANDBETWEEN(2,1),D$11),SUM(d:D12))"), [0, 1]);
    assert.deepEqual(measured("LET(b,IFERROR(RAND()/0,A11:B$11),y,RAND(),SUM(b)&y)"), ["00.8", 2]);
  });

  it("binds a catcher written as the first argument as a name bound to it would be", () => {
    assert.deepEqual(measured("LET(d,IFNA(IFERROR(RAND()/0,A11),B2),y,RAND(),ISREF(d)&y)"), ["TRUE0.8", 2]);
    assert.deepEqual(measured("LET(d,IFNA(IFERROR(RAND()/0,A11),B2),SUM(d:A12))"), [0, 1]);
  });

  it("keeps the fallback IFNA catches a not-available draw with", () => {
    assert.deepEqual(measured("LET(d,IFNA(RAND()*0+NA(),A11),y,RAND(),ISREF(d)&y)"), ["TRUE0.8", 2]);
  });

  it("writes a name bound before it into the first argument alone, as into a name of its own (#963 review 2)", () => {
    const formula = "LET(f,LAMBDA(t,t-t),x,IFERROR(f(RAND()/0),A11),y,RAND(),SUM(x:A12)+y)";
    assert.deepEqual(measured(formula), [0.8, 2]);
    assert.deepEqual(measured(formula), measured("LET(f,LAMBDA(t,t-t),h_,f(RAND()/0),x,IFERROR(h_,A11),y,RAND(),SUM(x:A12)+y)"));
  });

  it("writes the names before it over the whole catcher once its first argument is bound (#963 review 3)", () => {
    const formula = "LET(z,A$1,a,5,x,IFERROR(IF(RAND()>0,z,1/0),B2),SUM(x))";
    assert.deepEqual(measured(formula), measured("LET(z,A$1,a,5,h_,IF(RAND()>0,z,1/0),x,IFERROR(h_,B2),SUM(x))"));
  });

  it("binds a catcher whose fallback has a fixed row beside a name spelled as its column (#965)", () => {
    const formula = "LET(f,LAMBDA(t,t-t),a,5,x,IFERROR(f(RAND()/0),A$11),y,RAND(),ISREF(x)&y)";
    assert.deepEqual(measured(formula), ["TRUE0.8", 2]);
    assert.deepEqual(measured(formula), measured("LET(f,LAMBDA(t,t-t),a,5,h_,f(RAND()/0),x,IFERROR(h_,A$11),y,RAND(),ISREF(x)&y)"));
  });

  it("reads as before in a formula whose decisions are not held", () => {
    assert.deepEqual(measured("LET(d,IFERROR(RAND()/0,A11),SUM(d:A12))+IF(TRUE,0,#REF!)"), ["#VALUE!", 1]);
  });
});

describe("a drawing catcher bound by a LET a union reader probes first (#695)", () => {
  it("draws as on main, its binding answering the reference it falls back to", () => {
    [
      ["SUM(LET(x,IFERROR(RAND(),A11),IF(TRUE,x,(A1,B1))))", 0.8, 2],
      ["SUM(LET(x,IFNA(RAND(),A11),IF(TRUE,x,(A1,B1))))", 0.8, 2],
      ["SUM(LET(x,IFERROR(RANDBETWEEN(2,1),A11),IF(TRUE,SUM(x:A12),(A1,B1))))", 0, 2],
      ["SUM(LET(x,IFERROR(RAND()/0,A11),IF(RAND()<0.5,(A1,B1),A2)))", "#VALUE!", 4],
      ["SUM(LET(x,IFERROR(RAND()/0,A11),IF(TRUE,SUM(x:A12),(A1,B1))))", 0, 2],
    ].forEach(([formula = "", value, draws]) => assert.deepEqual(measured(String(formula)), [value, draws], String(formula)));
  });
});

describe("a drawing catcher bound by LET outside the permitted shape", () => {
  it("reads as before", () => {
    [
      ["LET(d,(IFERROR(RANDBETWEEN(2,1),A11)),y,RAND(),SUM(d:A12))", "#VALUE!", 2],
      ["LET(d,IFERROR(RANDBETWEEN(2,1),0),y,RAND(),SUM(d:A12))", "#VALUE!", 2],
      ["LET(d,IFERROR(RANDBETWEEN(2,1),INDEX(A1:A3,2)),y,RAND(),ISREF(d)&y)", "FALSE0.3", 2],
      ["LET(d,IFERROR(RANDBETWEEN(2,1),A11,1),y,RAND(),SUM(d:A12))", "#ERROR!", 0],
      ["LET(d,IFERROR (RANDBETWEEN(2,1),A11),y,RAND(),SUM(d:A12))", "#NUM!", 2],
      ["LET(d,IFNA(RANDBETWEEN(2,1),(A11,A12)),y,RAND(),ISREF(d)&y)", "FALSE0.3", 2],
      ["LET(x,IFERROR(LAMBDA(A1,RAND()),A11),y,RAND(),SUM(x:A12))", "#VALUE!", 1],
      ["LET(r,A11,x,IFERROR(RANDBETWEEN(2,1),r),y,RAND(),SUM(x:A12)&y)", "#VALUE!", 2],
      ["LET(IFERROR,LAMBDA(t,u,RAND()),x,IFERROR(RAND()/0,A11),y,RAND(),ISREF(x)&y)", "FALSE0.8", 2],
      ["LET(IFNA,LAMBDA(t,u,RAND()),x,IFNA(RAND()/0,A11),y,RAND(),ISREF(x)&y)", "FALSE0.8", 2],
      ["LET(r,(A1,B1),x,IFERROR(SUM(r)*RAND()/0,A11),y,RAND(),ISREF(x)&y)", "FALSE0.8", 2],
    ].forEach(([formula = "", value, draws]) => assert.deepEqual(measured(String(formula)), [value, draws], String(formula)));
  });
});

describe("drawnCatcherParts", () => {
  it("permits IFERROR or IFNA written bare, a first argument that may answer anew, a fallback written as a reference", () => {
    assert.deepEqual(drawnCatcherParts("IFERROR(RANDBETWEEN(2,1),A2)", READER), { name: "IFERROR", first: "RANDBETWEEN(2,1)", fallback: "A2" });
    assert.deepEqual(drawnCatcherParts(" ifna(RAND()/0, Sheet2!A1:B2) ", READER), { name: "IFNA", first: "RAND()/0", fallback: "Sheet2!A1:B2" });
    ["IFERROR(NOW()/0,$A$2)", "IFERROR(INDEX(A1:A3,RANDBETWEEN(1,3)),A2:A3)", "IFERROR(MYFN(),A2)"].forEach((text) =>
      assert.notEqual(drawnCatcherParts(text, READER), null, text),
    );
  });

  it("refuses every other text", () => {
    [
      "",
      "A1",
      "RAND()",
      "IFERROR(1/0,A2)",
      "IFERROR(A1,A2)",
      "IFERROR(RAND(),0)",
      'IFERROR(RAND(),"x")',
      "IFERROR(RAND(),A1+0)",
      "IFERROR(RAND(),INDEX(A1:A3,2))",
      "IFERROR(RAND(),(A1,A2))",
      "IFERROR(RAND(),XFE1)",
      "IFERROR(RAND(),)",
      "IFERROR(RAND(),A2,1)",
      "IFERROR(RAND())",
      "IFERROR (RAND(),A2)",
      "(IFERROR(RAND(),A2))",
      "IFERROR(RAND(),A2)+0",
      "IF(RAND()<0.5,A1,A2)",
      "ISERROR(RAND(),A2)",
      "IFERROR(LAMBDA(t,RAND()),A2)",
      "IFERROR(LAMBDA(A1,RAND()),A2)",
      "IFERROR(CHOOSE(1+RAND(),ABS,SUM),A2)",
      "IFERROR(IF(RAND()<0.5,(A1,B1),A2),A2)",
      "IFERROR(RAND(),A2",
    ].forEach((text) => assert.equal(drawnCatcherParts(text, READER), null, text));
  });
});
