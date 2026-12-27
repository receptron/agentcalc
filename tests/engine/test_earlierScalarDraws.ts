import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { earlierScalarDraws } from "../../src/engine/earlierScalarDraws.ts";

/** COUNTIFS's range places for `count` arguments: every even place. */
const countifsRanges = (count: number): number[] => Array.from({ length: count }, (_, at) => at).filter((at) => at % 2 === 0);
const settlesAfter = (arg: string): boolean => !/RAND|SPARKLINE/i.test(arg);

describe("earlierScalarDraws", () => {
  it("names each whole RAND() before the range at a value place", () => {
    assert.deepEqual(earlierScalarDraws("COUNTIFS", ["S!A1", "RAND()", "X", "1"], 2, countifsRanges(4), settlesAfter), [1]);
    assert.deepEqual(earlierScalarDraws("countifs", ["A1", " rand( ) ", "A2", "RAND()", "X", "1"], 4, countifsRanges(6), settlesAfter), [1, 3]);
    assert.deepEqual(earlierScalarDraws("XLOOKUP", ["RAND()", "X", "S!A1"], 1, [1, 2], settlesAfter), [0]);
    assert.deepEqual(earlierScalarDraws("SUMIFS", ["S!A1", "S!A1", "RAND()", "X", "1"], 3, [0, 1, 3], settlesAfter), [2]);
  });

  it("names none where the call, a place or another earlier argument does not permit it", () => {
    const refused: readonly [string, string[], number, number[]][] = [
      ["COUNTIF", ["RAND()", "X"], 1, [0]],
      ["SUMIF", ["S!A1", "RAND()", "X"], 2, [0, 2]],
      ["COUNTIFS", ["S!A1", "1", "X", "1"], 2, countifsRanges(4)],
      ["COUNTIFS", ["S!A1", "RAND()+1", "X", "1"], 2, countifsRanges(4)],
      ["COUNTIFS", ["S!A1", "RAND()", "A2", "SPARKLINE(1)", "X", "1"], 4, countifsRanges(6)],
      ["COUNTIFS", ["RAND()", "1", "X", "1"], 2, countifsRanges(4)],
      ["COUNTIFS", ["S!A1", "RANDARRAY(2)", "X", "1"], 2, countifsRanges(4)],
      ["COUNTIFS", ["S!A1", "RAND(1)", "X", "1"], 2, countifsRanges(4)],
      ["XLOOKUP", ["RAND()", "X", "S!A1"], 0, [1, 2]],
    ];
    assert.deepEqual(
      refused.filter(([name, args, place, ranges]) => earlierScalarDraws(name, args, place, ranges, settlesAfter) !== null),
      [],
    );
  });
});
