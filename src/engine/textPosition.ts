/**
 * How SUBSTITUTE's instance and FIND's, SEARCH's and REPLACE's start (and their B forms) read a
 * position. Excel refuses one below 1 as written, before any snap, so `0.9999999` is still refused;
 * from 1 up it snaps a near-whole value (`FIND("b","abcb",2.9999999)` starts at 3).
 */
import { snappedWhole } from "./digitCount";

const FIRST_POSITION = 1;

/** The position read: `snappedWhole` from 1 up, the plain truncation below 1, which callers refuse. */
export const snappedPosition = (value: number): number => (value >= FIRST_POSITION ? snappedWhole(value) : Math.trunc(value));
