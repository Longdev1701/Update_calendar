import { describe, expect, it } from "vitest";
import { buildBookingIcal, mergeConsecutiveUnavailableDates } from "../src/ical_export";

describe("Booking.com iCal export", () => {
  it("merges consecutive unavailable dates across month/year boundaries into exclusive DTEND ranges", () => {
    const ranges = mergeConsecutiveUnavailableDates([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2026-12-10",
      "2026-12-10", // duplicate
      "2026-12-11",
    ]);
    expect(ranges).toEqual([
      { start: "2026-12-10", endExclusive: "2026-12-12", nights: 2 },
      { start: "2026-12-30", endExclusive: "2027-01-02", nights: 3 },
    ]);
  });

  it("produces deterministic RFC 5545 VCALENDAR output with CRLF line endings", () => {
    const ics = buildBookingIcal({
      calendarName: "B2.50 - Moc Nhien Villa",
      propertyKey: "b250-moc-nhien",
      bookedDates: ["2026-12-24", "2026-12-25", "2026-12-28"],
    });
    expect(ics.includes("\r\n")).toBe(true);
    expect(ics).toContain("BEGIN:VCALENDAR\r\nVERSION:2.0");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261224\r\nDTEND;VALUE=DATE:20261226");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261228\r\nDTEND;VALUE=DATE:20261229");
    expect(ics).toContain("UID:b250-moc-nhien-20261224-20261226@longphamvilla.local");
    expect(ics).toContain("END:VCALENDAR\r\n");
  });
});
