// A clock time at the end of text, in milliseconds, as Excel's VALUE / DATEVALUE / TIMEVALUE read it:
// fields past their range, fractions of a second, `h:` and `m:ss.f`. Generated cases rerun with
// CLOCK_TEXT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { clockAtEnd } from "../../src/engine/clockText.ts";
import { seededRandom } from "./seededRandom.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const SEED = Number(process.env["CLOCK_TEXT_SEED"] ?? Date.now() % 100000);
const CASES = 2000;

const ms = (text: string): number | null => clockAtEnd(text)?.milliseconds ?? null;

describe("clockAtEnd", () => {
  it("reads h:mm, h:mm:ss, h AM and the text before the time", () => {
    assert.equal(ms("13:30"), 13 * HOUR + 30 * MINUTE);
    assert.equal(ms("6:30:15 PM"), 18 * HOUR + 30 * MINUTE + 15 * SECOND);
    assert.equal(ms("12 AM"), 0);
    assert.equal(ms("0 PM"), 12 * HOUR);
    assert.deepEqual(clockAtEnd("2026/1/1 1:30"), { milliseconds: HOUR + 30 * MINUTE, before: "2026/1/1" });
  });

  it("lets one field pass its range, up to a four-digit hour", () => {
    assert.equal(ms("25:00"), 25 * HOUR);
    assert.equal(ms("1:99"), HOUR + 99 * MINUTE);
    assert.equal(ms("12:30:60"), 12 * HOUR + 30 * MINUTE + 60 * SECOND);
    assert.equal(ms("9999:59"), 9999 * HOUR + 59 * MINUTE);
    assert.equal(ms("0100:0"), 100 * HOUR);
  });

  it("reads h: as an hour and m:ss.f as minutes and seconds", () => {
    assert.equal(ms("1:"), HOUR);
    assert.equal(ms("1:30.5"), 90.5 * SECOND);
  });

  it("reads h:mm.F:x with F as the seconds and their fraction, x left out", () => {
    assert.equal(ms("1:30.5:00"), HOUR + 30 * MINUTE + 5.5 * SECOND);
    assert.equal(ms("1:30.25:7"), HOUR + 30 * MINUTE + 25.25 * SECOND);
    assert.equal(ms("1:30.99:0100"), HOUR + 30 * MINUTE + 99.99 * SECOND);
    assert.equal(ms("1:30.5 : 00 -"), HOUR + 30 * MINUTE + 5.5 * SECOND);
    assert.equal(ms("1:30.5:00 PM"), 13 * HOUR + 30 * MINUTE + 5.5 * SECOND);
    assert.deepEqual(clockAtEnd("2026/1/1 1:30.5:00"), { milliseconds: HOUR + 30 * MINUTE + 5.5 * SECOND, before: "2026/1/1" });
    assert.deepEqual(clockAtEnd("2026/1/1 1:30.5 : 4 PM"), { milliseconds: 13 * HOUR + 30 * MINUTE + 5.5 * SECOND, before: "2026/1/1" });
  });

  it("is null for h:mm.F:x with a third field, no minutes, or F or x written long", () => {
    ["1:30:00.5:00", "1:.5:00", "1.5:00", "1:30.012:00", "1:30.123:00", "1:30.5:001", "1:30.5:", "99:99.5:00", "13:30.5:00 PM"].forEach((text) =>
      assert.equal(clockAtEnd(text), null, text),
    );
  });

  it("rounds a fraction of a second half up to the millisecond", () => {
    assert.equal(ms("1:30:00.0005"), HOUR + 30 * MINUTE + 1);
    assert.equal(ms("1:30:00.0004"), HOUR + 30 * MINUTE);
    assert.equal(ms("1:30:00.0035"), HOUR + 30 * MINUTE + 4);
    assert.equal(ms("23:59:59.9995"), 24 * HOUR);
  });
});

describe("clockAtEnd", () => {
  it("allows spaces around a colon and a trailing - without AM / PM", () => {
    assert.equal(ms("4 : 35"), 4 * HOUR + 35 * MINUTE);
    assert.equal(ms("1:30-"), HOUR + 30 * MINUTE);
    assert.equal(ms("1:30 -"), HOUR + 30 * MINUTE);
  });

  it("takes only a space before the time, not a tab", () => {
    assert.equal(clockAtEnd("2026/1/1\t1:30"), null);
    assert.equal(clockAtEnd("\t1:30"), null);
  });

  it("is null for two fields past their range, a field past it with AM / PM, or a short field written long", () => {
    ["99:99", "25:60", "12:60 PM", "13:00 PM", "10000:0", "001:30", "1:2:3:4", "1:30:00.5.", "6", "1:30PM", "1: PM", "1:30.5 PM", "6 PM -", ""].forEach(
      (text) => assert.equal(clockAtEnd(text), null, text),
    );
  });

  it(`agrees with the fields' arithmetic for generated times (seed ${SEED})`, () => {
    const random = seededRandom(SEED);
    const field = (limit: number): number => Math.floor(random() * limit);
    Array.from({ length: CASES }).forEach(() => {
      const [hour, minute, second] = [field(24), field(60), field(60)];
      const fraction = String(field(10000)).padStart(4, "0");
      const text = `${hour}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}.${fraction}`;
      const expected = hour * HOUR + minute * MINUTE + second * SECOND + Math.floor((Number(fraction) + 5) / 10);
      assert.equal(ms(text), expected, text);
      assert.equal(ms(`${hour + 24}:${minute}:${second}`), (hour + 24) * HOUR + minute * MINUTE + second * SECOND, text);
      assert.equal(ms(`${hour + 24}:${minute + 60}`), null, text);
    });
  });
});
