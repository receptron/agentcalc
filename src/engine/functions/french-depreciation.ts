/**
 * AMORLINC and AMORDEGRC. The rules live in frenchDepreciation.ts; this file reads the arguments as
 * the bond functions do. #NUM! for: cost or salvage below 0, salvage not below cost, a period or rate
 * below 0, purchase not before the first period's end, basis 2 (actual/360, which neither takes) or
 * one outside 0–4, and, for AMORDEGRC, an asset life (1/rate) from 0 to 3 or from 4 to 5 years.
 * Microsoft's pages give only the lives; the rest is Excel's as the ExcelFinancialFunctions library
 * encodes it.
 */

import { ACTUAL_360 } from "../bondDayCount";
import { decliningDepreciation, linearDepreciation, type Asset } from "../frenchDepreciation";
import { functionRegistry, type FunctionDefinition, type FunctionHandler } from "../registry";
import { NUM_ERROR } from "../spreadsheet-errors";
import { valuesHandler } from "./bondArguments";

const READINGS = ["number", "date", "date", "number", "number", "number", "basis"] as const;

/** The lives in years AMORDEGRC refuses, both ends included. */
const REFUSED_LIVES = [
  { shortest: 0, longest: 3 },
  { shortest: 4, longest: 5 },
];

const acceptsAsset = (asset: Asset): boolean =>
  asset.cost >= 0 &&
  asset.salvage >= 0 &&
  asset.salvage < asset.cost &&
  asset.period >= 0 &&
  asset.rate >= 0 &&
  asset.purchased < asset.firstPeriodEnd &&
  asset.basis !== ACTUAL_360;

const acceptsLife = (rate: number): boolean => !REFUSED_LIVES.some(({ shortest, longest }) => 1 / rate >= shortest && 1 / rate <= longest);

/** cost, date_purchased, first_period, salvage, period, rate, [basis]. */
const depreciationHandler = (rule: (asset: Asset) => number, accepts: (asset: Asset) => boolean): FunctionHandler =>
  valuesHandler(READINGS, ([cost = 0, purchased = 0, firstPeriodEnd = 0, salvage = 0, period = 0, rate = 0, basis = 0]) => {
    const asset = { cost, purchased, firstPeriodEnd, salvage, period, rate, basis };
    return acceptsAsset(asset) && accepts(asset) ? rule(asset) : NUM_ERROR;
  });

const EXAMPLE_ARGUMENTS = "(2400, DATE(2008,8,19), DATE(2008,12,31), 300, 1, 15%, 1)";

const DEFINITIONS: FunctionDefinition[] = [
  {
    name: "AMORLINC",
    handler: depreciationHandler(linearDepreciation, () => true),
    minArgs: 6,
    maxArgs: 7,
    description: "Returns the depreciation for an accounting period in the French system, straight-line",
    examples: [`AMORLINC${EXAMPLE_ARGUMENTS}`],
  },
  {
    name: "AMORDEGRC",
    handler: depreciationHandler(decliningDepreciation, (asset) => acceptsLife(asset.rate)),
    minArgs: 6,
    maxArgs: 7,
    description: "Returns the depreciation for an accounting period in the French system, with a coefficient for the asset's life",
    examples: [`AMORDEGRC${EXAMPLE_ARGUMENTS}`],
  },
];

DEFINITIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Financial" }));
