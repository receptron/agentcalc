// A date written with its month by name and with its year, as Excel's VALUE reads it.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { monthNameDateSerial } from "../../src/engine/monthNameDate.ts";
import { serialOfWrittenDay } from "../../src/engine/writtenDateParts.ts";

const JAN_1_2026 = serialOfWrittenDay(2026, 1, 1);

describe("monthNameDateSerial", () => {
  it("reads the month name first with a comma and a space before the year", () => {
    ["Jan 1, 2026", "Jan1, 2026", "Jan 1 , 2026", "Jan 01,   2026", "January 1, 2026", "JAN 1, 2026", "Janu 1, 2026"].forEach((text) =>
      assert.equal(monthNameDateSerial(text), JAN_1_2026, text),
    );
    assert.equal(monthNameDateSerial("Jan 1, 29"), serialOfWrittenDay(2029, 1, 1));
    assert.equal(monthNameDateSerial("Sept 2, 30"), serialOfWrittenDay(1930, 9, 2));
  });

  it("reads the day first with spaces or hyphens", () => {
    ["1-Jan 2026", "1 Jan 2026", "1-Jan-2026", "1 - Jan - 2026", "01 January 2026"].forEach((text) =>
      assert.equal(monthNameDateSerial(text), JAN_1_2026, text),
    );
    assert.equal(monthNameDateSerial("1-Jan-24"), serialOfWrittenDay(2024, 1, 1));
    assert.equal(monthNameDateSerial("15 March 2024"), serialOfWrittenDay(2024, 3, 15));
  });

  it("is null without the comma, with a comma after a day first, or for a day the month lacks", () => {
    [
      "Jan 1 2026",
      "Jan 1,2026",
      "2 Jan, 2026",
      "1.Jan.2026",
      "Jan 32, 2026",
      "Feb 29, 2026",
      "Ja 1, 2026",
      "Jxn 1, 2026",
      "Jan 1, 202",
      "Jan 1, 20266",
      "Jan 1",
      "1 Jan",
      "Jan 1, 1899",
      "",
    ].forEach((text) => assert.equal(monthNameDateSerial(text), null, text));
  });
});
