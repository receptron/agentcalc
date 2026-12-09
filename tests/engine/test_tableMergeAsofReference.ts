// MERGEASOF against pandas itself, over the pairs of tables tests/tools/generate_table_merge_asof_reference.py
// drew: each direction, with and without by keys, ties and repeats on the on column, 1 beside "1" and
// blanks among the by keys, and the tables pandas refuses (#VALUE!). Every header and cell exactly, a
// blank where pandas has None.

import { pandasReference } from "./pandasReference.ts";
import { describeTwoTableReference, isTwoTableCase, type TwoTableCase } from "./twoTableReference.ts";

interface AsofCase extends TwoTableCase {
  on: string;
  rest: string;
}

const isAsofCase = (value: unknown): value is AsofCase =>
  isTwoTableCase(value) && "on" in value && typeof value.on === "string" && "rest" in value && typeof value.rest === "string";

describeTwoTableReference("MERGEASOF against pandas", "MERGEASOF", pandasReference("table-merge-asof-reference.json", isAsofCase), (each) =>
  each.rest === "" ? each.on : `${each.on},${each.rest}`,
);
