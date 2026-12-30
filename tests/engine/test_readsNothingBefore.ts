import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readsNothingBefore } from "../../src/engine/readsNothingBefore.ts";

/** `readsNothingBefore` of `choice` at the place `marker` is written. */
const before = (choice: string, marker: string): boolean => readsNothingBefore(choice, choice.indexOf(marker));

describe("readsNothingBefore", () => {
  it("is true where only literals, operators and calls enclosing the operand stand before it", () => {
    [
      ["IFERROR(SORT(RAND()),4)", "SORT"],
      ["IF(ISNUMBER(SORT(RAND())),A1,A3)", "SORT"],
      ["IFS(TRUE,1,SORT(RAND()),2)", "SORT"],
      ['SWITCH(1,"a",0,SORT(RAND()),1)', "SORT"],
      ["CHOOSE(-(1+2)%,SORT(RAND()))", "SORT"],
      ["IF(#N/A,SORT(RAND()))", "SORT"],
      ["IF(SORT(RAND(", "SORT"],
    ].forEach(([choice = "", marker = ""]) => assert.equal(before(choice, marker), true, choice));
  });
  it("is false where a closed call, a name or a reference stands before it", () => {
    [
      ["IFS(RAND()>0.5,1,SORT(RAND()),2)", "SORT"],
      ["SWITCH(1,RAND(),0,SORT(RAND()),1)", "SORT"],
      ["IFS(FALSE,SORT(RAND()),SEQUENCE(1),1)", "SEQUENCE"],
      ["IF(A1,SORT(RAND()))", "SORT"],
      ["IF(x,SORT(RAND()))", "SORT"],
      ["IF(F (1),SORT(RAND()))", "SORT"],
      ["IF(Sheet1!A1,SORT(RAND()))", "SORT"],
    ].forEach(([choice = "", marker = ""]) => assert.equal(before(choice, marker), false, choice));
  });
});
