// Elapsed time `[h]`, `[mm]`, `[ss]` (#282), in TEXT and in a cell's display.
// The generated check: `[h]:mm:ss` reads back as the serial's seconds. Rerun with ELAPSED_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseDatePattern, renderDatePattern } from "../../src/engine/textDateFormat.ts";
import { formatNumber, isDateFormat } from "../../src/engine/formatter.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const SECONDS_PER_DAY = 86400;

const rendered = (serial: number, code: string): string | null => {
  const tokens = parseDatePattern(code);
  return tokens ? renderDatePattern(serial, tokens) : null;
};

describe("elapsed units", () => {
  it("write the whole time in hours, minutes or seconds", () => {
    assert.equal(rendered(1.5, "[h]:mm"), "36:00");
    assert.equal(rendered(1.5, "[h]:mm:ss"), "36:00:00");
    assert.equal(rendered(0.0423, "[mm]:ss"), "60:55");
    assert.equal(rendered(0.0423, "[ss]"), "3655");
    assert.equal(rendered(0.25, "[hh]:mm"), "06:00");
  });

  it("read mm after [h] as minutes, and h:mm without brackets as the hour of the day", () => {
    assert.equal(rendered(2.75, '[h]"h" mm"m"'), "66h 00m");
    assert.equal(rendered(1.5, "h:mm"), "12:00");
  });

  it("decline any other bracket", () => {
    assert.equal(parseDatePattern("[>=1]h:mm"), null);
    assert.equal(parseDatePattern("[d]"), null);
    assert.equal(parseDatePattern("[h:mm"), null);
  });
});

describe("TEXT and the cell display", () => {
  it("TEXT writes elapsed time, and a negative time stays #VALUE!", () => {
    assert.equal(formulaValue('=TEXT(1.5,"[h]:mm:ss")'), "36:00:00");
    assert.equal(formulaValue('=TEXT(-0.5,"[h]:mm")'), "#VALUE!");
  });

  it("a cell's display writes elapsed time, and the code is a date code", () => {
    assert.equal(formatNumber(1.5, "[h]:mm:ss"), "36:00:00");
    assert.equal(isDateFormat("[h]:mm:ss"), true);
  });
});

const baseSeed = Number(process.env["ELAPSED_SEED"] ?? Date.now() % 1_000_000);

describe(`read back (seed ${baseSeed})`, () => {
  it("[h]:mm:ss is the serial's seconds", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 2000 }).forEach(() => {
      const seconds = Math.floor(random() * 1000 * SECONDS_PER_DAY);
      const [hours = 0, minutes = 0, rest = 0] = (rendered(seconds / SECONDS_PER_DAY, "[h]:mm:ss") ?? "").split(":").map(Number);
      assert.equal(hours * 3600 + minutes * 60 + rest, seconds, `seed ${baseSeed}: ${seconds}`);
      assert.ok(minutes < 60 && rest < 60, `seed ${baseSeed}: ${seconds}`);
    });
  });
});
