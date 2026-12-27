import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { earlierScalarDraws } from "../../src/engine/earlierScalarDraws.ts";

/** COUNTIFS's range places for `count` arguments: every even place. */
const countifsRanges = (count: number): number[] => Array.from({ length: count }, (_, at) => at).filter((at) => at % 2 === 0);
const TESTS = { settlesAfter: (arg: string): boolean => !/RAND|SPARKLINE/i.test(arg), draws: (arg: string): boolean => /RAND/i.test(arg) };
const RANGE = "IF(RAND()<0.5,1/0,NA())";

const named = (name: string, args: string[], place: number, ranges: number[]): number[] | null => earlierScalarDraws(name, args, place, ranges, TESTS);

describe("earlierScalarDraws", () => {
  it("names each whole RAND() before the range at a value place", () => {
    assert.deepEqual(named("COUNTIFS", ["S!A1", "RAND()", RANGE, "1"], 2, countifsRanges(4)), [1]);
    assert.deepEqual(named("countifs", ["A1", " rand( ) ", "A2", "RAND()", RANGE, "1"], 4, countifsRanges(6)), [1, 3]);
    assert.deepEqual(named("SUMIFS", ["S!A1", "S!A1", "RAND()", RANGE, "1"], 3, [0, 1, 3]), [2]);
    // A range written in values, logicals, text and the permitted calls.
    ["RAND()", 'IF(RAND()<2,TRUE,"a:b!$")', "CHOOSE(RANDBETWEEN(1,2),#N/A,ABS(-1))", "IFERROR(1/0,NOT(FALSE))"].forEach((range) =>
      assert.deepEqual(named("COUNTIFS", ["S!A1", "RAND()", range, "1"], 2, countifsRanges(4)), [1], range),
    );
  });

  it("names none where the call, a place, the range or another argument does not permit it", () => {
    const refused: readonly [string, string[], number, number[]][] = [
      ["COUNTIF", ["RAND()", RANGE], 1, [0]],
      ["SUMIF", ["S!A1", "RAND()", RANGE], 2, [0, 2]],
      ["XLOOKUP", ["RAND()", RANGE, "S!A1"], 1, [1, 2]],
      ["COUNTIFS", ["S!A1", "1", RANGE, "1"], 2, countifsRanges(4)],
      ["COUNTIFS", ["S!A1", "RAND()+1", RANGE, "1"], 2, countifsRanges(4)],
      ["COUNTIFS", ["S!A1", "RAND()", "A2", "SPARKLINE(1)", RANGE, "1"], 4, countifsRanges(6)],
      ["COUNTIFS", ["RAND()", "1", RANGE, "1"], 2, countifsRanges(4)],
      ["COUNTIFS", ["S!A1", "RANDARRAY(2)", RANGE, "1"], 2, countifsRanges(4)],
      ["COUNTIFS", ["S!A1", "RAND(1)", RANGE, "1"], 2, countifsRanges(4)],
      // A later argument that draws.
      ["COUNTIFS", ["S!A1", "RAND()", RANGE, "1", "S!A1", "RAND()"], 2, countifsRanges(6)],
      ["COUNTIFS", ["S!A1", "RAND()", RANGE, "1", "IF(RAND()<2,B1,0)", "1"], 2, countifsRanges(6)],
      // A range that may settle as a reference or a table.
      ["COUNTIFS", ["S!A1", "RAND()", "IF(RAND()<2,B1,1)", "1"], 2, countifsRanges(4)],
      ["COUNTIFS", ["S!A1", "RAND()", "IF(RAND()<2,S!A1,1)", "1"], 2, countifsRanges(4)],
      ["COUNTIFS", ["S!A1", "RAND()", "IF(RAND()<2,$B$1,1)", "1"], 2, countifsRanges(4)],
      ["COUNTIFS", ["S!A1", "RAND()", "IF(RAND()<2,x,1)", "1"], 2, countifsRanges(4)],
      ["COUNTIFS", ["S!A1", "RAND()", "IF(RAND()<2,INDEX({1},1),1)", "1"], 2, countifsRanges(4)],
      ["COUNTIFS", ["S!A1", "RAND()", "IF(RAND()<2,{1;2},1)", "1"], 2, countifsRanges(4)],
      ["COUNTIFS", ["S!A1", "RAND()", "RANDARRAY(1)", "1"], 2, countifsRanges(4)],
      // IFNA, whose first argument's error the choice reader passes on before the fallback is chosen.
      ["COUNTIFS", ["S!A1", "RAND()", "IFNA(NA()+0,RAND())", "1"], 2, countifsRanges(4)],
    ];
    assert.deepEqual(
      refused.filter(([name, args, place, ranges]) => named(name, args, place, ranges) !== null),
      [],
    );
  });
});
