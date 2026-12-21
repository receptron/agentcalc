import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { numberMinus, type SignedNumber } from "../../src/engine/roundedZeroMinus.ts";

const negative = (writtenDigits: string, extra: Partial<SignedNumber> = {}): SignedNumber => ({
  showsMinus: true,
  writtenDigits,
  signsZeroDigits: false,
  hasNoDigits: false,
  ...extra,
});

describe("numberMinus: a negative whose digits are not all zero", () => {
  ["1", "0.01", "1,235", "0.33", "2.70E-18", "0 1/8"].forEach((digits) => {
    it(`writes the minus before ${digits} in both modes`, () => {
      assert.equal(numberMinus(negative(digits), "kept"), "-");
      assert.equal(numberMinus(negative(digits), "dropped"), "-");
    });
  });
});

describe("numberMinus: a negative written as zeros only", () => {
  ["0", "0.00", "0.00%", "00-00-00-00", ".00 Millions!", "0    "].forEach((digits) => {
    it(`keeps the minus before ${JSON.stringify(digits)} for the display, drops it for TEXT`, () => {
      assert.equal(numberMinus(negative(digits), "kept"), "-");
      assert.equal(numberMinus(negative(digits), "dropped"), "");
    });
  });
});

describe("numberMinus: a negative written with no digit at all", () => {
  ["", "I%", "$"].forEach((digits) => {
    it(`keeps the minus before ${JSON.stringify(digits)} in both modes`, () => {
      assert.equal(numberMinus(negative(digits), "kept"), "-");
      assert.equal(numberMinus(negative(digits), "dropped"), "-");
    });
  });
});

describe("numberMinus: a subnormal negative, which has no digits to write", () => {
  it("drops the minus where its digits are plain, in both modes", () => {
    assert.equal(numberMinus(negative("0.000", { hasNoDigits: true }), "kept"), "");
    assert.equal(numberMinus(negative("0.000", { hasNoDigits: true }), "dropped"), "");
  });

  it("keeps it where its form signs zero digits (-0.00E-01, -0    ), in both modes", () => {
    const signed = negative("0.00E-01", { hasNoDigits: true, signsZeroDigits: true });
    assert.equal(numberMinus(signed, "kept"), "-");
    assert.equal(numberMinus(signed, "dropped"), "-");
  });
});

describe("numberMinus: a number that shows no minus", () => {
  it("writes none for a positive or a negative in its own section, whatever its digits", () => {
    [negative("1", { showsMinus: false }), negative("0", { showsMinus: false }), negative("0.00E-01", { showsMinus: false, signsZeroDigits: true })].forEach(
      (number) => {
        assert.equal(numberMinus(number, "kept"), "");
        assert.equal(numberMinus(number, "dropped"), "");
      },
    );
  });
});
