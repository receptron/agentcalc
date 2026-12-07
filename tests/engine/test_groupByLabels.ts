// The labels GROUPBY and PIVOTBY make up are written as Mac ja-JP Excel writes them (Win ja-JP agrees):
// 合計, 総計, 行フィールド n, 列フィールド n, 値 n. en-US's English labels are a locale split the engine does not follow.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { generatedFieldNames, GRAND_TOTAL_LABEL, TOTAL_LABEL } from "../../src/engine/functions/groupByLabels.ts";
import { grandTotalLabel } from "../../src/engine/functions/group-by-math.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";

const ENGLISH_LABELS = new Set(["Total", "Grand Total", "Row Field 1", "Column Field 1", "Value 1"]);

describe("the made-up labels", () => {
  it("are the ja-JP words, the number after a half-width space", () => {
    assert.equal(TOTAL_LABEL, "合計");
    assert.equal(GRAND_TOTAL_LABEL, "総計");
    assert.deepEqual(generatedFieldNames("row", 2), ["行フィールド 1", "行フィールド 2"]);
    assert.deepEqual(generatedFieldNames("column", 1), ["列フィールド 1"]);
    assert.deepEqual(generatedFieldNames("value", 3), ["値 1", "値 2", "値 3"]);
  });

  it("are none for no fields, and never the English words", () => {
    assert.deepEqual(generatedFieldNames("row", 0), []);
    const all = [TOTAL_LABEL, GRAND_TOTAL_LABEL, ...generatedFieldNames("row", 1), ...generatedFieldNames("column", 1), ...generatedFieldNames("value", 1)];
    assert.ok(all.every((label) => !ENGLISH_LABELS.has(String(label))));
  });

  it("pick 総計 beside subtotal levels and 合計 alone", () => {
    assert.equal(grandTotalLabel(0), "合計");
    assert.equal(grandTotalLabel(-1), "合計");
    assert.equal(grandTotalLabel(1), "総計");
  });
});

describe("GROUPBY and PIVOTBY answers", () => {
  it("write the labels as Mac and Win ja-JP Excel recorded them", () => {
    assert.deepEqual(spilledBeside('=GROUPBY({"a";"a";"b"},{1;2;3},SUM)', [[""]]).at(-1), ["合計", 6]);
    assert.deepEqual(spilledBeside('=GROUPBY({"A","x";"A","y";"B","x"},{10;20;30},SUM,0,2)', [[""]]).at(-1), ["総計", "", 60]);
    assert.deepEqual(
      spilledBeside("=GROUPBY(A1:A4,B1:B4,SUM,2)", [
        ["k", "v"],
        ["b", 1],
        ["a", 2],
        ["b", 3],
      ])[0],
      ["行フィールド 1", "値 1"],
    );
    assert.equal(formulaValue('=INDEX(PIVOTBY({"x";"y"},{"p";"q"},{1;2},SUM,2),1,2)'), "列フィールド 1");
  });
});
