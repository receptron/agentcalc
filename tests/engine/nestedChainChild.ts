// Run by test_rangeOperandBrackets.ts in a process it can stop: prints the chain `(…((<innermost>):B2)…):B2`, nested
// <argv[2]> levels deep, with its brackets dropped.

import { withRangeOperandBracketsDropped } from "../../src/engine/rangeOperandBrackets.ts";

const depth = Number(process.argv[2]);
const innermost = process.argv[3] ?? "A1";
const nested = Array.from({ length: depth }).reduce<string>((inner) => `(${inner}):B2`, innermost);
process.stdout.write(withRangeOperandBracketsDropped(nested));
