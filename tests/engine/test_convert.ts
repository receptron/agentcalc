// CONVERT: Microsoft's examples, every answer Excel recorded in IronCalc's CONVERT workbooks
// (fixtures/convert-reference.json, from tests/tools/extract_convert_reference.py), the documented
// errors, and generated properties. Rerun with CONVERT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { convertUnits, namedUnit, unitReadings } from "../../src/engine/unitConversion.ts";
import { UNITS, type Unit } from "../../src/engine/unitTable.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

/** The largest relative difference from Excel's recorded answers (one Rankine-to-kelvin row). */
const RECORDED_RELATIVE = 1e-13;
const PROPERTY_RELATIVE = 1e-12;

/** Temperatures pass through offsets of this size, so their error is measured against it. */
const TEMPERATURE_OFFSET = 1000;

/** `actual` is a number within `relative` of `scale`: `expected`, or 1 when `expected` is 0. */
function near(actual: unknown, expected: number, relative: number, label: string, scale = Math.abs(expected) || 1): void {
  assert.equal(typeof actual, "number", `${label}: ${String(actual)}`);
  assert.ok(Math.abs(Number(actual) - expected) <= relative * scale, `${label}: ${String(actual)} vs ${expected}`);
}

type Recorded = [string, number | string];
const isRecorded = (value: unknown): value is Recorded => Array.isArray(value) && value.length === 2 && typeof value[0] === "string";
const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/convert-reference.json", import.meta.url), "utf8"));
const RECORDED: Recorded[] = Array.isArray(parsed) ? parsed.filter(isRecorded) : [];

describe("Microsoft's examples", () => {
  it("convert mass, temperature, area and length", () => {
    near(formulaValue('=CONVERT(1,"lbm","kg")'), 0.45359237, RECORDED_RELATIVE, "lbm");
    assert.equal(formulaValue('=CONVERT(68,"F","C")'), 20);
    assert.equal(String(formulaValue('=CONVERT(2.5,"ft","sec")')), "#N/A");
    near(formulaValue('=CONVERT(CONVERT(100,"ft","m"),"ft","m")'), 9.290304, RECORDED_RELATIVE, "square feet");
    near(formulaValue('=CONVERT(6,"C","F")'), 42.8, RECORDED_RELATIVE, "C to F");
    near(formulaValue('=CONVERT(6,"tsp","tbs")'), 2, RECORDED_RELATIVE, "tsp");
    near(formulaValue('=CONVERT(6,"mi","km")'), 9.656064, RECORDED_RELATIVE, "mi");
    near(formulaValue('=CONVERT(6,"km","mi")'), 3.728227153424, RECORDED_RELATIVE, "km");
    near(formulaValue('=CONVERT(6,"in","ft")'), 0.5, RECORDED_RELATIVE, "in");
    near(formulaValue('=CONVERT(6,"cm","in")'), 2.36220472440945, RECORDED_RELATIVE, "cm");
  });

  it("gallons as the recorded workbooks size them, not the page's 22.71741274", () => {
    near(formulaValue('=CONVERT(6,"gal","l")'), 22.712470704, RECORDED_RELATIVE, "gal");
  });
});

/** Each formula answers what Excel recorded: the error as written, a number within the recorded tolerance. */
function assertAnswersRecorded(cases: readonly Recorded[]): void {
  cases.forEach(([formula, excel]) => {
    const value = formulaValue(formula);
    if (typeof excel === "string") assert.equal(String(value), excel, formula);
    else near(value, excel, RECORDED_RELATIVE, formula);
  });
}

describe("answers Excel recorded", () => {
  it("in IronCalc's CONVERT workbooks", () => {
    assert.ok(RECORDED.length > 0, "the fixture loads");
    assertAnswersRecorded(RECORDED);
  });
});

describe("names", () => {
  it("are read with case, and a prefix only on a unit that takes one", () => {
    assert.equal(String(formulaValue('=CONVERT(1,"KM","m")')), "#N/A");
    assert.equal(formulaValue('=CONVERT(1,"km","m")'), 1000);
    assert.equal(formulaValue('=CONVERT(1,"dam","m")'), 10);
    assert.equal(formulaValue('=CONVERT(1,"em","m")'), 10);
    assert.equal(String(formulaValue('=CONVERT(1,"kmi","m")')), "#N/A");
    assert.equal(formulaValue('=CONVERT(1,"ms","s")'), 0.001);
  });

  it("square or cube a prefix with an area or a volume", () => {
    assert.equal(formulaValue('=CONVERT(1,"km2","m2")'), 1e6);
    assert.equal(formulaValue('=CONVERT(1,"cm^3","l")'), 0.001);
    assert.equal(formulaValue('=CONVERT(1,"kar","m2")'), 1e5);
  });

  it("take a binary prefix on bits and bytes only", () => {
    assert.equal(formulaValue('=CONVERT(1,"kibyte","byte")'), 1024);
    assert.equal(formulaValue('=CONVERT(1,"Gibit","Mibit")'), 1024);
    assert.equal(String(formulaValue('=CONVERT(1,"kim","m")')), "#N/A");
  });

  it("match a whole name before a prefix: pc is a parsec, pt a pint", () => {
    assert.equal(namedUnit("pc")?.unit.names[0], "parsec");
    assert.equal(namedUnit("pt")?.unit.group, "volume");
    assert.equal(namedUnit("pT")?.unit.group, "magnetism");
  });

  it("fall back to a later reading when the first does not fit the other unit: pc against an energy is pico-calorie", () => {
    assert.deepEqual(
      unitReadings("pc").map((reading) => [reading.unit.names[0], reading.scale]),
      [
        ["parsec", 1],
        ["c", 1e-12],
      ],
    );
    assert.equal(formulaValue('=CONVERT(1,"pc","J")'), 4.184e-12);
    assert.equal(formulaValue('=CONVERT(1,"c","pc")'), 1e12);
    near(formulaValue('=CONVERT(1,"pc","m")'), 3.0856775812815532e16, RECORDED_RELATIVE, "parsec");
    assert.equal(String(formulaValue('=CONVERT(1,"kpc","c")')), "#N/A");
  });
});

/** Answers Excel recorded in formulon's convert goldens (Mac en-US, Mac ja-JP and Win ja-JP agree). */
const FORMULON_RECORDED: readonly Recorded[] = [
  ['=CONVERT(1,"SI_at","Pa")', 98066.51],
  ['=CONVERT(1,"at","SI_at")', 1.033227347440018],
  ['=CONVERT(1,"pc","J")', 4.184e-12],
  ['=CONVERT(1,"c","pc")', 1e12],
  ['=CONVERT(1,"pc","m")', 3.0856775812815532e16],
  ['=CONVERT(1,"kpc","c")', "#N/A"],
  ['=CONVERT(1,"kK","C")', 726.85],
  ['=CONVERT(1,"C","kK")', 0.27415],
  ['=CONVERT(1,"Reau","kK")', 274.4],
  ['=CONVERT(1,"kK","Rank")', 1.8],
  ['=CONVERT(1,"kK","F")', 1340.3300000000002],
  ['=CONVERT(1,"kC","K")', "#N/A"],
];

describe("answers Excel recorded in formulon's convert goldens", () => {
  it("SI_at, pc as pico-calorie, and kelvin's prefix", () => {
    assertAnswersRecorded(FORMULON_RECORDED);
  });
});

describe("errors", () => {
  it("#VALUE! for a number that is not one; #N/A for a unit not found or groups that differ", () => {
    assert.equal(String(formulaValue('=CONVERT(TRUE,"m","cm")')), "#VALUE!");
    assert.equal(String(formulaValue('=CONVERT("x","m","cm")')), "#VALUE!");
    assert.equal(formulaValue('=CONVERT("2","m","cm")'), 200);
    assert.equal(String(formulaValue('=CONVERT(1,"","m")')), "#N/A");
    assert.equal(String(formulaValue('=CONVERT(1,"m","s")')), "#N/A");
    assert.equal(String(formulaValue('=CONVERT(1,1,"m")')), "#N/A");
  });

  it("an error in an argument is the answer", () => {
    assert.equal(String(formulaValue('=CONVERT(1/0,"m","cm")')), "#DIV/0!");
    assert.equal(String(formulaValue('=CONVERT(1,"m",1/0)')), "#DIV/0!");
  });
});

describe("over a range", () => {
  it("goes element by element", () => {
    assert.deepEqual(spilledBeside('=CONVERT(A1:A2,"m","cm")', [[1], [2]]), [[100], [200]]);
  });
});

const baseSeed = Number(process.env.CONVERT_SEED ?? Date.now() % 1_000_000);
const TRIALS = 300;
const VALUE_SPREAD = 1000;

/** Prefixes the generated names put before a unit that takes one. */
const SAMPLE_PREFIXES = ["k", "m", "da", "u", "G"];
const BINARY_SAMPLE = "Mi";

const writtenNames = (unit: Unit): string[] => {
  if (!unit.prefixed) return [...unit.names];
  const binary = unit.group === "information" ? [BINARY_SAMPLE] : [];
  return unit.names.flatMap((name) => [name, ...[...SAMPLE_PREFIXES, ...binary].map((prefix) => prefix + name)]);
};

const unitsOf = (group: Unit["group"]): string[] => UNITS.filter((unit) => unit.group === group).flatMap(writtenNames);
const GROUPS = [...new Set(UNITS.map((unit) => unit.group))];

function convertedNumber(value: number, from: string, to: string): number {
  const result = convertUnits(value, from, to);
  if (isSpreadsheetErrorValue(result)) throw new Error(`${from} to ${to}: ${result.toString()}`);
  return result;
}

function sameGroupNames(random: Random): [string, string, string] {
  const names = unitsOf(pick(random, GROUPS));
  return [pick(random, names), pick(random, names), pick(random, names)];
}

const PREFIX_DROPPING_SCALES = new Set(["Rank", "Reau"]);
const isPrefixedKelvin = (name: string): boolean => {
  const named = namedUnit(name);
  return named?.unit.names[0] === "K" && named.scale !== 1;
};
const dropsKelvinPrefix = (name: string): boolean => PREFIX_DROPPING_SCALES.has(namedUnit(name)?.unit.names[0] ?? "");

/** Excel drops kelvin's prefix against Rankine and Réaumur, so a step between them does not compose. */
const composes = (names: readonly string[]): boolean => !(names.some(isPrefixedKelvin) && names.some(dropsKelvinPrefix));

/** A temperature's offsets, written in `name`'s prefixed unit, bound its error; else `expected` does. */
function scaleFor(name: string, expected: number): number {
  const named = namedUnit(name);
  const magnitude = Math.abs(expected) || 1;
  return named?.unit.group === "temperature" ? Math.max(magnitude, TEMPERATURE_OFFSET / named.scale) : magnitude;
}

describe(`generated conversions (seed ${baseSeed})`, () => {
  it("return the number when converted back", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: TRIALS }).forEach(() => {
      const [from, to] = sameGroupNames(random);
      const value = (random() - 1 / 2) * VALUE_SPREAD;
      const back = convertedNumber(convertedNumber(value, from, to), to, from);
      near(back, value, PROPERTY_RELATIVE, `seed ${baseSeed}: ${value} ${from} to ${to} and back`, scaleFor(from, value));
    });
  });

  it("answer the same through a third unit of the group", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: TRIALS }).forEach(() => {
      const [from, through, to] = sameGroupNames(random);
      if (!composes([from, through, to])) return;
      const value = (random() - 1 / 2) * VALUE_SPREAD;
      const direct = convertedNumber(value, from, to);
      const twoSteps = convertedNumber(convertedNumber(value, from, through), through, to);
      near(twoSteps, direct, PROPERTY_RELATIVE, `seed ${baseSeed}: ${value} ${from} via ${through} to ${to}`, scaleFor(to, direct));
    });
  });
});

const PREFIXED_KELVINS = writtenNames(UNITS.find((unit) => unit.names[0] === "K") ?? UNITS[0]).filter(isPrefixedKelvin);
const TEMPERATURES = UNITS.filter((unit) => unit.group === "temperature").flatMap((unit) => unit.names);

describe(`generated temperatures with a prefixed kelvin (seed ${baseSeed})`, () => {
  it("drop the prefix against Rankine and Réaumur and keep it against C, F and K", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: TRIALS }).forEach(() => {
      const [kelvin, other] = [pick(random, PREFIXED_KELVINS), pick(random, TEMPERATURES)];
      const value = (random() - 1 / 2) * VALUE_SPREAD;
      const scale = dropsKelvinPrefix(other) ? 1 : (namedUnit(kelvin)?.scale ?? 1);
      const label = `seed ${baseSeed}: ${value} ${kelvin} and ${other}`;
      const forward = convertedNumber(value * scale, "K", other);
      near(convertedNumber(value, kelvin, other), forward, PROPERTY_RELATIVE, label, scaleFor(other, forward));
      near(convertedNumber(value, other, kelvin), convertedNumber(value, other, "K") / scale, PROPERTY_RELATIVE, label, scaleFor(kelvin, value));
    });
  });
});

describe("names with more than one reading", () => {
  const PREFIX_SWEEP = [
    "da",
    "Y",
    "Z",
    "E",
    "P",
    "T",
    "G",
    "M",
    "k",
    "h",
    "e",
    "d",
    "c",
    "m",
    "u",
    "n",
    "p",
    "f",
    "a",
    "z",
    "y",
    "ki",
    "Mi",
    "Gi",
    "Ti",
    "Pi",
    "Ei",
    "Zi",
    "Yi",
  ];
  const ALL_NAMES = UNITS.flatMap((unit) => unit.names);
  const ENERGIES = unitsOf("energy");
  const LENGTHS = unitsOf("length");

  it("are only pc among every unit name, bare or behind any prefix", () => {
    const written = [...new Set(ALL_NAMES.flatMap((name) => [name].concat(PREFIX_SWEEP.map((prefix) => prefix + name))))];
    assert.deepEqual(
      written.filter((name) => unitReadings(name).length > 1),
      ["pc"],
    );
  });

  it("read pc as a parsec against every length and as pico-calorie against every energy", () => {
    LENGTHS.forEach((length) => assert.equal(convertUnits(1, "pc", length), convertUnits(1, "parsec", length), length));
    ENERGIES.forEach((energy) => {
      near(convertUnits(1, "pc", energy), convertedNumber(1e-12, "c", energy), PROPERTY_RELATIVE, `pc to ${energy}`);
      near(convertUnits(1, energy, "pc"), convertedNumber(1e12, energy, "c"), PROPERTY_RELATIVE, `${energy} to pc`);
    });
  });
});
