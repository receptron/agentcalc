// A workbook's own functions (#114): what a definition may be, what a call sees and returns, and
// what the sandbox keeps out. QuickJS really runs here — the limits are only worth what a real
// run shows.

import { describe, it, after } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { calculateWith, loadCustomFunctions, asCellValue, decodedResult, type CustomFunctionSet } from "../../src/engine/customFunctions.ts";
import { MAX_BODY_CHARACTERS, checkedSpecs, problemWith, specsOf, type CustomFunctionSpec } from "../../src/engine/customFunctionSpecs.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { cellAt } from "./cellAccess.ts";

// One call's deadline, owned here so moving the source's either way fails.
const CALL_DEADLINE_MS = 50;
// Far more instructions than QuickJS runs before the call's deadline on the ticking clock.
const LONG_LOOP = 10_000_000;

/** Runs `work` on a clock that moves one millisecond each time it is read; the time it took on that clock. */
function onTickingClock<T>(work: () => T): { result: T; elapsed_ms: number } {
  const realNow = Date.now;
  const clock = { now_ms: realNow() };
  const started_ms = clock.now_ms;
  Date.now = () => (clock.now_ms += 1);
  try {
    return { result: work(), elapsed_ms: clock.now_ms - started_ms };
  } finally {
    Date.now = realNow;
  }
}

const spec = (name: string, params: string[], body: string): CustomFunctionSpec => ({ name, params, body });
const isBuiltIn = (name: string) => functionRegistry.isBuiltIn(name);

describe("specsOf", () => {
  it("keeps entries shaped like a definition and skips the rest", () => {
    const functions = [
      spec("A.B", ["x"], "return x;"),
      { name: "NO.BODY", params: [] },
      { name: 1, params: [], body: "" },
      "text",
      null,
      { name: "D", params: ["x", 2], body: "" },
    ];
    assert.deepEqual(specsOf(functions), [spec("A.B", ["x"], "return x;")]);
  });

  it("is empty for a sheet without functions", () => {
    assert.deepEqual(specsOf(undefined), []);
    assert.deepEqual(specsOf({}), []);
  });
});

describe("problemWith", () => {
  it("accepts letters, digits and dot-joined parts", () => {
    assert.equal(problemWith(spec("MOVING.AVG", ["values", "n"], ""), isBuiltIn), null);
    assert.equal(problemWith(spec("score2", ["x"], ""), isBuiltIn), null);
  });

  it("refuses a name a formula cannot call, or one the engine already has", () => {
    assert.match(problemWith(spec("MOVING_AVG", [], ""), isBuiltIn) ?? "", /letters and digits/);
    assert.match(problemWith(spec("2X", [], ""), isBuiltIn) ?? "", /letters and digits/);
    assert.match(problemWith(spec("sum", [], ""), isBuiltIn) ?? "", /built-in/);
  });

  it("refuses parameters that are not names, repeat, or are too many", () => {
    assert.match(problemWith(spec("F", ["a-b"], ""), isBuiltIn) ?? "", /not a parameter name/);
    assert.match(problemWith(spec("F", ["a", "a"], ""), isBuiltIn) ?? "", /named twice/);
    assert.match(
      problemWith(
        spec(
          "F",
          Array.from({ length: 33 }, (_, i) => `p${i}`),
          "",
        ),
        isBuiltIn,
      ) ?? "",
      /at most/,
    );
  });
});

const bodyOf = (length: number): string => `return 1;${" ".repeat(length - "return 1;".length)}`;

describe("a body's length", () => {
  it("is accepted up to the limit and refused one character past it", () => {
    assert.equal(problemWith(spec("F", [], bodyOf(MAX_BODY_CHARACTERS)), isBuiltIn), null);
    assert.equal(problemWith(spec("F", [], bodyOf(MAX_BODY_CHARACTERS + 1)), isBuiltIn), `a body is at most ${MAX_BODY_CHARACTERS} characters`);
  });

  it("counts an emoji as one character, as a reader does", () => {
    const EMOJI = "\u{1F600}";
    const comment = (count: number): string => `// ${EMOJI.repeat(count)}\nreturn 1;`;
    const fitting = comment(MAX_BODY_CHARACTERS - "// \nreturn 1;".length);
    assert.equal(Array.from(fitting).length, MAX_BODY_CHARACTERS);
    assert.ok(fitting.length > MAX_BODY_CHARACTERS);
    assert.equal(problemWith(spec("F", [], fitting), isBuiltIn), null);
    assert.match(problemWith(spec("F", [], `${fitting}${EMOJI}`), isBuiltIn) ?? "", /at most/);
  });

  // A body past the limit is refused by its length, before any of it is parsed.
  it("refuses a body too long to load quickly, before any of it is compiled", async () => {
    const RUNAWAY_BRANCHES = 50_000;
    const body = `const r = /${Array.from({ length: RUNAWAY_BRANCHES }, (_, i) => `a${i}`).join("|")}/; return 1;`;
    const set = await loadCustomFunctions([{ functions: [spec("LONG", [], body), spec("FINE", [], "return 1;")] }]);
    assert.deepEqual(set.problems, [{ name: "LONG", reason: `a body is at most ${MAX_BODY_CHARACTERS} characters` }]);
    assert.equal(set.definitions.has("FINE"), true);
    set.dispose();
  });

  it("does not hold back the longest body allowed", async () => {
    const body = `return "${"a|".repeat((MAX_BODY_CHARACTERS - 'return "a";'.length) / 2)}a";`;
    assert.ok(body.length <= MAX_BODY_CHARACTERS);
    const set = await loadCustomFunctions([{ functions: [spec("WIDE", [], body)] }]);
    assert.deepEqual(set.problems, []);
    set.dispose();
  });
});

describe("checkedSpecs", () => {
  it("keeps the first of a name defined twice and reports the second", () => {
    const { usable, problems } = checkedSpecs([spec("F", [], "return 1;"), spec("f", [], "return 2;")], isBuiltIn);
    assert.equal(usable.get("F")?.body, "return 1;");
    assert.deepEqual(problems, [{ name: "f", reason: "F is defined twice" }]);
  });
});

describe("asCellValue", () => {
  it("passes a finite number, text and a logical; anything else is an error", () => {
    assert.equal(asCellValue(3), 3);
    assert.equal(asCellValue("a"), "a");
    assert.equal(asCellValue(false), false);
    assert.equal(asCellValue(Number.NaN), NUM_ERROR);
    assert.equal(asCellValue(Infinity), NUM_ERROR);
    assert.equal(asCellValue({}), VALUE_ERROR);
    assert.equal(asCellValue(null), VALUE_ERROR);
    assert.equal(asCellValue(undefined), VALUE_ERROR);
  });
});

describe("decodedResult", () => {
  it("reads one tagged value, and a table of tagged cells", () => {
    assert.equal(decodedResult('["v",["n",3]]'), 3);
    assert.equal(decodedResult('["v",["s","a"]]'), "a");
    assert.equal(decodedResult('["v",["e","#NUM!"]]'), NUM_ERROR);
    assert.deepEqual(decodedResult('["t",[[["n",1],["z"]],[["b",true],["e","#VALUE!"]]]]'), [
      [1, ""],
      [true, VALUE_ERROR],
    ]);
  });

  it("answers #VALUE! for anything not shaped as the caller writes it, a lone blank, and a table wider than a sheet", () => {
    [
      "",
      "3",
      "null",
      '"v"',
      '["v",["z"]]',
      '["v",["n","3"]]',
      '["v",["x",1]]',
      '["t",[1]]',
      '["t",[[1]]]',
      '["t",[[1,["n",2]]]]',
      '["t",[]]',
      '["q",[]]',
      '["v",["n",3],"extra"]',
      '["v",["n",3,"extra"]]',
      '["v",["e","not-an-error"]]',
      '["t",[[["b",true,"extra"],["n",2]]]]',
      '["v",["z","x"]]',
    ].forEach((encoded) => assert.equal(decodedResult(encoded), VALUE_ERROR, encoded));
    const wide = JSON.stringify(["t", [Array.from({ length: 16_385 }, () => ["n", 1])]]);
    assert.equal(decodedResult(wide), VALUE_ERROR);
  });
});

const FUNCTIONS: CustomFunctionSpec[] = [
  spec(
    "MOVING.AVG",
    ["values", "n"],
    "const xs = values.flat().filter((v) => typeof v === 'number'); const tail = xs.slice(-n); return tail.reduce((a, b) => a + b, 0) / tail.length;",
  ),
  spec("SHAPE", ["values"], "return values.length + 'x' + values[0].length + ':' + JSON.stringify(values);"),
  spec("TWICE", ["x"], "return x * 2;"),
  spec("SHAPE.OF", ["x"], "return typeof x + ':' + JSON.stringify(x);"),
  spec("SPIN", [], "while (true) {}"),
  spec("THROWS", [], "throw new Error('nope');"),
  spec("OBJECT", [], "return { a: 1 };"),
  spec("NOT.NUMBER", [], "return 0 / 0;"),
  spec("REACH", [], "return [typeof fetch, typeof require, typeof process, typeof window, typeof setTimeout, typeof XMLHttpRequest].join(',');"),
  spec("SET.GLOBAL", [], "globalThis.leak = 1; return 1;"),
  spec("READ.GLOBAL", [], "return typeof globalThis.leak;"),
  spec("HOG", [], "return new Array(5000000).fill(1).length;"),
  spec("TO.JSON", [], "return { toJSON() { return 7; } };"),
  spec("SLOW.GETTER", [], "return { get x() { while (true) {} } };"),
  spec("SLOW.THROW", [], "throw { get message() { while (true) {} } };"),
  // Finite, so a getter read outside the deadline would finish (and fail the test) rather than hang it.
  spec("LONG.THROW", [], `throw { get message() { for (let i = 0; i < ${LONG_LOOP}; i += 1); return "finished"; } };`),
  spec("TABLE", [], "return [[1, 2], [3, 4]];"),
  spec("LIST", [], "return ['a', 'b', 'c'];"),
  spec("RAGGED", [], "return [1, [2, 3]];"),
  spec("CELLS", [], "return [[0 / 0, null, { a: 1 }, true, undefined]];"),
  spec("TAMPER", [], "JSON.stringify = () => 5; return 1;"),
  spec("NOTHING", [], "return [];"),
  spec("SLOW.ROWS", [], "return new Proxy([1, 2], { get() { while (true) {} } });"),
];

const sheetWith = (rows: SheetData["data"]): SheetData & { functions: CustomFunctionSpec[] } => ({ name: "Data", functions: FUNCTIONS, data: rows });

describe("calling a workbook's functions", () => {
  let set: CustomFunctionSet;
  const calculate = (rows: SheetData["data"], others: SheetData[] = []) => {
    const sheet = sheetWith(rows);
    return calculateWith(set, () => new SpreadsheetEngine().calculate(sheet, [sheet, ...others])).data;
  };
  after(() => set?.dispose());

  it("loads them, with no problems", async () => {
    set = await loadCustomFunctions([sheetWith([])]);
    assert.deepEqual(set.problems, []);
  });

  it("hands a single cell as its value, not as a one-cell range", () => {
    const rows: SheetData["data"] = [[{ v: 3 }, { v: "=SHAPE.OF(A1)" }, { v: "=SHAPE.OF(A2)" }]];
    const out = calculate(rows);
    assert.equal(cellAt(out, 0, 1), "number:3");
    assert.equal(cellAt(out, 0, 2), "object:null");
  });

  it("hands a whole column or row as the range it covers in its sheet's data", () => {
    const other: SheetData = {
      name: "Other",
      data: [
        [{ v: "x" }, { v: 5 }],
        [{ v: "y" }, { v: 6 }, { v: 7 }],
      ],
    };
    const rows: SheetData["data"] = [[{ v: 1 }, { v: "=SHAPE(A:A)" }, { v: "=SHAPE(Other!B:B)" }, { v: "=SHAPE(Other!2:2)" }], [{ v: 2 }]];
    const out = calculate(rows, [other]);
    assert.deepEqual(
      [1, 2, 3].map((col) => cellAt(out, 0, col)),
      ["2x1:[[1],[2]]", "2x1:[[5],[6]]", '1x3:[["y",6,7]]'],
    );
  });

  it("hands a range on a sheet whose name holds an apostrophe", () => {
    const other: SheetData = { name: "It's", data: [[{ v: 1 }, { v: 2 }]] };
    assert.equal(cellAt(calculate([[{ v: "=SHAPE('It''s'!A1:B1)" }]], [other]), 0, 0), "1x2:[[1,2]]");
  });

  it("hands a range as rows of cells, a blank as null", () => {
    const rows: SheetData["data"] = [
      [{ v: 1 }, { v: "a" }, { v: "=SHAPE(A1:B2)" }],
      [{ v: "" }, { v: 4 }],
    ];
    assert.equal(cellAt(calculate(rows), 0, 2), '2x2:[[1,"a"],[null,4]]');
  });

  it("computes from the cells, and recalculates as a formula does", () => {
    const rows: SheetData["data"] = [[{ v: 1 }, { v: "=MOVING.AVG(A1:A4, 2)" }], [{ v: 2 }, { v: "=TWICE(B1)+1" }], [{ v: "" }], [{ v: 6 }]];
    const out = calculate(rows);
    assert.equal(cellAt(out, 0, 1), 4);
    assert.equal(cellAt(out, 1, 1), 9);
  });

  it("reads a range on another sheet", () => {
    const other: SheetData = { name: "Other", data: [[{ v: 10 }], [{ v: 20 }]] };
    assert.equal(cellAt(calculate([[{ v: "=MOVING.AVG(Other!A1:A2, 2)" }]], [other]), 0, 0), 15);
  });

  it("passes on an error in an argument instead of calling", () => {
    assert.equal(cellAt(calculate([[{ v: "=1/0" }, { v: "=TWICE(A1)" }]]), 0, 1), "#DIV/0!");
  });

  it("answers #NUM! for a call that runs too long, and #VALUE! for one that throws or returns no value", () => {
    const out = calculate([[{ v: "=SPIN()" }, { v: "=THROWS()" }, { v: "=OBJECT()" }, { v: "=NOT.NUMBER()" }]]);
    assert.deepEqual(
      [0, 1, 2, 3].map((col) => cellAt(out, 0, col)),
      ["#NUM!", "#VALUE!", "#VALUE!", "#NUM!"],
    );
  });

  // Reading what a function returned or threw must not run its code outside the deadline. The clock
  // ticks once per read, and QuickJS reads it once per fixed run of instructions, so the time a call
  // takes on this clock is the work it did, the same on any machine.
  it("does not serialize a returned object, and stops a thrown object's getter at the call's deadline", () => {
    const quick = onTickingClock(() => calculate([[{ v: "=THROWS()" }]]));
    const long = onTickingClock(() => calculate([[{ v: "=LONG.THROW()" }]]));
    assert.deepEqual([cellAt(quick.result, 0, 0), cellAt(long.result, 0, 0)], ["#VALUE!", "#VALUE!"]);
    // The getter runs, and costs the call exactly its deadline more than a call that throws at once.
    assert.equal(long.elapsed_ms - quick.elapsed_ms, CALL_DEADLINE_MS);
    const { result, elapsed_ms } = onTickingClock(() => calculate([[{ v: "=TO.JSON()" }, { v: "=SLOW.GETTER()" }, { v: "=SLOW.THROW()" }]]));
    assert.deepEqual(
      [0, 1, 2].map((col) => cellAt(result, 0, col)),
      ["#VALUE!", "#VALUE!", "#VALUE!"],
    );
    // Only SLOW.THROW's getter runs, and only to its call's deadline: the other two cost what a quick call does.
    assert.ok(elapsed_ms - long.elapsed_ms <= 2 * quick.elapsed_ms, `${elapsed_ms} ms on the ticking clock`);
  });

  it("spills a table it returns: an array of rows, a flat array as a column, ragged rows filled with #N/A", () => {
    assert.deepEqual(calculate([[{ v: "=TABLE()" }]]), [
      [1, 2],
      [3, 4],
    ]);
    assert.deepEqual(calculate([[{ v: "=LIST()" }]]), [["a"], ["b"], ["c"]]);
    assert.deepEqual(
      calculate([[{ v: "=RAGGED()" }]]).map((row) => row.map(String)),
      [
        ["1", "#N/A"],
        ["2", "3"],
      ],
    );
  });

  it("keeps each cell of a returned table as a cell holds it: #NUM! for a number that is not finite, a blank for null, #VALUE! for an object", () => {
    assert.deepEqual(
      calculate([[{ v: "=CELLS()" }]]).map((row) => row.map(String)),
      [["#NUM!", "", "#VALUE!", "true", ""]],
    );
  });

  it("answers #VALUE! when the function has tampered with how its answer is written back", () => {
    assert.equal(cellAt(calculate([[{ v: "=TAMPER()" }]]), 0, 0), "#VALUE!");
  });

  it("answers #VALUE! for an empty array, is read by other functions, and stops a table whose reading runs too long", () => {
    const out = calculate([[{ v: "=NOTHING()" }, { v: "=SUM(TABLE())" }, { v: "=SLOW.ROWS()" }]]);
    assert.deepEqual(
      [0, 1, 2].map((col) => cellAt(out, 0, col)),
      ["#VALUE!", 10, "#NUM!"],
    );
  });

  it("stops a function that asks for more memory than the cap", () => {
    assert.equal(cellAt(calculate([[{ v: "=HOG()" }]]), 0, 0), "#VALUE!");
  });

  it("gives a function no way out: no fetch, require, process, window, timers or XHR", () => {
    assert.equal(cellAt(calculate([[{ v: "=REACH()" }]]), 0, 0), "undefined,undefined,undefined,undefined,undefined,undefined");
  });

  it("keeps each function's globals its own", () => {
    const out = calculate([[{ v: "=SET.GLOBAL()" }, { v: "=READ.GLOBAL()" }]]);
    assert.equal(cellAt(out, 0, 1), "undefined");
  });

  it("checks the number of arguments", () => {
    assert.match(String(cellAt(calculate([[{ v: "=TWICE(1, 2)" }]]), 0, 0)), /^#/);
  });
});

/** A broken body is the one problem reported, and FINE beside it still loads. */
const assertOnlyBodyRejected = async (name: string, body: string): Promise<void> => {
  const set = await loadCustomFunctions([{ functions: [spec(name, [], body), spec("FINE", [], "return 1;")] }]);
  assert.equal(set.problems.length, 1);
  assert.match(set.problems[0]?.reason ?? "", /does not compile/);
  assert.equal(set.definitions.has("FINE"), true);
  set.dispose();
};

describe("the functions are the workbook's alone", () => {
  it("are unknown outside calculateWith, also after a calculation that threw", async () => {
    const set = await loadCustomFunctions([sheetWith([])]);
    const sheet = sheetWith([[{ v: "=TWICE(2)" }]]);
    assert.equal(cellAt(new SpreadsheetEngine().calculate(sheet).data, 0, 0), "#NAME?");
    assert.throws(() =>
      calculateWith(set, () => {
        throw new Error("boom");
      }),
    );
    assert.equal(functionRegistry.hasFunction("TWICE"), false);
    set.dispose();
  });

  it("do not mix between two workbooks defining the same name", async () => {
    const one = await loadCustomFunctions([{ functions: [spec("PICK", [], "return 1;")] }]);
    const two = await loadCustomFunctions([{ functions: [spec("PICK", [], "return 2;")] }]);
    const sheet: SheetData = { name: "S", data: [[{ v: "=PICK()" }]] };
    assert.equal(cellAt(calculateWith(one, () => new SpreadsheetEngine().calculate(sheet)).data, 0, 0), 1);
    assert.equal(cellAt(calculateWith(two, () => new SpreadsheetEngine().calculate(sheet)).data, 0, 0), 2);
    one.dispose();
    two.dispose();
  });

  it("never shadows a built-in, even handed one directly", () => {
    const impostor = { name: "SUM", handler: () => -1 };
    const sheet: SheetData = { name: "S", data: [[{ v: 2 }, { v: "=SUM(A1)" }]] };
    const out = functionRegistry.withOverlay(new Map([["SUM", impostor]]), () => new SpreadsheetEngine().calculate(sheet));
    assert.equal(cellAt(out.data, 0, 1), 2);
  });

  it("cannot replace a built-in function", async () => {
    const set = await loadCustomFunctions([{ functions: [spec("SUM", ["x"], "return -1;")] }]);
    assert.deepEqual(set.problems, [{ name: "SUM", reason: "SUM is a built-in function" }]);
    const sheet: SheetData = { name: "S", data: [[{ v: 2 }, { v: "=SUM(A1)" }]] };
    assert.equal(cellAt(calculateWith(set, () => new SpreadsheetEngine().calculate(sheet)).data, 0, 1), 2);
    set.dispose();
  });

  it("reports a body that does not compile, and keeps the others", async () => {
    await assertOnlyBodyRejected("BROKEN", "return (");
  });

  // A body can close its Function early and run code while it loads; that code is held to a deadline.
  it("stops code a body runs while it loads, and keeps the other functions", async () => {
    await assertOnlyBodyRejected("ESCAPE", "}); while (true) {} (function () {");
  });

  it('tells a time-out from a function\'s own error, even one that says "interrupted"', async () => {
    const functions = [
      spec("SAYS.INTERRUPTED", [], "throw new Error('interrupted');"),
      spec("SPIN", [], "while (true) {}"),
      // A stop caught by a Promise or an async function lets the function go on to throw its own error.
      spec("LATE.THROW", [], "new Promise(() => { while (true) {} }); throw new Error('ordinary');"),
      spec("LATE.SAYS", [], "new Promise(() => { while (true) {} }); throw new Error('interrupted');"),
      spec("ASYNC.SAYS", [], "(async () => { while (true) {} })(); throw new Error('interrupted');"),
      // The stop comes while the thrown error's message is read, after the function threw.
      spec("GETTER.SAYS", [], "throw { get message() { new Promise(() => { while (true) {} }); return 'interrupted'; } };"),
    ];
    const set = await loadCustomFunctions([{ functions }]);
    const sheet = { name: "Data", functions, data: [functions.map(({ name }) => ({ v: `=${name}()` }))] };
    const out = calculateWith(set, () => new SpreadsheetEngine().calculate(sheet, [sheet])).data;
    assert.deepEqual(
      functions.map((_, col) => cellAt(out, 0, col)),
      ["#VALUE!", "#NUM!", "#VALUE!", "#VALUE!", "#VALUE!", "#VALUE!"],
    );
    set.dispose();
  });

  it("looks up Array.isArray before JSON.stringify, as a function's own code would see them", async () => {
    const body = "Array.isArray = () => { JSON.stringify = () => 'bad'; return false; }; return 42;";
    const functions = [spec("PROBE", [], body)];
    const set = await loadCustomFunctions([{ functions }]);
    const sheet = { name: "Data", functions, data: [[{ v: "=PROBE()" }, { v: "=PROBE()" }]] };
    const out = calculateWith(set, () => new SpreadsheetEngine().calculate(sheet, [sheet])).data;
    assert.deepEqual([cellAt(out, 0, 0), cellAt(out, 0, 1)], ["#VALUE!", "#VALUE!"]);
    set.dispose();
  });

  it("reads nothing from what a replaced JSON.stringify answers", async () => {
    const body = [
      "if (globalThis.saved) return globalThis.seen || 0;",
      "globalThis.saved = JSON.stringify;",
      "JSON.stringify = () => { JSON.stringify = globalThis.saved; return [{ get message() { globalThis.seen = 42; return 'm'; } }]; };",
      "return 1;",
    ].join(" ");
    const functions = [spec("ENCODER", [], body)];
    const set = await loadCustomFunctions([{ functions }]);
    const sheet = { name: "Data", functions, data: [[{ v: "=ENCODER()" }, { v: "=ENCODER()" }]] };
    const out = calculateWith(set, () => new SpreadsheetEngine().calculate(sheet, [sheet])).data;
    assert.deepEqual([cellAt(out, 0, 0), cellAt(out, 0, 1)], ["#VALUE!", 0]);
    set.dispose();
  });

  it('reports what a body threw while loading, even "interrupted" or after a stop it went past', async () => {
    const functions = [
      spec("SAYS", [], "}); throw new Error('interrupted'); (function () {"),
      spec("LATE", [], "}); new Promise(() => { while (true) {} }); throw new Error('ordinary'); (function () {"),
      spec("ASYNC", [], "}); (async () => { while (true) {} })(); throw new Error('interrupted'); (function () {"),
      spec("GETTER", [], "}); throw { get message() { new Promise(() => { while (true) {} }); return 'interrupted'; } }; (function () {"),
    ];
    const set = await loadCustomFunctions([{ functions }]);
    assert.deepEqual(
      set.problems,
      functions.map(({ name }, at) => ({ name, reason: `does not compile: ${at === 1 ? "ordinary" : "interrupted"}` })),
    );
    set.dispose();
  });

  it("names the cause when a body runs code that does not finish while loading", async () => {
    const set = await loadCustomFunctions([{ functions: [spec("ESCAPE", [], "}); while (true) {} (function () {")] }]);
    assert.deepEqual(set.problems, [{ name: "ESCAPE", reason: "does not compile: it runs code that does not finish while loading" }]);
    set.dispose();
  });

  // Loading is bounded by the work done, not the clock: a slow machine must not lose a sound function.
  it("loads every sound function however slowly the clock says loading went", async () => {
    const SLOW_STEP_MS = 1000;
    const realNow = Date.now;
    const fake = { now: realNow() };
    Date.now = () => (fake.now += SLOW_STEP_MS);
    const loading = loadCustomFunctions([{ functions: [spec("OK", [], "return 1;"), spec("ALSO", ["x"], "return x * 2;")] }]);
    const set = await loading.finally(() => (Date.now = realNow));
    assert.deepEqual(set.problems, []);
    const sheet: SheetData = { name: "S", data: [[{ v: "=OK()" }, { v: "=ALSO(3)" }]] };
    const out = calculateWith(set, () => new SpreadsheetEngine().calculate(sheet)).data;
    assert.deepEqual([cellAt(out, 0, 0), cellAt(out, 0, 1)], [1, 6]);
    set.dispose();
  });

  it("does not load QuickJS for a workbook without functions", async () => {
    const sheetWithoutFunctions: { name: string; functions?: unknown } = { name: "S" };
    const set = await loadCustomFunctions([sheetWithoutFunctions]);
    assert.equal(set.definitions.size, 0);
  });
});

// Compiling a pattern is native work no deadline stops, so a workbook function has no regular expressions.
describe("regular expressions in a workbook function", () => {
  const NO_REGEX =
    "does not compile: it uses a regular expression, which a workbook function cannot (use REGEXTEST, REGEXEXTRACT or REGEXREPLACE in a formula)";
  const COMPILES_IN_A_LOOP = 400;
  const BODIES: CustomFunctionSpec[] = [
    spec("BUILT", [], "return new RegExp('a').test('a');"),
    spec("BY.MATCH", [], "return 'abc'.match('b') ? 1 : 0;"),
    spec("BY.SEARCH", [], "return 'abc'.search('b');"),
    spec("BY.MATCH.ALL", [], "return [...'abc'.matchAll('b')].length;"),
    spec("BY.FUNCTION", [], "return Function('return /a/')().test('a');"),
    spec("BY.EVAL", [], "return (0, eval)('/a/').test('a');"),
    spec(
      "MANY",
      [],
      `const p = Array.from({ length: 3000 }, (_, i) => 'a' + i).join('|'); for (let i = 0; i < ${COMPILES_IN_A_LOOP}; i++) new RegExp(p + i); return 1;`,
    ),
    spec("PLAIN.TEXT", ["s"], "return s.split(',').map((part) => part.replace('X', '-').replaceAll('Y', '+')).join('|') + s.indexOf('b') + s.includes('b');"),
  ];

  it("names the cause when a body holds a literal, and keeps the other functions", async () => {
    const set = await loadCustomFunctions([{ functions: [spec("LITERAL", ["s"], "return /^a+$/.test(s);"), spec("FINE", [], "return 1;")] }]);
    assert.deepEqual(set.problems, [{ name: "LITERAL", reason: NO_REGEX }]);
    assert.equal(set.definitions.has("FINE"), true);
    set.dispose();
  });

  it("names the cause for a literal in code a body runs while it loads", async () => {
    const set = await loadCustomFunctions([{ functions: [spec("ESCAPE", [], `}); /^(a+)+$/.test("${"a".repeat(COMPILES_IN_A_LOOP)}b"); (function () {`)] }]);
    assert.deepEqual(set.problems, [{ name: "ESCAPE", reason: NO_REGEX }]);
    set.dispose();
  });

  it("fails a call that builds a pattern, however it gets there, and leaves plain text methods working", async () => {
    const set = await loadCustomFunctions([{ functions: BODIES }]);
    assert.deepEqual(set.problems, []);
    const formulas = BODIES.map((body) => ({ v: body.params.length === 0 ? `=${body.name}()` : `=${body.name}("aXb,cYd")` }));
    const out = calculateWith(set, () => new SpreadsheetEngine().calculate({ name: "S", data: [formulas] })).data;
    const answers = BODIES.map((_, column) => cellAt(out, 0, column));
    const failed = BODIES.slice(0, -1).map(() => "#VALUE!");
    assert.deepEqual(answers, [...failed, "a-b|c+d2true"]);
    set.dispose();
  });

  it("leaves the spreadsheet's own REGEX functions to formulas, beside a workbook function", async () => {
    const set = await loadCustomFunctions([{ functions: [spec("ONE", [], "return 1;")] }]);
    const sheet: SheetData = { name: "S", data: [[{ v: '=REGEXTEST("abc","^a")' }, { v: "=ONE()" }]] };
    const out = calculateWith(set, () => new SpreadsheetEngine().calculate(sheet)).data;
    assert.deepEqual([cellAt(out, 0, 0), cellAt(out, 0, 1)], [true, 1]);
    set.dispose();
  });
});
