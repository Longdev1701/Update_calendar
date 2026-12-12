/**
 * Extract property headers, daily prices, and binary availability (available / unavailable) from Google Sheets.
 * Direct 1:1 port of `calendar_extractor.py`.
 */
import { googleJsonGet } from "./google_api";
import {
  extractCellPriceAndDeal,
  isCopyTab,
  parseAmenities,
  parseGuests,
  parseMonth,
  parsePriceVnd,
  parseSpecs,
  parseViewOrArea,
  plain,
  safeTitle,
  tabHasExplicitYear,
} from "./sheet_parsers";
import type {
  CellFormat,
  DayEntry,
  DayStatus,
  DaySummary,
  DayTier,
  DetectedColor,
  Env,
  ExtractedTab,
  ExtractedTabProperty,
  ExtractedWorkbook,
  RgbColor,
  SheetMerge,
  UnassociatedColumn,
} from "./types";
import { extractSheet } from "./verified_extractor";

const DATE_CELL = /^\s*(\d{1,2})\s*[./\-]\s*(\d{1,2})(?:\s*[./\-]\s*(\d{2,4}))?\s*(?:\([^)]*\))?\s*$/;
const ISO_DATE_CELL = /^\s*(20\d{2})\s*[-/]\s*(\d{1,2})\s*[-/]\s*(\d{1,2})\s*$/;
const DAY_PREFIX_CELL = /^\s*(?:ngay\s*)?(\d{1,2})\s*$/i;
const WEEKDAY_DATE_PREFIX = /^(?:(?:thu\s*(?:hai|ba|tu|nam|sau|bay|[2-7])|chu\s*nhat|cn)\s*[,.:\-]\s*)/i;

function dateCellText(value: unknown): string {
  return plain(value).trim().replace(WEEKDAY_DATE_PREFIX, "").trim();
}

const AVAILABLE_RE = /\b(?:trong|con\s*phong|con\s*trong|chua\s*co\s*khach|available|free)\b/i;
const UNAVAILABLE_RE = /\b(?:book(?:ed|ing)?|bk|da\s*co\s*khach|co\s*khach(?:\s*dat)?|da\s*dat|da\s*ban|da\s*chot|chot|het\s*phong|full\s*phong|kin\s*phong|da\s*coc|coc\s*roi|gia\s*han|check[\-\s]*in|in\s*som|out\s*tre|kch|dang\s*giu|tam\s*giu|giu\s*cho|giu\s*phong|cho\s*coc|cho\s*ck|hold|pending|giu|bao\s*tri|cai\s*tao|nang\s*cap|sua\s*chua|ve\s*sinh|khoa\s*phong|khoa|dong\s*cua|ngung\s*nhan|ko\s*nhan\s*khach|khong\s*nhan\s*khach|khai\s*truong|off)\b|(?<!\d)\d{1,2}\s*(?:dem|d\b)(?!\s*\d)|^(?:full|het|kin|x|coc|ck|(?:50|100)%)$/i;
const VERTICAL_BLOCK_TOKENS = new Set([
  "cai", "tao", "nang", "cap", "moi", "khai", "truong", "xay", "bao", "tri", "sua",
]);
const NON_CALENDAR_TAB_RE = /\b(?:thong\s*bao|dich\s*vu|tour|quy\s*dinh|mau|so\s*do|hkd|noi\s*quy|huong\s*dan)\b/i;
const PRICE_UNIT_RE = /\b(?:gia|trieu|tr|t|vnd|d|pn|phong|p|khach|kh|k|pax|nguoi|ng|nl|ngl|ln|te|be|lon|full|mo|nt|ct|t[2-7]|cn|ngay|dem|tieng|gio|m|can|nguyen\s*can|free|an\s*sang|khong|ko)\b|(?<=\d)(?:tr|trieu|t|k|p|pn|kh|ln|nl|nt|ct|d|m)(?=\d|\b|[^a-z])/gi;

type RgbTuple = [number, number, number];

function formatIsoDate(year: number, month: number, day: number): string | null {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() + 1 !== month ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function todayIsoVietnam(): string {
  // GMT+7 date string
  const now = new Date(Date.now() + 7 * 3600 * 1000);
  return now.toISOString().slice(0, 10);
}

function isoWeekdayMon0(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  // JS getUTCDay(): 0=Sun..6=Sat -> Python weekday(): 0=Mon..5=Sat, 6=Sun
  return (dt.getUTCDay() + 6) % 7;
}

function medianInt(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return Math.trunc(sorted[mid]);
  return Math.trunc((sorted[mid - 1] + sorted[mid]) / 2);
}

export function parseDay(value: unknown, month?: number | null): number | null {
  const text = dateCellText(value);
  if (!text) return null;
  const mDay = DAY_PREFIX_CELL.exec(text);
  if (mDay) {
    const day = parseInt(mDay[1], 10);
    return day >= 1 && day <= 31 ? day : null;
  }
  const mDate = DATE_CELL.exec(text);
  if (mDate) {
    const day = parseInt(mDate[1], 10);
    const cellMonth = parseInt(mDate[2], 10);
    if (day >= 1 && day <= 31 && cellMonth >= 1 && cellMonth <= 12 && (month == null || cellMonth === month)) {
      return day;
    }
  }
  const mIso = ISO_DATE_CELL.exec(text);
  if (mIso) {
    const cellMonth = parseInt(mIso[2], 10);
    const day = parseInt(mIso[3], 10);
    if (day >= 1 && day <= 31 && cellMonth >= 1 && cellMonth <= 12 && (month == null || cellMonth === month)) {
      return day;
    }
  }
  return null;
}

export function dateFromCell(value: unknown, yearHint: number): string | null {
  const text = dateCellText(value);
  if (!text) return null;
  const mIso = ISO_DATE_CELL.exec(text);
  if (mIso) {
    return formatIsoDate(parseInt(mIso[1], 10), parseInt(mIso[2], 10), parseInt(mIso[3], 10));
  }
  const match = DATE_CELL.exec(text);
  if (!match) return null;
  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  let year = match[3] ? parseInt(match[3], 10) : yearHint;
  if (year < 100) year += 2000;
  return formatIsoDate(year, month, day);
}

function scanDayColumn(
  rows: string[][],
  col: number,
  month?: number | null,
  year?: number | null,
  minDays = 5,
): Record<string, number> {
  const yr = year || new Date().getUTCFullYear();
  const dated: Array<[string, number]> = [];
  for (let index = 0; index < rows.length; index++) {
    const value = col < rows[index].length ? rows[index][col] : "";
    const parsed = dateFromCell(value, yr);
    if (parsed && (month == null || parseInt(parsed.slice(5, 7), 10) === month)) {
      dated.push([parsed, index]);
    }
  }
  const uniqueDates = new Set(dated.map(([d]) => d));
  if (uniqueDates.size >= minDays) {
    const out: Record<string, number> = {};
    for (const [d, idx] of dated) out[d] = idx;
    return out;
  }
  if (month == null) return {};

  let best: Record<string, number> = {};
  let bestCount = 0;
  let bestStartsAt1 = false;
  let bestSpan = Infinity;

  for (let start = 0; start < Math.min(30, rows.length); start++) {
    const first = col < rows[start].length ? rows[start][col] : "";
    const startDay = parseDay(first, month);
    if (startDay === null || startDay > 5) continue;
    const dates: Record<string, number> = {};
    let expected = startDay;
    let lastMatchedIdx = start;
    for (let index = start; index < Math.min(start + 45, rows.length); index++) {
      // Stop if a lone top banner date (e.g. merged A1:B1 = '1/12/2026') is followed by >=3 non-day header rows
      if (index > start && Object.keys(dates).length === 1 && index - start >= 3) {
        break;
      }
      const value = col < rows[index].length ? rows[index][col] : "";
      const day = parseDay(value, month);
      if (day === expected) {
        const iso = formatIsoDate(yr, month, day);
        if (!iso) break;
        dates[iso] = index;
        lastMatchedIdx = index;
        expected += 1;
      } else if (day !== null && day > expected) {
        if (day - expected <= 2) {
          const iso = formatIsoDate(yr, month, day);
          if (!iso) break;
          dates[iso] = index;
          lastMatchedIdx = index;
          expected = day + 1;
        } else {
          break;
        }
      }
    }
    const cnt = Object.keys(dates).length;
    const startsAt1 = startDay === 1;
    const span = lastMatchedIdx - start;
    if (
      cnt > bestCount ||
      (cnt === bestCount && startsAt1 && !bestStartsAt1) ||
      (cnt === bestCount && startsAt1 === bestStartsAt1 && span < bestSpan)
    ) {
      best = dates;
      bestCount = cnt;
      bestStartsAt1 = startsAt1;
      bestSpan = span;
    }
  }
  return bestCount >= minDays ? best : {};
}

export function calendarRows(
  rows: string[][],
  month?: number | null,
  year?: number | null,
  minDays = 5,
): [Record<string, number>, number | null] {
  const yr = year || new Date().getUTCFullYear();
  let bestDates: Record<string, number> = {};
  let bestColumn: number | null = null;
  for (const col of [0, 1, 2]) {
    const dates = scanDayColumn(rows, col, month, yr, minDays);
    if (Object.keys(dates).length > Object.keys(bestDates).length) {
      bestDates = dates;
      bestColumn = col;
    }
  }
  return [bestDates, bestColumn];
}

export function isPriceOnly(text: unknown): boolean {
  const compact = plain(text).trim().replace(/\s+/g, " ");
  if (!compact || !/^(?:gia\s*[:=]?\s*)?\d/.test(compact)) return false;
  if (/^\d{1,2}\s*(?:dem|d)$/.test(compact)) return false;
  if (/\bkch\b|\btn\b|\bslh\b|\bpkd\b/.test(compact)) return false;
  let remaining = compact.replace(PRICE_UNIT_RE, "");
  remaining = remaining.replace(/[\d\s.,:/;()+=\-–~<>]/g, "");
  return remaining.length === 0;
}

function isPriceWithNote(text: unknown): boolean {
  const compact = plain(text).trim().replace(/\s+/g, " ");
  if (!compact || !/^(?:gia\s*[:=]?\s*)?\d/.test(compact)) return false;
  if (parsePriceVnd(text) === null) return false;
  let remaining = compact.replace(PRICE_UNIT_RE, "");
  remaining = remaining.replace(/[\d\s.,:/;()+=\-–~<>]/g, "");
  return remaining.length >= 2;
}

function rgbTuple(bg?: RgbColor | null): RgbTuple | null {
  if (!bg || typeof bg !== "object" || Object.keys(bg).length === 0) return null;
  const r = Number(bg.red ?? 0);
  const g = Number(bg.green ?? 0);
  const b = Number(bg.blue ?? 0);
  if (r >= 0.96 && g >= 0.96 && b >= 0.96) return null;
  return [Math.round(r * 1000) / 1000, Math.round(g * 1000) / 1000, Math.round(b * 1000) / 1000];
}

function rgbKey(rgb: RgbTuple): string {
  return `${rgb[0]},${rgb[1]},${rgb[2]}`;
}

export function rgbToHex(rgb: RgbTuple | null): string | null {
  if (!rgb) return null;
  const [r, g, b] = rgb.map((v) => Math.max(0, Math.min(255, Math.round(v * 255))));
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

export function hexToRgb(hexCode: string): RgbTuple | null {
  if (!hexCode || !/^#[0-9a-fA-F]{6}$/.test(hexCode)) return null;
  return [
    Math.round((parseInt(hexCode.slice(1, 3), 16) / 255) * 1000) / 1000,
    Math.round((parseInt(hexCode.slice(3, 5), 16) / 255) * 1000) / 1000,
    Math.round((parseInt(hexCode.slice(5, 7), 16) / 255) * 1000) / 1000,
  ];
}

function colorDistance(c1: RgbTuple, c2: RgbTuple): number {
  return Math.sqrt((c1[0] - c2[0]) ** 2 + (c1[1] - c2[1]) ** 2 + (c1[2] - c2[2]) ** 2);
}

function isSaturatedRed(rgb: RgbTuple | null): boolean {
  if (!rgb) return false;
  const [r, g, b] = rgb;
  return r >= 0.5 && g <= 0.28 && b <= 0.28 && r - g >= 0.35;
}

interface ColorRuleEntry<T> {
  rgb: RgbTuple;
  value: T;
}

function matchColorMap<T>(rgb: RgbTuple | null, colorMap: ColorRuleEntry<T>[] | null | undefined, tolerance = 0.08): T | null {
  if (!rgb || !colorMap || colorMap.length === 0) return null;
  let best: T | null = null;
  let bestDist = tolerance;
  for (const entry of colorMap) {
    const dist = colorDistance(rgb, entry.rgb);
    if (dist <= bestDist) {
      bestDist = dist;
      best = entry.value;
    }
  }
  return best;
}

function detectNeutralBackgroundColors(
  formats: CellFormat[][] | null,
  dateRowIndexes: number[],
  startCol = 2,
): RgbTuple[] {
  const neutralMap = new Map<string, RgbTuple>();
  if (!formats || dateRowIndexes.length === 0) return [];

  for (const rIdx of dateRowIndexes) {
    if (rIdx >= formats.length) continue;
    const fmtRow = formats[rIdx];
    if (fmtRow.length <= startCol) continue;

    const axisKeys = new Set<string>();
    for (const dc of [0, 1]) {
      if (dc < fmtRow.length) {
        const argb = rgbTuple(fmtRow[dc]?.backgroundColor);
        if (argb && !isSaturatedRed(argb)) axisKeys.add(rgbKey(argb));
      }
    }

    const rgbs: Array<RgbTuple | null> = [];
    for (let c = startCol; c < fmtRow.length; c++) {
      rgbs.push(rgbTuple(fmtRow[c]?.backgroundColor));
    }
    const counts = new Map<string, { rgb: RgbTuple; count: number }>();
    for (const c of rgbs) {
      if (!c) continue;
      const k = rgbKey(c);
      const prev = counts.get(k);
      if (prev) prev.count += 1;
      else counts.set(k, { rgb: c, count: 1 });
    }
    if (counts.size === 0) continue;
    const top = Array.from(counts.values()).sort((a, b) => b.count - a.count)[0];
    if (axisKeys.has(rgbKey(top.rgb)) && top.count >= 2 && !isSaturatedRed(top.rgb)) {
      neutralMap.set(rgbKey(top.rgb), top.rgb);
    } else if (rgbs.length >= 3 && top.count >= rgbs.length * 0.55 && !isSaturatedRed(top.rgb)) {
      neutralMap.set(rgbKey(top.rgb), top.rgb);
    }
  }

  let maxC = 0;
  for (const r of dateRowIndexes) {
    if (r < formats.length && formats[r].length > maxC) maxC = formats[r].length;
  }
  for (let c = startCol; c < maxC; c++) {
    const colRgbs: Array<RgbTuple | null> = [];
    for (const rIdx of dateRowIndexes) {
      if (rIdx < formats.length && c < formats[rIdx].length) {
        colRgbs.push(rgbTuple(formats[rIdx][c]?.backgroundColor));
      }
    }
    if (colRgbs.length < 10) continue;
    const counts = new Map<string, { rgb: RgbTuple; count: number }>();
    let nonWhiteCnt = 0;
    for (const x of colRgbs) {
      if (!x) continue;
      nonWhiteCnt += 1;
      const k = rgbKey(x);
      const prev = counts.get(k);
      if (prev) prev.count += 1;
      else counts.set(k, { rgb: x, count: 1 });
    }
    if (nonWhiteCnt >= colRgbs.length * 0.85 && counts.size > 0) {
      const top = Array.from(counts.values()).sort((a, b) => b.count - a.count)[0];
      if (top.count >= colRgbs.length * 0.85 && !isSaturatedRed(top.rgb) && Math.min(...top.rgb) >= 0.72) {
        neutralMap.set(rgbKey(top.rgb), top.rgb);
      }
    }
  }

  return Array.from(neutralMap.values());
}

function parseColorLegend(
  rows: string[][],
  formats: CellFormat[][] | null,
  headerLimit = 12,
): ColorRuleEntry<"available" | "unavailable">[] {
  const legendMap = new Map<string, ColorRuleEntry<"available" | "unavailable">>();
  if (!formats) return [];
  const limit = Math.min(rows.length, formats.length, Math.max(headerLimit, 12));
  for (let rIdx = 0; rIdx < limit; rIdx++) {
    const row = rows[rIdx];
    const fmtRow = formats[rIdx];
    const len = Math.min(row.length, fmtRow.length);
    for (let cIdx = 0; cIdx < len; cIdx++) {
      const text = plain(row[cIdx]).trim();
      if (!text || text.length > 35) continue;
      let status: "available" | "unavailable" | null = null;
      if (/\b(?:trong|con\s*phong|con\s*trong|available|t7|thu\s*7|cuoi\s*tuan|le\s*tet)\b/.test(text)) {
        status = "available";
      } else if (
        /\b(?:da\s*ban|co\s*khach|da\s*coc|da\s*dat|chot|het\s*phong|booked|check[\-\s]*in|tam\s*giu|giu\s*cho|dang\s*giu|giu|hold|khoa|bao\s*tri|ve\s*sinh|sua\s*chua)\b/.test(
          text,
        )
      ) {
        status = "unavailable";
      }
      if (!status) continue;
      let rgb = rgbTuple(fmtRow[cIdx]?.backgroundColor);
      if (rgb === null && cIdx > 0 && !String(row[cIdx - 1] ?? "").trim()) {
        rgb = rgbTuple(fmtRow[cIdx - 1]?.backgroundColor);
      }
      if (rgb === null && cIdx + 1 < fmtRow.length && (cIdx + 1 >= row.length || !String(row[cIdx + 1] ?? "").trim())) {
        rgb = rgbTuple(fmtRow[cIdx + 1]?.backgroundColor);
      }
      if (rgb !== null) {
        legendMap.set(rgbKey(rgb), { rgb, value: status });
      }
    }
  }
  return Array.from(legendMap.values());
}

export interface ClassifyCellOptions {
  cell_format?: CellFormat | null;
  legend?: ColorRuleEntry<"available" | "unavailable">[] | null;
  column_uses_prices?: boolean;
  infer_price_as_available?: boolean;
  neutral_colors?: RgbTuple[] | null;
  custom_color_map?: ColorRuleEntry<"available" | "unavailable">[] | null;
  sheet_has_visual_locks?: boolean;
  is_vertical_merge?: boolean;
}

export function classifyCell(value: unknown, opts: ClassifyCellOptions = {}): [DayStatus, string] {
  const text = String(value ?? "").trim();
  const p = plain(text);
  const cellFormat = opts.cell_format ?? null;

  let rgb = cellFormat ? rgbTuple(cellFormat.backgroundColor) : null;

  if (rgb && opts.custom_color_map && opts.custom_color_map.length > 0) {
    const customSt = matchColorMap(rgb, opts.custom_color_map, 0.05);
    if (customSt === "unavailable") return ["unavailable", "custom_color_rule"];
    if (customSt === "available") rgb = null;
  }

  if (cellFormat && cellFormat.strikethrough && text) {
    return ["unavailable", "strikethrough"];
  }

  if (text) {
    const [dealPrice, dealTag, isCleanDeal] = extractCellPriceAndDeal(text);
    if (isCleanDeal && dealPrice !== null && !opts.is_vertical_merge) {
      return ["available", `deal_${dealTag}`];
    }
  }

  if (rgb && opts.legend && opts.legend.length > 0) {
    const legSt = matchColorMap(rgb, opts.legend, 0.09);
    if (legSt === "unavailable") return ["unavailable", "legend_color"];
    if (legSt === "available") rgb = null;
  }

  if (rgb) {
    const neutralEntries = (opts.neutral_colors || []).map((c) => ({ rgb: c, value: "neutral" as const }));
    const isNeutral = Boolean(neutralEntries.length > 0 && matchColorMap(rgb, neutralEntries, 0.07));
    if (!isNeutral) return ["unavailable", "colored_fill"];
  }

  if (opts.is_vertical_merge && !AVAILABLE_RE.test(p)) {
    return ["unavailable", "vertical_merge"];
  }

  if (AVAILABLE_RE.test(p)) return ["available", "explicit_text"];
  if (UNAVAILABLE_RE.test(p) || VERTICAL_BLOCK_TOKENS.has(p)) return ["unavailable", "explicit_text"];

  if (text && isPriceOnly(text)) {
    if (opts.infer_price_as_available || opts.sheet_has_visual_locks || cellFormat !== null) {
      return ["available", "listed_price_open"];
    }
    return ["available", "listed_price"];
  }

  if (text && isPriceWithNote(text)) return ["unavailable", "price_with_note"];
  if (text && opts.column_uses_prices && /[a-z]{2,}/.test(p)) return ["unavailable", "inferred_guest_entry"];

  if (!text) {
    if (cellFormat !== null && opts.sheet_has_visual_locks && !opts.column_uses_prices) {
      return ["available", "blank_unmarked"];
    }
    return ["unknown", "blank"];
  }

  if (cellFormat !== null && /[a-z]{2,}/.test(p)) return ["unavailable", "unclassified_note"];
  return ["unknown", "unclassified_text"];
}

export function columnLetter(index: number): string {
  let result = "";
  let n = index;
  while (n > 0) {
    const rem = (n - 1) % 26;
    n = Math.floor((n - 1) / 26);
    result = String.fromCharCode(65 + rem) + result;
  }
  return result;
}

export function expandMerges(
  rows: string[][],
  formats: CellFormat[][] | null,
  merges?: SheetMerge[] | null,
): [string[][], CellFormat[][] | null, Set<string>] {
  const verticalMergeCells = new Set<string>();
  if (!merges || merges.length === 0) return [rows, formats, verticalMergeCells];
  const maxR = rows.length;

  for (const merge of merges) {
    const r0 = Number(merge.startRowIndex ?? 0);
    const r1 = Math.min(Number(merge.endRowIndex ?? r0), maxR);
    const c0 = Number(merge.startColumnIndex ?? 0);
    const c1 = Number(merge.endColumnIndex ?? c0);
    if (r0 >= maxR || r1 <= r0 || c1 <= c0) continue;
    if (r1 - r0 > 35 || c1 - c0 > 40) continue;

    const isVert = r1 - r0 >= 2;
    const srcVal = c0 < rows[r0].length ? rows[r0][c0] : "";
    const srcFmt: CellFormat =
      formats && r0 < formats.length && c0 < formats[r0].length ? { ...formats[r0][c0] } : {};

    for (let r = r0; r < r1; r++) {
      while (rows[r].length < c1) rows[r].push("");
      if (formats && r < formats.length) {
        while (formats[r].length < c1) formats[r].push({});
      }
      for (let c = c0; c < c1; c++) {
        if (isVert) verticalMergeCells.add(`${r}:${c}`);
        if (r === r0 && c === c0) continue;
        rows[r][c] = srcVal;
        if (formats && r < formats.length) {
          formats[r][c] = { ...srcFmt };
        }
      }
    }
  }
  return [rows, formats, verticalMergeCells];
}

function propertyColumns(
  rows: string[][],
  sourceId: string,
  title: string,
  tab: string,
  opts: { header_limit?: number | null; curated_only?: boolean; single_price_column?: number; include_col2?: boolean } = {},
) {
  const headerScanRows = Math.min(rows.length, Math.max(opts.header_limit || 12, 12));
  const totalScanRows = Math.min(rows.length, 65);
  const cells: Array<[number, number, string]> = [];
  for (let rIdx = 0; rIdx < totalScanRows; rIdx++) {
    const row = rows[rIdx];
    const inHeader = rIdx < headerScanRows;
    for (let cIdx = 0; cIdx < row.length; cIdx++) {
      const text = String(row[cIdx] ?? "").trim();
      if (!text) continue;
      const isMap = /maps\.app\.goo\.gl|goo\.gl\/maps|google\.com\/maps|maps\.google\.com/i.test(text);
      if (inHeader) {
        const hasPhone = /(?:\d[\s.\-]*){9,}/.test(text);
        const firstLine = text.split(/\r?\n/)[0].trim();
        const namedBeforePhone = hasPhone && /\r?\n/.test(text) && /[A-Za-zÀ-ỹ]/.test(firstLine) && !/(?:\d[\s.\-]*){9,}/.test(firstLine);
        if (text.length <= 300 && (isMap || (!/https?:\/\//i.test(text) && (!hasPhone || namedBeforePhone)))) {
          cells.push([rIdx + 1, cIdx + 1, text]);
        }
      } else {
        // Below header: include footer spec rows, map links, and long villa info/description blocks
        if (isMap || (text.length <= 2000 && !/https?:\/\//i.test(text))) {
          cells.push([rIdx + 1, cIdx + 1, text]);
        }
      }
    }
  }
  const extracted = extractSheet(
    {
      id: sourceId,
      title,
      tab,
      cells,
      header_limit: opts.header_limit,
      single_price_column: opts.single_price_column,
      include_col2: opts.include_col2,
    },
    { curated_only: opts.curated_only },
  );
  const byCol = new Map<number, ReturnType<typeof extractSheet>[number]>();
  for (const item of extracted) {
    byCol.set(item.extra.sheet_column, item);
  }
  return byCol;
}

function columnUsesPrices(rows: string[][], col0: number, rowIndexes: number[]): boolean {
  let nonEmpty = 0;
  let priceHits = 0;
  for (const rIdx of rowIndexes) {
    const row = rows[rIdx];
    const val = col0 < row.length ? String(row[col0] ?? "").trim() : "";
    if (!val) continue;
    nonEmpty += 1;
    if (isPriceOnly(val)) {
      priceHits += 1;
    } else {
      const [dPrice, , dClean] = extractCellPriceAndDeal(val);
      if (dClean && dPrice !== null) priceHits += 1;
    }
  }
  return nonEmpty >= 3 && priceHits / nonEmpty >= 0.25;
}

interface SidebarRoomTier {
  label: string;
  bedrooms: number | null;
  beds: number | null;
  standard_guests: number | null;
  weekday_price_vnd: number | null;
  friday_price_vnd: number | null;
  saturday_price_vnd: number | null;
  sunday_price_vnd: number | null;
}

interface ParsedInfoSidebar {
  tiers: SidebarRoomTier[];
  bedrooms: number | null;
  beds: number | null;
  bathrooms: number | null;
  standard_guests: number | null;
  max_guests: number | null;
  amenities: string[];
  area: string | null;
  description: string | null;
}

function looksLikeInfoSidebarText(text: string): boolean {
  const trimmed = String(text ?? "").trim();
  if (trimmed.length < 50 || !trimmed.includes("\n")) return false;
  const p = plain(trimmed);
  let cues = 0;
  if (/gia\s*ngay\s*thuong|thu\s*2\s*[-–]\s*thu\s*[56]|cn\s*[-–]\s*thu\s*6/.test(p)) cues += 2;
  if (/gia\s*(?:thu\s*7|cuoi\s*tuan|t7|thu\s*6|chu\s*nhat)/.test(p)) cues += 2;
  if (/(?:^|\n)\s*\d[.)]\s*ghi\s*chu/.test(p)) cues += 2;
  if (/(?:^|\n)\s*[-•*]\s*(?:mo\s*\d+\s*(?:p\s*ngu|pn|phong)|(?:doan|duoi)?\s*\d+\s*(?:[-–]\s*\d+\s*)?(?:kh|khach|nguoi))/.test(p)) cues += 2;
  if (/phu\s*thu/.test(p)) cues += 1;
  if (/villa\s*co\s*\d+\s*phong\s*ngu/.test(p)) cues += 1;
  return cues >= 3;
}

function parseInfoSidebarText(rawText: string): ParsedInfoSidebar {
  const lines = String(rawText ?? "").split(/\r?\n/);
  let section: "none" | "weekday" | "friday" | "weekend" | "sunday" | "rules" | "notes" = "none";
  const tierMap = new Map<string, SidebarRoomTier>();
  const tierOrder: string[] = [];
  const notesLines: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const p = plain(line);

    if (/^(?:\d+[.)]\s*)?(?:gia\s*ngay\s*thuong|(?:gia\s*)?(?:thu\s*2|t2|cn)\s*[-–]\s*(?:thu\s*[56]|t[56]))\b/.test(p)) {
      section = "weekday";
      continue;
    }
    if (/^(?:\d+[.)]\s*)?(?:gia\s*)?(?:thu\s*6|t6)\s*[:]?$/.test(p)) {
      section = "friday";
      continue;
    }
    if (/^(?:\d+[.)]\s*)?(?:gia\s*)?(?:thu\s*7|cuoi\s*tuan|t7)\b/.test(p)) {
      section = "weekend";
      continue;
    }
    if (/^(?:\d+[.)]\s*)?(?:gia\s*)?(?:chu\s*nhat|cn)\s*[:]?$/.test(p)) {
      section = "sunday";
      continue;
    }
    if (/^(?:\d+[.)]\s*)?(?:ghi\s*chu|thong\s*tin|tien\s*ich)\b/.test(p)) {
      section = "notes";
      continue;
    }
    if (line.startsWith("*") || /^phu\s*thu\b/.test(p)) {
      section = "rules";
      continue;
    }

    if (section === "weekday" || section === "friday" || section === "weekend" || section === "sunday") {
      const colonIdx = line.lastIndexOf(":");
      if (colonIdx > 0) {
        const left = line.slice(0, colonIdx);
        const right = line.slice(colonIdx + 1);
        const priceVnd = parsePriceVnd(right);
        if (priceVnd !== null && priceVnd >= 500_000) {
          const lp = plain(left);
          const brM = /(\d{1,2})\s*(?:p\s*ngu|pn|phong\s*ngu)\b/i.exec(lp);
          const bedM = /(\d{1,2})\s*(?:g\b|giuong)/i.exec(lp);
          const rangeGuestM = /(\d{1,2})\s*[-–]\s*(\d{1,2})\s*(?:kh\b|khach|nguoi|k\b)/i.exec(lp);
          const guestM = /(\d{1,2})\s*(?:kh\b|khach|nguoi|k\b)/i.exec(lp);
          const br = brM ? parseInt(brM[1], 10) : null;
          const beds = bedM ? parseInt(bedM[1], 10) : null;
          const guests = rangeGuestM
            ? parseInt(rangeGuestM[2], 10)
            : guestM
              ? parseInt(guestM[1], 10)
              : null;
          if (br !== null || guests !== null) {
            const key = `${br ?? 0}:${guests ?? 0}`;
            const labelParts: string[] = [];
            if (br !== null) labelParts.push(`${br}PN`);
            if (guests !== null) labelParts.push(br !== null ? `${guests} khách` : `Đoàn ${guests} khách`);
            const label = labelParts.join(" · ") || left.replace(/^[-•*\s]+/, "").trim();
            let entry = tierMap.get(key);
            if (!entry) {
              entry = {
                label,
                bedrooms: br,
                beds,
                standard_guests: guests,
                weekday_price_vnd: null,
                friday_price_vnd: null,
                saturday_price_vnd: null,
                sunday_price_vnd: null,
              };
              tierMap.set(key, entry);
              tierOrder.push(key);
            }
            if (section === "weekday" && entry.weekday_price_vnd === null) {
              entry.weekday_price_vnd = priceVnd;
            } else if (section === "friday" && entry.friday_price_vnd === null) {
              entry.friday_price_vnd = priceVnd;
            } else if (section === "weekend" && entry.saturday_price_vnd === null) {
              entry.saturday_price_vnd = priceVnd;
            } else if (section === "sunday" && entry.sunday_price_vnd === null) {
              entry.sunday_price_vnd = priceVnd;
            }
            if (entry.beds === null && beds !== null) entry.beds = beds;
          }
        }
      }
      continue;
    }

    if (section === "notes") {
      if (line.startsWith("-") || line.startsWith("•")) {
        notesLines.push(line.replace(/^[•-]\s*/, "- ").replace(/;\s*$/, ""));
      } else if (notesLines.length > 0) {
        notesLines[notesLines.length - 1] = `${notesLines[notesLines.length - 1]} ${line.replace(/;\s*$/, "")}`;
      } else {
        notesLines.push(`- ${line.replace(/;\s*$/, "")}`);
      }
    }
  }

  const tiers = tierOrder.map((k) => tierMap.get(k)!);
  const notesText = notesLines.join("\n");
  const noteSpecs = parseSpecs(notesText);
  const [, maxFromFull] = parseGuests(rawText);

  const tierMaxBr = tiers.reduce<number | null>((acc, t) => (t.bedrooms !== null ? Math.max(acc ?? 0, t.bedrooms) : acc), null);
  const tierMaxBeds = tiers.reduce<number | null>((acc, t) => (t.beds !== null ? Math.max(acc ?? 0, t.beds) : acc), null);
  const tierFirstGuests = tiers.find((t) => t.standard_guests !== null)?.standard_guests ?? null;

  const bedrooms = noteSpecs.bedrooms !== null && tierMaxBr !== null
    ? Math.max(noteSpecs.bedrooms, tierMaxBr)
    : noteSpecs.bedrooms ?? tierMaxBr;
  const beds = noteSpecs.beds !== null && tierMaxBeds !== null
    ? Math.max(noteSpecs.beds, tierMaxBeds)
    : noteSpecs.beds ?? tierMaxBeds;
  const bathrooms = noteSpecs.bathrooms;

  return {
    tiers,
    bedrooms,
    beds,
    bathrooms,
    standard_guests: tierFirstGuests,
    max_guests: maxFromFull,
    amenities: parseAmenities(notesText || rawText),
    area: parseViewOrArea(notesText || rawText),
    description: notesLines.length > 0 ? notesLines.join("\n") : null,
  };
}

/**
 * Parse inline multi-tier daily cells such as:
 *   "2.5tr/3pn/12kh 4.5tr/20kh"
 *   "3/3pn/10kh 4,5/20kh"
 *   "3tr/10kh - 4.5tr/20kh"
 */
function parseInlineCellTiers(rawText: string, col: number): NonNullable<DayEntry["price_tiers"]> {
  const cleaned = String(rawText ?? "").trim();
  if (!cleaned || cleaned.length < 7) return [];
  const p = plain(cleaned);
  // Match segments of: <price> / <room/guest specs> (or <price> full)
  const segRe =
    /(\d{1,2}\s*(?:tr|trieu|t)\s*\d{1,2}|\d{1,2}[.,]\d{1,2}\s*(?:tr|trieu|t|m)?|\d{3,5}\s*(?:k|nt|ct)?|\d{1,2}\s*(?:tr|trieu|t)?)\s*(?:[/\-(\s]+)(?:mo\s+)?((?:(?:\d{1,2}(?:\s*-\s*\d{1,2})?\s*(?:pn|p\b|phong|kh|khach|nguoi|ln\b|nl\b|k\b)|full)[\s/,\-+]*){1,3})\)?/gi;
  const out: NonNullable<DayEntry["price_tiers"]> = [];
  const seenLabels = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = segRe.exec(p)) !== null) {
    const priceVnd = parsePriceVnd(m[1]);
    if (priceVnd === null || priceVnd < 400_000) continue;
    const specStr = m[2].trim();
    const brRangeM = /(\d{1,2})\s*-\s*(\d{1,2})\s*(?:pn|p\b|phong)/i.exec(specStr);
    const brM = !brRangeM ? /(\d{1,2})\s*(?:pn|p\b|phong)/i.exec(specStr) : null;
    const gM = /(\d{1,2})\s*(?:kh|khach|nguoi|ln\b|nl\b|k\b)/i.exec(specStr);
    const isFull = /\bfull\b/i.test(specStr);
    const br = brRangeM ? parseInt(brRangeM[2], 10) : brM ? parseInt(brM[1], 10) : null;
    const guests = gM ? parseInt(gM[1], 10) : null;
    if (br === null && guests === null && !isFull) continue;
    const parts: string[] = [];
    if (brRangeM) parts.push(`${brRangeM[1]}-${brRangeM[2]}PN`);
    else if (br !== null) parts.push(`${br}PN`);
    if (guests !== null) parts.push(br !== null ? `${guests} khách` : `Đoàn ${guests} khách`);
    if (parts.length === 0 && isFull) parts.push("Full căn");
    const label = parts.join(" · ");
    if (seenLabels.has(label)) continue;
    seenLabels.add(label);
    out.push({
      column: col,
      label,
      bedrooms: br,
      standard_guests: guests,
      price_vnd: priceVnd,
    });
  }
  return out.length >= 2 ? out : [];
}

/**
 * Build per-day guest/room tiers from a sidebar pricing frame, dynamically shifting all tier
 * prices when the daily cell overrides the base price (e.g., holiday, peak season, or flash sale).
 */
function buildDayTiersFromSidebar(
  tiers: SidebarRoomTier[],
  col: number,
  dayIso: string,
  cellText: string,
  cellPriceVnd: number | null,
): { tiers: NonNullable<DayEntry["price_tiers"]>; minPriceVnd: number } | null {
  if (tiers.length < 2) return null;
  const wd = isoWeekdayMon0(dayIso); // 0=Mon .. 4=Fri, 5=Sat, 6=Sun
  const rawList = tiers.map((t) => {
    let base: number | null = null;
    if (wd === 5) base = t.saturday_price_vnd;
    else if (wd === 4) base = t.friday_price_vnd ?? t.weekday_price_vnd;
    else if (wd === 6) base = t.sunday_price_vnd ?? t.weekday_price_vnd;
    else base = t.weekday_price_vnd;
    return {
      column: col,
      label: t.label,
      bedrooms: t.bedrooms,
      standard_guests: t.standard_guests,
      price_vnd: base,
    };
  });

  const availableTiers = rawList.filter((t) => t.price_vnd !== null && t.price_vnd > 0);
  if (availableTiers.length === 0) return null;

  let delta = 0;
  if (cellPriceVnd !== null && cellPriceVnd >= 400_000) {
    const cp = plain(cellText);
    const cBrM = /(\d{1,2})\s*(?:p\s*ngu|pn|phong)/i.exec(cp);
    const cGuestM = /(\d{1,2})\s*(?:kh\b|khach|nguoi|k\b)/i.exec(cp);
    const cBr = cBrM ? parseInt(cBrM[1], 10) : null;
    const cGuests = cGuestM ? parseInt(cGuestM[1], 10) : null;

    let anchor =
      (cBr !== null && cGuests !== null
        ? availableTiers.find((t) => t.bedrooms === cBr && t.standard_guests === cGuests)
        : undefined) ||
      (cGuests !== null ? availableTiers.find((t) => t.standard_guests === cGuests) : undefined) ||
      (cBr !== null ? availableTiers.find((t) => t.bedrooms === cBr) : undefined) ||
      availableTiers.reduce((best, cur) => (cur.price_vnd! < best.price_vnd! ? cur : best), availableTiers[0]);

    if (anchor && anchor.price_vnd !== null) {
      delta = cellPriceVnd - anchor.price_vnd;
    }
  }

  const shifted = rawList.map((t) => ({
    ...t,
    price_vnd: t.price_vnd !== null ? Math.max(400_000, t.price_vnd + delta) : null,
  }));
  const validPrices = shifted.map((t) => t.price_vnd).filter((v): v is number => v !== null && v > 0);
  if (validPrices.length === 0) return null;
  return { tiers: shifted, minPriceVnd: Math.min(...validPrices) };
}

function detectInfoSidebarColumns(
  rawRows: string[][],
  expandedRows: string[][],
  merges: SheetMerge[] | null | undefined,
  dateRowIndexes: number[],
): Map<number, { infoCol: number; parsed: ParsedInfoSidebar }> {
  const result = new Map<number, { infoCol: number; parsed: ParsedInfoSidebar }>();
  if (dateRowIndexes.length === 0) return result;
  const minDateR = Math.min(...dateRowIndexes);
  const maxDateR = Math.max(...dateRowIndexes);
  const width = expandedRows.reduce((m, r) => Math.max(m, r.length), 0);

  // Track columns that have a tall vertical merge spanning most of the month
  const tallVertMergeCols = new Set<number>(); // 1-based col
  for (const m of merges || []) {
    const r0 = Number(m.startRowIndex ?? 0);
    const r1 = Number(m.endRowIndex ?? r0);
    const c0 = Number(m.startColumnIndex ?? 0);
    const c1 = Number(m.endColumnIndex ?? c0);
    if (c1 - c0 === 1 && r0 <= minDateR + 2 && r1 - r0 >= Math.min(5, dateRowIndexes.length)) {
      if (r1 >= minDateR + Math.min(5, dateRowIndexes.length)) {
        tallVertMergeCols.add(c0 + 1);
      }
    }
  }

  for (let col1 = 4; col1 <= width; col1++) {
    const c0 = col1 - 1;
    // Sample non-empty values in date rows from rawRows (before vertical merge duplication)
    const rawVals: string[] = [];
    for (const rIdx of dateRowIndexes) {
      if (rIdx < rawRows.length && c0 < rawRows[rIdx].length) {
        const v = String(rawRows[rIdx][c0] ?? "").trim();
        if (v) rawVals.push(v);
      }
    }
    const uniqueRaw = Array.from(new Set(rawVals));
    if (uniqueRaw.length === 0 || uniqueRaw.length > 2) continue;

    const longest = uniqueRaw.sort((a, b) => b.length - a.length)[0];
    if (!looksLikeInfoSidebarText(longest)) continue;

    // Must be paired to the right of a real calendar column (not another sidebar)
    const prevCol1 = col1 - 1;
    if (tallVertMergeCols.has(prevCol1)) continue;
    const prevRawVals = new Set<string>();
    for (const rIdx of dateRowIndexes) {
      if (rIdx < rawRows.length && prevCol1 - 1 < rawRows[rIdx].length) {
        const v = String(rawRows[rIdx][prevCol1 - 1] ?? "").trim();
        if (v) prevRawVals.add(v);
      }
    }
    // Accept if either this column is a tall vertical merge OR its text is clearly a sidebar block
    if (tallVertMergeCols.has(col1) || (prevRawVals.size >= 1 && maxDateR >= minDateR)) {
      result.set(prevCol1, { infoCol: col1, parsed: parseInfoSidebarText(longest) });
    }
  }
  return result;
}

function mergeNoteStatus(
  mainStatus: DayStatus,
  mainEvidence: string,
  noteValue: unknown,
  noteFormat: CellFormat | null,
  legend: ColorRuleEntry<"available" | "unavailable">[] | null,
  neutralColors: RgbTuple[] | null,
  customColorMap: ColorRuleEntry<"available" | "unavailable">[] | null,
  isNoteVmerge: boolean,
): [DayStatus, string] {
  if (!String(noteValue ?? "").trim() && !noteFormat && !isNoteVmerge) {
    return [mainStatus, mainEvidence];
  }
  const [nStatus, nEvidence] = classifyCell(noteValue, {
    cell_format: noteFormat,
    legend,
    column_uses_prices: true,
    neutral_colors: neutralColors,
    custom_color_map: customColorMap,
    is_vertical_merge: isNoteVmerge,
  });
  if (nStatus === "unavailable" && mainStatus !== "unavailable") {
    return ["unavailable", `note_${nEvidence}`];
  }
  return [mainStatus, mainEvidence];
}

const FIXED_SOLAR_HOLIDAYS = new Set(["01-01", "04-30", "05-01", "09-02", "12-24", "12-25", "12-31"]);
const LUNAR_HOLIDAY_DATES = new Set([
  "2026-02-16", "2026-02-17", "2026-02-18", "2026-02-19", "2026-02-20", "2026-02-21", "2026-02-22",
  "2026-04-26",
  "2027-02-05", "2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09", "2027-02-10", "2027-02-11",
  "2027-04-16",
  "2028-01-25", "2028-01-26", "2028-01-27", "2028-01-28", "2028-01-29", "2028-01-30", "2028-01-31",
  "2028-04-04",
]);

export const DAY_TIER_LABELS: Record<DayTier, string> = {
  weekday: "Ngày thường",
  weekend: "Cuối tuần (T7)",
  holiday: "Ngày lễ",
};

export function classifyDayTier(isoDate: string): DayTier {
  const mmdd = isoDate.slice(5, 10);
  if (FIXED_SOLAR_HOLIDAYS.has(mmdd) || LUNAR_HOLIDAY_DATES.has(isoDate)) return "holiday";
  if (isoWeekdayMon0(isoDate) === 5) return "weekend";
  return "weekday";
}

function pickBaselinePrice(prices: number[]): number | null {
  if (prices.length === 0) return null;
  const counts = new Map<number, number>();
  for (const p of prices) counts.set(p, (counts.get(p) || 0) + 1);
  let topPrice = prices[0];
  let topCnt = 0;
  for (const [price, cnt] of counts.entries()) {
    if (cnt > topCnt) {
      topCnt = cnt;
      topPrice = price;
    }
  }
  if (topCnt >= 2 && topCnt >= prices.length * 0.4) return Math.trunc(topPrice);
  return medianInt(prices);
}

export function summarizeDays(days: DayEntry[]): DaySummary {
  const availDates: string[] = [];
  const unavailDates: string[] = [];
  const unkDates: string[] = [];
  const weekdayPrices: number[] = [];
  const saturdayPrices: number[] = [];
  const listedWeekdayPrices: number[] = [];
  const listedSaturdayPrices: number[] = [];

  for (const d of days) {
    if (d.status === "available") availDates.push(d.date);
    else if (d.status === "unavailable") unavailDates.push(d.date);
    else unkDates.push(d.date);

    if (d.price_vnd) {
      const isSaturday = isoWeekdayMon0(d.date) === 5;
      if (d.status === "available") {
        if (isSaturday) saturdayPrices.push(d.price_vnd);
        else weekdayPrices.push(d.price_vnd);
      } else if (d.evidence === "colored_fill" || d.evidence === "legend_color") {
        if (isSaturday) listedSaturdayPrices.push(d.price_vnd);
        else listedWeekdayPrices.push(d.price_vnd);
      }
    }
  }
  return {
    available_count: availDates.length,
    unavailable_count: unavailDates.length,
    unknown_count: unkDates.length,
    available_dates: availDates,
    unavailable_dates: unavailDates,
    weekday_price_vnd: medianInt(weekdayPrices.length ? weekdayPrices : listedWeekdayPrices),
    saturday_price_vnd: medianInt(saturdayPrices.length ? saturdayPrices : listedSaturdayPrices),
  };
}

export interface StoredBaseline {
  weekday_price_vnd?: number | null;
  saturday_price_vnd?: number | null;
  holiday_price_vnd?: number | null;
}

export function annotateTabPriceSignals(
  properties: ExtractedTabProperty[],
  storedBaselines: Record<string, StoredBaseline> = {},
): void {
  const unitBases: Record<string, Record<DayTier, number | null>> = {};
  const peerPrices: Record<DayTier, Record<string, number[]>> = {
    weekday: {},
    weekend: {},
    holiday: {},
  };

  for (const prop of properties || []) {
    const pid = prop.property_id || prop.title;
    const tierClean: Record<DayTier, number[]> = { weekday: [], weekend: [], holiday: [] };
    const tierAll: Record<DayTier, number[]> = { weekday: [], weekend: [], holiday: [] };

    for (const d of prop.days || []) {
      if (d.status !== "available" || !d.price_vnd) continue;
      const price = Math.trunc(d.price_vnd);
      const tier = classifyDayTier(d.date);
      tierAll[tier].push(price);
      if (!d.cell_deal_tag) tierClean[tier].push(price);
    }

    const sb = storedBaselines[pid] || {};
    const wkSrc = tierClean.weekday.length > 0 ? tierClean.weekday : tierAll.weekday;
    const weSrc = tierClean.weekend.length > 0 ? tierClean.weekend : tierAll.weekend;
    const holSrc = tierClean.holiday.length > 0 ? tierClean.holiday : tierAll.holiday;

    const bases: Record<DayTier, number | null> = {
      weekday: sb.weekday_price_vnd || pickBaselinePrice(wkSrc),
      weekend: sb.saturday_price_vnd || pickBaselinePrice(weSrc),
      holiday: sb.holiday_price_vnd || (holSrc.length >= 2 ? pickBaselinePrice(holSrc) : null),
    };
    unitBases[pid] = bases;

    const cat = prop.category || "villa";
    const br = prop.bedrooms;
    for (const tier of ["weekday", "weekend", "holiday"] as DayTier[]) {
      const bval = bases[tier] || (tier === "holiday" && tierAll.holiday.length > 0 ? tierAll.holiday[0] : null);
      if (bval) {
        const kSpecific = `${cat}:${br ?? "null"}`;
        const kGeneral = `${cat}:null`;
        if (!peerPrices[tier][kSpecific]) peerPrices[tier][kSpecific] = [];
        peerPrices[tier][kSpecific].push(bval);
        if (kGeneral !== kSpecific) {
          if (!peerPrices[tier][kGeneral]) peerPrices[tier][kGeneral] = [];
          peerPrices[tier][kGeneral].push(bval);
        }
      }
    }
  }

  for (const prop of properties || []) {
    const pid = prop.property_id || prop.title;
    const cat = prop.category || "villa";
    const br = prop.bedrooms;
    const bases = unitBases[pid] || { weekday: null, weekend: null, holiday: null };

    let cancelCnt = 0;
    let dropCnt = 0;
    let incCnt = 0;

    for (const d of prop.days || []) {
      delete d.base_price_vnd;
      delete d.price_diff_vnd;
      delete d.price_diff_pct;
      delete d.deal_status;
      const tier = classifyDayTier(d.date);
      d.day_tier = tier;
      d.day_tier_label = DAY_TIER_LABELS[tier];

      if (d.status !== "available" || !d.price_vnd) continue;
      const price = Math.trunc(d.price_vnd);
      const peerVals =
        peerPrices[tier][`${cat}:${br ?? "null"}`] ||
        peerPrices[tier][`${cat}:null`] ||
        [];
      const peerMed = peerVals.length >= 2 ? medianInt(peerVals) : null;
      const base = bases[tier] || peerMed;
      const cellTag = d.cell_deal_tag;
      const reopened = Boolean(d.reopened_from_locked);

      if (base) {
        const diff = price - base;
        const diffPct = Math.round((diff / base) * 1000) / 10;
        const meaningful = Math.abs(diff) >= 100_000 || Math.abs(diffPct) >= 5.0;
        const lowerThanPeers = Boolean(peerMed && price < peerMed);

        if (reopened && (diff < 0 || lowerThanPeers || cellTag === "huy" || cellTag === "tro_coc")) {
          d.base_price_vnd = base;
          d.price_diff_vnd = diff;
          d.price_diff_pct = diffPct;
          d.deal_status = "cancellation_deal";
          cancelCnt += 1;
        } else if ((cellTag === "huy" || cellTag === "tro_coc") && diff <= 0) {
          d.base_price_vnd = base;
          d.price_diff_vnd = diff;
          d.price_diff_pct = diffPct;
          d.deal_status = "cancellation_deal";
          cancelCnt += 1;
        } else if (meaningful && diff < 0) {
          d.base_price_vnd = base;
          d.price_diff_vnd = diff;
          d.price_diff_pct = diffPct;
          d.deal_status = "price_drop";
          dropCnt += 1;
        } else if (meaningful && diff > 0) {
          d.base_price_vnd = base;
          d.price_diff_vnd = diff;
          d.price_diff_pct = diffPct;
          d.deal_status = "price_increase";
          incCnt += 1;
        } else if (cellTag === "uu_dai") {
          d.base_price_vnd = base;
          d.price_diff_vnd = diff;
          d.price_diff_pct = diffPct;
          d.deal_status = "price_drop";
          dropCnt += 1;
        }
      } else if (cellTag === "huy" || cellTag === "tro_coc" || reopened) {
        if (reopened && peerMed && price < peerMed) {
          d.base_price_vnd = peerMed;
          d.price_diff_vnd = price - peerMed;
          d.price_diff_pct = Math.round(((price - peerMed) / peerMed) * 1000) / 10;
          d.deal_status = "cancellation_deal";
          cancelCnt += 1;
        } else if (cellTag === "huy" || cellTag === "tro_coc") {
          d.deal_status = "cancellation_deal";
          cancelCnt += 1;
        }
      } else if (cellTag === "uu_dai") {
        d.deal_status = "price_drop";
        dropCnt += 1;
      }
    }

    const summary = summarizeDays(prop.days || []);
    summary.cancellation_deal_count = cancelCnt;
    summary.price_drop_count = dropCnt;
    summary.price_increase_count = incCnt;
    prop.summary = summary;
  }
}

function collectDetectedColors(
  formats: CellFormat[][] | null,
  dateRowIndexes: number[],
  propCols: number[],
  legend: ColorRuleEntry<"available" | "unavailable">[],
  neutralColors: RgbTuple[],
  customColorRules: Record<string, "available" | "unavailable">,
  rows?: string[][],
): DetectedColor[] {
  if (!formats) return [];
  const hexCounts = new Map<string, number>();
  const hexToRgbMap = new Map<string, RgbTuple>();
  const hexSamples = new Map<string, string[]>();

  for (const rIdx of dateRowIndexes) {
    if (rIdx >= formats.length) continue;
    for (const col of propCols) {
      const c0 = col - 1;
      if (c0 < formats[rIdx].length) {
        const rgb = rgbTuple(formats[rIdx][c0]?.backgroundColor);
        if (rgb) {
          const hx = rgbToHex(rgb)!;
          hexCounts.set(hx, (hexCounts.get(hx) || 0) + 1);
          hexToRgbMap.set(hx, rgb);
          if (rows && rIdx < rows.length && c0 < rows[rIdx].length) {
            const sample = String(rows[rIdx][c0] ?? "").trim().replace(/\s+/g, " ").slice(0, 28);
            if (sample) {
              const list = hexSamples.get(hx) || [];
              if (list.length < 3 && !list.includes(sample)) {
                list.push(sample);
                hexSamples.set(hx, list);
              }
            }
          }
        }
      }
    }
  }

  const customMap: ColorRuleEntry<"available" | "unavailable">[] = [];
  for (const [hx, st] of Object.entries(customColorRules || {})) {
    const rgb = hexToRgb(hx);
    if (rgb) customMap.push({ rgb, value: st });
  }
  const neutralEntries = neutralColors.map((c) => ({ rgb: c, value: "neutral" as const }));

  const topHex = Array.from(hexCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 16);

  const result: DetectedColor[] = [];
  for (const [hx, count] of topHex) {
    const rgb = hexToRgbMap.get(hx)!;
    const customSt = matchColorMap(rgb, customMap, 0.05);
    let role: "available" | "unavailable";
    let source: string;
    if (customSt) {
      role = customSt;
      source = "custom";
    } else {
      const legSt = matchColorMap(rgb, legend, 0.09);
      if (legSt) {
        role = legSt;
        source = "legend";
      } else if (matchColorMap(rgb, neutralEntries, 0.07)) {
        role = "available";
        source = "auto_neutral";
      } else {
        role = "unavailable";
        source = "auto_lock";
      }
    }
    const item: DetectedColor = { hex: hx, count, role, source };
    if (source !== "custom") {
      item.default_role = role;
      item.default_source = source;
    }
    const samples = hexSamples.get(hx);
    if (samples && samples.length > 0) item.samples = samples;
    result.push(item);
  }
  return result;
}

export function reclassifyWorkbookColors(
  workbook: { tabs?: ExtractedTab[] },
  customColorRules: Record<string, "available" | "unavailable">,
) {
  const rules: Record<string, "available" | "unavailable"> = {};
  for (const [k, v] of Object.entries(customColorRules || {})) {
    if (v === "available" || v === "unavailable") rules[k.toLowerCase()] = v;
  }

  for (const tab of workbook.tabs || []) {
    const autoRoles: Record<string, ["available" | "unavailable", string]> = {};
    for (const cItem of tab.detected_colors || []) {
      const hx = cItem.hex.toLowerCase();
      if (hx in rules) {
        cItem.role = rules[hx];
        cItem.source = "custom";
      } else if (cItem.source === "custom") {
        cItem.role = cItem.default_role || "unavailable";
        cItem.source = cItem.default_source || "auto_lock";
      }
      autoRoles[hx] = [cItem.role, cItem.source];
    }

    for (const prop of tab.properties || []) {
      for (const day of prop.days || []) {
        const hx = (day.bg_hex || "").toLowerCase();
        if (!hx) continue;
        if (hx in rules) {
          if (rules[hx] === "unavailable") {
            day.status = "unavailable";
            day.evidence = "custom_color_rule";
          } else {
            day.status = day.text_status || "available";
            day.evidence = day.text_evidence || "custom_color_open";
          }
        } else if (day.evidence === "custom_color_rule" || day.evidence === "custom_color_open") {
          const [role, src] = autoRoles[hx] || ["unavailable", "auto_lock"];
          if (role === "unavailable") {
            day.status = "unavailable";
            day.evidence = src === "legend" ? "legend_color" : "colored_fill";
          } else {
            day.status = day.text_status || "available";
            day.evidence = day.text_evidence || "listed_price_open";
          }
        }
      }
    }
    annotateTabPriceSignals(tab.properties || []);
  }
  return workbook;
}

export interface ExtractTabOptions {
  year_month?: [number, number] | null;
  year_hint?: number | null;
  formats?: CellFormat[][] | null;
  merges?: SheetMerge[] | null;
  curated_only?: boolean;
  infer_price_as_available?: boolean;
  min_days?: number;
  custom_color_rules?: Record<string, "available" | "unavailable">;
  min_date?: string | null;
}

export function extractTab(
  rawRows: string[][],
  sourceId: string,
  sourceTitle: string,
  tab: string,
  opts: ExtractTabOptions = {},
): ExtractedTab {
  let rows = rawRows.map((r) => [...r]);
  let formats = opts.formats ? opts.formats.map((f) => f.map((c) => ({ ...c }))) : null;
  let verticalMergeCells: Set<string>;
  [rows, formats, verticalMergeCells] = expandMerges(rows, formats, opts.merges);

  const yearHint = opts.year_hint || new Date().getUTCFullYear();
  const [year, month] = opts.year_month ? opts.year_month : [yearHint, null];
  const [dates, dayColumn] = calendarRows(rows, month, year, opts.min_days ?? 5);

  if (Object.keys(dates).length === 0) {
    return {
      tab,
      year: month ? year : null,
      month,
      day_column: null,
      properties: [],
      unassociated_columns: [],
      detected_colors: [],
      diagnostic: "day_axis_not_found",
    };
  }

  const allDateEntries = Object.entries(dates).sort((a, b) => a[0].localeCompare(b[0]));
  const firstDayRow1Based = Math.min(...allDateEntries.map(([, idx]) => idx)) + 1;
  const dateRowIndexes = allDateEntries.map(([, idx]) => idx);
  const legend = formats ? parseColorLegend(rows, formats, firstDayRow1Based) : [];

  // Detect paired static Pricing & Info Sidebar columns (e.g. Fusion Sea: C3=calendar, C4=merged pricing/info block)
  const infoSidebars = detectInfoSidebarColumns(rawRows, rows, opts.merges, dateRowIndexes);
  const infoColSet = new Set<number>(Array.from(infoSidebars.values()).map((x) => x.infoCol));
  const rowsForHeaders =
    infoColSet.size > 0
      ? rows.map((r, rIdx) =>
          rIdx < firstDayRow1Based
            ? r.map((v, cIdx) => (infoColSet.has(cIdx + 1) ? "" : v))
            : r,
        )
      : rows;

  const datedRows = Object.values(dates).map((idx) => rows[idx] || []);
  const pricedSecondColumn = datedRows.filter((r) => parsePriceVnd(r[1]) !== null).length;
  const pricedThirdColumn = datedRows.filter((r) => parsePriceVnd(r[2]) !== null).length;
  const secondColumnSingleVilla = dayColumn === 0 &&
    /\bvilla\b/i.test(plain(sourceTitle)) &&
    pricedSecondColumn >= 5 &&
    pricedSecondColumn >= datedRows.length * 0.5 &&
    pricedThirdColumn <= 2;
  const includeCol2MultiVilla =
    dayColumn === 0 &&
    !secondColumnSingleVilla &&
    pricedSecondColumn >= 3 &&
    pricedThirdColumn >= 3;

  const listings = propertyColumns(rowsForHeaders, sourceId, sourceTitle, tab, {
    header_limit: firstDayRow1Based,
    curated_only: opts.curated_only,
    single_price_column: secondColumnSingleVilla ? 2 : undefined,
    include_col2: includeCol2MultiVilla,
  });

  const sortedDates = opts.min_date
    ? allDateEntries.filter(([d]) => d >= opts.min_date!)
    : allDateEntries;

  if (sortedDates.length === 0) {
    return {
      tab,
      year: month ? year : null,
      month,
      day_column: dayColumn !== null ? columnLetter(dayColumn + 1) : null,
      detected_days: 0,
      has_color_legend: legend.length > 0,
      detected_colors: [],
      properties: [],
      unassociated_columns: [],
      diagnostic: "all_dates_in_past",
    };
  }

  const sortedCols = Array.from(listings.keys()).sort((a, b) => a - b);
  const neutralColors = formats ? detectNeutralBackgroundColors(formats, dateRowIndexes) : [];
  // Also detect weekend/holiday row highlight colors on multi-villa sheets (e.g. cyan #00ffff on Saturdays/Holidays
  // where >=25% of villa columns share the color and >=75% of those cells are pure open listed prices).
  if (formats && sortedCols.length >= 4) {
    const existingNeutral = neutralColors.map((c) => ({ rgb: c, value: "neutral" as const }));
    const legendLockEntries = legend.filter((e) => e.value === "unavailable");
    const colorStats = new Map<string, { rgb: RgbTuple; total: number; openPrice: number; rowMax: number }>();
    for (const rIdx of dateRowIndexes) {
      if (rIdx >= formats.length || rIdx >= rows.length) continue;
      const fmtRow = formats[rIdx];
      const valRow = rows[rIdx];
      const rowCounts = new Map<string, { rgb: RgbTuple; total: number; openPrice: number }>();
      for (const col1 of sortedCols) {
        const cIdx = col1 - 1;
        if (cIdx >= fmtRow.length) continue;
        const rgb = rgbTuple(fmtRow[cIdx]?.backgroundColor);
        if (!rgb || isSaturatedRed(rgb)) continue;
        if (matchColorMap(rgb, existingNeutral, 0.07)) continue;
        if (matchColorMap(rgb, legendLockEntries, 0.08)) continue;
        const k = rgbKey(rgb);
        const cur = rowCounts.get(k) || { rgb, total: 0, openPrice: 0 };
        cur.total += 1;
        const val = cIdx < valRow.length ? valRow[cIdx] : "";
        const [txtSt, txtEv] = classifyCell(val, { column_uses_prices: true, infer_price_as_available: true });
        if (txtSt === "available" && (txtEv === "listed_price_open" || txtEv === "listed_price")) {
          cur.openPrice += 1;
        }
        rowCounts.set(k, cur);
      }
      for (const [k, rc] of rowCounts.entries()) {
        const agg = colorStats.get(k) || { rgb: rc.rgb, total: 0, openPrice: 0, rowMax: 0 };
        agg.total += rc.total;
        agg.openPrice += rc.openPrice;
        if (rc.total > agg.rowMax) agg.rowMax = rc.total;
        colorStats.set(k, agg);
      }
    }
    const minRowThreshold = Math.max(4, Math.floor(sortedCols.length * 0.25));
    for (const stat of colorStats.values()) {
      if (stat.rowMax >= minRowThreshold && stat.total >= minRowThreshold && stat.openPrice / stat.total >= 0.75) {
        neutralColors.push(stat.rgb);
      }
    }
  }
  const customRules = opts.custom_color_rules || {};
  const customColorMap: ColorRuleEntry<"available" | "unavailable">[] = [];
  for (const [hx, st] of Object.entries(customRules)) {
    const rgb = hexToRgb(hx);
    if (rgb) customColorMap.push({ rgb, value: st });
  }

  let sheetHasVisualLocks = legend.some((e) => e.value === "unavailable");
  if (formats && !sheetHasVisualLocks) {
    const neutralEntries = neutralColors.map((c) => ({ rgb: c, value: "neutral" as const }));
    outer: for (const rIdx of dateRowIndexes) {
      if (rIdx >= formats.length) continue;
      for (let c = 2; c < formats[rIdx].length; c++) {
        const fmt = formats[rIdx][c];
        if (fmt?.strikethrough) {
          sheetHasVisualLocks = true;
          break outer;
        }
        const rgb = rgbTuple(fmt?.backgroundColor);
        if (rgb && !matchColorMap(rgb, neutralEntries, 0.07)) {
          sheetHasVisualLocks = true;
          break outer;
        }
      }
    }
  }

  const associatedCols = new Set<number>(listings.keys());
  const properties: ExtractedTabProperty[] = [];

  for (const col of sortedCols) {
    const listing = listings.get(col)!;
    const sidebar = infoSidebars.get(col) || null;
    if (sidebar) {
      associatedCols.add(sidebar.infoCol);
      const sp = sidebar.parsed;
      if (listing.bedrooms === null && sp.bedrooms !== null) listing.bedrooms = sp.bedrooms;
      if (listing.beds === null && sp.beds !== null) listing.beds = sp.beds;
      if (listing.bathrooms === null && sp.bathrooms !== null) listing.bathrooms = sp.bathrooms;
      if (listing.standard_guests === null && sp.standard_guests !== null) listing.standard_guests = sp.standard_guests;
      if (listing.max_guests === null && sp.max_guests !== null) listing.max_guests = sp.max_guests;
      if (!listing.area && sp.area) listing.area = sp.area;
      if (sp.amenities.length > 0) {
        const mergedAm = new Set([...(listing.amenities || []), ...sp.amenities]);
        listing.amenities = Array.from(mergedAm);
      }
      if (!listing.description && sp.description) {
        listing.description = sp.description;
      }
    }
    const rawNoteCol: number | null = listing.extra.note_column ?? null;
    const noteCol: number | null = rawNoteCol !== null && infoColSet.has(rawNoteCol) ? null : rawNoteCol;
    const sidebarTierCols =
      sidebar && sidebar.parsed.tiers.length >= 2
        ? sidebar.parsed.tiers.map((t) => ({
            column: col,
            label: t.label,
            bedrooms: t.bedrooms,
            standard_guests: t.standard_guests,
            max_guests: sidebar.parsed.max_guests,
          }))
        : [];
    const tierCols: Array<{
      column: number;
      label: string;
      bedrooms: number | null;
      standard_guests: number | null;
      max_guests: number | null;
    }> = Array.isArray(listing.extra.tier_columns) && listing.extra.tier_columns.length >= 2
      ? listing.extra.tier_columns
      : sidebarTierCols;
    const isMultiColTier = Array.isArray(listing.extra.tier_columns) && listing.extra.tier_columns.length >= 2;
    if (noteCol !== null) associatedCols.add(noteCol);
    for (const tc of tierCols) associatedCols.add(tc.column);
    const colUsesPrices = columnUsesPrices(rows, col - 1, dateRowIndexes);
    const days: DayEntry[] = [];

    for (const [dayIso, rowIndex] of sortedDates) {
      const row = rows[rowIndex];
      const value = col - 1 < row.length ? row[col - 1] : "";
      const cellFmt =
        formats && rowIndex < formats.length && col - 1 < formats[rowIndex].length
          ? formats[rowIndex][col - 1]
          : null;
      const isVmerge = verticalMergeCells.has(`${rowIndex}:${col - 1}`);
      const rgb = cellFmt ? rgbTuple(cellFmt.backgroundColor) : null;
      const bgHex = rgbToHex(rgb);

      let [status, evidence] = classifyCell(value, {
        cell_format: cellFmt,
        legend,
        column_uses_prices: colUsesPrices,
        infer_price_as_available: opts.infer_price_as_available,
        neutral_colors: neutralColors,
        custom_color_map: customColorMap,
        sheet_has_visual_locks: sheetHasVisualLocks,
        is_vertical_merge: isVmerge,
      });

      let [textStatus, textEvidence] = classifyCell(value, {
        cell_format: cellFmt !== null ? { strikethrough: Boolean(cellFmt.strikethrough) } : null,
        legend: null,
        column_uses_prices: colUsesPrices,
        infer_price_as_available: opts.infer_price_as_available,
        sheet_has_visual_locks: sheetHasVisualLocks,
        is_vertical_merge: isVmerge,
      });

      if (status === "unknown" && evidence === "blank") {
        status = "available";
        evidence = "blank_no_price";
      }
      if (textStatus === "unknown" && textEvidence === "blank") {
        textStatus = "available";
        textEvidence = "blank_no_price";
      }

      if (noteCol !== null) {
        const noteVal = noteCol - 1 < row.length ? row[noteCol - 1] : "";
        const noteFmt =
          formats && rowIndex < formats.length && noteCol - 1 < formats[rowIndex].length
            ? formats[rowIndex][noteCol - 1]
            : null;
        const isNoteVm = verticalMergeCells.has(`${rowIndex}:${noteCol - 1}`);
        [status, evidence] = mergeNoteStatus(
          status, evidence, noteVal, noteFmt, legend, neutralColors, customColorMap, isNoteVm,
        );
        [textStatus, textEvidence] = mergeNoteStatus(
          textStatus, textEvidence, noteVal, null, null, null, null, isNoteVm,
        );
      }

      // Multi-column room-tier support ("đóng bớt phòng" vs "full"):
      // If ANY tier column of the same physical villa is unavailable, the villa is unavailable!
      let priceTiers: DayEntry["price_tiers"] | undefined;
      if (isMultiColTier && tierCols.length >= 2) {
        const evaluatedTiers: NonNullable<DayEntry["price_tiers"]> = [];
        let anyUnavailable = status === "unavailable";
        let anyAvailable = status === "available";
        let unavailEvidence = evidence;

        for (const tc of tierCols) {
          const tCol0 = tc.column - 1;
          const tVal = tCol0 < row.length ? row[tCol0] : "";
          const tFmt =
            formats && rowIndex < formats.length && tCol0 < formats[rowIndex].length
              ? formats[rowIndex][tCol0]
              : null;
          const tVmerge = verticalMergeCells.has(`${rowIndex}:${tCol0}`);
          const tUsesPrices = columnUsesPrices(rows, tCol0, dateRowIndexes);
          const [tSt, tEv] = classifyCell(tVal, {
            cell_format: tFmt,
            legend,
            column_uses_prices: tUsesPrices,
            infer_price_as_available: opts.infer_price_as_available,
            neutral_colors: neutralColors,
            custom_color_map: customColorMap,
            sheet_has_visual_locks: sheetHasVisualLocks,
            is_vertical_merge: tVmerge,
          });
          if (tSt === "unavailable") {
            anyUnavailable = true;
            if (status !== "unavailable") unavailEvidence = `tier_${tEv}`;
          } else if (tSt === "available") {
            anyAvailable = true;
          }
          const [tdPrice, , tdClean] = extractCellPriceAndDeal(tVal);
          const tPriceVnd =
            tSt === "available"
              ? (tdClean && tdPrice !== null ? tdPrice : parsePriceVnd(tVal))
              : null;
          evaluatedTiers.push({
            column: tc.column,
            label: tc.label,
            bedrooms: tc.bedrooms,
            standard_guests: tc.standard_guests,
            price_vnd: tPriceVnd,
          });
        }

        if (anyUnavailable) {
          status = "unavailable";
          evidence = unavailEvidence;
        } else if (anyAvailable) {
          status = "available";
          priceTiers = evaluatedTiers;
        }
      }

      // A filled calendar cell can be booked while still containing its quoted price.
      // Keep that price for admin review and baseline pricing; availability stays locked.
      let priceVnd: number | null = parsePriceVnd(value);
      let cellDealTag: "huy" | "tro_coc" | "uu_dai" | null = null;
      if (status === "available") {
        const [dPrice, dTag, dClean] = extractCellPriceAndDeal(value);
        priceVnd = dClean && dPrice !== null ? dPrice : parsePriceVnd(value);
        cellDealTag = dClean ? dTag : null;
        if (priceTiers && priceTiers.length > 0) {
          const validTierPrices = priceTiers.map((t) => t.price_vnd).filter((v): v is number => v !== null && v > 0);
          if (validTierPrices.length > 0) {
            priceVnd = Math.min(...validTierPrices);
          }
        } else if (!isMultiColTier) {
          const inlineTiers = parseInlineCellTiers(value, col);
          if (inlineTiers.length >= 2) {
            priceTiers = inlineTiers;
            const validInline = inlineTiers.map((t) => t.price_vnd).filter((v): v is number => v !== null && v > 0);
            if (validInline.length > 0) priceVnd = Math.min(...validInline);
          } else if (sidebar && sidebar.parsed.tiers.length >= 2 && String(value ?? "").trim() !== "") {
            const built = buildDayTiersFromSidebar(sidebar.parsed.tiers, col, dayIso, value, priceVnd);
            if (built) {
              priceTiers = built.tiers;
              priceVnd = built.minPriceVnd;
            }
          }
        }
      }

      const entry: DayEntry = {
        date: dayIso,
        status,
        evidence,
        cell: `${columnLetter(col)}${rowIndex + 1}`,
      };
      if (noteCol !== null) entry.note_cell = `${columnLetter(noteCol)}${rowIndex + 1}`;
      if (bgHex) {
        entry.bg_hex = bgHex;
        entry.text_status = textStatus;
        entry.text_evidence = textEvidence;
      }
      if (isVmerge) entry.merged_nights = true;
      if (priceVnd !== null) entry.price_vnd = priceVnd;
      if (priceTiers && priceTiers.length > 0) entry.price_tiers = priceTiers;
      if (cellDealTag) entry.cell_deal_tag = cellDealTag;
      days.push(entry);
    }

    let finalTierCols = tierCols;
    if (finalTierCols.length < 2) {
      const seenInline = new Map<string, (typeof tierCols)[number]>();
      for (const d of days) {
        for (const pt of d.price_tiers || []) {
          if (!seenInline.has(pt.label)) {
            seenInline.set(pt.label, {
              column: pt.column,
              label: pt.label,
              bedrooms: pt.bedrooms,
              standard_guests: pt.standard_guests,
              max_guests: listing.max_guests,
            });
          }
        }
      }
      if (seenInline.size >= 2) {
        finalTierCols = Array.from(seenInline.values());
      }
    }

    let inferredBedrooms = listing.bedrooms;
    let inferredStdGuests = listing.standard_guests;
    if (finalTierCols.length >= 2) {
      if (inferredBedrooms === null) {
        const brVals = finalTierCols.map((t) => t.bedrooms).filter((v): v is number => v !== null && v > 0);
        if (brVals.length > 0) inferredBedrooms = Math.max(...brVals);
      }
      if (inferredStdGuests === null) {
        const gVals = finalTierCols.map((t) => t.standard_guests).filter((v): v is number => v !== null && v > 0);
        if (gVals.length > 0) inferredStdGuests = Math.max(...gVals);
      }
    }

    properties.push({
      property_id: listing.id,
      code: listing.code,
      title: listing.title,
      category: listing.category,
      bedrooms: inferredBedrooms,
      beds: listing.beds,
      bathrooms: listing.bathrooms,
      standard_guests: inferredStdGuests,
      max_guests: listing.max_guests,
      address: listing.address,
      area: listing.area,
      amenities: listing.amenities,
      ...(listing.description ? { description: listing.description } : {}),
      ...(typeof listing.extra.lat === "number" ? { lat: listing.extra.lat } : {}),
      ...(typeof listing.extra.lng === "number" ? { lng: listing.extra.lng } : {}),
      ...(listing.extra.map_url ? { map_url: listing.extra.map_url } : {}),
      ...(typeof listing.extra.distance_to_beach_m === "number"
        ? { distance_to_beach_m: listing.extra.distance_to_beach_m }
        : {}),
      confidence: listing.extra.confidence,
      column: col,
      note_column: noteCol,
      ...(finalTierCols.length >= 2 ? { tier_columns: finalTierCols } : {}),
      summary: summarizeDays(days),
      days,
    });
  }

  annotateTabPriceSignals(properties);
  const detectedColors = collectDetectedColors(formats, dateRowIndexes, sortedCols, legend, neutralColors, customRules, rows);

  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const unassociated: UnassociatedColumn[] = [];
  for (let col = 3; col <= width; col++) {
    if (associatedCols.has(col)) continue;
    const colUsesPrices = columnUsesPrices(rows, col - 1, dateRowIndexes);
    const days: UnassociatedColumn["days"] = [];
    for (const [dayIso, rowIndex] of sortedDates) {
      const row = rows[rowIndex];
      const value = col - 1 < row.length ? row[col - 1] : "";
      const cellFmt =
        formats && rowIndex < formats.length && col - 1 < formats[rowIndex].length
          ? formats[rowIndex][col - 1]
          : null;
      const [status, evidence] = classifyCell(value, {
        cell_format: cellFmt,
        legend,
        column_uses_prices: colUsesPrices,
        infer_price_as_available: opts.infer_price_as_available,
        neutral_colors: neutralColors,
        custom_color_map: customColorMap,
        sheet_has_visual_locks: sheetHasVisualLocks,
        is_vertical_merge: verticalMergeCells.has(`${rowIndex}:${col - 1}`),
      });
      if (status !== "unknown" || evidence !== "blank") {
        days.push({ date: dayIso, status, evidence, cell: `${columnLetter(col)}${rowIndex + 1}` });
      }
    }
    if (days.length > 0) unassociated.push({ column: col, days });
  }

  const monthsSet = new Set(sortedDates.map(([d]) => d.slice(0, 7)));
  let detectedYear: number | null = null;
  let detectedMonth: number | null = null;
  if (monthsSet.size === 1) {
    const [ym] = Array.from(monthsSet);
    detectedYear = parseInt(ym.slice(0, 4), 10);
    detectedMonth = parseInt(ym.slice(5, 7), 10);
  }

  return {
    tab,
    year: month ? year : detectedYear,
    month: month || detectedMonth,
    day_column: dayColumn !== null ? columnLetter(dayColumn + 1) : null,
    detected_days: sortedDates.length,
    has_color_legend: legend.length > 0,
    detected_colors: detectedColors,
    properties,
    unassociated_columns: unassociated,
    diagnostic: listings.size > 0 ? null : "property_columns_not_detected",
  };
}

async function getSpreadsheetMetadata(env: Env, spreadsheetId: string) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}`;
  return googleJsonGet<any>(env, url, {
    fields: "properties(title),sheets(properties(sheetId,title,hidden,gridProperties(rowCount,columnCount)))",
  });
}

async function getSheetValues(
  env: Env,
  spreadsheetId: string,
  tab: string,
  startRow: number,
  endRow: number,
  columns: number,
): Promise<string[][]> {
  const escaped = tab.replace(/'/g, "''");
  const a1 = `'${escaped}'!A${startRow}:${columnLetter(columns)}${endRow}`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(a1)}`;
  const data = await googleJsonGet<{ values?: string[][] }>(env, url, {
    valueRenderOption: "FORMATTED_VALUE",
  });
  return data.values || [];
}

async function getSheetGridData(
  env: Env,
  spreadsheetId: string,
  tab: string,
  startRow: number,
  endRow: number,
  columns: number,
): Promise<[string[][], CellFormat[][], SheetMerge[]]> {
  const escaped = tab.replace(/'/g, "''");
  const a1 = `'${escaped}'!A${startRow}:${columnLetter(columns)}${endRow}`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}`;
  const payload = await googleJsonGet<any>(env, url, {
    ranges: a1,
    includeGridData: "true",
    fields: "sheets(merges,data(rowData(values(formattedValue,effectiveFormat(backgroundColor,textFormat(strikethrough))))))",
  });
  const sheets = payload?.sheets || [];
  if (sheets.length === 0) return [[], [], []];
  const sheetObj = sheets[0];
  const merges: SheetMerge[] = sheetObj.merges || [];
  const rowData: any[] = sheetObj.data?.[0]?.rowData || [];
  const rows: string[][] = [];
  const formats: CellFormat[][] = [];

  for (const r of rowData) {
    const vals: string[] = [];
    const fmts: CellFormat[] = [];
    for (const cell of r.values || []) {
      vals.push(cell.formattedValue || "");
      const ef = cell.effectiveFormat || {};
      const tf = ef.textFormat || {};
      const fmt: CellFormat = {};
      if (ef.backgroundColor) fmt.backgroundColor = ef.backgroundColor;
      if (tf.strikethrough) fmt.strikethrough = true;
      fmts.push(fmt);
    }
    rows.push(vals);
    formats.push(fmts);
  }
  return [rows, formats, merges];
}

export async function extractWorkbook(
  env: Env,
  source: { id: string; title: string },
  opts: {
    use_grid_data?: boolean;
    curated_only?: boolean;
    infer_price_as_available?: boolean;
    min_date?: string | null;
    custom_color_rules?: Record<string, "available" | "unavailable">;
  } = {},
): Promise<ExtractedWorkbook> {
  const scanFromToday = (env.SCAN_FROM_TODAY_ONLY ?? "true").toLowerCase() !== "false";
  const minDate = opts.min_date !== undefined ? opts.min_date : scanFromToday ? todayIsoVietnam() : null;
  const spreadsheetId = source.id;
  const metadata = await getSpreadsheetMetadata(env, spreadsheetId);
  const title = safeTitle(metadata?.properties?.title || source.title);

  const result: ExtractedWorkbook = {
    spreadsheet_id: spreadsheetId,
    title,
    tabs: [],
    errors: [],
  };
  if (minDate) result.min_date = minDate;

  const titleYearMatch = /(?<!\d)20\d{2}(?!\d)/.exec(title);
  const reference = titleYearMatch
    ? new Date(Date.UTC(parseInt(titleYearMatch[0], 10), 6, 1))
    : new Date();

  const visibleSheets: any[] = (metadata?.sheets || []).filter((s: any) => !s?.properties?.hidden);
  const nonCopyMonths = new Set<string>();
  for (const s of visibleSheets) {
    const tName = s.properties.title;
    if (!isCopyTab(tName)) {
      const ym = parseMonth(tName, reference);
      if (ym) nonCopyMonths.add(`${ym[0]}-${ym[1]}`);
    }
  }

  const minYm = minDate ? [parseInt(minDate.slice(0, 4), 10), parseInt(minDate.slice(5, 7), 10)] : null;
  const useGridData = opts.use_grid_data !== false;

  for (const sheet of visibleSheets) {
    const props = sheet.properties;
    const tab: string = props.title;
    const yearMonth = parseMonth(tab, reference);
    if (yearMonth && isCopyTab(tab) && nonCopyMonths.has(`${yearMonth[0]}-${yearMonth[1]}`)) {
      continue;
    }
    if (yearMonth && minYm && (yearMonth[0] < minYm[0] || (yearMonth[0] === minYm[0] && yearMonth[1] < minYm[1]))) {
      continue;
    }
    if (!yearMonth && NON_CALENDAR_TAB_RE.test(plain(tab))) continue;

    const grid = props.gridProperties || {};
    const columns = Math.min(Number(grid.columnCount || 50), 300);
    const rowLimit = yearMonth ? Math.min(Number(grid.rowCount || 60), 65) : Math.min(Number(grid.rowCount || 400), 400);

    try {
      let rows: string[][] = [];
      let formats: CellFormat[][] | null = null;
      let merges: SheetMerge[] | null = null;
      if (useGridData) {
        try {
          [rows, formats, merges] = await getSheetGridData(env, spreadsheetId, tab, 1, rowLimit, columns);
        } catch {
          rows = await getSheetValues(env, spreadsheetId, tab, 1, rowLimit, columns);
        }
      } else {
        rows = await getSheetValues(env, spreadsheetId, tab, 1, rowLimit, columns);
      }

      const parsed = extractTab(rows, spreadsheetId, title, tab, {
        year_month: yearMonth,
        year_hint: reference.getUTCFullYear(),
        formats,
        merges,
        curated_only: opts.curated_only,
        infer_price_as_available: opts.infer_price_as_available,
        custom_color_rules: opts.custom_color_rules || {},
        min_date: minDate,
      });
      if (parsed.diagnostic === "all_dates_in_past") continue;

      const bounds = {
        rows: rowLimit,
        columns,
        truncated: Number(grid.rowCount || 0) > rowLimit || Number(grid.columnCount || 0) > columns,
      };
      if (yearMonth) {
        parsed.year_basis = tabHasExplicitYear(tab)
          ? "tab"
          : titleYearMatch
            ? "source_title"
            : "inferred_current_year";
        parsed.read_bounds = bounds;
        result.tabs.push(parsed);
      } else if (parsed.diagnostic !== "day_axis_not_found") {
        parsed.read_bounds = bounds;
        result.tabs.push(parsed);
      }
    } catch (err: any) {
      result.errors.push({ tab, error: String(err?.message || err).slice(0, 180) });
    }
  }

  return result;
}
