// `^` answers as POWER does: a negative base under a fractional exponent, 0^0 and an
// overflow are #NUM!, 0 under a negative exponent #DIV/0!. The whole result used to be
// read alone, so every non-finite one came back #DIV/0!, and a NaN inside a comparison
// was just FALSE.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { POWER_CALL, powerOperator, withoutPowerCalls } from "../../src/engine/powerOperator.ts";
import { isFormulaError } from "../../src/engine/formulaError.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";

const thrownCode = (run: () => unknown): string | undefined => {
  try {
    run();
  } catch (error) {
    return isFormulaError(error) ? error.display : "not a formula error";
  }
  return undefined;
};

describe("powerOperator", () => {
  it("raises the base to the exponent", () => {
    assert.equal(powerOperator(2)(10), 1024);
    assert.equal(powerOperator(-2)(3), -8);
    assert.equal(powerOperator(4)(0.5), 2);
    assert.equal(powerOperator(10)(-400), 0);
    assert.equal(powerOperator("3")(true), 3);
  });

  it("throws POWER's error where there is no real, finite answer", () => {
    assert.equal(
      thrownCode(() => powerOperator(-2)(0.5)),
      "#NUM!",
    );
    assert.equal(
      thrownCode(() => powerOperator(10)(400)),
      "#NUM!",
    );
    assert.equal(
      thrownCode(() => powerOperator(0)(0)),
      "#NUM!",
    );
    assert.equal(
      thrownCode(() => powerOperator(0)(-1)),
      "#DIV/0!",
    );
    assert.equal(
      thrownCode(() => powerOperator("x")(2)),
      "#NUM!",
    );
  });
});

describe("withoutPowerCalls", () => {
  it("takes out the name of each power call only", () => {
    assert.equal(withoutPowerCalls(`${POWER_CALL}(${POWER_CALL}(2)(3))(2)`), "((2)(3))(2)");
    assert.equal(withoutPowerCalls(`a${POWER_CALL}(2)`), `a${POWER_CALL}(2)`);
    assert.equal(withoutPowerCalls(`${POWER_CALL}+1`), `${POWER_CALL}+1`);
    assert.equal(withoutPowerCalls(""), "");
  });
});

describe("^ through the engine", () => {
  it("answers #NUM! where POWER does", () => {
    assert.equal(formulaValue("=(-2)^0.5"), "#NUM!");
    assert.equal(formulaValue("=10^400"), "#NUM!");
    assert.equal(formulaValue("=0^0"), "#NUM!");
    assert.equal(formulaValue("=POWER(-2,0.5)"), "#NUM!");
  });

  it("keeps #DIV/0! for a division and for 0 under a negative exponent", () => {
    assert.equal(formulaValue("=1/0"), "#DIV/0!");
    assert.equal(formulaValue("=0^-1"), "#DIV/0!");
  });

  it("answers the error wherever the power stands", () => {
    assert.equal(formulaValue("=(-2)^0.5>1"), "#NUM!");
    assert.equal(formulaValue("=1/10^400"), "#NUM!");
    assert.equal(formulaValue('=2^1024&"x"'), "#NUM!");
    assert.equal(formulaValue('=IFERROR((-2)^0.5,"caught")'), "caught");
  });

  it("reads a cell's value as the base", () => {
    assert.equal(valueBelow([[-8]], "=A1^(1/3)"), -2);
    assert.equal(valueBelow([[-8]], "=A1^(1/6)"), "#NUM!");
    assert.equal(valueBelow([[-8]], "=A1^3"), -512);
    assert.equal(valueBelow([[-4]], "=-A1^0.5"), 2);
  });

  it("does not let a formula call the power by its name", () => {
    assert.equal(formulaValue(`=${POWER_CALL}(2)(3)`), "#NAME?");
    assert.equal(formulaValue(`=1+${POWER_CALL}(2)(3)`), "#NAME?");
    assert.equal(formulaValue(`="a"&${POWER_CALL}(2)(3)`), "#NAME?");
    assert.equal(formulaValue(`=${POWER_CALL}(2)(3)=8`), "#NAME?");
  });

  it("still answers a power with a real answer", () => {
    assert.equal(formulaValue("=2^3^2"), 64);
    assert.equal(formulaValue("=-2^2"), 4);
    assert.equal(formulaValue('=2^3&"a"'), "8a");
    assert.equal(formulaValue("=TRUE^2"), 1);
    assert.equal(formulaValue("=2^10%"), 2 ** 0.1);
  });
});
