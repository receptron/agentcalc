import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readPivotTables } from "../../src/engine/pivotTables.ts";
import type { PivotTable } from "../../src/engine/pivotSpec.ts";
import { pivotFormula, qualifiedSource, trimmedSource } from "../../src/engine/pivotFormula.ts";

const pivotOf = (raw: Record<string, unknown>): PivotTable => {
  const [pivot] = readPivotTables([{ source: "A1:E9", at: "H1", rows: ["Region"], values: ["Sales"], ...raw }]).pivots;
  assert.ok(pivot);
  return pivot;
};

describe("pivotFormula", () => {
  it("draws a pivot with column fields as PIVOTBY: headers shown, a subtotal for every field but the last", () => {
    const formula = pivotFormula(
      pivotOf({ source: "Data!A1:E9", rows: ["Region", "Product"], columns: ["Quarter"], values: [{ field: "Sales", function: "AVERAGE" }] }),
      "P",
    );
    assert.equal(
      formula,
      "=LET(pivot_source,TRIMRANGE(Data!A1:E9),pivot_header,TAKE(pivot_source,1),pivot_kept,ROWS(pivot_source)-1," +
        'IF(IFERROR(AND(pivot_kept=0,ISNUMBER(XMATCH({"Region","Product","Quarter","Sales"},pivot_header,0))),FALSE),' +
        'VSTACK(HSTACK("","",INDEX(pivot_header,1,XMATCH("Quarter",pivot_header,0))),HSTACK("","","合計"),' +
        'HSTACK(INDEX(pivot_header,1,XMATCH("Region",pivot_header,0)),INDEX(pivot_header,1,XMATCH("Product",pivot_header,0)),INDEX(pivot_header,1,XMATCH("Sales",pivot_header,0))),HSTACK("総計","","")),' +
        'PIVOTBY(CHOOSECOLS(pivot_source,XMATCH({"Region","Product"},pivot_header,0)),' +
        'CHOOSECOLS(pivot_source,XMATCH({"Quarter"},pivot_header,0)),CHOOSECOLS(pivot_source,XMATCH({"Sales"},pivot_header,0)),AVERAGE,3,2,,1)))',
    );
  });

  it("draws a pivot without column fields as GROUPBY", () => {
    const formula = pivotFormula(pivotOf({ values: ["Sales", "Qty"] }), "Sheet1");
    assert.equal(
      formula,
      "=LET(pivot_source,TRIMRANGE(Sheet1!A1:E9),pivot_header,TAKE(pivot_source,1),pivot_kept,ROWS(pivot_source)-1," +
        'IF(IFERROR(AND(pivot_kept=0,ISNUMBER(XMATCH({"Region","Sales","Qty"},pivot_header,0))),FALSE),' +
        'VSTACK(HSTACK(INDEX(pivot_header,1,XMATCH("Region",pivot_header,0)),INDEX(pivot_header,1,XMATCH("Sales",pivot_header,0)),INDEX(pivot_header,1,XMATCH("Qty",pivot_header,0))),HSTACK("合計","","")),' +
        'GROUPBY(CHOOSECOLS(pivot_source,XMATCH({"Region"},pivot_header,0)),CHOOSECOLS(pivot_source,XMATCH({"Sales","Qty"},pivot_header,0)),SUM,3,1)))',
    );
  });

  it("counts the rows every report filter keeps, past the header, for the empty pivot's shell", () => {
    const formula = pivotFormula(pivotOf({ filters: [{ field: "Month", items: ["May"] }, { field: "Year" }] }), "P");
    assert.ok(
      formula.includes(
        'pivot_kept,IF(ROWS(pivot_source)=1,0,SUM((ISNUMBER(XMATCH(CHOOSECOLS(DROP(pivot_source,1),XMATCH("Month",pivot_header,0)),{"May"},0)))*1))',
      ),
    );
    assert.ok(formula.includes('XMATCH({"Region","Sales","Month"},pivot_header,0)'), "a filter keeping every item is not read, so its field need not be named");
  });

  it("writes a field name's quotes doubled, and names the pivot's own sheet in quotes when it needs them", () => {
    const pivot = pivotOf({ rows: ['Say "hi"'] });
    assert.ok(pivotFormula(pivot, "My Sheet").includes('XMATCH({"Say ""hi"""}'));
    assert.equal(qualifiedSource(pivot, "My Sheet"), "'My Sheet'!A1:E9");
    assert.equal(trimmedSource(pivot, "O'Brien"), "TRIMRANGE('O''Brien'!A1:E9)");
    assert.equal(qualifiedSource(pivotOf({ source: "'Raw data'!B2:C3" }), "P"), "'Raw data'!B2:C3");
  });
});
