/**
 * The units CONVERT knows: Microsoft's list, each with its size in its group's base unit. Sizes are
 * the ones Excel answers for CONVERT(1, unit, base).
 */

type UnitGroup =
  "mass" | "length" | "time" | "pressure" | "force" | "energy" | "power" | "magnetism" | "temperature" | "volume" | "area" | "information" | "speed";

export interface Unit {
  readonly names: readonly string[];
  readonly group: UnitGroup;
  readonly size: number;
  /** Takes a decimal prefix (and, for bits and bytes, a binary one). */
  readonly prefixed: boolean;
  /** 2 for an area, 3 for a volume written from a length: a prefix is squared or cubed with it. */
  readonly power: number;
}

const LINEAR = 1;
const SQUARED = 2;
const CUBED = 3;

const INCH_M = 0.0254;
const FOOT_M = 0.3048;
const YARD_M = 0.9144;
export const MILE_M = 1609.344;
export const NAUTICAL_MILE_M = 1852;
const LIGHT_YEAR_M = 9460730472580800;
const ANGSTROM_M = 1e-10;
const PICA_POINT_M = INCH_M / 72;
const GALLON_M3 = 0.003785411784;
const SECONDS_PER_HOUR = 3600;

type UnitRow = readonly [names: string, size: number, prefixed?: boolean, power?: number];

const rows = (group: UnitGroup, entries: readonly UnitRow[]): Unit[] =>
  entries.map(([names, size, prefixed = false, power = LINEAR]) => ({ names: names.split(" "), group, size, prefixed, power }));

const MASS_G: readonly UnitRow[] = [
  ["g", 1, true],
  ["sg", 14593.902937206363],
  ["lbm", 453.59237],
  ["u", 1.660538782e-24, true],
  ["ozm", 28.349523125],
  ["grain", 0.06479891],
  ["cwt shweight", 45359.237],
  ["uk_cwt lcwt hweight", 50802.34544],
  ["stone", 6350.29318],
  ["ton", 907184.74],
  ["uk_ton LTON brton", 1016046.9088],
];

const LENGTH_M: readonly UnitRow[] = [
  ["m", 1, true],
  ["mi", MILE_M],
  ["Nmi", NAUTICAL_MILE_M],
  ["in", INCH_M],
  ["ft", FOOT_M],
  ["yd", YARD_M],
  ["ang", ANGSTROM_M, true],
  ["ell", 1.143],
  ["ly", LIGHT_YEAR_M, true],
  ["parsec pc", 3.0856775812815532e16, true],
  ["Picapt Pica", PICA_POINT_M],
  ["pica", INCH_M / 6],
  ["survey_mi", 1609.3472186944373],
];

const TIME_S: readonly UnitRow[] = [
  ["yr", 31557600],
  ["day d", 86400],
  ["hr", SECONDS_PER_HOUR],
  ["mn min", 60],
  ["sec s", 1, true],
];

const PRESSURE_PA: readonly UnitRow[] = [
  ["Pa p", 1, true],
  ["atm at", 101325, true],
  ["mmHg", 133.322, true],
  ["psi", 6894.7572931683617],
  ["Torr", 133.32236842105263],
  // Not on Microsoft's page, yet Excel knows it, at its own 98066.51 rather than the exact 98066.5.
  ["SI_at", 98066.51, true],
];

const FORCE_N: readonly UnitRow[] = [
  ["N", 1, true],
  ["dyn dy", 1e-5, true],
  ["lbf", 4.4482216152605005],
  ["pond", 9.80665e-3, true],
];

const ENERGY_J: readonly UnitRow[] = [
  ["J", 1, true],
  ["e", 1e-7, true],
  ["c", 4.184, true],
  ["cal", 4.1868, true],
  ["eV ev", 1.602176487e-19, true],
  ["HPh hh", 2684519.5376961729],
  ["Wh wh", SECONDS_PER_HOUR, true],
  ["flb", 1.3558179483314003],
  ["BTU btu", 1055.05585262],
];

const POWER_W: readonly UnitRow[] = [
  ["HP h", 745.69987158227025],
  ["PS", 735.49875],
  ["W w", 1, true],
];

const MAGNETISM_T: readonly UnitRow[] = [
  ["T", 1, true],
  ["ga", 1e-4, true],
];

const VOLUME_M3: readonly UnitRow[] = [
  ["tsp", GALLON_M3 / 768],
  ["tspm", 5e-6],
  ["tbs", GALLON_M3 / 256],
  ["oz", GALLON_M3 / 128],
  ["cup", GALLON_M3 / 16],
  ["pt us_pt", GALLON_M3 / 8],
  ["uk_pt", 5.6826125e-4, true],
  ["qt", GALLON_M3 / 4],
  ["uk_qt", 1.1365225e-3],
  ["gal", GALLON_M3],
  ["uk_gal", 4.54609e-3],
  ["l L lt", 1e-3, true],
  ["ang3 ang^3", ANGSTROM_M ** CUBED, true, CUBED],
  ["barrel", 0.158987294928],
  ["bushel", 0.03523907016688],
  ["ft3 ft^3", FOOT_M ** CUBED],
  ["in3 in^3", INCH_M ** CUBED],
  ["ly3 ly^3", LIGHT_YEAR_M ** CUBED],
  ["m3 m^3", 1, true, CUBED],
  ["mi3 mi^3", MILE_M ** CUBED],
  ["yd3 yd^3", YARD_M ** CUBED],
  ["Nmi3 Nmi^3", NAUTICAL_MILE_M ** CUBED],
  ["Picapt3 Picapt^3 Pica3 Pica^3", PICA_POINT_M ** CUBED],
  ["GRT regton", 2.8316846592],
  ["MTON", 1.13267386368],
];

const AREA_M2: readonly UnitRow[] = [
  ["uk_acre", 4046.8564224],
  ["us_acre", 4046.8726098742522],
  ["ang2 ang^2", ANGSTROM_M ** SQUARED, true, SQUARED],
  ["ar", 100, true],
  ["ft2 ft^2", FOOT_M ** SQUARED],
  ["ha", 10000],
  ["in2 in^2", INCH_M ** SQUARED],
  ["ly2 ly^2", LIGHT_YEAR_M ** SQUARED],
  ["m2 m^2", 1, true, SQUARED],
  ["Morgen", 2500],
  ["mi2 mi^2", MILE_M ** SQUARED],
  ["Nmi2 Nmi^2", NAUTICAL_MILE_M ** SQUARED],
  ["Picapt2 Pica2 Pica^2 Picapt^2", PICA_POINT_M ** SQUARED],
  ["yd2 yd^2", YARD_M ** SQUARED],
];

const INFORMATION_BIT: readonly UnitRow[] = [
  ["bit", 1, true],
  ["byte", 8, true],
];

const SPEED_M_PER_S: readonly UnitRow[] = [
  ["admkn", 0.51477333333333331],
  ["kn", NAUTICAL_MILE_M / SECONDS_PER_HOUR],
  ["m/h m/hr", 1 / SECONDS_PER_HOUR, true],
  ["m/s m/sec", 1, true],
  ["mph", 0.44704, true],
];

/** A temperature converts through its own scale (`unitConversion.ts`); its size is unused. */
const TEMPERATURE: readonly UnitRow[] = [
  ["C cel", 1],
  ["F fah", 1],
  ["K kel", 1, true],
  ["Rank", 1],
  ["Reau", 1],
];

export const UNITS: readonly Unit[] = [
  rows("mass", MASS_G),
  rows("length", LENGTH_M),
  rows("time", TIME_S),
  rows("pressure", PRESSURE_PA),
  rows("force", FORCE_N),
  rows("energy", ENERGY_J),
  rows("power", POWER_W),
  rows("magnetism", MAGNETISM_T),
  rows("temperature", TEMPERATURE),
  rows("volume", VOLUME_M3),
  rows("area", AREA_M2),
  rows("information", INFORMATION_BIT),
  rows("speed", SPEED_M_PER_S),
].flat();
