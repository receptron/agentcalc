// TEXTBEFORE / TEXTAFTER / TEXTSPLIT over empty text and empty or oversized delimiters, TEXT's empty
// format and ARRAYTOTEXT's strict format over blank cells, as Excel answers them. The recorded cases are
// Excel's (tests/engine/fixtures/empty-text-delimiters-excel.json). The generated check compares the
// engine with a naive model of the same rules; rerun one seed with EMPTY_TEXT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { errorCodeOf, type CellValue } from "../../src/engine/index.ts";
import { formulaValue, valueBelow } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

describe("Excel's recorded answers", () => {
  recordedCases("empty-text-delimiters-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

describe("TEXT with an empty format and ARRAYTOTEXT's strict format", () => {
  it("writes a negative number as its sign alone, anything else as empty text", () => {
    assert.equal(formulaValue('=TEXT(-42,"")'), "-");
    assert.equal(formulaValue('=TEXT(-1E-300,"")'), "-");
    assert.equal(formulaValue('=TEXT(0,"")'), "");
    assert.equal(formulaValue('=TEXT(42,"")'), "");
  });

  it("writes a blank cell as nothing and a formula's empty text as quotes", () => {
    assert.equal(valueBelow([["a"], [""], ['=""']], "=ARRAYTOTEXT(A1:A3,1)"), '{"a";;""}');
    assert.equal(valueBelow([["a"], [""], ['=""']], "=ARRAYTOTEXT(A1:A3)"), "a, , ");
  });
});

type Model = string | { error: string };
type Instance = number | "left out" | "blank";

interface BesideCall {
  side: "TEXTBEFORE" | "TEXTAFTER";
  text: string;
  delimiters: string[];
  instance: Instance;
  ignoreCase: boolean;
  matchEnd: boolean;
  ifNotFound: string | null;
}

const TEXTS = ["", "a-b-c", "abc", "del", "x--y-", "A-b", "-", "aXbxc"];
const DELIMITERS = [["-"], ["--"], [""], ["deli"], ["x"], ["B"], ["-", ""], ["--", "x"]];
const INSTANCES: readonly Instance[] = ["left out", "blank", 1, 2, -1, -2, 0, 1.5, -1.5, -0.5, 0.5, 3, 5, -5, 6, -6, 100, -100];
const NOT_FOUND = { error: "#N/A" };
const REFUSED = { error: "#VALUE!" };

const besideCall = (random: Random): BesideCall => ({
  side: pick(random, ["TEXTBEFORE", "TEXTAFTER"] as const),
  text: pick(random, TEXTS),
  delimiters: pick(random, DELIMITERS),
  instance: pick(random, INSTANCES),
  ignoreCase: random() < 0.5,
  matchEnd: random() < 0.5,
  ifNotFound: random() < 0.5 ? null : "nf",
});

const quoted = (text: string): string => `"${text}"`;
const delimiterArgument = (delimiters: string[]): string => (delimiters.length === 1 ? quoted(delimiters[0] ?? "") : `{${delimiters.map(quoted).join(",")}}`);
const instanceArgument = (instance: Instance): string => (instance === "left out" ? "" : instance === "blank" ? "Z99" : String(instance));

function besideFormula(call: BesideCall): string {
  const flags = [call.ignoreCase ? "1" : "0", call.matchEnd ? "1" : "0", call.ifNotFound === null ? "" : quoted(call.ifNotFound)];
  return `=${call.side}(${[quoted(call.text), delimiterArgument(call.delimiters), instanceArgument(call.instance), ...flags].join(",")})`;
}

/** Every non-overlapping match scanning from the left, the first listed delimiter winning a tie. */
function matchesOf(text: string, delimiters: string[], ignoreCase: boolean): [number, number][] {
  const fold = (value: string): string => (ignoreCase ? value.toLowerCase() : value);
  const found: [number, number][] = [];
  const cursor = { at: 0 };
  while (cursor.at <= text.length) {
    const hits = delimiters.map((delimiter) => [fold(text).indexOf(fold(delimiter), cursor.at), delimiter.length]).filter(([start = -1]) => start >= 0);
    const first = hits.reduce<number[] | null>((best, hit) => (best === null || (hit[0] ?? 0) < (best[0] ?? 0) ? hit : best), null);
    if (first === null) break;
    const [start = 0, length = 0] = first;
    found.push([start, start + length]);
    cursor.at = start + length;
  }
  return found;
}

function besideModel(call: BesideCall): Model {
  const instance = call.instance === "left out" ? 1 : call.instance === "blank" ? 0 : Math.floor(call.instance);
  const { text } = call;
  const cut = ([start, end]: [number, number]): string => (call.side === "TEXTBEFORE" ? text.slice(0, start) : text.slice(end));
  if (instance === 0) return REFUSED;
  if (call.delimiters.includes("")) return cut(instance > 0 ? [0, 0] : [text.length, text.length]);
  const shortest = Math.min(...call.delimiters.map((delimiter) => delimiter.length));
  if (call.instance !== "left out" && (Math.abs(instance) > text.length || shortest > text.length)) return REFUSED;
  const found = matchesOf(text, call.delimiters, call.ignoreCase);
  const edges: [number, number][] = instance > 0 ? [...found, [text.length, text.length]] : [[0, 0], ...found];
  const candidates = call.matchEnd ? edges : found;
  const match = instance > 0 ? candidates[instance - 1] : candidates[candidates.length + instance];
  return match ? cut(match) : (call.ifNotFound ?? NOT_FOUND);
}

const answerOf = (value: CellValue): Model => {
  const code = errorCodeOf(value);
  return code ? { error: code } : String(value);
};

const SPLIT_TEXTS = ["", "a,b", "a,b;c", "abc"];
const SPLIT_DELIMITERS = [[","], [";"], [""], [",", ""], [], ["--"]];

/** TEXTSPLIT's #VALUE! cases: empty text, no delimiter, or an empty one anywhere. */
const splitRefused = (text: string, delimiters: string[]): boolean => text === "" || delimiters.length === 0 || delimiters.includes("");

const splitArgument = (delimiters: string[]): string => (delimiters.length === 0 ? "" : delimiterArgument(delimiters));

const baseSeed = Number(process.env["EMPTY_TEXT_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 400;

describe(`generated TEXTBEFORE / TEXTAFTER / TEXTSPLIT calls (seed ${baseSeed})`, () => {
  it("TEXTBEFORE and TEXTAFTER answer as the model of Excel's rules", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const call = besideCall(random);
      const formula = besideFormula(call);
      assert.deepEqual(answerOf(formulaValue(formula)), besideModel(call), `seed ${baseSeed}: ${formula}`);
    });
  });

  it("TEXTSPLIT is #VALUE! exactly for empty text, no delimiter or an empty one", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const [text, columns, rows] = [pick(random, SPLIT_TEXTS), pick(random, SPLIT_DELIMITERS), pick(random, SPLIT_DELIMITERS)];
      const formula = `=INDEX(TEXTSPLIT(${quoted(text)},${splitArgument(columns)},${splitArgument(rows)}),1,1)`;
      const refused = isDeepStrictEqual(answerOf(formulaValue(formula)), REFUSED);
      assert.equal(refused, splitRefused(text, [...columns, ...rows]), `seed ${baseSeed}: ${formula}`);
    });
  });
});
