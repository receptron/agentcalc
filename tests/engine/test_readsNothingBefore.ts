import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { lastUnreadPlace } from "../../src/engine/readsNothingBefore.ts";

/** Whether nothing is read in `choice` before the place `marker` is written. */
const before = (choice: string, marker: string): boolean => choice.indexOf(marker) <= lastUnreadPlace(choice);

describe("lastUnreadPlace", () => {
  it("is true where only literals, operators and calls enclosing the operand stand before it", () => {
    [
      ["IFERROR(SORT(RAND()),4)", "SORT"],
      ["IF(ISNUMBER(SORT(RAND())),A1,A3)", "SORT"],
      ["IFS(TRUE,1,SORT(RAND()),2)", "SORT"],
      ['SWITCH(1,"a",0,SORT(RAND()),1)', "SORT"],
      ["CHOOSE(-(1+2)%,SORT(RAND()))", "SORT"],
      ["IF(#N/A,SORT(RAND()))", "SORT"],
      ["IFS(FALSE,#CALC!,SORT(RAND()>0.5),2)", "SORT"],
      ["SWITCH(1,0,#SPILL!,SORT(RAND()),2)", "SORT"],
      ["IF(#ERROR!,SORT(RAND()))", "SORT"],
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
      ["IFS(FALSE(),1,SORT(RAND()),2)", "SORT"],
      ["IF(TRUE(),SORT(RAND()))", "SORT"],
    ].forEach(([choice = "", marker = ""]) => assert.equal(before(choice, marker), false, choice));
  });
  it("is the end of the first call closed, the choice's own included, or the start of the first name, in one pass over many siblings", () => {
    assert.equal(lastUnreadPlace("IF(A1,2)"), 3);
    assert.equal(lastUnreadPlace("IF(F(1)+G(2),2)"), 6);
    assert.equal(lastUnreadPlace("IF(TRUE,1)"), "IF(TRUE,1".length);
    assert.equal(lastUnreadPlace("IF(SORT(RAND("), Number.POSITIVE_INFINITY);
    const siblings = `IF(${Array.from({ length: 20000 }, () => "ABS(1)").join("+")},1,2)`;
    assert.equal(lastUnreadPlace(siblings), "IF(ABS(1".length);
  });
});
