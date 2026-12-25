// Run by test_percentRunsOnRanges.ts in a process it can stop: prints the chain `(…((A1):A2)…):A2`, nested <argv[2]>
// levels deep and followed by two `%`, written as divisions.

import { percentAsDivision } from "../../src/engine/percentOperator.ts";

const depth = Number(process.argv[2]);
const nested = Array.from({ length: depth }).reduce<string>((inner) => `(${inner}):A2`, "A1");
process.stdout.write(percentAsDivision(`${nested}%%`));
