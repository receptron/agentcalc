// Run by test_cellChainDepth.ts in a process of its own: calculates one other sheet, then prints A1's value on a sheet
// of <argv[3]> cells each reading the next as the reading named <argv[2]> does.

import { chainedValue, LAST_VALUE, READINGS } from "./cellChains.ts";

const reading = READINGS[process.argv[2] ?? ""];
if (reading === undefined) throw new Error(`no reading named ${process.argv[2]}`);
chainedValue(1, (row) => `=A${row + 2}+1`);
process.stdout.write(String(chainedValue(Number(process.argv[3]), reading) === LAST_VALUE));
