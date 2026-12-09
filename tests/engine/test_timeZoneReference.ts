// ISO.TODATE and TZ.CONVERT against pandas and Python's zoneinfo (fixtures/time-zone-reference.json,
// from tests/tools/generate_time_zone_reference.py): ISO 8601 text as pandas.to_datetime reads it,
// and wall times moved between zones, around each zone's clock changes included. The answers depend
// on the tz database; Python's and the runtime's agree on the years drawn.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isoTimestampSerial } from "../../src/engine/isoTimestamp.ts";
import { convertedSerial } from "../../src/engine/zoneConversion.ts";
import { zoneOffsetAt } from "../../src/engine/zoneOffsets.ts";
import { referenceCases } from "./referenceFixture.ts";
import { readFileSync } from "node:fs";

// Half a millisecond, as a fraction of a day: the reference and the engine both count whole milliseconds.
const TOLERANCE = 0.5 / 86_400_000;

interface ConversionCase {
  wall: number;
  from: string;
  to: string;
  converted: number;
}

interface TimestampCase {
  text: string;
  serial: number;
}

const isConversionCase = (value: unknown): value is ConversionCase =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "wall") === "number" &&
  typeof Reflect.get(value, "from") === "string" &&
  typeof Reflect.get(value, "to") === "string" &&
  typeof Reflect.get(value, "converted") === "number";

const isTimestampCase = (value: unknown): value is TimestampCase =>
  typeof value === "object" && value !== null && typeof Reflect.get(value, "text") === "string" && typeof Reflect.get(value, "serial") === "number";

const conversions = referenceCases("time-zone-reference.json", isConversionCase);
const fixture: unknown = JSON.parse(readFileSync(new URL("./fixtures/time-zone-reference.json", import.meta.url), "utf8"));
const timestamps: unknown = typeof fixture === "object" && fixture !== null ? Reflect.get(fixture, "timestamps") : undefined;

describe("ISO timestamps and time zones against pandas and zoneinfo", () => {
  it("each ISO 8601 text is the instant pandas reads", () => {
    assert.ok(Array.isArray(timestamps) && timestamps.length > 0 && timestamps.every(isTimestampCase));
    timestamps.filter(isTimestampCase).forEach(({ text, serial }) => {
      const actual = isoTimestampSerial(text);
      assert.ok(actual !== null && Math.abs(actual - serial) <= TOLERANCE, `${text}: ${actual} vs ${serial}`);
    });
  });

  it("each wall time moves to the zone's wall time zoneinfo gives, across clock changes too", () => {
    conversions.forEach(({ wall, from, to, converted }) => {
      const [source, target] = [zoneOffsetAt(from), zoneOffsetAt(to)];
      assert.ok(source && target, `${from}, ${to} are zones`);
      const actual = convertedSerial(wall, source, target);
      assert.ok(Math.abs(actual - converted) <= TOLERANCE, `${wall} ${from} → ${to}: ${actual} vs ${converted}`);
    });
  });
});
