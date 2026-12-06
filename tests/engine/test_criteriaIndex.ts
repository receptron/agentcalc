import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CASELESS_RANGES, criteriaIndex, isCaseless, textShape } from "../../src/engine/criteriaIndex.ts";
import { equalityCriteria, parseCriteria } from "../../src/engine/registry.ts";
import { calculateWorkbook } from "../../src/engine/index.ts";
import type { SheetData } from "../../src/engine/types.ts";
import { criteriaText, storedCell } from "./criteriaGenerator.ts";
import { seededRandom } from "./seededRandom.ts";

// Rerun the generated cases with CRITERIA_INDEX_SEED=<seed>.
const SEED = Number(process.env["CRITERIA_INDEX_SEED"] ?? 559);
const RUNS = 400;
const MAX_CELLS = 40;
const CRITERIA_PER_RUN = 25;
const LAST_CODE_POINT = 0x10ffff;
const SURROGATES = [0xd800, 0xdfff] as const;

const everyRow = (size: number): number[] => Array.from({ length: size }, (_, row) => row);

describe(`criteriaIndex against a scan of every row (seed ${SEED})`, () => {
  it("names every row an equality criteria matches, so testing only its candidates finds the same rows", () => {
    const random = seededRandom(SEED);
    Array.from({ length: RUNS }).forEach(() => {
      const cells = Array.from({ length: Math.floor(random() * MAX_CELLS) }, () => storedCell(random));
      const index = criteriaIndex(cells);
      [false, true].forEach((preferDDMMYYYY) =>
        Array.from({ length: CRITERIA_PER_RUN }, () => criteriaText(random)).forEach((criteria) => {
          const equality = equalityCriteria(criteria, preferDDMMYYYY);
          const candidates = equality ? index.candidates(equality) : undefined;
          if (!candidates) return;
          const matches = parseCriteria(criteria, preferDDMMYYYY);
          const scanned = everyRow(cells.length).filter((row) => matches(cells[row] ?? ""));
          const label = `${JSON.stringify(cells)} ${JSON.stringify(criteria)} dayFirst=${String(preferDDMMYYYY)}`;
          assert.deepEqual(
            candidates.filter((row) => matches(cells[row] ?? "")),
            scanned,
            label,
          );
          assert.ok(
            candidates.every((row, position) => position === 0 || (candidates[position - 1] ?? row) < row),
            `candidates ascend without repeats: ${label}`,
          );
        }),
      );
    });
  });
});

describe("caseless characters", () => {
  const caselessClass = new RegExp(`[${CASELESS_RANGES.map(([first, last]) => `\\u{${first.toString(16)}}-\\u{${last.toString(16)}}`).join("")}]`, "iu");
  const isSurrogate = (codePoint: number): boolean => codePoint >= SURROGATES[0] && codePoint <= SURROGATES[1];

  it("are matched, ignoring case, by no character outside them", () => {
    const strays = everyRow(LAST_CODE_POINT + 1)
      .filter((codePoint) => !isSurrogate(codePoint))
      .map((codePoint) => String.fromCodePoint(codePoint))
      .filter((character) => caselessClass.test(character) && !isCaseless(character));
    assert.deepEqual(strays, []);
  });

  it("have no lowercase or uppercase form other than themselves", () => {
    const cased = CASELESS_RANGES.flatMap(([first, last]) => everyRow(last - first + 1).map((offset) => String.fromCodePoint(first + offset))).filter(
      (character) => character.toLowerCase() !== character || character.toUpperCase() !== character,
    );
    assert.deepEqual(cased, []);
  });
});

describe("criteriaIndex", () => {
  const cells = ["apple", "APPLE", "K", "k", "りんご", "リンゴ", 5, "5", " 5", "5%", "straße", "STRASSE"];
  const index = criteriaIndex(cells);
  const rowsFor = (criteria: string): readonly number[] | undefined => {
    const equality = equalityCriteria(criteria);
    return equality ? index.candidates(equality) : undefined;
  };

  it("files ASCII text by its lowercase, and tests every other text of the same shape", () => {
    assert.deepEqual(rowsFor("Apple"), [0, 1]);
    assert.deepEqual(rowsFor("k"), [2, 3]);
    assert.deepEqual(rowsFor("K"), [2, 3]);
    assert.deepEqual(rowsFor("リンゴ"), [5]);
  });

  it("adds the cells that hold the criteria's number", () => {
    assert.deepEqual(rowsFor("5"), [6, 7, 8]);
    assert.deepEqual(rowsFor("=5"), [6, 7, 8]);
  });

  it("leaves a wildcard, an escape and any ordering to a scan", () => {
    assert.equal(rowsFor("app*"), undefined);
    assert.equal(rowsFor("a~?"), undefined);
    assert.equal(rowsFor(">5"), undefined);
    assert.equal(rowsFor("<>5"), undefined);
    assert.equal(rowsFor("="), undefined);
  });

  it("shapes a text by its caseless characters, one place per code point", () => {
    assert.equal(textShape("東京a1"), "東京￿1");
    assert.equal(textShape("😀"), "￿");
  });
});

describe("COUNTIF family over stored values, answered from the index", () => {
  const data: SheetData["data"] = [
    ["apple", 1, "x"],
    ["APPLE", 2, "y"],
    ["K", 4, "x"],
    ["k", 8, "x"],
    [5, 16, "y"],
    ["5", 32, "x"],
  ];
  const answer = (formula: string): unknown => calculateWorkbook([{ name: "S", data: [...data, [{ v: formula }]] }])[0]?.data[data.length]?.[0];

  it("answers what a scan of every row answers", () => {
    assert.equal(answer('=COUNTIF(A1:A6,"Apple")'), 2);
    assert.equal(answer('=COUNTIF(A1:A6,"K")'), 2);
    assert.equal(answer('=SUMIF(A1:A6,"5",B1:B6)'), 48);
    assert.equal(answer('=AVERAGEIF(A1:A6,"=apple",B1:B6)'), 1.5);
    assert.equal(answer('=COUNTIFS(A1:A6,"k",C1:C6,"x")'), 2);
    assert.equal(answer('=SUMIFS(B1:B6,A1:A6,5,C1:C6,"y")'), 16);
    assert.equal(answer('=MAXIFS(B1:B6,A1:A6,"apple")'), 2);
  });
});
