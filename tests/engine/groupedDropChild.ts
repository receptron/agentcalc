// Run by test_deepGrouping.ts in a process with a small stack: prints the formula `ROWS(<A1 in <argv> pairs>:A2)`
// with its brackets dropped.

import { withRangeOperandBracketsDropped } from "../../src/engine/rangeOperandBrackets.ts";

const pairs = Number(process.argv[2]);
process.stdout.write(withRangeOperandBracketsDropped(`ROWS(${"(".repeat(pairs)}A1${")".repeat(pairs)}:A2)`));
