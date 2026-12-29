// A drawing IF table argument is decided ahead of a later argument that the lift probe calculates first (#659): a call
// answering a table read as one value (`INDEX(…)`, a one-cell `SORT(…)`). Its condition takes the cell's first draw, as
// the same arguments bound by LET in written order take it, so the answer and a later RAND() in the cell are the LET form's.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { valuesOn } from "./formulaAnswers.ts";

const DIVIDING = { name: "D", data: [[{ v: "=1/0" }]] };

/** What `formula` answers alone in the first cell of the formula sheet, so its draws are seeded as any other's there. */
const answer = (formula: string): CellValue => valuesOn([DIVIDING], [formula])[0] ?? null;

const [FIRST_DRAW = 0, SECOND_DRAW = 0, THIRD_DRAW = 0] = String(answer('=RAND()&"|"&RAND()&"|"&RAND()')).split("|").map(Number);
const BETWEEN = (FIRST_DRAW + SECOND_DRAW) / 2;

/** A choice of `taken` when it is decided by the cell's first draw and of `other` when by its second. */
const choiceByFirstDraw = (taken: string, other: string): string => `IF(RAND()${FIRST_DRAW > SECOND_DRAW ? ">" : "<"}${BETWEEN},${taken},${other})`;

// Each call: `%T` the drawing table, `%O` the later argument the lift probe reads; the table the first draw takes is the
// one each answers from in the LET form.
const CALLS: readonly (readonly [string, string, string, string])[] = [
  ["SMALL(%T,%O)", "{1;2}", "{3;4}", "INDEX(1+0*RAND()+{0},1)"],
  ["INDEX(%T,%O)", "{1;2}", "{3;4}", "INDEX(1+0*RAND()+{0},1)"],
  ["MATCH(1,%T,%O)", "{1;2}", "{2;1}", "INDEX(0*RAND()+{0},1)"],
  ["XMATCH(1,%T,%O)", "{1;2}", "{2;1}", "INDEX(0*RAND()+{0},1)"],
  ["MATCH(ABS(1),%T,ABS(%O))", "{1;2}", "{2;1}", "INDEX(0*RAND()+{0},1)"],
  ["SMALL(%T,%O)", "{1;2}", "{3;4}", "SORT(1+0*RAND())"],
  ["INDEX(%T,%O)", "{1;2}", "{3;4}", "SORT(1+0*RAND())"],
  ["LARGE(%T,%O)", "{1;2}", "{3;4}", "SORT(2+0*RAND())"],
  ["PERCENTILE(%T,%O)", "{1;2}", "{3;4}", "SORT(0*RAND())"],
  ["MATCH(1,%T,%O)", "{1;2}", "{2;1}", "SORT(0*RAND())"],
  ["XMATCH(1,%T,%O)", "{1;2}", "{2;1}", "SORT(0*RAND())"],
  ["VLOOKUP(1,%T,%O,FALSE)", "{1,7;2,8}", "{3,7;4,8}", "SORT(1+0*RAND())"],
  ["HLOOKUP(1,%T,%O,FALSE)", "{1,2;7,8}", "{3,4;7,8}", "SORT(1+0*RAND())"],
  ["SMALL(%T,%O)", "{1;2}", "{3;4}", "INDEX({1;2}+0*RAND(),0)"],
];

const written = (call: string, table: string, option: string): string => `=${call.replace("%T", table).replace("%O", option)}&"|"&RAND()`;
const boundByLet = (call: string, table: string, option: string): string =>
  `=LET(t,${table},o,${option},${call.replace("%T", "t").replace("%O", "o")})&"|"&RAND()`;

describe("a drawing IF table and a later argument the lift probe reads", () => {
  it("are drawn in written order, as LET binds them", () => {
    CALLS.forEach(([call, taken, other, option]) => {
      const table = choiceByFirstDraw(taken, other);
      assert.equal(answer(written(call, table, option)), answer(boundByLet(call, table, option)), call);
    });
  });

  it("take the first draw for the decision and leave the third to the cell", () => {
    assert.equal(answer(written("SMALL(%T,%O)", choiceByFirstDraw("{1;2}", "{3;4}"), "SORT(1+0*RAND())")), `1|${String(THIRD_DRAW)}`);
  });

  it("answer as before where the later argument draws nothing", () => {
    const table = choiceByFirstDraw("{1;2}", "{3;4}");
    assert.equal(answer(written("SMALL(%T,%O)", table, "SORT(1)")), `1|${String(SECOND_DRAW)}`);
  });
});
