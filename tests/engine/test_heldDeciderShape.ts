// A choosing function decided by a LET name answers as the name's text written in its place: whole when no array, range or
// call that may answer a table stands in that text, element by element over every argument otherwise.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer, expectAnswers } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { withHoldingScope } from "../../src/engine/functions/let-lambda.ts";
import { isLiftFreeHold, isOneValueHold, withLiftFreeHoldsLifted } from "../../src/engine/oneValueHolds.ts";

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
];

// Bindings whose text may answer a table, or whose value is one (a trimmed range has no array operand): each reads as
// that text written in place.
const TABLE_CAPABLE = ["INDEX({1,0},2)", "TAKE({0;1},1)", "REDUCE(1,{1},LAMBDA(a,b,a+b))", "{0}", "SEQUENCE(1)-1", "A1.:.A3>1"];

// Bindings that draw one value, directly or through a decision of their own, as LET holds each.
const DRAWN = ["RAND()>0.5", "RAND()", "RANDBETWEEN(0,1)", "IF(RAND()>0.5,1,0)", "IF(RAND()>0.5,0,1)+0"];

const literalOf = (value: unknown): string => (typeof value === "boolean" ? String(value).toUpperCase() : String(value));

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

describe("a choice decided by a LET name, beside the name's text written in its place", () => {
  it("answers and draws alike, through a name bound to another", () => {
    [...BOUND.map(([binding]) => binding), ...TABLE_CAPABLE].forEach((binding) =>
      CHOICES.forEach((choice) =>
        READERS.forEach((reader) => {
          const inPlace = measured(`=${reader(choice(`(${binding})`))}`);
          [`=LET(t,${binding},${reader(choice("t"))})`, `=LET(s,${binding},t,s,${reader(choice("t"))})`].forEach((formula) =>
            assert.deepEqual(measured(formula), inPlace, formula),
          );
        }),
      ),
    );
  });
});

describe("a choice decided by a LET name bound to a draw", () => {
  it("answers as the value drawn written in the name's place, the binding drawn once", () => {
    DRAWN.forEach((binding) => {
      const literal = literalOf(measured(`=${binding}`).answer);
      CHOICES.forEach((choice) =>
        READERS.forEach((reader) => {
          const formula = `=LET(t,${binding},${reader(choice("t"))})`;
          assert.deepEqual(measured(formula), measured(`=LET(t,${binding},${reader(choice(literal))})`), formula);
        }),
      );
    });
  });
});

describe("a drawn decision inside a binding", () => {
  it("binds as the decision written with its value, as a name deciding it does", () => {
    const literal = measured("=LET(x,IFERROR(IF(TRUE,A11,A1),5),ISBLANK(x))").answer;
    ["=LET(x,IFERROR(IF(RAND()<0.5,A11,A1),5),ISBLANK(x))", "=LET(t,RAND()<0.5,LET(x,IFERROR(IF(t,A11,A1),5),ISBLANK(x)))"].forEach((formula) =>
      assert.deepEqual(measured(formula), { answer: literal, draws: 1 }, formula),
    );
  });
});

describe("a drawn choice bound by LET", () => {
  it("answers the shape of the argument it picks, drawn once", () => {
    assert.deepEqual(measured("=LET(x,IF(RAND()>0.5,A1:A3,SEQUENCE(2)),ROWS(x))"), { answer: 2, draws: 1 });
  });
});

describe("a held value standing for a table", () => {
  it("is never marked as answering one value, whatever its text", () => {
    withHoldingScope((holdValue) => {
      [holdValue([[1], [2]], "A1#+0"), holdValue([[1]], "1")].forEach((held) => assert.equal(isOneValueHold(held), false, held));
      assert.equal(isOneValueHold(holdValue(1, "1")), true);
      return 0;
    });
  });
});

describe("a choice decided by a LET call", () => {
  it("reads as before, lifted over every argument", () => {
    assert.deepEqual(measured("=ROWS(IF(LET(u,RAND(),u>0.5)*1,{1;2;3},{1;2}))"), { answer: 3, draws: 2 });
    assert.deepEqual(measured("=ROWS(IF(LET(t,1>2,t),{1;2;3},{1;2}))"), { answer: 3, draws: 0 });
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
      ["=LET(t,TAKE({0;1},1),ROWS(IF(t,{1;2;3},{1;2})))", 3],
    ]);
  });
});

// A name standing inside another call in the decider or an answer, or beside the choice, each given what the name stands for.
const NAME_INSIDE: readonly ((name: string) => string)[] = [
  (name) => `ROWS(IF(NOT(${name}),A1:A3,SEQUENCE(2)))`,
  (name) => `ROWS(IF(ABS(${name}),{1;2;3},{1;2}))`,
  (name) => `ROWS(CHOOSE(ABS(${name})+1,{1;2;3},{1;2}))`,
  (name) => `ROWS(IF(${name}*1,{1;2;3},SEQUENCE(2)))`,
  (name) => `INDEX(IF(${name},ABS(${name}),{1;2;3}),3)`,
  (name) => `ROWS(IF(TRUE,{1;2},{1;2;3})+${name})`,
  (name) => `SUM(IF(NOT(${name}),RANDARRAY(3),RANDARRAY(2)))`,
  (name) => `ROWS(IF(ISERROR(ROW(${name})),RANDARRAY(2),RANDARRAY(3)))`,
  (name) => `ROWS(IF(ISERROR(COLUMN(${name}+1)),RANDARRAY(2),RANDARRAY(3)))`,
];

const HELD_ERRORS = ["#N/A", "#VALUE!", '"a"*1'];

const DRAW_AFTER_NAME: readonly ((name: string) => string)[] = [
  (name) => `SUM(IFERROR(ABS(${name}+RAND())+{1;2},RAND()))`,
  (name) => `ROWS(IF(ABS(${name}+RAND())+A1:A9,1,0))`,
  (name) => `SUM(ABS(${name}+RAND())+{1;2})`,
];

const DRAW_AFTER_ERROR: readonly ((name: string) => string)[] = [(name) => `IFERROR(${name}+RAND(),RAND())`, (name) => `IFERROR(ABS(${name}+RAND()),RAND())`];

describe("a draw after a LET name, inside a call beside a table", () => {
  it("answers and draws as the binding's text written in place", () => {
    [...BOUND.map(([binding]) => binding), ...TABLE_CAPABLE].forEach((binding) =>
      DRAW_AFTER_NAME.forEach((formulaOf) => {
        const formula = `=LET(t,${binding},${formulaOf("t")})`;
        assert.deepEqual(measured(formula), measured(`=${formulaOf(`(${binding})`)}`), formula);
      }),
    );
  });

  it("takes the draw after a held written error, as the error written in place does", () => {
    HELD_ERRORS.forEach((binding) =>
      DRAW_AFTER_ERROR.forEach((formulaOf) => {
        const formula = `=LET(t,${binding},${formulaOf("t")})`;
        assert.deepEqual(measured(formula), measured(`=${formulaOf(`(${binding})`)}`), formula);
      }),
    );
  });
});

// Scripted draws for a catcher beside a table: its fallback draws once more where the caught calculation is read again.
const CATCHER_SCRIPT = [0.3, 0.8, 0.6, 0.2];

const SUM_TOLERANCE = 1e-12;

const measuredByCatcher = (formula: string): { answer: unknown; draws: number } => withScriptedDraws(CATCHER_SCRIPT, () => answer(formula));

describe("a second LET name bound to a calculation over a one-value name", () => {
  it("is read as before when a lift reads that name inside its calculation", () => {
    const asBefore = { answer: 4.6, draws: 2 };
    ["SQRT(d)", "COUNTIF(A1:A3,d)/0", "ROW(d)"].forEach((binding) => {
      const formula = `=LET(d,-1,t,${binding},SUM(IFERROR(t+RAND(),RAND())+{1;2}))`;
      assert.deepEqual(measuredByCatcher(formula), asBefore, formula);
    });
    expectAnswers([
      ["=LET(d,1,t,COUNTIF(A1:A3,d),ROWS(IF(t,{1;2},{1;2;3})))", 3],
      ["=LET(s,1>2,t,NOT(s),ROWS(IF(t,{1;2},{1;2;3})))", 3],
    ]);
  });

  it("is read as before when it holds an error: a lift still reads a held error", () => {
    const heldNa = measuredByCatcher("=LET(d,NA(),SUM(IFERROR(ABS(d+RAND())+{1;2},RAND())))");
    assert.deepEqual(heldNa, { answer: 1.4, draws: 3 });
    const heldDivision = measuredByCatcher("=LET(d,1/0,SUM(IFERROR(SQRT(d)+RAND(),RAND())+{1;2}))");
    assert.equal(heldDivision.draws, 1);
    assert.ok(Math.abs(Number(heldDivision.answer) - 3.6) < SUM_TOLERANCE);
  });

  it("reads as the value written in place when no lift reads that name", () => {
    const inPlace = measuredByCatcher("=SUM(IFERROR(SQRT(-1)+RAND(),RAND())+{1;2})");
    ["=LET(d,-1,SUM(IFERROR(SQRT(d)+RAND(),RAND())+{1;2}))", "=LET(d,-1,t,d+1,SUM(IFERROR(SQRT(t-1)+RAND(),RAND())+{1;2}))"].forEach((formula) =>
      assert.deepEqual(measuredByCatcher(formula), inPlace, formula),
    );
  });
});

describe("a LET name read whole beside a table in the same call", () => {
  it("answers and draws as the value written in place, a draw beside it taken once", () => {
    [
      ["=LET(d,1,SUM(ROUND(ABS(d+RAND())+d,{0;0})))", "=SUM(ROUND(ABS(1+RAND())+1,{0;0}))"],
      ["=LET(d,1,SUM(ROUND(ABS(d+RAND())+d,A1:A3)))", "=SUM(ROUND(ABS(1+RAND())+1,A1:A3))"],
      ["=LET(d,1,ROUND(d+RAND(),IF(ABS(d),RAND(),A1:A3)))", "=ROUND(1+RAND(),IF(ABS(1),RAND(),A1:A3))"],
    ].forEach(([formula, inPlace = ""]) => assert.deepEqual(measuredByCatcher(formula), measuredByCatcher(inPlace), formula));
  });
});

describe("a LET name a later binding that is no lift-free hold is calculated from", () => {
  it("is read as before everywhere, so no calculation reads part of it as written in place", () => {
    ["ABS(d)", "SQRT(d)", "INDEX(A1:A3,d)"].forEach((binding) => expectAnswers([[`=LET(d,1,t,${binding},ROWS(IF(ABS(d),IF(t,{1;2},{1;2;3}),A1:A4)))`, 4]]));
    assert.deepEqual(measuredByCatcher('=LET(d,"a",t,SQRT(d),SUM(IFERROR(ABS(d)+t+RAND(),RAND())+{1;2}))'), { answer: 4.6, draws: 2 });
  });
});

describe("the lift-free mark", () => {
  it("is released with its hold, and suspended only while a suspended read runs, a throw included", () => {
    const released = { text: "" };
    withHoldingScope((holdValue) => {
      const text = holdValue(1, "1");
      assert.equal(isLiftFreeHold(text), true);
      withLiftFreeHoldsLifted(() => {
        assert.throws(() => withLiftFreeHoldsLifted(() => assert.fail("inner")));
        assert.equal(isLiftFreeHold(text), false);
      });
      assert.throws(() => withLiftFreeHoldsLifted(() => assert.fail("outer")));
      assert.equal(isLiftFreeHold(text), true);
      released.text = text;
      return 0;
    });
    assert.equal(isLiftFreeHold(released.text), false);
    assert.equal(isOneValueHold(released.text), false);
  });
});

describe("a LET name inside another call of a choice, or beside it, beside the name's text written in its place", () => {
  it("answers and draws alike", () => {
    [...BOUND.map(([binding]) => binding), ...TABLE_CAPABLE].forEach((binding) =>
      NAME_INSIDE.forEach((formulaOf) => {
        const formula = `=LET(t,${binding},${formulaOf("t")})`;
        assert.deepEqual(measured(formula), measured(`=${formulaOf(`(${binding})`)}`), formula);
      }),
    );
  });
});
