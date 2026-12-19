// CWT against pywt.cwt over the cases tests/tools/generate_cwt_reference.py drew.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { describeReference, pandasReference } from "./pandasReference.ts";

const TOLERANCE = 1e-10;

interface CwtCase {
  x: number[];
  args: { scales: number[]; wavelet: string; sampling_period: number | null };
  [key: string]: unknown;
}

const isNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((item) => typeof item === "number");
const isArgs = (value: unknown): value is CwtCase["args"] =>
  typeof value === "object" && value !== null && "scales" in value && isNumberList(value.scales) && "wavelet" in value && typeof value.wavelet === "string";
const isCwtCase = (value: unknown): value is CwtCase =>
  typeof value === "object" && value !== null && "x" in value && isNumberList(value.x) && "args" in value && isArgs(value.args);
const gridOf = (value: unknown): number[][] => (Array.isArray(value) ? value.map((row) => (isNumberList(row) ? row : [])) : []);

function formulaOf({ x, args }: CwtCase): string {
  const period = args.sampling_period === null ? "" : `,${args.sampling_period}`;
  return `=CWT(A1:A${x.length},{${args.scales.join(",")}},"${args.wavelet}"${period})`;
}

const close = (actual: CellValue | undefined, expected: number, scale: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= TOLERANCE * Math.max(1, scale, Math.abs(expected));

function check(each: CwtCase): void {
  const answer = spilledBeside(
    formulaOf(each),
    each.x.map((value) => [value]),
  );
  if (typeof each["error"] === "string") return assert.deepEqual(answer, [[each["error"]]]);
  const frequencies = isNumberList(each["frequencies"]) ? each["frequencies"] : [];
  const coefficients = gridOf(each["coefficients"]);
  assert.equal(answer.length, coefficients.length);
  coefficients.forEach((row, r) => {
    const scale = Math.max(...row.map(Math.abs));
    assert.ok(close(answer[r]?.[0], frequencies[r] ?? Number.NaN, 0), `frequency ${r}`);
    assert.equal(answer[r]?.length, row.length + 1);
    row.forEach((expected, c) => assert.ok(close(answer[r]?.[c + 1], expected, scale), `scale ${r}, point ${c}: ${String(answer[r]?.[c + 1])} vs ${expected}`));
  });
}

const nameOf = (each: CwtCase): string => `${formulaOf(each).slice(0, 80)} over ${each.x.length} values`;

describeReference("CWT against pywt.cwt", pandasReference("cwt-reference.json", isCwtCase), nameOf, check);
