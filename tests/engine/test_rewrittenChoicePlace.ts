// The place a decision's kept operand moves to when its choice is rewritten, and the key it is kept under (#985).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { placeAfterRewrite, type PlacedArguments } from "../../src/engine/rewrittenChoicePlace.ts";
import { choiceKey, choiceKeyParts } from "../../src/engine/choiceKey.ts";
import { argumentStarts } from "../../src/engine/argumentStarts.ts";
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
  it("moves with an argument the rewrite left as written, to where the same text stands", () => {
    const pairs: readonly (readonly [string, string])[] = [
      ["IFERROR(SORT(RAND()),INDEX(A1,1))", "IFERROR(SORT(RAND()),A1)"],
      ["IF(INDEX(A1:A3,1),SORT(RAND()),2)", "IF(A1,SORT(RAND()),2)"],
      ["IF(A1,1,SORT(RAND()))", "IF(Sheet1!A1,1,SORT(RAND()))"],
      ["IFERROR( SORT(RAND()) , TAKE(A1:A3,1) )", "IFERROR( SORT(RAND()) , A1 )"],
      ["IF(ABS(SORT(RAND())),TAKE(A1:A3,1),2)", "IF(ABS(SORT(RAND())),A1,2)"],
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
    assert.equal(moved(before, after, "RAND()", 13), 13);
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
