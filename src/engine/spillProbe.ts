/**
 * A formula that may spill is calculated early when a read needs the cells its table could reach.
 * If that early calculation reads a cell still being calculated, it has no answer yet: what it
 * changed is undone, and it is calculated again in its turn.
 */
import type { CellCoordinates } from "./cellCoordinates";
import { newSpeculation, type Speculation } from "./speculativeReads";

/** The cells a read covers, by their first and last row and column. */
export interface ReadArea {
  /** The first row, 0-based. */
  top: number;
  /** The first column, 0-based. */
  left: number;
  /** The last row, 0-based, included. */
  bottom: number;
  /** The last column, 0-based, included. */
  right: number;
}

/** A read that went ahead without a table not yet calculated: who read, and what. */
interface ReadWithoutTable {
  /** The reading cell's trace key, or null when reads are not recorded. */
  reader: string | null;
  area: ReadArea;
}

/** A formula whose early calculation was undone: the cells it waits for, and the reads made without it. */
export interface DeferredTable {
  blockedBy: string[];
  reads: ReadWithoutTable[];
}

/** The cells a probe read while they were being calculated before the probe began. */
export const blockingCells = (loopReads: readonly string[], calculatingBefore: ReadonlySet<string>): string[] =>
  loopReads.filter((key) => calculatingBefore.has(key));

/** Whether a table's cells land in the area a read covered. */
export const tableReachesArea = (tableCells: readonly CellCoordinates[], area: ReadArea): boolean =>
  tableCells.some(({ row, col }) => row >= area.top && row <= area.bottom && col >= area.left && col <= area.right);

/** The undo steps of what a probe changes, kept only while a probe runs. */
export interface ProbeJournal {
  isOpen: () => boolean;
  /** A step that puts back one change; ignored when no probe runs. */
  note: (undo: () => void) => void;
  /** Starts a probe; the mark it answers ends it. */
  open: () => number;
  /** Ends the latest probe, keeping its changes. */
  keep: () => void;
  /** Ends the probe started at `mark`, putting back every change it made, the last first. */
  undo: (mark: number) => void;
  /** How many probes have been undone so far: a read kept from before the count moved may hold
   *  answers an undo took back. */
  undoneProbes: () => number;
}

export function newProbeJournal(): ProbeJournal {
  const steps: (() => void)[] = [];
  const depth = { probes: 0, undone: 0 };
  return {
    isOpen: () => depth.probes > 0,
    note: (undo) => {
      if (depth.probes > 0) steps.push(undo);
    },
    open: () => {
      depth.probes += 1;
      return steps.length;
    },
    // A probe inside another keeps its steps, so the outer one can still undo them.
    keep: () => {
      depth.probes -= 1;
      if (depth.probes === 0) steps.length = 0;
    },
    undo: (mark) => {
      steps
        .splice(mark)
        .toReversed()
        .forEach((step) => step());
      depth.probes -= 1;
      depth.undone += 1;
    },
    undoneProbes: () => depth.undone,
  };
}

/** What every sheet one calculation opens shares about the formulas being calculated, so an early
 *  calculation on one sheet sees a read of a cell still being calculated on another, and undoing it
 *  puts back what it changed on every sheet. Cells are named by keys that include their sheet. */
export interface CalculationInProgress {
  journal: ProbeJournal;
  /** The formula cells being calculated, on any sheet. */
  calculating: Set<string>;
  /** The cells read while they were being calculated, in order: each is a loop, or a probe that read too soon. */
  loopReads: string[];
  /** The evaluations ahead of a formula's own evaluation under way, on any sheet. */
  speculation: Speculation;
}

export const newCalculationInProgress = (): CalculationInProgress => ({
  journal: newProbeJournal(),
  calculating: new Set(),
  loopReads: [],
  speculation: newSpeculation(),
});
