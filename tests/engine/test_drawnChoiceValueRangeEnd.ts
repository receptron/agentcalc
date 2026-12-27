// A choosing call written as a range end, deciding by a draw in its first argument alone, is decided once: where it
// chooses one value, the range end answers the error that value gives, as the same decision bound by LET does.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { isWrittenValue } from "../../src/engine/writtenValue.ts";

/** RAND's answers in turn: the first decides `RAND()<0.5` true, the next false. */
const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9, 0.2];
const DECIDER = "RAND()<0.5";

/** What `formula` (no `=`) answers on passedReferenceSheet, RAND answering SCRIPT, and the draws that one run took. */
const measured = (formula: string): [unknown, number] => {
  const { answer: answered, draws } = withScriptedDraws(SCRIPT, () => answer(`=${formula}`));
  return [answered, draws];
};

/** `formula` with its one DECIDER bound by LET first. */
const letForm = (formula: string): string => `LET(t,${DECIDER},${formula.replace(DECIDER, "t")})`;

const ANSWERS = ["A1", "2", '"x"', "TRUE", "NA()", "1+1", "-2", "1E308*10", "#DIV/0!"];
const CHOICES = ANSWERS.flatMap((first) =>
  ["A1", "2", "NA()"].flatMap((second) => [
    `IF(${DECIDER},${first},${second})`,
    `CHOOSE(1+(${DECIDER}),${second},${first})`,
    `IFS(${DECIDER},${first},TRUE,${second})`,
    `SWITCH(${DECIDER},TRUE,${first},${second})`,
  ]),
);
const SHAPES = (choice: string): string[] => [`${choice}:A3`, `A1:${choice}`];
// Callers drawing nowhere else: a formula that does is read as before (below).
const CALLERS = ["SUM(X)", "ROWS(X)", "X", "IFERROR(SUM(X),5)", 'SUM(X)&"|"'];

describe("a drawn choice of one value or a cell, written as a range end", () => {
  const formulas = CHOICES.flatMap(SHAPES).flatMap((shape) => CALLERS.map((caller) => caller.replace("X", shape)));
  it("answers and draws as the same decision bound by LET", () => {
    const differing = formulas.filter((formula) => JSON.stringify(measured(formula)) !== JSON.stringify(measured(letForm(formula))));
    assert.deepEqual(differing, []);
  });

  it("is never decided inside an argument left unread, which LET's binding would read", () => {
    const unread = CHOICES.flatMap(SHAPES).filter((shape) => JSON.stringify(measured(`IF(FALSE,SUM(${shape}),5)`)) !== JSON.stringify([5, 0]));
    assert.deepEqual(unread, []);
  });

  it("covers both a chosen value and a chosen cell", () => {
    assert.deepEqual(measured("SUM(IF(RAND()<0.5,2,A1):A3)"), ["#VALUE!", 1]);
    assert.deepEqual(measured("SUM(A1:IF(RAND()<2,1,A2))"), ["#VALUE!", 1]);
    assert.deepEqual(measured("SUM(IF(RAND()<0.5,NA(),A1):A3)"), ["#N/A", 1]);
    assert.deepEqual(measured("SUM(IF(RAND()<0.5,A1,A2):A3)"), [33, 1]);
  });
});

describe("a choice read as before", () => {
  // Each answer and draw count is main's: the decision is not taken out of a formula drawing elsewhere, naming a missing
  // sheet, lifting over an array or miscounting a call's arguments.
  const AS_BEFORE: [string, unknown, number][] = [
    ["RAND()+ISERROR(SUM(IF(NOW()>0,2,A1):A3))+SUM(OFFSET(A1,RAND(),1))", 3.3, 2],
    ["SUM(IF(RAND()<2,2,A1):INDIRECT(RAND()))", "#VALUE!", 4],
    ["OFFSET(IF(RAND()<2,2,A1):A3)", "#ERROR!", 1],
    ["SUM(IF(RAND()<2,2,Missing!A1):A3)", "#REF!", 2],
    ["SUM(IF(RAND()<2,IF(TRUE,2,Missing!A1),A1):A3)", "#REF!", 2],
    ["SUM(IF(RAND()+{1}<3,NA(),A1:A2):A3)", "#VALUE!", 4],
    ["SUM(IF(RAND()<2,IF({TRUE},NA(),A1:A2),A1):A3)", "#VALUE!", 4],
    ["SUM(IF(RAND()<2,2,A1,4):A3)", "#ERROR!", 3],
    ["SUM(IFS(RAND()<2,2,FALSE):A3)", "#ERROR!", 3],
    ["SUM(IF(RAND()<2,IF(TRUE,2,3,4),A1):A3)", "#ERROR!", 4],
  ];
  it("answers and draws as main does", () => {
    const differing = AS_BEFORE.filter(([formula, answered, draws]) => JSON.stringify(measured(formula)) !== JSON.stringify([answered, draws]));
    assert.deepEqual(differing, []);
  });

  it("beside a drawing catcher, draws as the LET form does", () => {
    const formula = "SUM(IF(RAND()<2,2,A1):A3)+SUM(IFERROR(RAND(),A1):A3)";
    assert.deepEqual(measured(formula), measured("LET(t,RAND()<2,SUM(IF(t,2,A1):A3)+SUM(IFERROR(RAND(),A1):A3))"));
  });
});

describe("a choice with a drawing answer", () => {
  it("is left in its turn, as before", () => {
    assert.deepEqual(measured("SUM(IF(NOW()>0,RAND(),A1):IF(NOW()>0,RAND(),A1))"), ["#VALUE!", 1]);
  });
});

describe("two drawn choices as both ends", () => {
  it("decide once each", () => {
    const both = "SUM(IF(RAND()<0.5,A1,2):IF(RAND()<0.5,A1,2))";
    assert.deepEqual(measured(both), measured("LET(t,RAND()<0.5,u,RAND()<0.5,SUM(IF(t,A1,2):IF(u,A1,2)))"));
  });
});

describe("isWrittenValue", () => {
  it("takes a number, a double-quoted string, a logical and an error code", () => {
    ["2", "2.5", ".5", "1E308", "1e-3", '"x"', '""', "TRUE", "false", "#N/A", "#div/0!", " 2 "].forEach((text) =>
      assert.equal(isWrittenValue(text), true, text),
    );
  });
  it("refuses a reference, a name, a call, an array, a signed or bracketed value and an unclosed string", () => {
    ["A1", "x", "NA()", "{1,2}", "-2", "(2)", '"x', "'x'", "", "1+1", "#N/A!", "TRUE()"].forEach((text) => assert.equal(isWrittenValue(text), false, text));
  });
});
