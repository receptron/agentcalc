// Run by test_subtotalOversized.ts in a process of its own, without the JIT: prints the values of A1 and of the last of
// <argv[2]> cells each reading the next, the last taking AGGREGATE over a whole row of errors and ones alternating.

import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { SheetData } from "../../src/engine/types.ts";

const COLUMNS = 16384;
const cells = Number(process.argv[2]);
const row: SheetData = { name: "S", data: [Array.from({ length: COLUMNS }, (_, index) => (index % 2 === 1 ? { v: 1 } : { v: "=1/0" }))] };
const chain: SheetData = {
  name: "F",
  data: Array.from({ length: cells + 1 }, (_, index) => [{ v: index === cells ? "=AGGREGATE(14,6,S!A1:XFD1,1)" : `=A${index + 2}+0` }]),
};
const values = new SpreadsheetEngine().calculateWorkbook([row, chain]).find((sheet) => sheet.name === "F")?.data ?? [];
process.stdout.write(JSON.stringify([values[0]?.[0], values[cells]?.[0]]));
