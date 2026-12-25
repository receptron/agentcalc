// A sampler draws its seed from the stream when the seed slot is absent or empty, as `seedArg` reads it, and only
// a call the evaluator dispatches counts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { argumentSpans, refusedCoverage, SAMPLERS, samplesUnseeded, scanBrackets } from "../../src/engine/streamSeedSlot.ts";
import { callAnswersAnew, calledNamesAt } from "../../src/engine/answersAlike.ts";
import { blankedLiterals } from "../../src/engine/percentOperator.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import "../../src/engine/index.ts";

/** The trimmed top-level arguments of the call whose `(` is at `open` in `text`, or undefined when it is unclosed. */
function argumentsAt(text: string, open: number): string[] | undefined {
  const blanked = blankedLiterals(text);
  return argumentSpans(blanked, open, scanBrackets(blanked).closes)?.map(([from, to]) => blanked.slice(from, to).trim());
}

/** Whether the first call of `name` in `text` is a dispatched sampler left unseeded. */
function unseeded(name: string, text: string): boolean {
  const blanked = blankedLiterals(text);
  return samplesUnseeded(name, blanked, blanked.indexOf(name) + name.length, scanBrackets(blanked));
}

describe("argumentSpans", () => {
  it("splits on top-level commas only", () => {
    assert.deepEqual(argumentsAt('F(1, {1,2}, G(3,4), "a,b")', 1), ["1", "{1,2}", "G(3,4)", '"___"']);
  });

  it("answers one empty argument for an empty call, and empty slots as written", () => {
    assert.deepEqual(argumentsAt("F()", 1), [""]);
    assert.deepEqual(argumentsAt("F(1,,)", 1), ["1", "", ""]);
  });

  it("stops at the call's own close, and answers nothing for an unclosed call", () => {
    assert.deepEqual(argumentsAt("F(1)+G(2,3)", 1), ["1"]);
    assert.equal(argumentsAt("F(1,2", 1), undefined);
  });
});

describe("samplesUnseeded", () => {
  it("names each sampler's seed slot and counts as its definition does", () => {
    SAMPLERS.forEach(({ minArgs, maxArgs }, name) => {
      const definition = functionRegistry.get(name);
      assert.deepEqual([definition?.minArgs, definition?.maxArgs], [minArgs, maxArgs], name);
    });
  });

  it("is true for each sampler whose seed slot is absent or empty", () => {
    ["SAMPLE(A1:A10,3)", "SAMPLE(A1:A10,3,)", "SAMPLE(A1:A10,3, )", "SAMPLE(A1:A10,3,,7)"].forEach((text) => assert.ok(unseeded("SAMPLE", text), text));
    ["LHS(1,3)", "LHS(1,3,)"].forEach((text) => assert.ok(unseeded("LHS", text), text));
    ['RANDOM.DRAW("normal",{0,1},3)', 'RANDOM.DRAW("normal",{0,1},3,)'].forEach((text) => assert.ok(unseeded("RANDOM.DRAW", text), text));
  });

  it("is false for a seed written in its slot, whatever it holds", () => {
    ["SAMPLE(A1:A10,3,7)", "SAMPLE(A1:A10,3,A1)", "SAMPLE(A1:A10,3,RAND())", "SAMPLE(A1:A10,3,7,TRUE)"].forEach((text) =>
      assert.ok(!unseeded("SAMPLE", text), text),
    );
    assert.ok(!unseeded("LHS", "LHS(1,3,7)"));
    assert.ok(!unseeded("RANDOM.DRAW", 'RANDOM.DRAW("normal",{0,1},3,7)'));
  });

  it("is false for a call the evaluator refuses before dispatch", () => {
    ["LHS(1)", "LHS(1,3,7,8)", "{LHS(1,3)}", "{1,LHS(1,3)}", "LHS(1,3"].forEach((text) => assert.ok(!unseeded("LHS", text), text));
    ["SAMPLE(1)", "{SAMPLE(A1:A3,1)}"].forEach((text) => assert.ok(!unseeded("SAMPLE", text), text));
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
    const starts = Array.from(blanked.matchAll(new RegExp(name.replace(".", "\\."), "g")), (found) => found.index ?? 0);
    return callAnswersAnew(blanked, name, starts[nth] ?? -1);
  };

  it("counts the clock and RAND's family by name, called or not", () => {
    assert.ok(at("RAND()", "RAND"));
    assert.ok(at("REDUCE(1,{1},RANDBETWEEN)", "RANDBETWEEN"));
    assert.ok(at("NOW()", "NOW"));
  });

  it("counts a sampler only where the evaluator calls it unseeded", () => {
    assert.ok(at("ROWS(LHS(1,3))", "LHS"));
    assert.ok(!at("ROWS(LHS(1,3,7))", "LHS"));
    assert.ok(!at("LET(lhs,1,lhs)+LHS(1,1,7)", "lhs", 1));
    assert.ok(!at("MAP({1},LHS)", "LHS"));
    assert.ok(!at("ROWS(LHS (1,3))", "LHS"));
  });

  it("counts no sampler written as part of a longer name or a number", () => {
    assert.ok(!at("SUMIF(1LHS(1,3),1)", "LHS"));
    assert.ok(!at("SUMIF(1.LHS(1,3),1)", "LHS"));
    assert.ok(!at("SUMIF(XLHS(1,3),1)", "LHS"));
  });

  it("counts no sampler inside a call the evaluator refuses for its argument count", () => {
    assert.ok(!at("SUMIF(ROWS(LHS(1,3),1),1)", "LHS"));
    assert.ok(!at("LHS(LHS(1,3))", "LHS", 1));
    assert.ok(at("SUMIF(ROWS(LHS(1,3)),1)", "LHS"));
    assert.ok(at("SUMIF(FOO(LHS(1,3)),1)", "LHS"));
  });

  it("counts no sampler name a LET or LAMBDA binds where that call surrounds it", () => {
    assert.ok(!at("LET(lhs,LAMBDA(x,x),lhs(3,3))", "lhs", 1));
    assert.ok(!at("LET(lhs,LHS(1,3),lhs)", "LHS"));
    assert.ok(at("LET(lhs,1,lhs)+ROWS(LHS(1,3))", "LHS"));
    assert.ok(at("LET(lhs,1,lhs)+ROWS(LHS(1,3))+LET(sample,1,sample)", "LHS"));
  });
});

describe("refusedCoverage", () => {
  /** Which positions of `text` stand inside a call `refuses` refuses. */
  const covered = (text: string, refuses: (name: string, writtenEmpty: readonly boolean[]) => boolean): string => {
    const blanked = blankedLiterals(text);
    const coverage = refusedCoverage(blanked, scanBrackets(blanked), calledNamesAt(blanked), refuses);
    return text
      .split("")
      .map((char, at) => ((coverage[at] ?? 0) > 0 ? char : "."))
      .join("");
  };
  const oneArgument = (name: string, writtenEmpty: readonly boolean[]): boolean => name === "F" && writtenEmpty.length !== 1;

  it("covers the inside of each refused call, nested calls included, and nothing else", () => {
    assert.equal(covered("G(F(1,H(2)),3)", oneArgument), "....1,H(2)....");
    assert.equal(covered("F(1)+F(2)", oneArgument), ".........");
  });

  it("hands the rule which arguments are written empty", () => {
    const seen: boolean[][] = [];
    covered("F(1, ,{2,3},)", (name, writtenEmpty) => (seen.push([...writtenEmpty]), false));
    assert.deepEqual(seen, [[false, true, false, true]]);
  });

  it("covers nothing for an unclosed call or text with no call", () => {
    assert.equal(covered("F(1,2", oneArgument), ".....");
    assert.equal(covered("", oneArgument), "");
  });
});
