import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseSingleCellRef } from "agentcalc";
import { addressOf, parseAddress } from "../src/cellAddress.ts";
import { MAX_COLUMNS, MAX_ROWS } from "../src/limits.ts";
import { ToolInputError } from "../src/toolInputError.ts";

describe("parseAddress", () => {
  it("reads A1 addresses as 0-based positions, as agentcalc's parseSingleCellRef does", () => {
    ["A1", "B7", "Z1", "AA1", "AZ10", "BA2", "ALL10000", "ZZ99"].forEach((address) => {
      assert.deepEqual(parseAddress(address), parseSingleCellRef(address));
    });
  });

  it("ignores case", () => {
    assert.deepEqual(parseAddress("b7"), { row: 6, col: 1 });
  });

  it("round-trips through addressOf over the whole allowed grid edge", () => {
    [0, 1, 25, 26, 701, 702, MAX_COLUMNS - 1].forEach((col) => {
      [0, MAX_ROWS - 1].forEach((row) => assert.deepEqual(parseAddress(addressOf({ row, col })), { row, col }));
    });
  });

  it("refuses what is not a plain A1 address", () => {
    ["", "A", "1", "A0", "$A$1", "Sheet1!A1", "A1:B2", "A01", " A1", "A1 ", "AAAA1", "A-1", "A1.5", "R1C1"].forEach((address) => {
      assert.throws(() => parseAddress(address), ToolInputError, address);
    });
  });

  it("refuses an address past the grid", () => {
    assert.throws(() => parseAddress(`A${MAX_ROWS + 1}`), /outside the grid/);
    assert.throws(() => parseAddress(`${addressOf({ row: 0, col: MAX_COLUMNS })}`), /outside the grid/);
    assert.throws(() => parseAddress("XFD1048576"), /outside the grid/);
  });
});
