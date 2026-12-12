/**
 * Standalone script for GitHub Actions (or local CLI) to read B2.50 (Mộc Nhiên Villa)
 * from Google Sheets using our exact calendar extractor and export RFC 5545 `docs/b250.ics`
 * for Booking.com Extranet calendar import.
 */
import fs from "node:fs";
import path from "node:path";
import { extractWorkbook } from "../src/calendar_extractor";
import { buildBookingIcal, mergeConsecutiveUnavailableDates } from "../src/ical_export";
import type { Env } from "../src/types";

const DEFAULT_SPREADSHEET_ID = "1UcSmG1vTZpmaW_6z07byyA3u_T7YFh6H1lElXlmKtzw";
const DEFAULT_OUT_ICS = "docs/b250.ics";
const DEFAULT_OUT_JSON = "docs/b250-status.json";

function loadDotDevVarsIfPresent(): Record<string, string> {
  const out: Record<string, string> = {};
  const devVarsPath = path.resolve(process.cwd(), ".dev.vars");
  if (!fs.existsSync(devVarsPath)) return out;
  const content = fs.readFileSync(devVarsPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const k = line.slice(0, eq).trim();
    let v = line.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    out[k] = v;
  }
  return out;
}

function parseSpreadsheetId(input: string): string {
  const m = /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/.exec(input);
  return m ? m[1] : input.trim();
}

async function main() {
  const localVars = loadDotDevVarsIfPresent();
  const envVal = (k: string) => (process.env[k] || localVars[k] || "").trim();

  const spreadsheetId = parseSpreadsheetId(envVal("B250_SPREADSHEET_ID") || DEFAULT_SPREADSHEET_ID);
  const outIcsPath = path.resolve(process.cwd(), envVal("B250_ICAL_OUT") || DEFAULT_OUT_ICS);
  const outJsonPath = path.resolve(process.cwd(), envVal("B250_STATUS_OUT") || DEFAULT_OUT_JSON);
  const propertyMatch = envVal("B250_PROPERTY_MATCH").toLowerCase();

  let customColorRules: Record<string, "available" | "unavailable"> = {};
  const rawRules = envVal("B250_COLOR_RULES_JSON");
  if (rawRules) {
    try {
      customColorRules = JSON.parse(rawRules);
    } catch {
      console.warn("B250_COLOR_RULES_JSON is not valid JSON; ignoring.");
    }
  }

  const fakeEnv = {
    GOOGLE_CLIENT_ID: envVal("GOOGLE_CLIENT_ID"),
    GOOGLE_CLIENT_SECRET: envVal("GOOGLE_CLIENT_SECRET"),
    GOOGLE_REFRESH_TOKEN: envVal("GOOGLE_REFRESH_TOKEN"),
    SCAN_FROM_TODAY_ONLY: "true",
  } as unknown as Env;

  if (!fakeEnv.GOOGLE_CLIENT_ID || !fakeEnv.GOOGLE_CLIENT_SECRET || !fakeEnv.GOOGLE_REFRESH_TOKEN) {
    throw new Error(
      "Thiếu GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN (cần cấu hình trong GitHub Secrets hoặc .dev.vars).",
    );
  }

  console.log(`Reading Google Sheet ${spreadsheetId} ...`);
  const workbook = await extractWorkbook(
    fakeEnv,
    { id: spreadsheetId, title: "B2.50 - Mộc Nhiên Villa" },
    {
      use_grid_data: true,
      custom_color_rules: customColorRules,
    },
  );

  const bookedDates: string[] = [];
  const availableDates: string[] = [];
  const tabSummaries: Array<{ tab: string; booked: number; available: number }> = [];

  for (const tab of workbook.tabs || []) {
    const props = tab.properties || [];
    if (props.length === 0) continue;
    const chosen =
      (propertyMatch ? props.find((p) => (p.title || "").toLowerCase().includes(propertyMatch)) : null) || props[0];
    let tBooked = 0;
    let tAvail = 0;
    for (const d of chosen.days || []) {
      if (d.status === "unavailable") {
        bookedDates.push(d.date);
        tBooked += 1;
      } else if (d.status === "available") {
        availableDates.push(d.date);
        tAvail += 1;
      }
    }
    tabSummaries.push({ tab: tab.tab, booked: tBooked, available: tAvail });
  }

  const ics = buildBookingIcal({
    calendarName: "B2.50 - Moc Nhien Villa (Long Pham Villa)",
    propertyKey: "b250-moc-nhien",
    bookedDates,
    summary: "CLOSED - Booked (Long Pham Villa)",
  });

  const ranges = mergeConsecutiveUnavailableDates(bookedDates);
  fs.mkdirSync(path.dirname(outIcsPath), { recursive: true });

  const prevIcs = fs.existsSync(outIcsPath) ? fs.readFileSync(outIcsPath, "utf8") : "";
  const changed = prevIcs !== ics;
  if (changed) {
    fs.writeFileSync(outIcsPath, ics, "utf8");
  }

  const statusPayload = {
    spreadsheet_id: spreadsheetId,
    title: workbook.title || "Mộc Nhiên Villa (B2.50)",
    tabs: tabSummaries,
    booked_days: new Set(bookedDates).size,
    available_days: new Set(availableDates).size,
    booked_ranges: ranges,
  };
  const nextJson = JSON.stringify(statusPayload, null, 2) + "\n";
  const prevJson = fs.existsSync(outJsonPath) ? fs.readFileSync(outJsonPath, "utf8") : "";
  if (prevJson !== nextJson) {
    fs.writeFileSync(outJsonPath, nextJson, "utf8");
  }

  console.log(
    `Done: ${statusPayload.title} | ${tabSummaries.length} tabs | ${statusPayload.booked_days} booked days (${ranges.length} blocks) | ${statusPayload.available_days} open days | changed=${changed}`,
  );
}

main().catch((err) => {
  console.error("Export B2.50 iCal failed:", err);
  process.exit(1);
});
