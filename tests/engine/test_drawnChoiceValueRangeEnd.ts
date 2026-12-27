// A choosing call written as a range end, deciding by a draw in its first argument alone, is decided once: where it
// chooses one value, the range end answers the error that value gives, as the same decision bound by LET does (but for
// an escaped quote in a text arm, pinned on its own, and a missing sheet outside the choice, which keeps main's error).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { isWrittenValue } from "../../src/engine/writtenValue.ts";
import { endsBesideOneCell, isPlainDecision } from "../../src/engine/plainDecision.ts";
import { wholeCall } from "../../src/engine/heldDecisions.ts";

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

// Plain arms only (plainDecision.ts): a calculated arm is read as before.
const ANSWERS = ["A1", "2", '"x"', "TRUE", "#N/A", "1E308", "1E309", "#DIV/0!"];
const CHOICES = ANSWERS.flatMap((first) =>
  ["A1", "2", "#N/A"].flatMap((second) => [
    `IF(${DECIDER},${first},${second})`,
    `CHOOSE(1+(${DECIDER}),${second},${first})`,
    `IFS(${DECIDER},${first},TRUE,${second})`,
    `SWITCH(${DECIDER},TRUE,${first},${second})`,
  ]),
);
const SHAPES = (choice: string): string[] => [`${choice}:A3`, `A1:${choice}`];
// Callers drawing nowhere else: a formula that does is read as before (below).
const CALLERS = ["SUM(X)", "ROWS(X)", "X", 'SUM(X)&"|"'];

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
    assert.deepEqual(measured("SUM(IF(RAND()<0.5,#N/A,A1):A3)"), ["#N/A", 1]);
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
    ["IFNA(SUM(IFS(RAND()<2,NA(),SEQUENCE(2),A1):A3),42)", "#VALUE!", 5],
    ["SUM(IF(RANDARRAY(1),NA(),SEQUENCE(2)):A3)", "#VALUE!", 4],
    ["SUM(IF(RAND()<2,IFS(TRUE,2,FALSE),A1):A3)", "#ERROR!", 4],
    ["ERROR.TYPE(SUM(foo:IF(RAND()<2,2,A1)))", 5, 5],
    ["IFERROR(ROWS((A1,A2):IF(RAND()<2,2,A1)),99)", 1, 4],
    ["SUM(IF(RAND()<2,2,A1):OFFSET(A1))", "#VALUE!", 4],
    ["IFNA(SUM(NA() IF(RAND()<2,2,A1):A3),42)", 42, 2],
    ["IFNA(SUM(NA() A1:IF(RAND()<2,2,A1)),42)", 42, 2],
    ["ERROR.TYPE(SUM(INDEX(A1,2) A1:IF(RAND()<2,2,A1)))", 4, 3],
    ["ERROR.TYPE(SUM(foo:IF(RAND()<2,2,A1):A3))", 5, 5],
    ["ERROR.TYPE(SUM(名A1:IF(RAND()<2,2,A1)))", 5, 5],
    ["ERROR.TYPE(SUM(IF(RAND()<2,2,A1):A1 %))", 3, 5],
    ["IFNA(SUM(NA() (IF(RAND()<2,2,A2):A3)),42)", 42, 2],
    ["IFNA(ROWS((NA(),IF(RAND()<2,2,A2):A3)),42)", 42, 2],
    ["IFNA(SUM(NA() OFFSET(IF(RAND()<2,2,A2):A3,0,0):A3),42)", 42, 2],
    ['ERROR.TYPE(SUM(INDIRECT("foo") OFFSET(IF(RAND()<2,2,A2):A3,0,0):A3))', 4, 3],
    ["IFERROR(SUM(IF(RAND()<0.5,2,A1):A3),5)", 5, 2],
    ["SUM(IF(RAND()<2,2,A1):A3)+SUM(IFERROR(RAND(),A1):A3)", "#VALUE!", 5],
    // A later choice is replaced first: the text around an earlier one is read as written, where it draws.
    ["SUM(IF(RAND()<0.7,A1,2):A3)+SUM(A1:IF(RAND()<2,A3,A2))", 66, 3],
    ["SUM(IF(RAND()<0.7,A1,2):IF(RAND()<2,A3,A2))+0", 33, 3],
    ["SUM(IF(RAND()<0.5,A1,2):IF(RAND()<0.5,A1,2))", 1, 4],
    // A sibling range ending in a miscounted call fails the formula as on main.
    ["SUM(IF(RAND()<0.5,2,A1):A3)+SUM(A1:ROWS(A1,A2))", "#ERROR!", 2],
    ["IFERROR(SUM(A1:IF(RAND()<0.5,2,A1)),5)", 1, 2],
    ["NA()+OFFSET(SUM(IF(RAND()<2,2,A1):A3),0,0)", "#VALUE!", 6],
    ["IFNA(SUM(NA() OFFSET(SUM(IF(RAND()<2,2,A1):A3),0,0):A3),42)", 42, 2],
    ["IFNA(NA()+INDIRECT(SUM(IF(RAND()<2,2,A1):A3)),42)", 42, 11],
    ["IFNA(NA()+OFFSET(SUM(IF(RAND()<2,2,A1):A3),0,0),42)", "#VALUE!", 11],
  ];
  it("answers and draws as main does", () => {
    const differing = AS_BEFORE.filter(([formula, answered, draws]) => JSON.stringify(measured(formula)) !== JSON.stringify([answered, draws]));
    assert.deepEqual(differing, []);
  });

  it("keeps main's answer with a percent after the range, or a missing sheet beside it", () => {
    assert.equal(measured("ERROR.TYPE(SUM(IF(RAND()<2,2,A1):A1%))")[0], 3);
    assert.equal(measured("SUM(IF(RAND()<2,2,A1):A3)+Missing!A1")[0], "#REF!");
  });
});

describe("each listed reader holding the range", () => {
  const READERS = ["SUM", "ROWS", "COLUMNS", "COUNT", "COUNTA", "AVERAGE", "MIN", "MAX", "PRODUCT"];
  const ranges = ["IF(RAND()<0.5,2,A1):A3", "A1:IF(RANDBETWEEN(1,1)=1,2,A1)"];
  it("answers as the LET form, drawing once", () => {
    const formulas = READERS.flatMap((reader) => ranges.map((range) => `${reader}(${range})`));
    const differing = formulas.filter((formula) => {
      const [answered, draws] = measured(formula);
      const decider = formula.includes("RANDBETWEEN") ? "RANDBETWEEN(1,1)=1" : DECIDER;
      const bound = `LET(t,${decider},${formula.replace(decider, "t")})`;
      return draws !== 1 || JSON.stringify(answered) !== JSON.stringify(measured(bound)[0]);
    });
    assert.deepEqual(differing, []);
  });
  // An off-grid name reads #NAME? before the decision is taken out, so its arm is that written error, as LET reads it.
  it("reads an off-grid name as the error it is", () => {
    assert.deepEqual(measured("ROWS(IF(RAND()<0.5,2,XFE1):A3)"), measured("LET(t,RAND()<0.5,ROWS(IF(t,2,XFE1):A3))"));
  });
});

describe("a choice with a drawing answer", () => {
  it("is left in its turn, as before", () => {
    assert.deepEqual(measured("SUM(IF(NOW()>0,RAND(),A1):IF(NOW()>0,RAND(),A1))"), ["#VALUE!", 1]);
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

describe("isPlainDecision and endsBesideOneCell", () => {
  const plain = (call: string): boolean => {
    const parts = wholeCall(call);
    return parts !== null && isPlainDecision(parts, call);
  };
  it("permit a drawn decision between written values and cells", () => {
    ["IF(RAND()<0.5,2,A1)", 'CHOOSE(RANDBETWEEN(1,2),#N/A,"x")', "IFS(RAND()<A2,TRUE,TRUE,$B$1)", "SWITCH(RAND()<2,TRUE,2,A1)"].forEach((call) =>
      assert.equal(plain(call), true, call),
    );
  });
  it("refuse a calculated arm, a table, another call, a name, a spaced bracket or odd IFS", () => {
    [
      "IF(RAND()<0.5,NA(),A1)",
      "IF(RAND()<0.5,2,A1:A2)",
      "IF(RAND()+{1}<3,2,A1)",
      "IF(RANDARRAY(1),2,A1)",
      "IF(RAND()<x,2,A1)",
      "IF(RAND ()<0.5,2,A1)",
      "IFS(RAND()<2,2,FALSE)",
      "IF(RAND()<2,Sheet2!A1,2)",
      "SUM(RAND(),2)",
    ].forEach((call) => assert.equal(plain(call), false, call));
  });
  it("permit only one cell, touching the operator, as the range's other end", () => {
    const at = (text: string): boolean => endsBesideOneCell(text, text.indexOf("IF("), text.indexOf(")") + 1);
    ["IF(x):A3", "SUM(IF(x):$A$3)", "A1:IF(x)", "SUM(B2:IF(x))", "SUM(1,A1:IF(x))", "=IF(x):A3"].forEach((text) => assert.equal(at(text), true, text));
    [
      "IF(x):A3%",
      "IF(x):A1:A3",
      "IF(x):foo",
      "foo:IF(x)",
      "(A1,A2):IF(x)",
      "A1:IF(x)%",
      "IF(x) :A3",
      "IF(x):OFFSET(A1)",
      "IF(x)",
      "NA() IF(x):A3",
      "B1 A1:IF(x)",
      "foo:IF(x):A3",
      "名A1:IF(x)",
      "IF(x):A1 %",
    ].forEach((text) => assert.equal(at(text), false, text));
  });
});

describe("a text arm holding an escaped quote", () => {
  it("is decided once, though its LET form answers otherwise (on main too)", () => {
    assert.deepEqual(measured('COUNT(IF(RAND()<2,"a""b",A1):A3)'), [0, 1]);
  });
});
