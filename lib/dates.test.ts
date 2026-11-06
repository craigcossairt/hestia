import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addDays, dateInTimeZone, dayBoundsUtc, isCalendarDate, localDateTimeToUtc, mondayOfWeek } from "./dates.ts";

describe("household calendar", () => {
  it("keeps Denver evening logs on the household day", () => {
    assert.equal(dateInTimeZone("2026-11-07T01:30:00Z", "America/Denver"), "2026-11-06");
    assert.equal(localDateTimeToUtc("2026-11-06", "18:30", "America/Denver"), "2026-11-07T01:30:00.000Z");
  });
  it("uses 23 and 25 hour days across daylight saving changes", () => {
    for (const [day, hours] of [["2026-03-08", 23], ["2026-11-01", 25]] as const) {
      const bounds = dayBoundsUtc(day, "America/Denver");
      assert.equal((Date.parse(bounds.end) - Date.parse(bounds.start)) / 3_600_000, hours);
    }
  });
  it("rejects impossible calendar dates and skipped clock times", () => {
    assert.equal(isCalendarDate("2026-02-30"), false);
    assert.throws(() => localDateTimeToUtc("2026-03-08", "02:30", "America/Denver"), /clocks change/);
  });
  it("selects the earlier occurrence of a repeated time", () => {
    assert.equal(localDateTimeToUtc("2026-11-01", "01:30", "America/Denver"), "2026-11-01T07:30:00.000Z");
  });
  it("handles fractional offsets and calendar arithmetic", () => {
    assert.equal(localDateTimeToUtc("2026-11-06", "08:15", "Asia/Kathmandu"), "2026-11-06T02:30:00.000Z");
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(mondayOfWeek("2026-11-08"), "2026-11-02");
  });
});

it("handles midnight DST changes and whole skipped dates as calendar boundaries", () => {
  for (const [date, zone] of [["2026-03-08", "America/Havana"], ["2026-09-06", "America/Santiago"]]) {
    const { start, end } = dayBoundsUtc(date, zone);
    assert.equal(dateInTimeZone(start, zone), date);
    assert.equal((Date.parse(end) - Date.parse(start)) / 3_600_000, 23);
  }
  const skipped = dayBoundsUtc("2011-12-30", "Pacific/Apia");
  assert.equal(skipped.start, skipped.end);
});
