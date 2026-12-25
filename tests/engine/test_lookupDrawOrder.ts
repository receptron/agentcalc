// MATCH, VLOOKUP, HLOOKUP and XMATCH draw a drawing table argument at its place in written order (#596): ahead of a
// later option that draws, as the same arguments bound by LET in written order are drawn, so the answer and the draw a
// later RAND() in the cell takes are the LET form's.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { valuesOn } from "./formulaAnswers.ts";

/** What `formula` answers alone in the first cell of the formula sheet, so its draws are seeded as any other's there. */
const answer = (formula: string): CellValue => valuesOn([], [formula])[0] ?? null;

const [FIRST_DRAW = 0, SECOND_DRAW = 0] = String(answer('=RAND()&"|"&RAND()')).split("|").map(Number);
const BETWEEN = (FIRST_DRAW + SECOND_DRAW) / 2;

/** A choice of `taken` when it is decided by the cell's first draw and of `other` when by its second. */
function choiceByFirstDraw(taken: string, other: string): string {
  const firstIsAbove = FIRST_DRAW > SECOND_DRAW;
  return `IF(RAND()${firstIsAbove ? ">" : "<"}${BETWEEN},${taken},${other})`;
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

  it("take the first draw for the table when no option draws", () => {
    assert.equal(answer(written("MATCH(ABS(1),%T,0)", choiceByFirstDraw("{1;2}", "{2;1}"), "")), `1|${String(SECOND_DRAW)}`);
    assert.equal(answer(written("XMATCH(ABS(1),%T)", choiceByFirstDraw("{1;2}", "{2;1}"), "")), `1|${String(SECOND_DRAW)}`);
  });

  it("leave a table that draws nothing to its own reading", () => {
    assert.equal(answer(written("MATCH(ABS(1),%T,%O)", "SORT({2;1})", "0*RAND()")), `1|${String(SECOND_DRAW)}`);
  });
});
