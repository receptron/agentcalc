// A LET that can answer only a value is not probed for a union where a call's argument is read for one, so its bindings
// are evaluated once, where the LET is (unionCalls.ts `chosenAnswer`, its `mayAnswer` from unionReach.ts).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chosenAnswer, unionAnsweredBy, type Evaluate } from "../../src/engine/unionCalls.ts";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const SCRIPT = [0.3, 0.8, 0.1];
// TRUE on the first draw, so A1+B1; a second draw would pick A2+B2.
const DRAWN = "LET(v,RAND()<0.5,SUM((A1,B1))*v)";
const FIRST_AREA = "INDEX((A1:A2,A3:A4),{1;2},1,IF(RAND()<0.5,1,2))";
const SUM_A1_B1 = 3;

const drawn = (formula: string): { answer: unknown; draws: number } => withScriptedDraws(SCRIPT, () => answer(`=${formula}`));

describe("a LET read for a union it cannot answer", () => {
  it("draws once under a reader, answering from that draw", () => {
    const cases: readonly (readonly [string, unknown])[] = [
      [`SUM(${DRAWN})`, SUM_A1_B1],
      [`SUM(IF(TRUE,${DRAWN},0))`, SUM_A1_B1],
      [`SUM(LET(x,${DRAWN},IF(x,(A1,B1),(A2,B2))))`, SUM_A1_B1],
      [`LET(t,LET(x,${DRAWN},IF(x,(A1,B1),(A2,B2))),SUM(t))`, SUM_A1_B1],
      // A binding that is a choice answering only values.
      ["SUM(LET(x,IF(RAND()<0.5,SUM((A1,B1)),0),IF(x,(A1,B1),(A2,B2))))", SUM_A1_B1],
      // A range operand: the LET answers a value, so the range fails.
      ["SUM(A1:LET(x,RAND(),B2))", "#VALUE!"],
    ];
    cases.forEach(([formula, expected]) => assert.deepEqual(drawn(formula), { answer: expected, draws: 1 }, formula));
  });

  it("gives AGGREGATE's k the area its one draw picked, as that area's values written in place", () => {
    const shapes = ["%", "INDEX(%,2)", "ROWS(%)"];
    shapes.forEach((shape) => {
      const lifted = shape.replace("%", `AGGREGATE(14,4,A1:A4,LET(x,${FIRST_AREA},x))`);
      const written = shape.replace("%", "AGGREGATE(14,4,A1:A4,{1;11})");
      assert.deepEqual(drawn(lifted), { answer: answer(`=${written}`), draws: 1 }, lifted);
    });
  });

  it("still answers a union a LET can answer, its condition drawn once", () => {
    assert.deepEqual(drawn("SUM(LET(x,RAND()<0.5,IF(x,(A1,B1),(A2,B2))))"), { answer: SUM_A1_B1, draws: 1 });
    assert.deepEqual(drawn("AREAS(LET(u,IF(RAND()<0.5,(A1,B1),A2),u))"), { answer: 2, draws: 1 });
  });
});

describe("chosenAnswer's union reach", () => {
  const counting = (): { evaluate: Evaluate; calls: string[] } => {
    const calls: string[] = [];
    const evaluate: Evaluate = (text) => {
      calls.push(text);
      return true;
    };
    return { evaluate, calls };
  };
  const NO_UNION = () => false;

  it("reads no LET the reach rules out, and evaluates none of its bindings", () => {
    const { evaluate, calls } = counting();
    assert.equal(chosenAnswer("LET(x,RAND(),IF(x,(A1,B1),A2))", evaluate, NO_UNION), null);
    assert.equal(unionAnsweredBy("IF(TRUE,LET(x,RAND(),IF(x,(A1,B1),A2)),A2)", evaluate, NO_UNION), null);
    assert.deepEqual(calls, ["TRUE"]);
  });

  it("reads a LET the reach allows, as before", () => {
    const { evaluate, calls } = counting();
    assert.equal(chosenAnswer("LET(x,RAND(),IF(x,(A1,B1),A2))", evaluate), "(A1,B1)");
    assert.equal(
      chosenAnswer("LET(x,RAND(),IF(x,(A1,B1),A2))", evaluate, () => true),
      "(A1,B1)",
    );
    assert.deepEqual(calls, ["RAND()", "TRUE", "RAND()", "TRUE"]);
  });

  it("leaves the choosers other than LET to their deciding arguments", () => {
    const { evaluate } = counting();
    assert.equal(chosenAnswer("IF(TRUE,(A1,B1),A2)", evaluate, NO_UNION), "(A1,B1)");
    assert.equal(chosenAnswer("(A1,B1)", evaluate, NO_UNION), "(A1,B1)");
    assert.equal(chosenAnswer("", evaluate, NO_UNION), null);
  });
});
