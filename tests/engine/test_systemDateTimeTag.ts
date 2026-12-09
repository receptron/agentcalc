// The system date and time tags (`[$-F800]`, `[$-x-sysdate]`, `[$-F400]`, `[$-x-systime]`): a first section
// under one writes Mac Excel ja-JP's long date or time in place of its own code. Expected answers are Mac
// Excel ja-JP's, as formulon recorded them (tests/engine/fixtures/system-date-time-excel.json). The generated
// part checks that a code with no system tag in its first section is left as written, and that one with a
// system tag answers as the bare system code does. Rerun with SYSTEM_TAG_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { systemKindOf, withSystemDateTime } from "../../src/engine/systemDateTimeTag.ts";
import { formatNumber, isDateFormat } from "../../src/engine/formatter.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const LONG_DATE = 'yyyy"年"m"月"d"日" aaaa';
const TIME = "h:mm:ss";
const MARCH_5_2024 = 45356;

describe("which locale tags are system ones", () => {
  it("reads F800 and x-sysdate as the date, F400 and x-systime as the time, the LCID's low 16 bits deciding", () => {
    ["F800", "f800", "10F800", "0F800", "x-sysdate", "X-SysDate"].forEach((tag) => assert.equal(systemKindOf(tag), "date", tag));
    ["F400", "1F400", "x-systime", "X-SYSTIME"].forEach((tag) => assert.equal(systemKindOf(tag), "time", tag));
  });

  it("reads no other tag as one", () => {
    ["", "409", "411", "F80", "F8000", "F801", "F4", "ja-JP-x-sysdate", "x-sysdate2", "xF800", "F800,1", "en-US", "-"].forEach((tag) =>
      assert.equal(systemKindOf(tag), undefined, tag),
    );
  });
});

describe("a code under a system tag", () => {
  it("writes the first section as the system code, the tag and its own code dropped", () => {
    assert.equal(withSystemDateTime("[$-F800]"), LONG_DATE);
    assert.equal(withSystemDateTime("[$-10F800]dddd"), LONG_DATE);
    assert.equal(withSystemDateTime("[$-x-systime]0.00"), TIME);
    assert.equal(withSystemDateTime("[$-F800]0;0;@"), `${LONG_DATE};0;@`);
  });

  it("keeps the first section's colours and conditions", () => {
    assert.equal(withSystemDateTime("[Red][$-F800]"), `[Red]${LONG_DATE}`);
    assert.equal(withSystemDateTime("[>=1][$-F400]h;0"), `[>=1]${TIME};0`);
  });

  it("leaves every other code as written", () => {
    ["", "0", "yyyy-mm-dd", "[$-411]dddd", "0;[$-F800]", '"[$-F800]"0', "\\[$-F800]0", "[$-F800]@", "[$-ja-JP-x-sysdate]", "０．０", "[$-F801]"].forEach(
      (code) => assert.equal(withSystemDateTime(code), code, code),
    );
  });
});

describe("TEXT and the display under a system tag", () => {
  it("writes the date and time as Mac Excel ja-JP does", () => {
    assert.equal(formulaValue('=TEXT(DATE(2024,3,5),"[$-F800]")'), "2024年3月5日 火曜日");
    assert.equal(formulaValue('=TEXT(5,"[$-x-sysdate]0;0")'), "1900年1月5日 木曜日");
    assert.equal(formulaValue('=TEXT(TIME(13,7,9),"[$-F400]")'), "13:07:09");
  });

  it("answers #VALUE! for a negative number, and keeps refusing a system tag after a language", () => {
    assert.equal(formulaValue('=TEXT(-1,"[$-x-sysdate]")'), "#VALUE!");
    assert.equal(formulaValue('=TEXT(-1,"[$-F400]")'), "#VALUE!");
    assert.equal(formulaValue('=TEXT(1,"[$-ja-JP-x-sysdate]")'), "#VALUE!");
    assert.equal(formulaValue('=TEXT(-5,"[$-x-sysdate]0;0")'), "5");
  });

  it("shows a cell formatted with one as the date, and reads the code as a date code", () => {
    assert.equal(formatNumber(MARCH_5_2024, "[$-F800]"), "2024年3月5日 火曜日");
    assert.equal(formatNumber(0.5, "[$-x-systime]"), "12:00:00");
    assert.equal(isDateFormat("[$-F800]"), true);
    assert.equal(isDateFormat("[$-F801]"), false);
  });
});

describe("recorded Excel answers", () => {
  recordedCases("system-date-time-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}`, () => assertRecordedCase(recorded));
  });
});

const SEED = Number(process.env["SYSTEM_TAG_SEED"] ?? 1000);
const CASES = 300;
const SYSTEM_TAGS: Readonly<Record<string, string>> = {
  "[$-F800]": LONG_DATE,
  "[$-x-sysdate]": LONG_DATE,
  "[$-10F800]": LONG_DATE,
  "[$-F400]": TIME,
  "[$-x-systime]": TIME,
};
const OTHER_TAGS = ["[$-411]", "[$-409]", "[$-F801]", "", '"[$-F800]"'];
const TAGS = [...Object.keys(SYSTEM_TAGS), ...OTHER_TAGS];
const BODIES = ["", "0", "0.00", "dddd", "yyyy", "h:mm", "General", '"x"'];
// A colour and a condition stay with the system code; a `[DBNum]` goes with the section's own code.
const BRACKETS: Readonly<Record<string, string>> = { "": "", "[Red]": "[Red]", "[>=0]": "[>=0]", "[DBNum1]": "" };
const RESTS = ["", ";0", ";[$-F800]", ";0;0", ";@"];
const VALUES = [0, 0.5, 1, 1234.5, MARCH_5_2024, MARCH_5_2024 + 0.75];

interface GeneratedCode {
  code: string;
  /** The code Excel reads it as when its first section is under a system tag, else undefined. */
  systemCode: string | undefined;
}

function generatedCode(random: Random): GeneratedCode {
  const [bracket, tag, body, rest] = [pick(random, Object.keys(BRACKETS)), pick(random, TAGS), pick(random, BODIES), pick(random, RESTS)];
  const system = SYSTEM_TAGS[tag];
  return { code: bracket + tag + body + rest, systemCode: system === undefined ? undefined : `${BRACKETS[bracket] ?? ""}${system}${rest}` };
}

const textOf = (value: number, code: string): unknown => formulaValue(`=TEXT(${value},"${code.replaceAll('"', '""')}")`);

describe(`generated codes (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  Array.from({ length: CASES }, () => ({ ...generatedCode(random), value: pick(random, VALUES) })).forEach(({ code, systemCode, value }) => {
    it(`${code} at ${value}`, () => {
      if (systemCode === undefined) return assert.equal(withSystemDateTime(code), code);
      assert.equal(withSystemDateTime(code), systemCode);
      assert.equal(textOf(value, code), textOf(value, systemCode));
    });
  });
});
