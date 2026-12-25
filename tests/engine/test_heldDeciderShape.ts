// A choosing function decided by a LET name, or by a LET, that answered one value answers its chosen argument whole, as
// the value written in its place does; one that answered an array, one cell included, still answers element by element.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer, expectAnswers } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const SCRIPT = [0.3, 0.8, 0.6];

const measured = (formula: string): { answer: unknown; draws: number } => withScriptedDraws(SCRIPT, () => answer(formula));

const CHOICES: readonly ((decider: string) => string)[] = [
  (decider) => `IF(${decider},{1;2;3},{1;2})`,
  (decider) => `IF(${decider},A1:A3,SEQUENCE(2))`,
  (decider) => `IF(${decider},RANDARRAY(3),RANDARRAY(2))`,
  (decider) => `CHOOSE(${decider}+1,{1;2;3},{1;2})`,
  (decider) => `SWITCH(${decider},0,{1;2;3},{1;2})`,
  (decider) => `IFS(${decider},{1;2;3},TRUE,{1;2})`,
  (decider) => `IFERROR(${decider},{1;2;3})`,
];

const READERS: readonly ((choice: string) => string)[] = [
  (choice) => `ROWS(${choice})`,
  (choice) => `INDEX(${choice},3)`,
  (choice) => `ROWS(${choice}+0)`,
  (choice) => `SUM(${choice})`,
];

// A binding the engine calculates, and the value it answers, written as a literal.
const BOUND: readonly (readonly [string, string])[] = [
  ["1>2", "FALSE"],
  ["1<2", "TRUE"],
  ["ABS(0)", "0"],
  ["0+1", "1"],
  ["INDEX({1,0},2)", "0"],
];

describe("a choice decided by a LET name bound to one value", () => {
  it("answers as the value written in the name's place, and draws only the argument it chooses", () => {
    BOUND.forEach(([binding, literal]) =>
      CHOICES.forEach((choice) =>
        READERS.forEach((reader) => {
          const formula = `=LET(t,${binding},${reader(choice("t"))})`;
          assert.deepEqual(measured(formula), measured(`=${reader(choice(literal))}`), formula);
        }),
      ),
    );
  });

  it("answers the chosen argument's shape", () => {
    expectAnswers([
      ["=LET(t,1>2,ROWS(IF(t,A1:A3,{1;2})))", 2],
      ["=LET(t,0.3>0.5,ROWS(IF(t,A1:A3,SEQUENCE(2))))", 2],
      ["=LET(t,1<2,ROWS(IF(t,{1;2},A1:A3)))", 2],
      ["=LET(t,1>2,u,t,ROWS(IF(u,A1:A3,{1;2})))", 2],
      ["=ROWS(LET(t,1>2,IF(t,A1:A3,{1;2})))", 2],
      ["=ROWS(IF(LET(t,1>2,t),{1;2;3},{1;2}))", 2],
      ["=LET(t,1>2,INDEX(IF(t,{1;2;3},{1;2}),3))", "#REF!"],
    ]);
  });

  it("answers as LET binding a drawn decider", () => {
    const [drawn, bound] = ["=ROWS(IF(RAND()>0.5,A1:A3,SEQUENCE(2)))", "=LET(t,RAND()>0.5,ROWS(IF(t,A1:A3,SEQUENCE(2))))"];
    assert.deepEqual(measured(drawn), { answer: 2, draws: 1 });
    assert.deepEqual(measured(bound), measured(drawn));
  });
});

// Readers of a choice picking a volatile answer beside a range answer.
const RANGE_READERS: readonly ((choice: string) => string)[] = [
  (choice) => `ROWS(${choice})`,
  (choice) => `COUNTA(TRIMRANGE(${choice}))`,
  (choice) => `SUMIF(A1:A12,">0",${choice})`,
  (choice) => `SORT(${choice})`,
  (choice) => `ISREF(${choice})`,
  (choice) => `ROWS(${choice}+0)`,
  (choice) => `INDEX(${choice},1)`,
  (choice) => `TOCOL(${choice})`,
  (choice) => `ROWS(TAKE(${choice},5))`,
  (choice) => `MATCH(0.3,${choice},0)`,
];

describe("a choice decided by a drawn LET name, picking a volatile answer beside a range", () => {
  it("reads the volatile answer once, as the literal decision does, after the name's own draw", () => {
    RANGE_READERS.forEach((reader) => {
      const literal = measured(`=${reader("SWITCH(1,1,RAND(),A1:A12)")}`);
      const formula = `=LET(t,RANDBETWEEN(1,1),${reader("SWITCH(t,1,RAND(),A1:A12)")})`;
      assert.deepEqual(measured(formula), { answer: literal.answer, draws: literal.draws + 1 }, formula);
    });
  });
});

describe("a choice decided by a LET that draws", () => {
  it("reads as before: its decider is not drawn again by the choice's own reading", () => {
    assert.deepEqual(measured("=ROWS(IF(LET(u,RAND(),u>0.5)*1,{1;2;3},{1;2}))"), { answer: 3, draws: 2 });
  });
});

describe("a choice decided by a LET name bound to a one-cell array", () => {
  it("still answers element by element over every argument", () => {
    expectAnswers([
      ["=LET(t,{0},ROWS(IF(t,{1;2;3},{1;2})))", 3],
      ["=LET(t,SEQUENCE(1)-1,ROWS(IF(t,{1;2;3},{1;2})))", 3],
      ["=ROWS(IF(LET(t,{0},t),{1;2;3},{1;2}))", 3],
      ["=LET(t,{0},INDEX(IF(t,{1;2;3},{1;2}),3))", "#N/A"],
      ["=ROWS(IF({0},{1;2;3},{1;2}))", 3],
      ["=ROWS(IF(TAKE({0;1},1),{1;2;3},{1;2}))", 3],
    ]);
  });
});
