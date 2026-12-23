// Range chains nested in bracketed operands, read with one memo of group kinds for the formula's chains. Rerun the
// generated part with NESTED_CHAINS_SEED=<seed>.

import { describe, it } from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { formulaTokens, isOther, type FormulaToken } from "../../src/engine/formulaTokens.ts";
import { innermostGroup } from "../../src/engine/innermostGroup.ts";
import { rangeChains, wholeReference } from "../../src/engine/rangeOperands.ts";
import { withRangeOperandBracketsDropped } from "../../src/engine/rangeOperandBrackets.ts";
import { SPREADSHEET_ERRORS } from "../../src/engine/spreadsheet-errors.ts";
import { corruptedChainFormula, nestedChainFormula } from "./nestedRangeChainGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

const SEED = Number(process.env["NESTED_CHAINS_SEED"] ?? Date.now() % 100000);
const FORMULA_COUNT = 1000;
const NESTED_CHILD = fileURLToPath(new URL("./nestedChainChild.ts", import.meta.url));
// Levels enough that the quartic rewrite this replaced takes many minutes, while the cubic one takes seconds.
const DEEP_NESTING = 240;
// Far above the cubic rewrite on a loaded machine, far below the minutes of the quartic one.
const DEEP_TIMEOUT_MS = 60_000;

/** The bracketed operands of every chain `rangeChains` reads, each with what its innermost group holds. */
function bracketedOperands(tokens: readonly FormulaToken[]): { kind: string; content: FormulaToken[] }[] {
  return rangeChains(tokens).flatMap(({ operands }) =>
    operands
      .filter((operand) => isOther(tokens[operand.first], "("))
      .map((operand) => {
        const { first, last } = innermostGroup(tokens, operand);
        return { kind: operand.kind, content: tokens.slice(first + 1, last) };
      }),
  );
}

describe(`nested range chains: generated formulas (NESTED_CHAINS_SEED=${SEED})`, () => {
  const random = seededRandom(SEED);
  const formulas = Array.from({ length: FORMULA_COUNT }, () => nestedChainFormula(random));
  const corrupted = Array.from({ length: FORMULA_COUNT }, () => corruptedChainFormula(random));

  it("reads each bracketed operand as a reference exactly when what it holds alone is one", () => {
    [...formulas, ...corrupted].forEach((formula) =>
      bracketedOperands(formulaTokens(formula, SPREADSHEET_ERRORS)).forEach(({ kind, content }) =>
        assert.equal(kind === "reference", wholeReference(content) !== null, `${formula} (NESTED_CHAINS_SEED=${SEED})`),
      ),
    );
  });

  it("leaves no bracket it would drop in a formula as written", () => {
    formulas.forEach((formula) => {
      const once = withRangeOperandBracketsDropped(formula);
      assert.equal(withRangeOperandBracketsDropped(once), once, `${formula} (NESTED_CHAINS_SEED=${SEED})`);
    });
  });
});

describe("a deep left-nested chain", () => {
  // In a child stopped at a deadline: a synchronous rewrite holds the event loop, so no timer here could stop it.
  it("drops its brackets with each group's kind read once a pass, far within a deadline", () => {
    const child = spawnSync(process.execPath, ["--import", "tsx", NESTED_CHILD, String(DEEP_NESTING)], { encoding: "utf8", timeout: DEEP_TIMEOUT_MS });
    assert.equal(child.error, undefined, `the rewrite did not finish within ${DEEP_TIMEOUT_MS} ms`);
    assert.equal(child.stdout, `A1${":B2".repeat(DEEP_NESTING)}`);
  });
});
