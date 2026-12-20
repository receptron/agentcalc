// A range chain's operand read through bracket pairs that only wrap brackets, however many: its reading does not
// depend on how many there are, and a depth far past what one stack level per pair survives is read like a shallow
// one. Rerun the generated part with DEEP_GROUPING_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { formulaTokens, type FormulaToken } from "../../src/engine/formulaTokens.ts";
import { innermostGroup } from "../../src/engine/innermostGroup.ts";
import { chainSheet, isRangeWithNonReference, rangeChains, wholeReference } from "../../src/engine/rangeOperands.ts";
import { withRangeOperandBracketsDropped, withSheetedChainsWritten } from "../../src/engine/rangeOperandBrackets.ts";
import { SPREADSHEET_ERRORS } from "../../src/engine/spreadsheet-errors.ts";
import { grouped, groupedOperand } from "./groupedOperandGenerator.ts";
import { forTrials } from "./seededRandom.ts";

const SEED = Number(process.env["DEEP_GROUPING_SEED"] ?? Date.now() % 100000);
const TRIALS = 300;
const MOST_DEPTH = 4;
const MOST_EXTRA_PAIRS = 6;
// Far past the depth at which reading one pair per stack level ran out of stack.
const DEEP = 20_000;
// A stack small enough that one level per dropped pair runs out of it, and pairs enough to need that many levels.
const SMALL_STACK_KB = 128;
const DROPPED_ONE_BY_ONE = 2000;
const DROP_CHILD = fileURLToPath(new URL("./groupedDropChild.ts", import.meta.url));

const tokensOf = (text: string): FormulaToken[] => formulaTokens(text, SPREADSHEET_ERRORS);
const deep = (text: string, spaces = ""): string => `${`(${spaces}`.repeat(DEEP)}${text}${`${spaces})`.repeat(DEEP)}`;

describe("innermostGroup", () => {
  const innerOf = (text: string): string => {
    const tokens = tokensOf(text);
    const { first, last } = innermostGroup(tokens, { first: 0, last: tokens.length - 1 });
    return tokens
      .slice(first, last + 1)
      .map((token) => token.text)
      .join("");
  };

  it("reads from inside every pair that only wraps another, spaces aside", () => {
    [
      ["((A1))", "(A1)"],
      ["( ( (A1) ) )", "(A1)"],
      ["(((A1:B2):C3))", "((A1:B2):C3)"],
      ["((-(A1)))", "(-(A1))"],
    ].forEach(([text, inner]) => assert.equal(innerOf(text ?? ""), inner, text));
  });

  it("stops at a pair holding more than one group, or anything but a group", () => {
    ["(A1)", "((A1)+(B1))", "((A1):(B1))", "({1,2})", "(SUM(A1))", "()", "( )", "((A1) B1)"].forEach((text) => assert.equal(innerOf(text), text, text));
  });

  it("stops at an inner bracket left open or closed early", () => {
    ["(((A1))", "((A1)))"].forEach((text) => assert.equal(innerOf(text), text, text));
  });

  it("reads a deep group without a stack as deep", () => assert.equal(innerOf(deep("A1", " ")), "( A1 )"));
});

describe("a deeply grouped operand beside ':'", () => {
  it("is read as the reference it groups, spaces inside its brackets included", () => {
    const [chain] = rangeChains(tokensOf(`${deep("A1", " ")}:B2`));
    assert.deepEqual(
      chain?.operands.map((operand) => operand.kind),
      ["reference", "reference"],
    );
    assert.notEqual(wholeReference(tokensOf(deep("A1:B2"))), null);
    assert.equal(isRangeWithNonReference(tokensOf(`${deep("5")}:B2`)), true);
  });

  it("has its brackets dropped", () => {
    assert.ok(withRangeOperandBracketsDropped(`ROWS(${deep("A1")}:IF(1,A2,Sheet2!A1))`) === "ROWS(A1:IF(1,A2,Sheet2!A1))");
  });

  it("has its brackets dropped one pair at a time in a chain naming no sheet, without a stack level per pair", () => {
    const child = spawnSync(process.execPath, [`--stack-size=${SMALL_STACK_KB}`, "--import", "tsx", DROP_CHILD, String(DROPPED_ONE_BY_ONE)], {
      encoding: "utf8",
    });
    assert.equal(child.stderr.includes("Maximum call stack"), false, child.stderr.slice(0, 500));
    assert.equal(child.stdout, "ROWS(A1:A2)");
  });

  it("is written on its sheet in a chain naming one", () => {
    assert.ok(withSheetedChainsWritten(`ROWS(${deep("A1")}:Sheet2!B2)`, "Sheet2") === "ROWS(Sheet2!A1:B2)");
    assert.ok(withSheetedChainsWritten(`ROWS(${deep("A1")}:Sheet2!B2)`, "Sheet1") === "ROWS(#VALUE!)");
  });

  it("is read after a long run of signs", () => {
    const [chain] = rangeChains(tokensOf(`(A1):${"-".repeat(DEEP)}B2`));
    assert.deepEqual(
      chain?.operands.map((operand) => operand.kind),
      ["reference", "calculation"],
    );
  });
});

describe("a grouped operand read the same in any number of extra pairs (generated)", () => {
  const reading = (operand: string): string => {
    const tokens = tokensOf(`ROWS(${operand}:B2)`);
    const chains = rangeChains(tokens);
    const kinds = chains.map((chain) => chain.operands.map((each) => [each.kind, each.namesSheet]));
    const sheets = chains.map((chain) => [chainSheet(tokens, chain, "Sheet1"), chainSheet(tokens, chain, null)]);
    return JSON.stringify([kinds, sheets]);
  };

  it(`reads the same (seed ${SEED})`, () => {
    forTrials(SEED, TRIALS, (random) => {
      const operand = `(${groupedOperand(random, MOST_DEPTH)})`;
      const wrapped = grouped(random, operand, 1 + Math.floor(random() * MOST_EXTRA_PAIRS));
      assert.equal(reading(wrapped), reading(operand), `${operand} as ${wrapped} (seed ${SEED})`);
    });
  });
});
