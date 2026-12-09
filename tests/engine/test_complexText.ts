// Complex text read as Excel's IM* functions read it (complexText.ts): each part as VALUE reads text,
// spaces around a part, a percentage or a date included, and the imaginary size with its own sign.
// The generated checks write a complex number in every spacing and sign form and read it back.
// Rerun with COMPLEX_TEXT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseComplex } from "../../src/engine/functions/complexText.ts";
import { valueOfText } from "../../src/engine/numericCoercion.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const READING = { preferDDMMYYYY: false, currentYear: 2026 };
const reader = (text: string): number | null => valueOfText(text, READING);

/** `text` read: its parts and suffix, or null. */
const read = (text: string): readonly [number, number, string | null] | null => {
  const parsed = parseComplex(text, reader);
  return parsed === null ? null : [parsed.value.re, parsed.value.im, parsed.suffix];
};

describe("complex text, read as Excel reads it", () => {
  it("reads spaces around a part, a percentage, a date and a signed size, as Excel's recorded answers do", () => {
    assert.deepEqual(read(" 3+4i"), [3, 4, "i"]);
    assert.deepEqual(read("3 + 4i"), [3, 4, "i"]);
    assert.deepEqual(read("3+4 i"), [3, 4, "i"]);
    assert.deepEqual(read("3%+4i"), [0.03, 4, "i"]);
    // 1/2 is 2 January of the reading's year, serial 46024 in 2026.
    assert.deepEqual(read("1/2+i"), [46024, 1, "i"]);
    assert.deepEqual(read("3+-4i"), [3, -4, "i"]);
    assert.deepEqual(read("3--4i"), [3, 4, "i"]);
    assert.deepEqual(read("3-+4j"), [3, -4, "j"]);
  });

  it("keeps the forms read before", () => {
    assert.deepEqual(read("1e-3-2e2j"), [0.001, -200, "j"]);
    assert.deepEqual(read("1e+5i"), [0, 100000, "i"]);
    assert.deepEqual(read("-j"), [0, -1, "j"]);
    assert.deepEqual(read("+3+i"), [3, 1, "i"]);
    assert.deepEqual(read("7"), [7, 0, null]);
  });

  it("refuses text whose parts VALUE does not read, an upper-case suffix or one not at the end", () => {
    ["3+4I", "3+i4", "i3", "1+2i+3", "3+4ij", "++3i", "e5i", "abc", "3+4", "1e-320i", "1e999i", "", "x+i", "3+xi"].forEach((text) =>
      assert.equal(read(text), null, text),
    );
  });

  it("answers the reader's number for each part, so the reading follows VALUE's", () => {
    const parsed = parseComplex("a+bj", (text) => (text === "a" ? 2 : text === "b" ? 5 : null));
    assert.deepEqual(parsed, { value: { re: 2, im: 5 }, suffix: "j" });
    assert.equal(
      parseComplex("1+i", () => Number.POSITIVE_INFINITY),
      null,
    );
  });
});

const baseSeed = Number(process.env["COMPLEX_TEXT_SEED"] ?? Date.now() % 1_000_000);
const GENERATED = 2000;
const MAX_DIGITS = 15;
const EXPONENT_SPREAD = 20;

/** A number written with at most 15 significant digits, which VALUE reads exactly. */
const randomNumberText = (random: Random): string => {
  const mantissa = (random() - 0.5) * 10 ** Math.ceil(random() * MAX_DIGITS);
  const scaled = mantissa * 10 ** (Math.floor(random() * EXPONENT_SPREAD) - EXPONENT_SPREAD / 2);
  return String(Number(scaled.toPrecision(1 + Math.floor(random() * MAX_DIGITS))));
};

const SPACES = ["", " ", "  "];
const signOf = (sign: string): number => (sign === "-" ? -1 : 1);

interface Written {
  text: string;
  re: number;
  im: number;
  suffix: "i" | "j";
}

/** A complex number written with spaces around its parts and a sign on the operator and the size. */
function randomWritten(random: Random): Written {
  const [re, size] = [randomNumberText(random), pick(random, ["", "", randomNumberText(random).replace(/^-/, "")])];
  const [operator, sizeSign, suffix] = [pick(random, ["+", "-"]), pick(random, ["", "+", "-"]), pick(random, ["i", "j"] as const)];
  const space = (): string => pick(random, SPACES);
  const text = `${space()}${re}${space()}${operator}${space()}${sizeSign}${size}${space()}${suffix}`;
  return { text, re: Number(re), im: signOf(operator) * signOf(sizeSign) * (size === "" ? 1 : Number(size)), suffix };
}

describe(`complex text on generated numbers (seed ${baseSeed})`, () => {
  const random = seededRandom(baseSeed);
  const cases = Array.from({ length: GENERATED }, () => randomWritten(random));

  it("reads every spacing and sign form back to the number written", () => {
    cases.forEach(({ text, re, im, suffix }) => assert.deepEqual(read(text), [re, im, suffix], `seed ${baseSeed}: ${JSON.stringify(text)}`));
  });

  it("reads a real part written as a percentage as a hundredth of it", () => {
    cases.forEach(({ re }) => {
      const [percent] = read(`${re}%+i`) ?? [Number.NaN];
      assert.ok(Math.abs(percent - re / 100) <= Number.EPSILON * Math.abs(re), `seed ${baseSeed}: ${re}% read as ${percent}`);
    });
  });

  it("reads a real number alone, spaces around it allowed, with no suffix", () => {
    cases.forEach(({ re }) => assert.deepEqual(read(` ${re} `), [re, 0, null], `seed ${baseSeed}: ${re}`));
  });
});
