// Where each LET or LAMBDA in a formula binds its names: only between its own parentheses.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bindingScopes, isBoundAt } from "../../src/engine/bindingScopes.ts";

const scopesOf = (text: string) => bindingScopes(text).map(({ names, open, close }) => ({ names: [...names], text: text.slice(open, close + 1) }));

describe("binding scopes", () => {
  it("gives each LET and LAMBDA its own names and the span of its parentheses", () => {
    assert.deepEqual(scopesOf("SUM(T[A])+LET(T,99,T+1)"), [{ names: ["T"], text: "(T,99,T+1)" }]);
    assert.deepEqual(scopesOf("LAMBDA(t,t+1)(1)+SUM(T[A])"), [{ names: ["T"], text: "(t,t+1)" }]);
    assert.deepEqual(scopesOf("LET(x,1,LET(y,2,x+y))"), [
      { names: ["Y"], text: "(y,2,x+y)" },
      { names: ["X"], text: "(x,1,LET(y,2,x+y))" },
    ]);
  });

  it("reads past a structured reference's commas and a text's", () => {
    assert.deepEqual(scopesOf('LET(x,T[[#Headers],[A]],y,"a,b",x&y)'), [{ names: ["X", "Y"], text: '(x,T[[#Headers],[A]],y,"a,b",x&y)' }]);
  });

  it("is empty for a formula binding nothing, malformed or not", () => {
    ["", "SUM(A1:A3)", "LET(", "LET(1,2)", "LAMBDA()", ")))", "{1,2}"].forEach((text) => assert.deepEqual(bindingScopes(text), [], text));
  });

  it("holds a name inside its call only", () => {
    const text = "SUM(T[A])+LET(T,99,T+1)";
    const scopes = bindingScopes(text);
    assert.equal(isBoundAt(scopes, "T", text.indexOf("T")), false);
    assert.equal(isBoundAt(scopes, "T", text.lastIndexOf("T")), true);
    assert.equal(isBoundAt(scopes, "X", text.lastIndexOf("T")), false);
  });
});
