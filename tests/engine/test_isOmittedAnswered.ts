import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answersFalseAhead, withIsOmittedAnswered } from "../../src/engine/isOmittedAnswered.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

describe("answersFalseAhead", () => {
  it("is true for one written argument that no binding can make an omitted parameter", () => {
    ["1", "-x", "x+0", "IF(TRUE,x)", "OFFSET(A1,RAND(),0)", "A1:A3", "(A1,B1)", '"x"', "#REF!", "x y", " (1) "].forEach((arg) =>
      assert.equal(answersFalseAhead([arg]), true, arg),
    );
  });

  it("is false for a name, the omitted parameter itself, an empty argument or another count", () => {
    [["x"], ["(x)"], [" ( x ) "], ["A1"], ["a.b"], ["LAMBDA.OMITTED()"], ["(lambda.omitted())"], [""], [" "], ["()"], [], ["1", "2"], ["", ""]].forEach(
      (args) => assert.equal(answersFalseAhead(args), false, JSON.stringify(args)),
    );
  });
});

describe("withIsOmittedAnswered", () => {
  it("writes FALSE for each call its argument decides, nested ones and any case included", () => {
    assert.equal(withIsOmittedAnswered("ISOMITTED(OFFSET(A1,RAND(),0))+1"), "FALSE+1");
    assert.equal(withIsOmittedAnswered("isomitted(1)&IsOmitted(A1:A2)"), "FALSE&FALSE");
    assert.equal(withIsOmittedAnswered("ISOMITTED(ISOMITTED(x))"), "FALSE");
    assert.equal(withIsOmittedAnswered("SUM(1,ISOMITTED(1),2)"), "SUM(1,FALSE,2)");
  });

  it("leaves a name, the omitted parameter, a refused count, a non-call and text alone", () => {
    [
      "ISOMITTED(x)",
      "ISOMITTED((x))",
      "ISOMITTED(LAMBDA.OMITTED())",
      "ISOMITTED()",
      "ISOMITTED(1,2)",
      "ISOMITTED( )",
      "ISOMITTED (1)",
      "税ISOMITTED(1)",
      "$ISOMITTED(1)",
      "X.ISOMITTED(1)",
      "1ISOMITTED(1)",
      '"ISOMITTED(1)"',
      "ISOMITTED(1",
      "SUM(1)",
    ].forEach((formula) => assert.equal(withIsOmittedAnswered(formula), formula, formula));
  });
});

const PIECES = ["ISOMITTED(", "isomitted(", "$ISOMITTED(", "x", "1", "A1", ",", ")", "(", '"', "RAND()", "+", " ", "税"];
const TRIALS = 500;
const LONGEST = 12;
const seed = Number(process.env["ISOMITTED_SEED"] ?? Date.now() % 1_000_000);

const formulaOf = (random: Random): string => Array.from({ length: 1 + Math.floor(random() * LONGEST) }, () => pick(random, PIECES)).join("");

describe(`withIsOmittedAnswered over generated text (seed ${seed})`, () => {
  it("only ever writes FALSE in place of a whole ISOMITTED call, and is settled after one pass", () => {
    const random = seededRandom(seed);
    Array.from({ length: TRIALS }, () => formulaOf(random)).forEach((formula) => {
      const answered = withIsOmittedAnswered(formula);
      assert.equal(withIsOmittedAnswered(answered), answered, `seed ${seed}: ${formula}`);
      assert.equal(answered.replaceAll("FALSE", "").length <= formula.length, true, `seed ${seed}: ${formula}`);
      if (!/ISOMITTED\(/i.test(formula)) assert.equal(answered, formula, `seed ${seed}: ${formula}`);
    });
  });
});
