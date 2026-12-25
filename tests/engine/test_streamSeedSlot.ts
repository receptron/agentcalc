// A sampler draws its seed from the stream when the seed slot is absent or empty, as `seedArg` reads it.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { samplesUnseeded, topLevelArguments } from "../../src/engine/streamSeedSlot.ts";
import { blankedLiterals } from "../../src/engine/percentOperator.ts";
import { callAnswersAnew } from "../../src/engine/answersAlike.ts";

/** Whether the first call of `name` in `text` is a sampler left unseeded. */
function unseeded(name: string, text: string): boolean {
  const blanked = blankedLiterals(text);
  return samplesUnseeded(name, blanked, blanked.indexOf("(", blanked.indexOf(name) + name.length));
}

describe("topLevelArguments", () => {
  it("splits on top-level commas only, each trimmed", () => {
    const text = 'F(1, {1,2}, G(3,4), "a,b")';
    assert.deepEqual(topLevelArguments(blankedLiterals(text), 1), ["1", "{1,2}", "G(3,4)", '"___"']);
  });

  it("answers one empty argument for an empty call, and empty slots as written", () => {
    assert.deepEqual(topLevelArguments("F()", 1), [""]);
    assert.deepEqual(topLevelArguments("F(1,,)", 1), ["1", "", ""]);
  });

  it("stops at the call's own close", () => {
    assert.deepEqual(topLevelArguments("F(1)+G(2,3)", 1), ["1"]);
  });

  it("loses the last argument of an unclosed call", () => {
    assert.deepEqual(topLevelArguments("F(1,2", 1), ["1"]);
  });
});

describe("samplesUnseeded", () => {
  it("is true for each sampler whose seed slot is absent or empty", () => {
    ["SAMPLE(A1:A10,3)", "SAMPLE(A1:A10,3,)", "SAMPLE(A1:A10,3, )"].forEach((text) => assert.ok(unseeded("SAMPLE", text), text));
    ["LHS(1,3)", "LHS(1,3,)", "LHS(1)"].forEach((text) => assert.ok(unseeded("LHS", text), text));
    ['RANDOM.DRAW("normal",{0,1},3)', 'RANDOM.DRAW("normal",{0,1},3,)'].forEach((text) => assert.ok(unseeded("RANDOM.DRAW", text), text));
  });

  it("is false for a seed written in its slot, whatever it holds", () => {
    ["SAMPLE(A1:A10,3,7)", "SAMPLE(A1:A10,3,A1)", "SAMPLE(A1:A10,3,RAND())", "SAMPLE(A1:A10,3,7,TRUE)"].forEach((text) =>
      assert.ok(!unseeded("SAMPLE", text), text),
    );
    assert.ok(!unseeded("LHS", "LHS(1,3,7)"));
    assert.ok(!unseeded("RANDOM.DRAW", 'RANDOM.DRAW("normal",{0,1},3,7)'));
  });

  it("reads SAMPLE's slot as the third, so a fourth argument is no seed", () => {
    assert.ok(unseeded("SAMPLE", "SAMPLE(A1:A10,3,,7)"));
  });

  it("is case-blind and false for any other function", () => {
    assert.ok(unseeded("sample", "sample(A1:A10,3)"));
    assert.ok(!unseeded("RAND", "RAND()"));
    assert.ok(!unseeded("SUM", "SUM(1,2)"));
  });
});

describe("callAnswersAnew", () => {
  const at = (text: string, name: string, nth = 0): boolean => {
    const blanked = blankedLiterals(text);
    const starts = Array.from(blanked.matchAll(new RegExp(name, "g")), (found) => found.index ?? 0);
    return callAnswersAnew(blanked, name, starts[nth] ?? -1);
  };

  it("counts the clock and RAND's family by name, called or not", () => {
    assert.ok(at("RAND()", "RAND"));
    assert.ok(at("REDUCE(1,{1},RANDBETWEEN)", "RANDBETWEEN"));
    assert.ok(at("NOW()", "NOW"));
  });

  it("counts a sampler only where it is called unseeded", () => {
    assert.ok(at("ROWS(LHS(1,3))", "LHS"));
    assert.ok(!at("ROWS(LHS(1,3,7))", "LHS"));
    assert.ok(!at("LET(lhs,1,lhs)+LHS(1,1,7)", "lhs", 1));
    assert.ok(!at("MAP({1},LHS)", "LHS"));
    assert.ok(!at("ROWS(LHS (1,3))", "LHS"));
  });

  it("counts no sampler name a LET or LAMBDA binds anywhere inside it, so it reads as on main there", () => {
    assert.ok(!at("LET(lhs,LAMBDA(x,x),lhs(3))", "lhs", 1));
    assert.ok(!at("LET(lhs,LHS(1,3),lhs)", "LHS"));
    assert.ok(at("LET(lhs,1,lhs)+ROWS(LHS(1,3))", "LHS"));
  });
});
