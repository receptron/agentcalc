// Slash dates with a long year that Excel refuses in both its en-US and ja-JP readings.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { refusesSlashDate } from "../../src/engine/slashDateRefusal.ts";

describe("refusesSlashDate", () => {
  it("refuses a first number past 12 in the month-first reading", () => {
    ["13/2/2026", "31/12/2023", "99/1/2026"].forEach((text) => assert.equal(refusesSlashDate(text, false), true, text));
    ["13/2/2026", "31/12/2023"].forEach((text) => assert.equal(refusesSlashDate(text, true), false, text));
  });

  it("refuses a long year below 1900 in either reading", () => {
    ["1/2/0026", "1/2/026", "1/2/1899"].forEach((text) => {
      assert.equal(refusesSlashDate(text, false), true, text);
      assert.equal(refusesSlashDate(text, true), true, text);
    });
  });

  it("leaves other slash dates, two-digit years and other text to the readers", () => {
    ["1/2/2026", "12/31/2023", "1/2/1900", "13/2/26", "31/12/23", "1/2", "2026/1/2", "13-2-2026", "13/2/2026 1:30", "", "a/b/cdef"].forEach((text) =>
      assert.equal(refusesSlashDate(text, false), false, text),
    );
  });
});
