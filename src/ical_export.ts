/**
 * RFC 5545 iCalendar (.ics) generator for Booking.com / Airbnb calendar sync.
 * Exports ONLY availability blocks (unavailable/booked dates) as all-day VEVENTs.
 */

export interface BookedRange {
  start: string; // inclusive YYYY-MM-DD
  endExclusive: string; // exclusive YYYY-MM-DD (checkout morning per RFC 5545)
  nights: number;
}

function addDaysUtc(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function toIcalDate(isoDate: string): string {
  return isoDate.replace(/-/g, "");
}

/** Merge sorted/unsorted ISO unavailable dates into contiguous [start, endExclusive] spans. */
export function mergeConsecutiveUnavailableDates(dates: string[]): BookedRange[] {
  const valid = Array.from(
    new Set(dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || "").trim()))),
  ).sort();
  if (valid.length === 0) return [];

  const ranges: BookedRange[] = [];
  let start = valid[0];
  let prev = valid[0];
  let nights = 1;

  for (let i = 1; i < valid.length; i++) {
    const cur = valid[i];
    if (cur === addDaysUtc(prev, 1)) {
      prev = cur;
      nights += 1;
    } else {
      ranges.push({ start, endExclusive: addDaysUtc(prev, 1), nights });
      start = cur;
      prev = cur;
      nights = 1;
    }
  }
  ranges.push({ start, endExclusive: addDaysUtc(prev, 1), nights });
  return ranges;
}

export interface BuildIcalOptions {
  calendarName: string;
  propertyKey: string;
  bookedDates: string[];
  summary?: string;
}

/**
 * Generates deterministic RFC 5545 iCalendar output (CRLF line endings)
 * compatible with Booking.com Extranet -> Sync calendars -> Import calendar.
 */
export function buildBookingIcal(opts: BuildIcalOptions): string {
  const ranges = mergeConsecutiveUnavailableDates(opts.bookedDates);
  const safeKey = opts.propertyKey.toLowerCase().replace(/[^a-z0-9_-]+/g, "-") || "villa";
  const summary = (opts.summary || "CLOSED - Not available").replace(/[\r\n,;\\]+/g, " ").trim();
  const calName = opts.calendarName.replace(/[\r\n,;\\]+/g, " ").trim();

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Long Pham Villa//Google Sheet Availability Sync//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${calName}`,
    "X-WR-TIMEZONE:Asia/Ho_Chi_Minh",
  ];

  for (const r of ranges) {
    const s = toIcalDate(r.start);
    const e = toIcalDate(r.endExclusive);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${safeKey}-${s}-${e}@longphamvilla.local`,
      `DTSTAMP:${s}T000000Z`,
      `DTSTART;VALUE=DATE:${s}`,
      `DTEND;VALUE=DATE:${e}`,
      `SUMMARY:${summary}`,
      "STATUS:CONFIRMED",
      "TRANSP:OPAQUE",
      "END:VEVENT",
    );
  }

  lines.push("END:VCALENDAR", "");
  return lines.join("\r\n");
}
