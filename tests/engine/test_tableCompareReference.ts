// TABLE.COMPARE against pandas itself, over the pairs of versions tests/tools/generate_table_compare_reference.py
// drew: rows added, removed, reordered and edited, columns added, removed and reordered, one or two keys,
// blanks, 1 beside "1", floating noise and repeated keys. Every cell exactly, a blank where pandas has
// None, #VALUE! where pandas' merge refuses a repeated key.

import { pandasReference } from "./pandasReference.ts";
import { describeTwoTableReference, isTwoTableCase, type TwoTableCase } from "./twoTableReference.ts";

interface CompareCase extends TwoTableCase {
  args: string;
}

const isCompareCase = (value: unknown): value is CompareCase => isTwoTableCase(value) && "args" in value && typeof value.args === "string";

describeTwoTableReference(
  "TABLE.COMPARE against pandas' merge indicator and compare",
  "TABLE.COMPARE",
  pandasReference("table-compare-reference.json", isCompareCase),
  (each) => each.args,
);
