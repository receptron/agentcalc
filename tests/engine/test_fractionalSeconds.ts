// Fractions of a second in date and time codes (#464): `ss.00`, `h:mm:ss.000`, `[ss].0`, in TEXT
// and in a cell's display. The generated check: a time shown as `h:mm:ss.000` reads back as the
// serial's time rounded to the millisecond. Rerun with FRACTION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isRenderableSerial, parseDatePattern, renderDatePattern } from "../../src/engine/textDateFormat.ts";
import { formatNumber } from "../../src/engine/formatter.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const SECONDS_PER_DAY = 86400;
const MS_PER_SECOND = 1000;
const MS_PER_DAY = SECONDS_PER_DAY * MS_PER_SECOND;
const LAST_SERIAL = 2958465;

const rendered = (serial: number, code: string): string | null => {
  const tokens = parseDatePattern(code);
  return tokens ? renderDatePattern(serial, tokens) : null;
};

const seconds = (count: number): number => count / SECONDS_PER_DAY;

describe("a fraction of a second", () => {
  it("is shown after s, ss and [ss], to one, two or three digits", () => {
    assert.equal(rendered(seconds(1.5), "ss.000"), "01.500");
    assert.equal(rendered(seconds(1.5), "s.0"), "1.5");
    assert.equal(rendered(seconds(1.25), "[ss].00"), "01.25");
    assert.equal(rendered(seconds(61.25), "[ss].00"), "61.25");
    assert.equal(rendered(seconds(1.25), "[h]:mm:ss.00"), "0:00:01.25");
    assert.equal(rendered(0.5 + seconds(1.234), "hh:mm:ss.0"), "12:00:01.2");
  });

  it("is rounded once, and the rounding carries into the seconds, minutes, hours and day", () => {
    assert.equal(rendered(seconds(59.999), "ss.00"), "00.00");
    assert.equal(rendered(seconds(59.999), "mm:ss.00"), "01:00.00");
    assert.equal(rendered(seconds(59.999), "mm:ss.000"), "00:59.999");
    assert.equal(rendered(45000 - seconds(0.0004), "yyyy-mm-dd hh:mm:ss.000"), "2023-03-15 00:00:00.000");
    assert.equal(rendered(1 - seconds(0.0004), "[h]:mm:ss.000"), "24:00:00.000");
  });

  it("goes with AM/PM, read from the rounded time", () => {
    assert.equal(rendered(0.75 + seconds(1.5), "h:mm:ss.0 AM/PM"), "6:00:01.5 PM");
    assert.equal(rendered(0.5 - seconds(0.01), "h:mm:ss.0 AM/PM"), "12:00:00.0 PM");
  });

  it("is a code of three digits at most, and a . elsewhere stays text", () => {
    assert.equal(parseDatePattern("ss.0000"), null);
    assert.equal(parseDatePattern("h:mm.0"), null);
    assert.equal(rendered(seconds(2.25), "ss."), "02.");
    assert.equal(rendered(seconds(1.5), 'ss"."0'), null);
  });

  it("decides whether the last day is shown at its own precision", () => {
    const lastMoment = LAST_SERIAL + 1 - seconds(0.04);
    const tokens = parseDatePattern("ss.00");
    assert.ok(tokens);
    assert.equal(isRenderableSerial(lastMoment, tokens), true);
    assert.equal(isRenderableSerial(lastMoment), false);
    assert.equal(renderDatePattern(lastMoment, tokens), "59.96");
  });
});

describe("TEXT and the cell display", () => {
  it("TEXT writes the issue's codes as Excel does", () => {
    assert.equal(formulaValue('=TEXT(45000.5,"h:mm:ss.000")'), "12:00:00.000");
    assert.equal(formulaValue('=TEXT(0.5,"hh:mm:ss.00")'), "12:00:00.00");
    assert.equal(formulaValue('=TEXT(0.5,"mm:ss.0")'), "00:00.0");
    assert.equal(formulaValue('=TEXT(1.5/86400,"ss.000")'), "01.500");
    assert.equal(formulaValue('=TEXT(1.25/86400,"[h]:mm:ss.00")'), "0:00:01.25");
  });

  it("a cell's display shows the fraction, where it wrote .00 as text", () => {
    assert.equal(formatNumber(0.5 + seconds(1.5), "h:mm:ss.00"), "12:00:01.50");
    assert.equal(formatNumber(seconds(1.25), "[ss].00"), "01.25");
  });
});

const baseSeed = Number(process.env["FRACTION_SEED"] ?? Date.now() % 1_000_000);

/** The milliseconds of the day `h:mm:ss.000` writes. */
const readBack = (shown: string): number => {
  const [hours = "", minutes = "", rest = ""] = shown.split(":");
  const [whole = "", fraction = ""] = rest.split(".");
  return ((Number(hours) * 60 + Number(minutes)) * 60 + Number(whole)) * MS_PER_SECOND + Number(fraction);
};

describe(`h:mm:ss.000 reads back as the time rounded to the millisecond (seed ${baseSeed})`, () => {
  it("for generated serials", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 2000 }).forEach(() => {
      const serial = Math.floor(random() * 60000) + random();
      const expected = Math.round((serial - Math.floor(serial)) * MS_PER_DAY) % MS_PER_DAY;
      const shown = rendered(serial, "h:mm:ss.000") ?? "";
      assert.equal(readBack(shown), expected, `seed ${baseSeed}: ${serial} shown as ${shown}`);
    });
  });
});

/** The seconds `[h]:mm:ss` or `h:mm:ss` writes, a fraction included. */
const secondsWritten = (shown: string): number => {
  const [hours = "", minutes = "", rest = ""] = shown.split(":");
  return (Number(hours) * 60 + Number(minutes)) * 60 + Number(rest);
};

const PRECISIONS = ["", ".0", ".00", ".000"];

/** The day the clock shown for `serial` belongs to: the next one when rounding carried it past midnight. */
const clockDay = (serial: number, clockSeconds: number): number => {
  const day = Math.floor(serial);
  const unroundedSeconds = (serial - day) * SECONDS_PER_DAY;
  return unroundedSeconds - clockSeconds > SECONDS_PER_DAY / 2 ? day + 1 : day;
};

/** Asserts `[h]:mm:ss<fraction>` writes the clock's day plus the clock, to within half its last digit. */
const assertElapsedMatchesClock = (serial: number, fraction: string, context: string): void => {
  const scale = 10 ** Math.max(fraction.length - 1, 0);
  const elapsed = rendered(serial, `[h]:mm:ss${fraction}`) ?? "";
  const clock = rendered(serial, `h:mm:ss${fraction}`) ?? "";
  const expected = clockDay(serial, secondsWritten(clock)) * SECONDS_PER_DAY + secondsWritten(clock);
  assert.ok(Math.abs(secondsWritten(elapsed) - expected) < 1 / (2 * scale), `${context}: ${serial} as ${elapsed} beside ${clock}`);
};

describe(`an elapsed unit agrees with the time of day beside it (seed ${baseSeed})`, () => {
  it("for serials near a rounding half, at every precision", () => {
    const random = seededRandom(baseSeed);
    PRECISIONS.forEach((fraction) => {
      const scale = 10 ** Math.max(fraction.length - 1, 0);
      Array.from({ length: 2000 }).forEach(() => {
        const days = Math.floor(random() * LAST_SERIAL);
        const serial = days + (Math.floor(random() * SECONDS_PER_DAY * scale) + 0.5) / scale / SECONDS_PER_DAY;
        assertElapsedMatchesClock(serial, fraction, `seed ${baseSeed}`);
      });
    });
  });

  it("counts the day a rounding carries the clock into", () => {
    const carried = 537061.999994213;
    assert.equal(rendered(carried, "[h]:mm:ss"), "12889488:00:00");
    assert.equal(rendered(carried, "h:mm:ss"), "0:00:00");
    PRECISIONS.forEach((fraction) => assertElapsedMatchesClock(carried, fraction, "seed 533815"));
  });

  it("pins the hour main wrote one ahead", () => {
    assert.equal(formulaValue('=TEXT(1+3599.5/86400,"[h]:mm:ss")'), "24:59:59");
    assert.equal(formulaValue('=TEXT(1+3599.995/86400,"[h]:mm:ss.00")'), "24:59:59.99");
  });
});
