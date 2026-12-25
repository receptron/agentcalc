// MATCH, VLOOKUP, HLOOKUP and XMATCH draw a drawing table argument at its place in written order (#596): ahead of a
// later option that draws, as the same arguments bound by LET in written order are drawn, so the answer and the draw a
// later RAND() in the cell takes are the LET form's.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { functionRegistry } from "../../src/engine/registry.ts";

const DIVIDING = { name: "D", data: [[{ v: "=1/0" }]] };

/** What `formula` answers alone in the first cell of the formula sheet, so its draws are seeded as any other's there. */
const answer = (formula: string): CellValue => valuesOn([DIVIDING], [formula])[0] ?? null;

/** How many times `name` is called while `formula` is calculated. */
function callsOf(name: string, formula: string): number {
  const definition = functionRegistry.get(name);
  assert.ok(definition);
  const calls: number[] = [];
  functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(1), definition.handler(args, context)) });
  try {
    answer(formula);
  } finally {
    functionRegistry.register(definition);
  }
  return calls.length;
}

const [FIRST_DRAW = 0, SECOND_DRAW = 0] = String(answer('=RAND()&"|"&RAND()')).split("|").map(Number);
const BETWEEN = (FIRST_DRAW + SECOND_DRAW) / 2;

/** A choice of `taken` when it is decided by the cell's first draw and of `other` when by its second. */
function choiceByFirstDraw(taken: string, other: string): string {
  const firstIsAbove = FIRST_DRAW > SECOND_DRAW;
  return `IF(RAND()${firstIsAbove ? ">" : "<"}${BETWEEN},${taken},${other})`;
}

/** The same choice, its draw bound by a LET inside the argument. */
function boundChoiceByFirstDraw(taken: string, other: string): string {
  return `LET(z,RAND(),IF(z${FIRST_DRAW > SECOND_DRAW ? ">" : "<"}${BETWEEN},${taken},${other}))`;
}

// Each call: `%T` the drawing table, `%O` the drawing option written after it; the table the first draw takes is
// the one the lookup finds 1 in.
const CALLS: readonly (readonly [string, string, string, string])[] = [
  ["MATCH(ABS(1),%T,%O)", "{1;2}", "{2;1}", "0*RAND()"],
  ["MATCH(ABS(1),%T,%O)", "{1;2}", "{3;4}", "0*RAND()"],
  ["VLOOKUP(ABS(1),%T,%O,FALSE)", "{1,7;2,8}", "{3,7;4,8}", "1+0*RAND()"],
  ["VLOOKUP(ABS(1),%T,2,%O)", "{1,7;2,8}", "{3,7;4,8}", "RAND()>2"],
  ["VLOOKUP(ABS(1),%T,%O,RAND()>2)", "{1,7;2,8}", "{3,7;4,8}", "1+0*RAND()"],
  ["HLOOKUP(ABS(1),%T,%O,FALSE)", "{1,2;7,8}", "{3,4;7,8}", "1+0*RAND()"],
  ["HLOOKUP(ABS(1),%T,2,%O)", "{1,2;7,8}", "{3,4;7,8}", "RAND()>2"],
  ["XMATCH(ABS(1),%T,%O)", "{1;2}", "{2;1}", "0*RAND()"],
  ["XMATCH(ABS(1),%T,0,%O)", "{1;2}", "{2;1}", "1+0*RAND()"],
  ["XMATCH(1,%T,%O)", "{1;2}", "{2;1}", "0*RAND()"],
];

const written = (call: string, table: string, option: string): string => `=${call.replace("%T", table).replace("%O", option)}&"|"&RAND()`;
const boundByLet = (call: string, table: string, option: string): string =>
  `=LET(t,${table},o,${option},${call.replace("%T", "t").replace("%O", "o")})&"|"&RAND()`;

describe("a lookup's drawing table and a later drawing option", () => {
  it("are drawn in written order, as LET binds them", () => {
    CALLS.forEach(([call, taken, other, option]) => {
      const table = choiceByFirstDraw(taken, other);
      assert.equal(answer(written(call, table, option)), answer(boundByLet(call, table, option)), call);
    });
  });

  it("are drawn in written order with the table's draw bound inside it", () => {
    CALLS.forEach(([call, taken, other, option]) => {
      const table = boundChoiceByFirstDraw(taken, other);
      assert.equal(answer(written(call, table, option)), answer(boundByLet(call, table, option)), call);
    });
  });

  it("leave XMATCH's two modes in written order", () => {
    const modes = "XMATCH(1,{1;1},RAND(),IF(RAND()<0.5,1,-1))";
    const bound = "LET(a,RAND(),b,IF(RAND()<0.5,1,-1),XMATCH(1,{1;1},a,b))";
    assert.equal(answer(`=${modes}&"|"&RAND()`), answer(`=${bound}&"|"&RAND()`));
  });

  it("take the first draw for the table when no option draws", () => {
    assert.equal(answer(written("MATCH(ABS(1),%T,0)", choiceByFirstDraw("{1;2}", "{2;1}"), "")), `1|${String(SECOND_DRAW)}`);
    assert.equal(answer(written("XMATCH(ABS(1),%T)", choiceByFirstDraw("{1;2}", "{2;1}"), "")), `1|${String(SECOND_DRAW)}`);
  });

  it("read a table once, whether it draws or not", () => {
    ["MATCH(ABS(1),%T,%O)", "XMATCH(ABS(1),%T,%O)"].forEach((call) => {
      assert.equal(callsOf("SORT", written(call, "SORT({2;1})", "0")), 1, call);
      assert.equal(callsOf("SORT", written(call, "SORT(IF(RAND()<2,{2;1}))", "0*RAND()")), 1, call);
    });
    assert.equal(callsOf("SORT", written("VLOOKUP(ABS(1),%T,%O,FALSE)", "SORT(IF(RAND()<2,{2;1}))", "1+0*RAND()")), 1);
  });
});

// Each answers as before the table was read at its place: an option's error is still answered ahead of the table's,
// and a table that fails is raised only where the lookup reads it.
const ERRORS: readonly (readonly [string, string])[] = [
  ["MATCH(ABS(1),IF(RAND(1)<1,NA(),{1;2}),1/0)", "#DIV/0!"],
  ["MATCH(ABS(1),IF(RAND()<1,NA(),{1;2}),1/0)", "#DIV/0!"],
  ["MATCH(ABS(1),IF(RAND()<1,NA(),{1;2}),D!A1)", "#REF!"],
  ["XMATCH(ABS(1),IF(RAND(1)<1,NA(),{1;2}),1/0)", "#DIV/0!"],
  ["XMATCH(ABS(1),IF(RAND()<1,NA(),{1;2}),D!A1)", "#DIV/0!"],
  ["VLOOKUP(ABS(1),IF(RAND(1)<1,NA(),{1;2}),1/0)", "#DIV/0!"],
  ["VLOOKUP(ABS(1),IF(RAND()<1,NA(),{1,2}),D!A1)", "#N/A"],
  ["HLOOKUP(ABS(1),IF(RAND(1)<1,NA(),{1;2}),1/0)", "#DIV/0!"],
  ["HLOOKUP(ABS(1),IF(RAND()<1,NA(),{1,2}),D!A1)", "#N/A"],
];

// A table that fails where the option is valid: the lookup answers the table's own failure, thrown again where it reads it.
const TABLE_FAILURES: readonly (readonly [string, string])[] = [
  ["MATCH(ABS(1),IF(RAND()<1,1/0,{1;2}),0*RAND())", "#DIV/0!"],
  ["XMATCH(ABS(1),IF(RAND()<1,1/0,{1;2}),0*RAND())", "#DIV/0!"],
  ["VLOOKUP(ABS(1),IF(RAND()<1,1/0,{1;2}),1+0*RAND())", "#DIV/0!"],
  ["HLOOKUP(ABS(1),IF(RAND()<1,1/0,{1,2}),1+0*RAND())", "#DIV/0!"],
  ["MATCH(ABS(1),IF(RAND(1)<1,NA(),{1;2}),0*RAND())", "#ERROR!"],
  ["XMATCH(ABS(1),IF(RAND(1)<1,NA(),{1;2}),0*RAND())", "#ERROR!"],
  ["VLOOKUP(ABS(1),IF(RAND(1)<1,NA(),{1;2}),1+0*RAND())", "#ERROR!"],
  ["HLOOKUP(ABS(1),IF(RAND(1)<1,NA(),{1,2}),1+0*RAND())", "#ERROR!"],
];

// A table read early that fails, against an option that draws and fails too: the option, written first to fail, wins.
const COMPETING_FAILURES: readonly (readonly [string, string])[] = ["MATCH", "XMATCH", "VLOOKUP", "HLOOKUP"].flatMap((name) => [
  [`${name}(ABS(1),IF(RAND(1)<1,NA(),{1;2}),RAND()/0)`, "#DIV/0!"],
  [`${name}(ABS(1),IF(RAND()<1,NA(),{1;2}),RAND()/0)`, "#DIV/0!"],
]);

describe("a lookup's drawing table read at its place", () => {
  it("keeps the error the call answers", () => {
    ERRORS.forEach(([call, error]) => assert.equal(answer(`=${call}`), error, call));
  });

  it("lets a drawing option's error win over a table failing in its early reading", () => {
    COMPETING_FAILURES.forEach(([call, error]) => assert.equal(answer(`=${call}`), error, call));
  });

  it("answers the table's own failure where the option is valid", () => {
    TABLE_FAILURES.forEach(([call, error]) => assert.equal(answer(`=${call}`), error, call));
  });

  // Allowed: a local LAMBDA's call is not told apart from a workbook function's, so such a table may be read in place.
  it("reads a table of local calls in place before a failing local-call option, answering the same", () => {
    const call = "MATCH(ABS(1),SORT(LET(fn,LAMBDA(x,x),fn({2;1}))),SUM(LET(fn,LAMBDA(x,x),fn(1/0))))";
    assert.equal(answer(`=${call}`), "#DIV/0!");
  });

  it("is not read ahead when no later argument may answer anew", () => {
    ["MATCH(ABS(1),%T,1/0)", "XMATCH(ABS(1),%T,1/0)", "VLOOKUP(ABS(1),%T,1/0)", "HLOOKUP(ABS(1),%T,1/0)"].forEach((call) => {
      assert.equal(callsOf("SORT", `=${call.replace("%T", "SORT(LET(fn,LAMBDA(x,x),fn({2;1})))")}`), 0, call);
      assert.equal(callsOf("SORT", `=${call.replace("%T", "SORT(IF(RAND()<2,{2;1}))")}`), 0, call);
    });
  });
});
