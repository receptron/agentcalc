// The union reading (unionCalls.ts) and the empty-cell reading (blankChoice.ts) pick the argument the
// choosing function itself picks (choiceOutcome.ts), each deciding argument evaluated once, in order.
// The empty-cell reading keeps its own rule for IFERROR's and IFNA's first value. Rerun with CHOICE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CHOICE_OUTCOMES, type ReadArgument } from "../../src/engine/choiceOutcome.ts";
import { chosenAnswer } from "../../src/engine/unionCalls.ts";
import { blankChosen } from "../../src/engine/blankChoice.ts";
import { isCellArray } from "../../src/engine/cellArray.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";
import { seededRandom } from "./seededRandom.ts";

type Values = Record<string, FormulaValue | null>;

/** An evaluation reading `values` by text, recording each text it is asked for. */
function recordingEvaluate(values: Values): { evaluate: (text: string) => FormulaValue | null; asked: string[] } {
  const asked: string[] = [];
  return { asked, evaluate: (text) => (asked.push(text), Object.hasOwn(values, text) ? (values[text] ?? null) : 0) };
}

describe("the union reading", () => {
  const values: Values = { T: true, F: false, N1: 1, N2: 2, S2: "2", E: spreadsheetError("#N/A"), EMPTY: null, ARR: [[true]] };

  it("picks what the function picks, and evaluates the deciding arguments in its order", () => {
    const { evaluate, asked } = recordingEvaluate(values);
    assert.equal(chosenAnswer("IFS(F,(A1,B1),T,(C1,D1),T,E1)", evaluate), "(C1,D1)");
    assert.deepEqual(asked, ["F", "T"]);
    assert.equal(chosenAnswer("SWITCH(N2,N1,X1,N2,(A1,B1),Y1)", evaluate), "(A1,B1)");
    assert.equal(chosenAnswer("CHOOSE(N2,A1,(A1,B1))", evaluate), "(A1,B1)");
  });

  it("reads a value the function answers instead as no choice", () => {
    const { evaluate } = recordingEvaluate(values);
    ["IF(E,(A1,B1),C1)", "IF(F,(A1,B1))", "IFS(F,(A1,B1))", "SWITCH(E,1,(A1,B1))", "CHOOSE(3,A1,B1)"].forEach((call) =>
      assert.equal(chosenAnswer(call, evaluate), null, call),
    );
  });

  it("takes an index or condition as the function takes it: text, a logical value, or nothing", () => {
    const { evaluate } = recordingEvaluate(values);
    assert.equal(chosenAnswer("CHOOSE(S2,A1,(A1,B1))", evaluate), "(A1,B1)");
    assert.equal(chosenAnswer("CHOOSE(T,(A1,B1))", evaluate), "(A1,B1)");
    assert.equal(chosenAnswer("IF(EMPTY,C1,(A1,B1))", evaluate), "(A1,B1)");
    assert.equal(chosenAnswer("SWITCH(EMPTY,N1,X1,EMPTY,(A1,B1))", evaluate), "(A1,B1)");
  });

  it("reads a table as no choice, since the function answers it element by element", () => {
    const { evaluate } = recordingEvaluate(values);
    ["IF(ARR,(A1,B1),C1)", "CHOOSE(ARR,(A1,B1))", "SWITCH(N2,ARR,X1,(A1,B1))"].forEach((call) => assert.equal(chosenAnswer(call, evaluate), null, call));
  });

  it("never evaluates IFS's last condition without its value", () => {
    const { evaluate, asked } = recordingEvaluate(values);
    assert.equal(chosenAnswer("IFS(F,(A1,B1),T)", evaluate), null);
    assert.deepEqual(asked, ["F"]);
  });
});

const reader = (values: Values) => ({
  ...recordingEvaluate(values),
  isCellEmpty: (ref: string) => ref === "D1",
  isBuiltIn: () => true,
  mayAnswerTable: () => false,
});

describe("the empty-cell reading of IFERROR and IFNA", () => {
  it("falls back to the empty cell exactly where the function does", () => {
    const values: Values = { DIV: spreadsheetError("#DIV/0!"), NA: spreadsheetError("#N/A"), ONE: 1 };
    assert.equal(blankChosen("IFERROR(DIV,D1)", reader(values)), "D1");
    assert.equal(blankChosen("IFNA(DIV,D1)", reader(values)), null);
    assert.equal(blankChosen("IFNA(NA,D1)", reader(values)), "D1");
    assert.equal(blankChosen("IFERROR(ONE,D1)", reader(values)), null);
  });

  it("reads an empty, non-finite or table first value as nothing to catch, as it always has", () => {
    const values: Values = { EMPTY: null, BIG: Infinity, ARR: [[spreadsheetError("#N/A")]] };
    ["IFERROR(EMPTY,D1)", "IFNA(EMPTY,D1)", "IFERROR(BIG,D1)", "IFNA(ARR,D1)"].forEach((call) => assert.equal(blankChosen(call, reader(values)), null, call));
  });
});

const baseSeed = Number(process.env["CHOICE_SEED"] ?? Date.now() % 1_000_000);
const DECIDING: (CellValue | null)[] = [true, false, 0, 1, 2, 2.5, 3, -1, "a", "", "2", null, spreadsheetError("#N/A"), spreadsheetError("#DIV/0!")];
const INDICES: (CellValue | null)[] = [1, 2, 3, 4, 2.7, 0, -1, "2", "1", "a", true, false, null, spreadsheetError("#N/A")];
const CHOSEN = ["(A1,B1)", "(C1,(D1,E1))", "A1", "B2", ""];
const COUNTS: Record<string, number[]> = { IF: [2, 3], IFS: [2, 4, 6], CHOOSE: [2, 3, 4], SWITCH: [3, 4, 5] };

/** Whether the argument at `at` of a call to `name` with `count` arguments decides (a condition, an
 *  index, a SWITCH expression or case value), so is written as its own name here. */
function decides(name: string, at: number, count: number): boolean {
  if (at === 0) return true;
  if (name === "IFS") return at % 2 === 0;
  return name === "SWITCH" && at % 2 === 1 && at < count - 1;
}

/** What the function itself answers with, as written, from the deciding values `read` gives; null for a value. */
function functionChoice(name: string, args: string[], read: ReadArgument): string | null {
  const outcome = (CHOICE_OUTCOMES[name] ?? (() => ({ value: 0 })))(args, read);
  const chosen = "at" in outcome ? (args[outcome.at] ?? "") : "";
  return chosen.trim() === "" ? null : chosen;
}

/** The function's own choice for `written`, and the deciding arguments it reads, in order. */
function ownChoice(name: string, written: string[], values: Values): { choice: string | null; read: string[] } {
  const read: string[] = [];
  const readArgument: ReadArgument = (at) => {
    read.push(written[at] ?? "");
    const text = written[at] ?? "";
    const value = Object.hasOwn(values, text) ? (values[text] ?? null) : 0;
    return isCellArray(value) ? 0 : value;
  };
  return { choice: functionChoice(name, written, readArgument), read };
}

describe(`generated calls (seed ${baseSeed})`, () => {
  it("the union reading answers the argument the function chooses, reading the deciding arguments it reads, in its order", () => {
    const random = seededRandom(baseSeed);
    const pick = <T>(items: T[], fallback: T): T => items[Math.floor(random() * items.length)] ?? fallback;
    Array.from({ length: 2000 }).forEach((_, trial) => {
      const name = pick(Object.keys(COUNTS), "IF");
      const count = pick(COUNTS[name] ?? [], 2);
      const args = Array.from({ length: count }, (__, at) => `V${trial}_${at}`);
      const index = (at: number): boolean => name === "CHOOSE" && at === 0;
      const values: Values = Object.fromEntries(args.map((arg, at) => [arg, index(at) ? pick(INDICES, 1) : pick(DECIDING, true)]));
      const written = args.map((arg, at) => (!decides(name, at, count) && random() < 0.5 ? pick(CHOSEN, "") : arg));
      const decidingValues: Values = Object.fromEntries(
        written.map((text, at) => [text, Object.hasOwn(values, args[at] ?? "") ? (values[args[at] ?? ""] ?? null) : 0]),
      );
      const own = ownChoice(name, written, decidingValues);
      const { evaluate, asked } = recordingEvaluate(decidingValues);
      const call = `${name}(${written.join(",")})`;
      assert.deepEqual([chosenAnswer(call, evaluate), asked], [own.choice, own.read], `seed ${baseSeed}: ${call} over ${JSON.stringify(decidingValues)}`);
    });
  });
});
