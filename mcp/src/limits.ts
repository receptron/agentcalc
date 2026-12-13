// Bounds on what one tool call may ask of the engine, so a single request cannot exhaust the host.

/** Excel's own limit on a formula's length. */
export const MAX_FORMULA_LENGTH = 8_192;
/** Excel's own limit on the text one cell holds. */
export const MAX_TEXT_LENGTH = 32_767;
/** Excel's own limit on a sheet name's length. */
export const MAX_SHEET_NAME_LENGTH = 31;
export const MAX_SHEETS = 16;
/** Cells given across every sheet of one call. */
export const MAX_INPUT_CELLS = 10_000;
/** The highest row an address may name (1-based), which bounds the grid handed to the engine. */
export const MAX_ROWS = 10_000;
/** The highest column an address may name (1-based). */
export const MAX_COLUMNS = 1_000;
/** Grid slots handed to the engine across every sheet, blanks between given cells included: each row is as wide as its last given cell. */
export const MAX_GRID_AREA = 1_000_000;
/** Cells answered across every sheet; a larger spill is cut and flagged. */
export const MAX_OUTPUT_CELLS = 10_000;
export const MAX_FUNCTION_QUERY_LENGTH = 64;
/** Close names offered when a function is unknown. */
export const MAX_SUGGESTIONS = 10;
/** How long one calculation may run before its worker is stopped and the call answers an error. */
export const CALCULATION_TIMEOUT_MS = 20_000;
/** How long a new worker may take to load the engine and take its first request; a host under heavy load needs seconds. */
export const WORKER_START_TIMEOUT_MS = 60_000;
/** The JavaScript heap (V8's old generation) one calculation worker may use; past it the worker dies and the call answers an error, not the server. */
export const WORKER_HEAP_LIMIT_MB = 2_048;
/** Calculations run at once; further calls wait their turn, and their time limit starts when they do. */
export const MAX_ACTIVE_WORKERS = 4;
/** Warm workers kept for the next calls. */
export const MAX_IDLE_WORKERS = 2;
