// ISOMITTED of a choice naming a left-out parameter answers alike whatever else the choice holds (#536): a union beside
// the parameter is no reason to decide the choice into the parameter before ISOMITTED reads its text.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { spreadUnionArguments } from "../../src/engine/unionArguments.ts";
import { OMITTED_ARGUMENT } from "../../src/engine/boundNames.ts";

const CHOICES = ["IF(TRUE,x)", "IF(TRUE,x,(A1,B1))", "CHOOSE(1,x,(A1,B1))", "IFERROR(x,(A1,B1))", "IFS(TRUE,x,FALSE,(A1,B1))"];

describe("ISOMITTED of a choice naming a left-out parameter", () => {
  it("is FALSE, with or without a union beside the parameter", () => {
    CHOICES.forEach((choice) => {
      assert.equal(answer(`=LAMBDA(x,ISOMITTED(${choice}))()`), false, choice);
      assert.equal(answer(`=LAMBDA(x,ISOMITTED(${choice}))(1)`), false, choice);
    });
  });

  it("leaves the parameter itself, bracketed or not, TRUE", () => {
    ["x", "(x)"].forEach((written) => assert.equal(answer(`=LAMBDA(x,ISOMITTED(${written}))()`), true, written));
  });

  it("leaves a union read through a choice elsewhere as before", () => {
    assert.equal(answer("=LAMBDA(x,SUM(IF(TRUE,(A1,B1),x)))()"), answer("=SUM(A1,B1)"));
    assert.equal(answer("=AREAS(IF(TRUE,(A1:A2,B1),A2))"), 2);
    assert.equal(answer("=ROWS(IF(FALSE,(A1:A2,B1),A1:A3))"), 3);
  });
});

describe("spreadUnionArguments", () => {
  const chosen = (call: string): string | null => (call.startsWith("IF(TRUE,") ? (call.slice("IF(TRUE,".length).split(",")[0] ?? null) : null);

  it("leaves ISOMITTED's argument as written", () => {
    const formula = `ISOMITTED(IF(TRUE,${OMITTED_ARGUMENT},(A1,B1)))`;
    assert.equal(spreadUnionArguments(formula, chosen), formula);
    assert.equal(spreadUnionArguments(`ISOMITTED(SUM((A1,B1)))`, chosen), "ISOMITTED(SUM((A1,B1)))");
  });

  it("still writes a choice beside a union as what it chose elsewhere", () => {
    assert.equal(spreadUnionArguments(`ROWS(IF(TRUE,${OMITTED_ARGUMENT},(A1,B1)))`, chosen), `ROWS(${OMITTED_ARGUMENT})`);
    assert.equal(spreadUnionArguments("SUM((A1,B1))", chosen), "SUM(A1,B1)");
  });
});
