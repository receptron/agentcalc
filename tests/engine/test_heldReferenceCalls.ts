// What deciding to set aside an argument read only when needed reads of the call holding it, and the placeholders
// standing for set-aside arguments (heldReferenceCalls.ts).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  argumentSpan,
  bracketsPair,
  doubleQuotedLiterals,
  placeholderTag,
  readsAlikeAhead,
  withPlaceholders,
  withPlaceholdersRestored,
} from "../../src/engine/heldReferenceCalls.ts";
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

describe("placeholders for set-aside arguments", () => {
  const NUL = "\u0000";
  const setAside = [
    { start: 2, end: 5, resolved: "A1" },
    { start: 7, end: 8, resolved: "S!B2" },
  ];

  it("reads double-quoted literals as the engine does, a single-quoted name being one piece", () => {
    assert.deepEqual(doubleQuotedLiterals(`"a"&'x"y'!A1&"b\\"c"`), [
      { start: 0, end: 3 },
      { start: 13, end: 19 },
    ]);
    assert.deepEqual(doubleQuotedLiterals(`'"q"'`), []);
  });

  it("tags past every tag the formula's own literals spell, and only whole literals count", () => {
    assert.equal(placeholderTag(""), "0");
    assert.equal(placeholderTag(`"${NUL}0.0"&"${NUL}1.3"`), "2");
    assert.equal(placeholderTag(`"${NUL}1.0"`), "0");
    assert.equal(placeholderTag(`"x${NUL}0.0"&'${NUL}0.0'!A1`), "0");
  });

  it("writes each span as a numbered placeholder, in order, and writes nothing when none is set aside", () => {
    assert.equal(withPlaceholders("0123456789", setAside, "4"), `01"${NUL}4.0"56"${NUL}4.1"89`);
    assert.equal(withPlaceholders("0123456789", [], "4"), "0123456789");
  });

  it("restores whole placeholder literals of its tag once, leaving other literals, sheet names and unknown slots", () => {
    const own = `"${NUL}0.0"`;
    const tag = placeholderTag(own);
    const written = withPlaceholders("0123456789", setAside, tag);
    assert.equal(withPlaceholdersRestored(`${own}&${written}`, setAside, tag), `${own}&01A156S!B289`);
    assert.equal(withPlaceholdersRestored(`'"${NUL}${tag}.0"'!A1`, setAside, tag), `'"${NUL}${tag}.0"'!A1`);
    assert.equal(withPlaceholdersRestored(`"${NUL}${tag}.7"&"x${NUL}${tag}.0"`, setAside, tag), `"${NUL}${tag}.7"&"x${NUL}${tag}.0"`);
    assert.equal(withPlaceholdersRestored(own, [], "0"), own);
  });

  it("does not read a restored argument again as a placeholder", () => {
    const nested = [
      { start: 0, end: 1, resolved: `"${NUL}0.1"` },
      { start: 1, end: 2, resolved: "B" },
    ];
    assert.equal(withPlaceholdersRestored(withPlaceholders("xy", nested, "0"), nested, "0"), `"${NUL}0.1"B`);
  });
});

describe("bracketsPair", () => {
  it("accepts brackets closing their own kind, nested or not", () => {
    ["", "A(B[C]{D})", "((){}[])", "T[[#This Row],[C]]"].forEach((text) => assert.equal(bracketsPair(text), true, text));
  });

  it("rejects a bracket closing another kind, a stray close and one left open", () => {
    ["(}", "ISOMITTED(A1+}ISOMITTED(A1))", "a)", "(a", "{(}", "[)"].forEach((text) => assert.equal(bracketsPair(text), false, text));
  });
});
