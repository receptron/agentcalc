// The place a decision's kept operand moves to when its choice is rewritten, and the key it is kept under (#985).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "../../src/engine/functions/index.ts";
import { placeAfterRewrite, type PlacedArguments } from "../../src/engine/rewrittenChoicePlace.ts";
import { choiceKey, choiceKeyParts } from "../../src/engine/choiceKey.ts";
import { argumentStarts } from "../../src/engine/argumentStarts.ts";
import type { FormulaValue } from "../../src/engine/types.ts";
import { drawsOnlyIn, isDecidedByKept, isHandedAcross, isManyCellsEach, standsAlone } from "../../src/engine/operandAlone.ts";
import { parseFunctionArgs } from "../../src/engine/expressionText.ts";

/** A call's arguments as written and where each starts, as the evaluator finds them. */
function placedIn(call: string): PlacedArguments {
  const starts = argumentStarts(call);
  assert.ok(starts !== null, call);
  return { args: parseFunctionArgs(call.slice(call.indexOf("(") + 1, -1)), starts };
}

const OPERAND = "SORT(RAND())";
const moved = (before: string, after: string, text = OPERAND, place = before.indexOf(text)): number | null =>
  placeAfterRewrite(placedIn(before), placedIn(after), place, text);

describe("an operand's place in its choice rewritten", () => {
  it("moves with an operand standing alone in an argument the rewrite left as written, to where the same text stands", () => {
    const pairs: readonly (readonly [string, string])[] = [
      ["IFERROR(SORT(RAND()),INDEX(A1,1))", "IFERROR(SORT(RAND()),A1)"],
      ["IF(INDEX(A1:A3,1),SORT(RAND()),2)", "IF(A1,SORT(RAND()),2)"],
      ["IF(A1,1,SORT(RAND()))", "IF(Sheet1!A1,1,SORT(RAND()))"],
      ["IFERROR( SORT(RAND()) , TAKE(A1:A3,1) )", "IFERROR( SORT(RAND()) , A1 )"],
      ["IF((SORT(RAND())),TAKE(A1:A3,1),2)", "IF((SORT(RAND())),A1,2)"],
      ["IF(SORT(RAND())<0.3,TAKE(A1:A3,1),2)", "IF(SORT(RAND())<0.3,A1,2)"],
      ["IF(-(SORT(RAND())*2+1)>=0.5%,TAKE(A1:A3,1),2)", "IF(-(SORT(RAND())*2+1)>=0.5%,A1,2)"],
      ["CHOOSE(SORT(RAND()),OFFSET(A1,2,0),6)", "CHOOSE(SORT(RAND()),A3,6)"],
    ];
    pairs.forEach(([before, after]) => {
      const place = moved(before, after);
      assert.ok(place !== null, before);
      assert.equal(after.slice(place, place + OPERAND.length), OPERAND, before);
    });
  });

  it("is lost where the rewrite changed the operand's own argument or the count of arguments", () => {
    assert.equal(moved("IF(SORT(RAND())>A1,1,2)", "IF(SORT(RAND())>Sheet1!A1,1,2)"), null);
    assert.equal(moved("IF(SORT(RAND()),1,2)", "IF(LET.VALUE(1),1,2)"), null);
    assert.equal(moved("IF(SORT(RAND()),1,2)", "IF(SORT(RAND()),1)"), null);
    assert.equal(moved("IF(SORT(RAND()),1)", "IF(SORT(RAND()),1,2)"), null);
    assert.equal(moved("IF(SORT(RAND()),1,2)", "IF( SORT(RAND()),1,2)", OPERAND, 3), 4);
  });

  it("is lost for an operand not written at its place, empty, outside every argument or not at a whole place", () => {
    const [before, after] = ["IFERROR(SORT(RAND()),INDEX(A1,1))", "IFERROR(SORT(RAND()),A1)"];
    [-1, 0, 7, 9, before.length, before.length + 5, 8.5, Number.NaN, Number.POSITIVE_INFINITY].forEach((place) =>
      assert.equal(moved(before, after, OPERAND, place), null, String(place)),
    );
    assert.equal(moved(before, after, "", 8), null);
    assert.equal(moved(before, after, "SORT(RAND())X", 8), null);
    assert.equal(moved(before, after, "RAND()", 8), null);
    assert.equal(moved(before, after, "RAND()", 13), null);
  });

  it("is lost beside anything that may draw or read in its argument, whose handed value may turn away a hold beside it", () => {
    const parts: readonly (readonly [string, string])[] = [
      ["IF(ABS(SORT(RAND())),TAKE(A1:A3,1),2)", "IF(ABS(SORT(RAND())),A1,2)"],
      ["IFERROR(SORT(RAND())+RAND(),TAKE(A1:A3,1))", "IFERROR(SORT(RAND())+RAND(),A1)"],
      ["IFNA(RANDARRAY(1)+SORT(RAND()),TAKE(A1:A3,1))", "IFNA(RANDARRAY(1)+SORT(RAND()),A1)"],
      ["IF(SORT(RAND())<A1,TAKE(A1:A3,1),2)", "IF(SORT(RAND())<A1,A1,2)"],
      ['IF(SORT(RAND())&"",TAKE(A1:A3,1),2)', 'IF(SORT(RAND())&"",A1,2)'],
      ["IF(SORT(RAND())<1E-3,TAKE(A1:A3,1),2)", "IF(SORT(RAND())<1E-3,A1,2)"],
      ["IF(SORT(RAND())<SORT(RAND()),TAKE(A1:A3,1),2)", "IF(SORT(RAND())<SORT(RAND()),A1,2)"],
    ];
    parts.forEach(([before, after]) => assert.equal(moved(before, after), null, before));
  });

  it("is lost for arguments whose places do not match them", () => {
    const after = placedIn("IFERROR(SORT(RAND()),A1)");
    const broken: readonly PlacedArguments[] = [
      { args: ["SORT(RAND())", "INDEX(A1,1)"], starts: [8] },
      { args: ["SORT(RAND())", "INDEX(A1,1)"], starts: [-8, 21] },
      { args: ["SORT(RAND())", "INDEX(A1,1)"], starts: [8.5, 21] },
      { args: [], starts: [] },
    ];
    broken.forEach((before) => assert.equal(placeAfterRewrite(before, after, 8, OPERAND), null));
    assert.equal(placeAfterRewrite(placedIn("IFERROR(SORT(RAND()),INDEX(A1,1))"), { args: after.args, starts: [8] }, 8, OPERAND), null);
  });
});

describe("a decision's kept key", () => {
  it("is read back as the choice, place and operand it was made of", () => {
    assert.deepEqual(choiceKeyParts(choiceKey(" IF(SORT(RAND()),1,2) ", 3, " SORT(RAND()) ")), {
      choice: "IF(SORT(RAND()),1,2)",
      place: 3,
      text: "SORT(RAND())",
    });
    assert.deepEqual(choiceKeyParts(choiceKey("IF(A1,1,2)", 0, "A1")), { choice: "IF(A1,1,2)", place: 0, text: "A1" });
  });

  it("is told apart from any other key", () => {
    const made = choiceKey("IF(SORT(RAND()),1,2)", 3, "SORT(RAND())").split("\u0000");
    const others = [
      "",
      "other",
      ["CHOICE", "1", ...made.slice(2)].join("\u0000"),
      ["CAUGHT IFERROR", ...made.slice(1)].join("\u0000"),
      [...made, "extra"].join("\u0000"),
      made.slice(0, -1).join("\u0000"),
      ...["-1", "1.5", "", " 3", "x"].map((place) => [...made.slice(0, 3), place, made[4]].join("\u0000")),
    ];
    others.forEach((key) => assert.equal(choiceKeyParts(key), null, JSON.stringify(key)));
  });
});

describe("an operand standing alone in its argument", () => {
  const OPERAND_AT = { place: 3, text: OPERAND };
  it("stands beside number literals, operators, brackets and spaces only", () => {
    ["SORT(RAND())", "(SORT(RAND()))", " -SORT(RAND()) * 2 ", "SORT(RAND())<0.2", "1+SORT(RAND())%"].forEach((arg) =>
      assert.equal(standsAlone(arg, 3, { place: 3 + arg.indexOf(OPERAND), text: OPERAND }), true, arg),
    );
  });
  it("is refused beside a reference, a name, text, another call, or when not written at its place", () => {
    ["SORT(RAND())+A1", "SORT(RAND())+RAND()", 'SORT(RAND())&"a"', "SORT(RAND())+x", "SORT(RAND())<1E-3", "SORT(RAND()),1", "{1}+SORT(RAND())"].forEach((arg) =>
      assert.equal(standsAlone(arg, 3, { place: 3 + arg.indexOf(OPERAND), text: OPERAND }), false, arg),
    );
    assert.equal(standsAlone("SORT(RAND())", 3, { place: 4, text: OPERAND }), false);
    assert.equal(standsAlone("SORT(RAND())", 3, { place: 2, text: OPERAND }), false);
    assert.equal(standsAlone("SORT(RAND())", 3, { place: 3, text: "" }), false);
    assert.equal(standsAlone("SORT(RAND())", -1, { place: -1, text: OPERAND }), false);
    assert.equal(standsAlone("SORT(RAND())", 3.5, OPERAND_AT), false);
    assert.equal(standsAlone("", 3, OPERAND_AT), false);
  });
  it("decides its decider only as the one kept operand inside it", () => {
    const decider = "SORT(RAND())<0.2";
    assert.equal(isDecidedByKept(decider, 3, [OPERAND_AT]), true);
    assert.equal(isDecidedByKept(decider, 3, [OPERAND_AT, { place: 30, text: "A1" }]), true);
    assert.equal(isDecidedByKept(decider, 3, []), false);
    assert.equal(isDecidedByKept(decider, 3, [OPERAND_AT, { place: 8, text: "RAND()" }]), false);
    assert.equal(isDecidedByKept(decider, 3, [{ place: 8, text: "RAND()" }]), false);
    assert.equal(isDecidedByKept(decider, 4, [OPERAND_AT]), false);
  });
  it("tells tables of more than one cell, each, from anything else", () => {
    [[[[1], [2]]], [[[1, 2]]], [[[1, 2]], [[3], [4]]]].forEach((values) => assert.equal(isManyCellsEach(values), true, JSON.stringify(values)));
    [[], [[[1]]], [1], ["a"], [[[1, 2]], [[3]]], [[[1, 2]], 3], [[]], [[[]]]].forEach((values) =>
      assert.equal(isManyCellsEach(values), false, JSON.stringify(values)),
    );
  });
});

describe("a kept value handed across a rewrite of its choice", () => {
  it("hands a table across only where nothing is read before it in its choice", () => {
    const table: readonly (readonly FormulaValue[])[] = [[[[1], [2]]]];
    const handed = (choice: string, place: number, text: string, values: readonly FormulaValue[]): boolean =>
      isHandedAcross(choice, { place, text }, values, [`=SUM(${choice})`]);
    assert.equal(handed("IFERROR(SEQUENCE(2,1,RAND()),INDEX(A1,1))", 8, "SEQUENCE(2,1,RAND())", table[0] ?? []), true);
    assert.equal(handed("IF(TRUE,SEQUENCE(2,1,RAND()),INDEX(A1,1))", 8, "SEQUENCE(2,1,RAND())", table[0] ?? []), true);
    assert.equal(handed("IFS(RAND()<0.3,9,SEQUENCE(2,1,RAND()),A1)", 17, "SEQUENCE(2,1,RAND())", table[0] ?? []), false);
    assert.equal(handed("IF(A1,SEQUENCE(2,1,RAND()),A1)", 6, "SEQUENCE(2,1,RAND())", table[0] ?? []), false);
  });
  it("hands a one-cell table across only as a whole drawing argument beside arguments that draw nothing", () => {
    const cell: readonly FormulaValue[] = [[[0.4]]];
    const handed = (choice: string, text: string, values: readonly FormulaValue[] = cell): boolean =>
      isHandedAcross(choice, { place: choice.indexOf(text), text }, values, [`=SUM(${choice})`]);
    assert.equal(handed("IFERROR(SORT(RAND()),INDEX(A1,1))", "SORT(RAND())"), true);
    assert.equal(handed("IF(SORT(RAND()),TAKE(A1:A3,1),2)", "SORT(RAND())"), true);
    assert.equal(handed("IFERROR(RANDARRAY(1,1),INDEX(A1,1))", "RANDARRAY(1,1)"), true);
    assert.equal(handed("IFERROR(SORT(RAND()),INDEX(A1,1))", "SORT(RAND())", [[[0.4]], [[0.7]]]), true);
    // A call that draws nothing saves no draw, and its handed value would turn away the hold of a draw beside it.
    assert.equal(handed("IF(SEQUENCE(1),RANDARRAY(1)+0,TAKE(A1:A3,1))", "SEQUENCE(1)"), false);
    assert.equal(handed("IFERROR(SORT(RAND()),RANDARRAY(1))", "SORT(RAND())"), false);
    assert.equal(handed("CHOOSE(RANDARRAY(1)<0.5,A2,A1)", "RANDARRAY(1)"), false);
    assert.equal(handed("IFERROR(SORT(RAND())+0,INDEX(A1,1))", "SORT(RAND())"), false);
    assert.equal(handed("IFS(RAND()<0.3,9,SORT(RAND()),A1)", "SORT(RAND())"), false);
    assert.equal(handed("IFERROR(SORT(RAND()),INDEX(A1,1))", "SORT(RAND())", [[[0.4]], [[1, 2]]]), false);
    assert.equal(handed("IFERROR(SORT(RAND()),INDEX(A1,1))", "SORT(RAND())", [0.4]), false);
    assert.equal(handed("IFERROR(SORT(RAND()),INDEX(A1,1))", "SORT(RAND())", []), false);
  });
  it("hands a one-cell table across only in a cell formula whose only draw it is", () => {
    const choice = "IFERROR(SORT(RAND()),INDEX(A1,1))";
    const handed = (cellFormulas: readonly string[]): boolean => isHandedAcross(choice, { place: 8, text: "SORT(RAND())" }, [[[0.4]]], cellFormulas);
    assert.equal(handed([`=SUM(${choice})`, `=SUM(${choice})`]), true);
    assert.equal(handed([]), false);
    assert.equal(handed([`=SUM(${choice},IF(RAND(),A1,A3))`]), false);
    assert.equal(handed([`=SUM(${choice})`, `=SUM(${choice})+RAND()`]), false);
    assert.equal(isHandedAcross(choice, { place: 8, text: "SORT(RAND())" }, [[[1], [2]]], [`=SUM(${choice})+RAND()`]), true);
  });
  it("finds the operand the only draw of a cell formula past which stand only permitted calls, cells and literals", () => {
    const operand = "SORT(RAND())";
    [
      "=SUM(IFERROR(SORT(RAND()),INDEX(A1,1)))",
      "=IF(SORT(RAND()),TAKE(A1:A3,1),2)",
      '=SUM(IFERROR(SORT(RAND()),"a!b"))',
      "=SUM(IFERROR(SORT(RAND()),$A$1:A3*2),TRUE,#N/A)",
    ].forEach((formula) => assert.equal(drawsOnlyIn(formula, operand), true, formula));
    [
      "=SUM(IFERROR(SORT(RAND()),INDEX(A1,1)),RAND())",
      "=SUM(IFERROR(SORT(RAND()),SORT(RAND())))",
      "=SUM(IF(SORT(RAND()),INDEX(A1,1),Missing!A1))",
      "=SUM(IF(SORT(RAND()),INDEX(A1,1),'S'!A1))",
      "=SUM(IFERROR(SORT(RAND()),MYFN(A1)))",
      "=SUM(IFERROR(SORT(RAND()),INDEX(A1,1)),IF(REDUCE(1,{100},RANDBETWEEN),A1,A3))",
      "=SUM(IFERROR(SORT(RAND()),INDEX(A1,1)),IF(REDUCE(1,{1},LHS),A1,A3))",
      "=SUM(IFERROR(SORT(RAND()),LET(x,A1,x)))",
      "=SUM(IFERROR(SORT(RAND()),total))",
      "=SUM(IFERROR(SORT(RAND()),A:A))",
      "=SUM(IFERROR(SORT(RAND()),RANDARRAY(1)))",
      "=SUM(IFERROR(SORT(RAND()),INDEX(A1,1)))",
    ].forEach((formula, at, all) => assert.equal(drawsOnlyIn(formula, at === all.length - 1 ? "" : operand), false, formula));
  });
});
