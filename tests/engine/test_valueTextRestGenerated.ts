// Generated checks of three readings of VALUE's text (#999): `h:mm.F:x` reads as `h:mm:F.F`, a time
// closed by `-` and a date after it read as with a blank between them (a month and day joined by `-`
// as one joined by `/`), and other scripts' digits read as ASCII ones. Rerun with VALUE_TEXT_REST_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { clockAtEnd } from "../../src/engine/clockText.ts";
import { dateTimeValueOf, readingNow } from "../../src/engine/timeText.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["VALUE_TEXT_REST_SEED"] ?? Date.now() % 100000);
const CASES = 2000;
const ENGINE_CASES = 150;
const READING = readingNow(false, new Date(Date.UTC(2026, 0, 1)));
const SCRIPT_ZEROS = [0x0660, 0x0e50];
const ETHIOPIC_ONE = 0x1369;

const below = (random: Random, limit: number): number => Math.floor(random() * limit);
const padded = (random: Random, limit: number): string => {
  const value = String(below(random, limit));
  return random() < 0.5 ? value : value.padStart(2, "0");
};
const ignoredField = (random: Random): string => pick(random, [padded(random, 100), String(below(random, 10000)), `0${below(random, 100)}`]);
const meridiem = (random: Random): string => pick(random, ["", "", " PM", " am", " -"]);

const timeText = (random: Random): string =>
  pick(random, [
    `${below(random, 30)}:${padded(random, 100)}`,
    `${below(random, 24)}:${padded(random, 60)}:${padded(random, 60)}`,
    `${below(random, 24)}:${padded(random, 60)}:${padded(random, 60)}.${below(random, 10000)}`,
    `${below(random, 60)}:${padded(random, 60)}.${below(random, 100)}`,
    `${below(random, 13)} ${pick(random, ["AM", "pm", "P"])}`,
    `${below(random, 30)}:`,
  ]);

/** `digits` written in Arabic-Indic or Thai digits, or Ethiopic ones where no zero stands. */
function scriptDigits(random: Random, digits: string): string {
  const zero = /0/.test(digits) ? pick(random, SCRIPT_ZEROS) : pick(random, [...SCRIPT_ZEROS, ETHIOPIC_ONE - 1]);
  return Array.from(digits, (digit) => (/\d/.test(digit) ? String.fromCodePoint(zero + Number(digit)) : digit)).join("");
}

describe(`VALUE's text, generated (seed ${SEED})`, () => {
  it("reads h:mm.F:x as h:mm:F.F whenever x is a written field", () => {
    const random = seededRandom(SEED);
    Array.from({ length: CASES }).forEach(() => {
      const [hour, minute, seconds, ignored, marker] = [below(random, 30), padded(random, 100), padded(random, 100), ignoredField(random), meridiem(random)];
      const text = `${hour}:${minute}.${seconds}:${ignored}${marker}`;
      const written = ignored.length <= 2 || Number(ignored) >= 100;
      const expected = written ? (clockAtEnd(`${hour}:${minute}:${seconds}.${seconds}${marker}`)?.milliseconds ?? null) : null;
      assert.equal(clockAtEnd(text)?.milliseconds ?? null, expected, text);
    });
  });

  it("reads a date right after a time's closing - as after a blank", () => {
    const random = seededRandom(SEED + 1);
    Array.from({ length: CASES }).forEach(() => {
      const [time, month, day] = [timeText(random), 1 + below(random, 13), 1 + below(random, 32)];
      const spaced = dateTimeValueOf(`${time} ${month}/${day}`, READING);
      const closed = /(?:AM|pm|P)$/.test(time) ? null : spaced;
      [`${time}-${month}-${day}`, `${time}-${month}/${day}`, `${time} ${month}-${day}`].forEach((text) => {
        const expected = text.startsWith(`${time} `) ? spaced : closed;
        assert.equal(dateTimeValueOf(text, READING), expected, text);
      });
    });
  });

  it("reads other scripts' digits in VALUE as ASCII digits", () => {
    const random = seededRandom(SEED + 2);
    Array.from({ length: ENGINE_CASES }).forEach(() => {
      const ascii = pick(random, [
        String(below(random, 100000)),
        `${below(random, 1000)}.${below(random, 100)}`,
        `${below(random, 24)}:${padded(random, 60)}`,
        `-${below(random, 100)}%`,
      ]);
      const text = scriptDigits(random, ascii);
      assert.equal(formulaValue(`=VALUE("${text}")`), formulaValue(`=VALUE("${ascii}")`), text);
    });
  });
});
