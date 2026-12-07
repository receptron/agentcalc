// The B functions' byte widths, Mac Excel 365 ja-JP's: every BMP code point against formulon's sweep of
// LENB (fixtures/lenb-widths-mac-ja.json), and every recorded B-function case over non-ASCII text.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { characterBytes } from "../../src/engine/byteText.ts";
import { MAC_JA_LENB_TOGGLES } from "../../src/engine/lenbWidths.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

type Run = [number, number, number];
const isRun = (value: unknown): value is Run => Array.isArray(value) && value.length === 3 && value.every((each) => typeof each === "number");
const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/lenb-widths-mac-ja.json", import.meta.url), "utf8"));
const runs: Run[] = typeof parsed === "object" && parsed !== null && "runs" in parsed && Array.isArray(parsed.runs) ? parsed.runs.filter(isRun) : [];
const NOT_PRODUCED = -1;
const LAST_BMP = 0xffff;

const codePoints = ([first, last]: Run): number[] => Array.from({ length: last - first + 1 }, (_, offset) => first + offset);

describe("Mac ja-JP's LENB widths", () => {
  it("the sweep is read whole", () => {
    assert.equal(runs.length > 0, true);
    assert.equal(runs.at(-1)?.[1], LAST_BMP);
  });

  it("the toggles rise inside the BMP", () => {
    MAC_JA_LENB_TOGGLES.forEach((toggle, index) => {
      assert.equal(toggle > (MAC_JA_LENB_TOGGLES[index - 1] ?? 0) && toggle <= LAST_BMP, true, toggle.toString(16));
    });
  });

  it("every code point Excel produces counts the bytes the sweep records", () => {
    runs
      .filter(([, , width]) => width !== NOT_PRODUCED)
      .forEach((run) => codePoints(run).forEach((codePoint) => assert.equal(characterBytes(String.fromCodePoint(codePoint)), run[2], codePoint.toString(16))));
  });
});

describe("B functions against Excel's recorded Mac ja-JP answers", () => {
  recordedCases("byte-text-mac-ja-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
