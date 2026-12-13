import { calculateWorkbook, type CalculatedSheet } from "agentcalc";
import { addressOf, type GridPosition } from "../cellAddress.ts";
import { messagesOf, spilledPositions, valueAt, type CellMessage } from "../calculatedCells.ts";
import type { JsonCellValue } from "../cellValue.ts";
import { MAX_OUTPUT_CELLS } from "../limits.ts";
import type { CalculateSheetInput } from "../schemas.ts";
import { buildWorkbook, type BuiltSheet } from "../workbook.ts";

export interface SheetAnswer {
  name: string;
  cells: Record<string, JsonCellValue>;
  errors: CellMessage[];
}

export interface CalculateSheetAnswer {
  sheets: SheetAnswer[];
  /** Set when spilled cells past MAX_OUTPUT_CELLS were left out; every given cell is always answered. */
  truncated: boolean;
}

/** The spilled cells that were not given, each address once. */
const spilledOnly = (built: BuiltSheet, calculated: CalculatedSheet): [string, GridPosition][] => {
  const given = new Set(built.placed.map(({ address }) => address));
  const spilled = new Map(spilledPositions(calculated).map((position): [string, GridPosition] => [addressOf(position), position]));
  return [...spilled].filter(([address]) => !given.has(address));
};

const answerSheet = (built: BuiltSheet, calculated: CalculatedSheet, spillBudget: number): { sheet: SheetAnswer; spillsAnswered: number; cut: boolean } => {
  const spilled = spilledOnly(built, calculated);
  const keptSpills = spilled.slice(0, Math.max(0, spillBudget));
  const answered = [...built.placed.map(({ address, position }): [string, GridPosition] => [address, position]), ...keptSpills];
  const cells = Object.fromEntries(answered.map(([address, position]) => [address, valueAt(calculated, position)]));
  return {
    sheet: { name: calculated.name, cells, errors: messagesOf(calculated) },
    spillsAnswered: keptSpills.length,
    cut: keptSpills.length < spilled.length,
  };
};

export const calculateSheet = (input: CalculateSheetInput): CalculateSheetAnswer => {
  const built = buildWorkbook(input.sheets);
  const calculated = calculateWorkbook(
    built.map(({ data }) => data),
    { skipFormatting: true },
  );
  const givenCount = built.reduce((total, { placed }) => total + placed.length, 0);
  const empty: CalculateSheetAnswer = { sheets: [], truncated: false };
  const start = { answer: empty, spillBudget: MAX_OUTPUT_CELLS - givenCount };
  return built.reduce(({ answer, spillBudget }, sheet, index) => {
    const { sheet: answered, spillsAnswered, cut } = answerSheet(sheet, calculated[index], spillBudget);
    return { answer: { sheets: [...answer.sheets, answered], truncated: answer.truncated || cut }, spillBudget: spillBudget - spillsAnswered };
  }, start).answer;
};
