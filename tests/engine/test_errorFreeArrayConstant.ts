import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { errorFreeArrayConstant } from "../../src/engine/errorFreeArrayConstant.ts";

describe("errorFreeArrayConstant", () => {
  it("reads an array constant holding no error as its rows", () => {
    assert.deepEqual(errorFreeArrayConstant("{-100,110}"), [[-100, 110]]);
    assert.deepEqual(errorFreeArrayConstant(" {1;2} "), [[1], [2]]);
    assert.deepEqual(errorFreeArrayConstant('{TRUE,"a,b";0.5,FALSE}'), [
      [true, "a,b"],
      [0.5, false],
    ]);
    assert.deepEqual(errorFreeArrayConstant('{"#N/A"}'), [["#N/A"]]);
  });

  it("reads nothing for a constant holding an error", () => {
    assert.equal(errorFreeArrayConstant("{1,#N/A}"), undefined);
    assert.equal(errorFreeArrayConstant("{#DIV/0!}"), undefined);
    assert.equal(errorFreeArrayConstant("{1;#value!}"), undefined);
  });

  it("reads nothing for what is not an array constant", () => {
    assert.equal(errorFreeArrayConstant(""), undefined);
    assert.equal(errorFreeArrayConstant("TRUE"), undefined);
    assert.equal(errorFreeArrayConstant("A1:B2"), undefined);
    assert.equal(errorFreeArrayConstant("{1,2}+1"), undefined);
    assert.equal(errorFreeArrayConstant("{1,A1}"), undefined);
    assert.equal(errorFreeArrayConstant("{1,2;3}"), undefined);
    assert.equal(errorFreeArrayConstant("{1,"), undefined);
    assert.equal(errorFreeArrayConstant("{1,1/0}"), undefined);
  });
});
