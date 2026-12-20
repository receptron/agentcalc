// What deciding to set aside an argument read only when needed reads of the call holding it (heldReferenceCalls.ts).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { argumentSpan, readsAlikeAhead } from "../../src/engine/heldReferenceCalls.ts";
import { evaluatesAlike } from "../../src/engine/answersAlike.ts";
import { blankedLiterals } from "../../src/engine/percentOperator.ts";
import { closingBracket } from "../../src/engine/referenceCalls.ts";

const BUILT_IN = ["SUM", "RAND", "NOW", "OFFSET", "XLOOKUP", "FILTER"];
const alike = (text: string): boolean => evaluatesAlike(text, (name) => BUILT_IN.includes(name.toUpperCase()));

/** The argument at `index` of the call opening at the first bracket of `call`, as argumentSpan finds it. */
function spanned(call: string, index: number): string | null {
  const blanked = blankedLiterals(call);
  const open = blanked.indexOf("(");
  const span = argumentSpan(blanked, open, closingBracket(blanked, open), index);
  return span === null ? null : call.slice(span.start, span.end);
}

describe("argumentSpan", () => {
  it("finds each argument, commas inside brackets, braces and strings not the call's", () => {
    const call = 'XLOOKUP(1,{1,2},SUM(A1,B1),IF(A1=",",1,2),T[[a],[b]])';
    assert.deepEqual(
      [0, 1, 2, 3, 4].map((index) => spanned(call, index)),
      ["1", "{1,2}", "SUM(A1,B1)", 'IF(A1=",",1,2)', "T[[a],[b]]"],
    );
  });

  it("keeps the spaces written around an argument", () => {
    assert.equal(spanned("FILTER(A1:A2, A1:A2>0 , OFFSET(A1,RAND(),0) )", 2), " OFFSET(A1,RAND(),0) ");
  });

  it("answers null past the last argument, and an empty argument as empty", () => {
    assert.equal(spanned("ISOMITTED(A1)", 1), null);
    assert.equal(spanned("XLOOKUP(1,A1:A2,A1:A2,)", 3), "");
    assert.equal(spanned("F()", 0), "");
  });
});

describe("readsAlikeAhead", () => {
  it("passes over the arguments a call reads only when needed", () => {
    assert.equal(readsAlikeAhead("XLOOKUP", ["1", "A1:A2", "A1:A2", "RAND()"], alike), true);
    assert.equal(readsAlikeAhead("FILTER", ["A1:A2", "A1:A2>0", "OFFSET(A1,RAND(),0)"], alike), true);
    assert.equal(readsAlikeAhead("ISOMITTED", ["OFFSET(A1,RAND(),0)"], alike), true);
    assert.equal(readsAlikeAhead("XLOOKUP", ["SUM(1)", "A1:A2", "A1:A2"], alike), true);
  });

  it("refuses a draw, the clock or a function not built in among the arguments it reads", () => {
    [
      ["XLOOKUP", ["RAND()", "A1:A2", "A1:A2", "1"]],
      ["XLOOKUP", ["1", "A1:A2", "A1:A2", "1", "NOW()*0"]],
      ["FILTER", ["A1:A2", "A1:A2>RAND()", "1"]],
      ["XLOOKUP", ["MYFUNC(1)", "A1:A2", "A1:A2", "1"]],
      ["SUM", ["RAND()"]],
    ].forEach(([name, args]) => assert.equal(readsAlikeAhead(String(name), [...args], alike), false, `${String(name)}(${String(args)})`));
  });

  it("reads a call with no arguments as alike", () => {
    assert.equal(readsAlikeAhead("XLOOKUP", [], alike), true);
  });
});
