// A pivot's Show Values As and date grouping against pandas (tests/tools/generate_pivot_options_reference.py):
// each case's pivot drawn over its source, its keys and cells compared, the totals row keyed null.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { calculatedP } from "./pivotWorkbook.ts";
import { closeToPandas, describeReference, isCellTable, pandasReference } from "./pandasReference.ts";
import { isRecord } from "../../src/engine/guards.ts";

type Expected = number | string | null;
/** A drawn cell, or null where the fixture writes a totals label as null. */
type Answer = CellValue | null;

interface OptionsCase {
  data: (string | number)[][];
  pivot: Record<string, unknown>;
  expected: Expected[][];
}

const isOptionsCase = (value: unknown): value is OptionsCase =>
  isRecord(value) && Array.isArray(value["data"]) && isRecord(value["pivot"]) && isCellTable(value["expected"]);

const reference = pandasReference("pivot-options-reference.json", isOptionsCase);

/** The drawn table as the fixture writes it: the column keys row (PIVOTBY) and the body, the totals' labels null. */
function asExpected(drawn: readonly (readonly CellValue[])[], withColumns: boolean): (readonly Answer[])[] {
  const unlabelled = (row: readonly CellValue[]): Answer[] => [null, ...row.slice(1)];
  const body = drawn.slice(withColumns ? 3 : 1);
  const totals = body.at(-1) ?? [];
  const keys = drawn[1] ?? [];
  const header = withColumns ? [[null, ...keys.slice(1, -1), null]] : [];
  return [...header, ...body.slice(0, -1), unlabelled(totals)];
}

const agrees = (actual: Answer | undefined, expected: Expected): boolean => {
  if (expected === null) return actual === null || actual === "";
  return typeof expected === "number" && typeof actual === "number" ? closeToPandas(actual, expected) : actual === expected;
};

describeReference(
  "pivot Show Values As and date groups against pandas",
  reference,
  (each) => JSON.stringify(each.pivot),
  (each) => {
    const pivot = { source: `Data!A1:D${each.data.length}`, at: "A1", ...each.pivot };
    const drawn = calculatedP({ data: each.data, pivots: [pivot] });
    const withColumns = Array.isArray(each.pivot["columns"]) && each.pivot["columns"].length > 0;
    const answers = asExpected(drawn, withColumns);
    assert.equal(answers.length, each.expected.length, JSON.stringify(drawn));
    each.expected.forEach((row, r) => assert.equal(answers[r]?.length, row.length, `row ${r} of ${JSON.stringify(drawn)}`));
    each.expected.forEach((row, r) =>
      row.forEach((cell, c) =>
        assert.ok(agrees(answers[r]?.[c], cell), `row ${r}, column ${c}: ${String(answers[r]?.[c])} vs ${String(cell)} in ${JSON.stringify(drawn)}`),
      ),
    );
  },
);
