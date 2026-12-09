// Iterative calculation of circular references, as Excel's "Enable iterative calculation": the setting,
// the pass loop and its stop rule, the order within a pass, and the sheets it calculates. With the setting
// off, a circular reference still shows #REF!, the same as with no setting at all (generated workbooks,
// cycles included). Rerun a generated case with ITERATION_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateSheet, type CalculatedSheet, type SheetData } from "../../src/engine/index.ts";
import {
  DEFAULT_MAX_CHANGE,
  DEFAULT_MAX_ITERATIONS,
  MAX_ITERATIONS_LIMIT,
  readIterationSettings,
  workbookIterationSettings,
} from "../../src/engine/iterationSettings.ts";
import { iterated, passOrder, settledWithin, withinChange, type LoopValues } from "../../src/engine/iterativeCalculation.ts";
import { DIV_ZERO_ERROR, REF_ERROR, VALUE_ERROR, NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["ITERATION_SEED"] ?? Date.now() % 1_000_000);
const CASES = 300;
const ON = { enabled: true };

const sheetOf = (name: string, rows: (string | number)[][], iterativeCalculation?: unknown): SheetData => ({
  name,
  data: rows.map((row) => row.map((v) => ({ v }))),
  ...(iterativeCalculation === undefined ? {} : { iterativeCalculation }),
});

const calculated = (sheet: SheetData, all: SheetData[] = [sheet]): CalculatedSheet => calculateSheet(sheet, all, { skipFormatting: true });

describe("readIterationSettings", () => {
  it("is off unless enabled is true", () => {
    [undefined, null, 5, "yes", [], {}, { enabled: false }, { enabled: "true" }, { enabled: 1 }].forEach((stored) =>
      assert.equal(readIterationSettings(stored), null, JSON.stringify(stored)),
    );
  });

  it("takes Excel's defaults, and a count or change it accepts", () => {
    assert.deepEqual(readIterationSettings(ON), { maxIterations: DEFAULT_MAX_ITERATIONS, maxChange: DEFAULT_MAX_CHANGE });
    assert.deepEqual(readIterationSettings({ enabled: true, maxIterations: 1, maxChange: 0 }), { maxIterations: 1, maxChange: 0 });
    assert.deepEqual(readIterationSettings({ enabled: true, maxIterations: MAX_ITERATIONS_LIMIT, maxChange: 5 }), {
      maxIterations: MAX_ITERATIONS_LIMIT,
      maxChange: 5,
    });
  });

  it("falls back to the default for a count or change Excel refuses", () => {
    [0, -1, 1.5, MAX_ITERATIONS_LIMIT + 1, Number.NaN, "10", null].forEach((maxIterations) =>
      assert.equal(readIterationSettings({ enabled: true, maxIterations })?.maxIterations, DEFAULT_MAX_ITERATIONS, String(maxIterations)),
    );
    [-0.1, Number.NaN, Number.POSITIVE_INFINITY, "0.1", null].forEach((maxChange) =>
      assert.equal(readIterationSettings({ enabled: true, maxChange })?.maxChange, DEFAULT_MAX_CHANGE, String(maxChange)),
    );
  });

  it("is the workbook's: the first sheet holding a setting decides", () => {
    assert.equal(workbookIterationSettings([{}, {}]), null);
    assert.equal(workbookIterationSettings([{}, { iterativeCalculation: ON }])?.maxIterations, DEFAULT_MAX_ITERATIONS);
    assert.equal(workbookIterationSettings([{ iterativeCalculation: { enabled: false } }, { iterativeCalculation: ON }]), null);
  });
});

describe("withinChange and settledWithin", () => {
  it("measures a number by its difference, anything else by staying the same", () => {
    assert.equal(withinChange(1, 1.001, 0.001), true);
    assert.equal(withinChange(1, 1.0011, 0.001), false);
    assert.equal(withinChange(-3, -3, 0), true);
    assert.equal(withinChange("a", "a", 0.001), true);
    assert.equal(withinChange("a", "b", 1e9), false);
    assert.equal(withinChange(0, "0", 1e9), false);
    assert.equal(withinChange(true, true, 0), true);
    assert.equal(withinChange(VALUE_ERROR, VALUE_ERROR, 0), true);
    assert.equal(withinChange(VALUE_ERROR, NA_ERROR, 1e9), false);
    assert.equal(withinChange(REF_ERROR, 0, 1e9), false);
  });

  it("reads a loop cell no pass calculated as 0", () => {
    assert.equal(settledWithin(new Map(), new Map([["a", 0.0005]]), 0.001), true);
    assert.equal(settledWithin(new Map(), new Map([["a", 1]]), 0.001), false);
    assert.equal(settledWithin(new Map([["a", 1]]), new Map(), 0), true);
  });
});

/** A pass that runs `values` in turn, counting itself. */
const scriptedPasses = (values: (k: number) => number) => {
  const state = { passes: 0 };
  const runPass = (previous: LoopValues) => {
    state.passes += 1;
    return { result: previous, values: new Map([["x", values(state.passes)]]) };
  };
  return { state, runPass };
};

describe("iterated", () => {
  it("never runs past the maximum iterations, whatever the limit, on a loop that never settles", () => {
    const random = seededRandom(SEED);
    Array.from({ length: CASES }, () => 1 + Math.floor(random() * 500)).forEach((maxIterations) => {
      const { state, runPass } = scriptedPasses((k) => k);
      const { outcome } = iterated(runPass, { maxIterations, maxChange: 0.5 });
      assert.equal(state.passes, maxIterations, `seed ${SEED}`);
      assert.deepEqual(outcome, { converged: false, iterations: maxIterations });
    });
  });

  it("stops at the first pass that settles, and says so", () => {
    const { state, runPass } = scriptedPasses((k) => 1 - 2 ** -k);
    const { outcome } = iterated(runPass, { maxIterations: 100, maxChange: 0.01 });
    // 2^-k ≤ 0.01 first at k = 7, the change from pass 6 to pass 7.
    assert.deepEqual(outcome, { converged: true, iterations: 7 });
    assert.equal(state.passes, 7);
  });

  it("runs once at a limit of 1, settled or not", () => {
    assert.deepEqual(iterated(scriptedPasses(() => 5).runPass, { maxIterations: 1, maxChange: 0 }).outcome, { converged: false, iterations: 1 });
    assert.deepEqual(iterated(scriptedPasses(() => 0).runPass, { maxIterations: 1, maxChange: 0 }).outcome, { converged: true, iterations: 1 });
  });

  it("gives each pass the values the last one left", () => {
    const seen: number[] = [];
    iterated(
      (previous) => {
        seen.push(Number(previous.get("x") ?? -1));
        return { result: null, values: new Map([["x", seen.length * 10]]) };
      },
      { maxIterations: 3, maxChange: 0 },
    );
    assert.deepEqual(seen, [-1, 10, 20]);
  });
});

describe("passOrder", () => {
  it("goes sheet by sheet in workbook order, each sheet row by row, each row left to right", () => {
    const cells = [
      { sheet: "T", row: 0, col: 0 },
      { sheet: "S", row: 1, col: 0 },
      { sheet: "S", row: 0, col: 2 },
      { sheet: "S", row: 0, col: 1 },
    ];
    assert.deepEqual(passOrder(cells, ["S", "T"]), [cells[3], cells[2], cells[1], cells[0]]);
    assert.deepEqual(passOrder(cells, ["T", "S"]), [cells[0], cells[3], cells[2], cells[1]]);
  });
});

describe("a sheet calculated with iterative calculation on", () => {
  it("adds 1 each iteration to a cell reading itself, as =A1+1 gives the maximum iterations in Excel", () => {
    [1, 2, 100, 250].forEach((maxIterations) => {
      const result = calculated(sheetOf("S", [["=A1+1"]], { enabled: true, maxIterations }));
      assert.deepEqual(result.data, [[maxIterations]]);
      assert.deepEqual(result.iteration, { converged: false, iterations: maxIterations });
      assert.equal(result.circularLoops, undefined);
    });
  });

  it("settles interest on an average balance near its fixed point", () => {
    // Interest = 10% of the average of the opening and closing balance; closing = opening + interest.
    const result = calculated(sheetOf("S", [[1000], ["=0.1*(A1+A3)/2"], ["=A1+A2"], ["=A3*2"]], { enabled: true, maxChange: 1e-9 }));
    const exact = (0.1 * 1000) / (1 - 0.05);
    assert.ok(Math.abs(Number(result.data[1]?.[0]) - exact) < 1e-6);
    assert.ok(Math.abs(Number(result.data[3]?.[0]) - 2 * (1000 + exact)) < 1e-5, "a cell reading the loop reads its last values");
    assert.equal(result.iteration?.converged, true);
  });

  it("calculates the loop cells of a pass row by row: a later cell is read at its last value, an earlier at this pass's", () => {
    const result = calculated(sheetOf("S", [["=B1+1", "=A1*10"]], { enabled: true, maxIterations: 1 }));
    assert.deepEqual(result.data, [[1, 10]]);
    const twoRows = calculated(sheetOf("S", [["=A2*10"], ["=A1+1"]], { enabled: true, maxIterations: 1 }));
    assert.deepEqual(twoRows.data, [[0], [1]]);
  });

  it("goes sheet by sheet in workbook order for a loop across sheets, whichever sheet is shown", () => {
    const s = sheetOf("S", [["=T!A1+1"]], { enabled: true, maxIterations: 3 });
    const t = sheetOf("T", [["=S!A1*2"]]);
    // Pass by pass, S then T: (1, 2), (3, 6), (7, 14).
    assert.deepEqual(calculated(s, [s, t]).data, [[7]]);
    assert.deepEqual(calculated(t, [s, t]).data, [[14]]);
  });

  it("leaves a sheet without a circular reference as it was", () => {
    const rows = [[1, "=A1*2", "=SUM(A1:B1)"]];
    assert.deepEqual(calculated(sheetOf("S", rows, ON)), calculated(sheetOf("S", rows)));
  });

  it("keeps an error a loop reaches, and stops once it stays the same", () => {
    const result = calculated(sheetOf("S", [["=1/(B1-B1)", "=A1"]], ON));
    assert.deepEqual(result.iteration, { converged: true, iterations: 2 });
    assert.deepEqual(result.data, [[DIV_ZERO_ERROR, DIV_ZERO_ERROR]]);
  });
});

// Generated loops: each formula cell a contraction of others (coefficients summing below 1), so the
// iteration has one fixed point, which every converged answer must satisfy.
const CELLS = 4;
const linearSheet = (random: Random): { rows: (string | number)[][]; terms: { coefficient: number; from: number }[][]; constants: number[] } => {
  const terms = Array.from({ length: CELLS }, () =>
    Array.from({ length: 1 + Math.floor(random() * 2) }, () => ({ coefficient: Math.round((random() - 0.5) * 80) / 100, from: Math.floor(random() * CELLS) })),
  );
  const constants = Array.from({ length: CELLS }, () => Math.round(random() * 100));
  const formula = (cell: number): string =>
    `=${constants[cell]}${(terms[cell] ?? []).map(({ coefficient, from }) => `+(${coefficient})*${String.fromCharCode(65 + from)}1`).join("")}`;
  return { rows: [Array.from({ length: CELLS }, (_, cell) => formula(cell))], terms, constants };
};

describe("generated loops with iterative calculation on", () => {
  it("never pass the maximum iterations, and a converged answer satisfies every formula", () => {
    const random = seededRandom(SEED);
    const state = { converged: 0 };
    Array.from({ length: CASES }).forEach((_, index) => {
      const { rows, terms, constants } = linearSheet(random);
      const maxIterations = 1 + Math.floor(random() * 60);
      const result = calculated(sheetOf("S", rows, { enabled: true, maxIterations, maxChange: 1e-9 }));
      const label = `seed ${SEED} case ${index} ${JSON.stringify(rows)}`;
      assert.ok((result.iteration?.iterations ?? 0) <= maxIterations, label);
      const values = (result.data[0] ?? []).map(Number);
      if (!result.iteration?.converged) return;
      state.converged += 1;
      values.forEach((value, cell) => {
        const expected = (constants[cell] ?? 0) + (terms[cell] ?? []).reduce((sum, { coefficient, from }) => sum + coefficient * (values[from] ?? 0), 0);
        assert.ok(Math.abs(value - expected) < 1e-6, `${label} cell ${cell}: ${value} vs ${expected}`);
      });
    });
    assert.ok(state.converged > 0, "some generated loops converge within their limit");
  });
});

// Generated workbooks, cycles included, under every setting that is not on: each answer is the one the
// same workbook gives with no setting at all, and every circular reference still shows #REF!.
const OFF_SETTINGS: unknown[] = [{ enabled: false }, "yes", { enabled: "true" }, null, 5, { maxIterations: 10 }];
const COLUMNS = "ABCD";
const reference = (random: Random, sheets: readonly string[]): string => {
  const cell = `${pick(random, [...COLUMNS])}${1 + Math.floor(random() * CELLS)}`;
  return sheets.length > 1 && random() < 0.2 ? `${pick(random, sheets)}!${cell}` : cell;
};
const generatedFormula = (random: Random, sheets: readonly string[]): string => {
  const ref = () => reference(random, sheets);
  return pick(random, [
    () => `=${ref()}+1`,
    () => `=${ref()}*0.5+${ref()}`,
    () => `=SUM(A1:${pick(random, [...COLUMNS])}${CELLS})`,
    () => `=IF(${ref()}>2,${ref()},3)`,
    () => `=MAX(${ref()},${ref()})`,
    () => `=${ref()}&"x"`,
    () => `=1/(${ref()}-1)`,
  ])();
};
const generatedWorkbook = (random: Random, setting: unknown): SheetData[] => {
  const names = random() < 0.5 ? ["S"] : ["S", "T"];
  const rows = () =>
    Array.from({ length: CELLS }, () => Array.from({ length: CELLS }, () => (random() < 0.55 ? generatedFormula(random, names) : Math.floor(random() * 10))));
  return names.map((name, index) => sheetOf(name, rows(), index === 0 ? setting : undefined));
};

describe("generated workbooks with iterative calculation off", () => {
  it("calculate as with no setting, every circular reference #REF!", () => {
    const random = seededRandom(SEED);
    const state = { loops: 0 };
    Array.from({ length: CASES }).forEach((_, index) => {
      const setting = pick(random, OFF_SETTINGS);
      const workbook = generatedWorkbook(random, setting);
      const plain = workbook.map(({ name, data }) => ({ name, data }));
      workbook.forEach((sheet, at) => {
        const label = `seed ${SEED} case ${index}`;
        const answer = calculated(sheet, workbook);
        assert.deepEqual(answer, calculated(plain[at] ?? sheet, plain), label);
        assert.equal(answer.iteration, undefined, label);
        answer.circularLoops?.flat().forEach(({ sheet: name, row, col }) => {
          if (name === sheet.name) assert.deepEqual(answer.data[row]?.[col], REF_ERROR, label);
        });
        if (answer.circularLoops) state.loops += 1;
      });
    });
    assert.ok(state.loops > 0, "the generator makes circular references");
  });
});
