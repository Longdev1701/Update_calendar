/**
 * Structured property and header extraction from Google Sheet layouts.
 * Direct 1:1 port of `verified_extractor.py`.
 */
import {
  inferCategory,
  looksLikeAddress,
  normalizeDisplayText,
  parseAmenities,
  parseDistanceToBeach,
  parseGuests,
  parseMapLocation,
  parseSpecs,
  parseViewOrArea,
  plain,
  safeTitle,
} from "./sheet_parsers";
import type { PropertyCategory } from "./types";
import { uuid5Url } from "./uuid5";

const CURATED_SOURCE_MARKERS = [
  "Amy Villa - 2026", "Sunny Villa ", "LAMGIANG (MER)",
  "LỊCH HỆ THỐNG VILLA 226", "FIRA VILLA - LỊCH BOOKING",
  "Misa Villa", "VILLA MINH DUY", "Huyen Sam Villa", "RIOLAND VILLA",
  "92A Trần Phú villa", "Quang Phuong Villa", "Lịch - White Villa",
  "Hoa Gió Biển- Lamo", "Villa GREAT HOUSE", "Lịch Kegotel",
  "Villa AnNgoc", "Hoàng My Villa", "Lê Thuỷ Villa H.H",
  "Lịch AnNam Village", "Lịch T.Plantino", "CĂN HỘ  CSJ TOWER",
];

const CURATED_SOURCE_IDS = new Set([
  "1QxwdOsTxupXK0Vqs5laxAg1_-EoFtF8lDXWitLYIh_4",
  "1oeq5-E_IpYoqsACZGAXVsmocBYjIqJWNurpzVIj4Pq4",
  "1TYY4R8CnngMqh-AUPgf5esjtC04B006mjqRQCjeHdz8",
  "1Qvp6wT9ew967pyCnOf2Nk7AQhZwi8a_p6rPNCCZvABE",
]);

const TITLE_ROW_LABEL_RE = /^(?:ma\s*can|ten\s*can|ten\s*san\s*pham|ten\s*\/?\s*dia\s*chi|ten\s*villa|san\s*pham)\b/i;
const ADDRESS_ROW_LABEL_RE = /^dia\s*chi\b/i;
const NON_TITLE_ROW_LABEL_RE = /^(?:hinh(?:\s*anh|\s*dai\s*dien)?|anh(?:\s*dai\s*dien)?|link\s*hinh|nhom\s*anh|dinh\s*vi|view|hien\s*trang|thong\s*tin(?:\s*co\s*ban)?|so\s*phong\s*ngu|tieu\s*chuan|dinh\s*dang|phan\s*loai|chung\s*cu|bida|tam\s*giu|da\s*ban|co\s*khach|chot|giu(?:\s*cho)?|out\s*tre|in\s*som|thu\s*7|ve\s*sinh|ghi\s*chu|chu\s*thich|noi\s*quy|phu\s*thu|hotline|ngan\s*hang|stk|lien\s*he|chu\s*tk|true|false)\b/i;
const DAY_HEADER_LABEL_RE = /^(?:ngay|thu|day|weekday|date)\b/i;

const NON_NAME_CELL_RE = /^(?:hinh\s*anh\b|hinh(?:\s*drive|\s*za\s*lo|\s*can|\s*villa|\s*[\w.\-]+)?$|anh(?:\s*can|\s*dai\s*dien|\s*zalo)?\b|click\s*vao|dinh\s*vi|google\s*map|link\b|zalo|hot?line|stk|ngan\s*hang|so\s*tai\s*khoan|lien\s*he|gia(?:\s*sale|\s*ban|\s*thu|\s*cho|\s*niem\s*yet|\s*nguyen\s*can|\s*ngay\s*thuong|\s*cuoi\s*tuan|\s*\d|\s*:|\s*$)|ngay$|thu$|day$|weekday$|thang\b|thong\s*bao|thong\s*tin\s*\/?\s*lien\s*he|noi\s*quy|quy\s*dinh|phu\s*thu|gio\s*check|ghi\s*chu|note\b|luu\s*y\b|da\s*ban|tam\s*giu|co\s*khach|chot$|giu$|khoa$|trong$|het\s*phong|check[\-\s]*(?:in|out)|ko\s*nhan\s*khach|khong\s*nhan\s*khach|sap\s*ra\s*mat|sap\s*khai\s*truong|villa\s*sap\s*khai\s*truong|new\s*villa|tour\b|luoi\s*ca|cach\s*bien|view\s*(?:bien|pho|noi\s*khu|ho\s*boi|song|pullman|hung\s*thinh)$|noi\s*khu$|xeo\s*bien$|bai\s*(?:sau|truoc)(?:\s*-\s*vung\s*tau)?$|bida\b|kara(?:oke)?\b|co\s*kara|guong\s*(?:led\s*)?toan\s*than|xich\s*du|vach\s*kin|khong\s*ket\s*thang|so\s*luong(?:\s*khach|\s*:)|so\s*khach$|tieu\s*chuan\b|co\s*cau\s*:|phong\s*ban\s*le|cac\s*ace|cac\s*can\s*ho|ma\s*phong$|ten\s*phong$|dia\s*chi\s*:|bang\s*gia\b|lich\s*(?:he\s*thong|booking|phong)|hoan\s*thanh|true$|false$|[\d/]+\s*hoan\s*thanh|xe\s*tu\s*\d+c)/i;
const LEGEND_LABEL_RE = /^(?:tam\s*giu|da\s*ban|co\s*khach|chot|giu(?:\s*cho)?|khoa|out\s*tre|in\s*som|thu\s*7|trong)\b/i;
const LEADING_SPEC_RE = /^\d{1,2}\s*(?:pn\+?|phong\s*ngu|phong\b|giuong|beds?|wc|toilet)\b/i;
const PRICE_CELL_RE = /\b(?:gia\s*sale|gia\s*ban|gia\s*thu\s*7|gia\s*\d+)\b|\d+(?:[.,]\d+)?\s*(?:tr|trieu|t)\d?\s*\/|\/\s*\d+\s*(?:pn|kh|k)\b|^\d{1,3}(?:[.,]\d{3})+(?:\s*(?:d|vnd|k))?$|^\d{1,2}[.,]\d{1,2}\s*-\s*\d|^\d+(?:[.,]\d+)?\s*(?:tr(?:ieu)?(?:\s*\d{1,3})?|k)\s*$/i;
const GENERIC_ONLY_RE = /^(?:villa|can\s*ho|homestay|nha\s*pho|nha\s*pho\s*ho(?:\s*boi)?|villa\s*ho\s*boi|biet\s*thu|nguyen\s*can|can\s*\d+\+?|can\s*\d+pn\+?|\d+\s*chuan(?:\s*vip)?|the\s*song|csj(?:\s*tower)?|oasky|oceanami|sanctuary(?:\s*ho\s*tram)?|ho\s*tram|long\s*hai|vung\s*tau|bai\s*sau|bai\s*truoc|long\s*cung|gia|ghi\s*chu|trang\s*thai)$/i;
const NOTE_COLUMN_RE = /^(?:ghi\s*chu|note|hoan\s*thanh|khach|so\s*luong(?:\s*khach)?|booking|trang\s*thai|tinh\s*trang|da\s*co\s*khach)\b|\d+\/\d+\s*hoan\s*thanh/i;
const UNIT_CODE_RE = /^(?:[A-Za-z]{1,4}[.\-]?\d{1,3}(?:[.\-]\d{1,3})?[A-Za-z]?|\d{1,2}[.\-]\d{2}[A-Za-z]?|\d{1,2}[A-Za-z]\d?)$/;
const NAME_CUE_RE = /\b(?:villa|home|house|homestay|nha\s*pho|can(?:\s*ho)?|palm|amy|fira|misa|aria|oasky|csj|ts|tsc|vip|dc|moon|roma|pha\s*le|nha)\b/i;
const DATE_LIKE_RE = /^\d{1,2}\s*[./\-]\s*\d{1,2}(?:\s*[./\-]\s*\d{2,4})?$/;
const WEEKDAY_RE = /^(?:thu\s*(?:[2-7]|hai|ba|tu|nam|sau|bay)|t[2-7]|cn|chu\s*nhat|ba|tu|nam|sau|bay|mon|tue|wed|thu|fri|sat|sun)$/i;

const SPEC_SPLIT_RE = /(?:\(\s*\d+\s*(?:pn|phòng|phong|bed|giường|giuong|wc|toilet|g\b|khách|khach|người|nguoi)[^)]*\)|(?<!\d)\d+\s*(?:pn\+?|phòng\s*ngủ|phòng|beds?|giường|wc|toilet)\b|\(\s*\d\s*\+\s*\))/i;

type RowMap = Record<number, Record<number, string>>;

function isCalendarDayRow(rowCells: Record<number, string>): boolean {
  for (const col of [1, 2]) {
    const val = plain(rowCells[col] ?? "").trim();
    if (!val) continue;
    if (DATE_LIKE_RE.test(val)) {
      const parts = (val.match(/\d+/g) || []).map((x) => parseInt(x, 10));
      if (parts.length >= 2 && parts[0] >= 1 && parts[0] <= 31 && parts[1] >= 1 && parts[1] <= 12) {
        return true;
      }
    }
    if (/^\d{1,2}$/.test(val)) {
      const n = parseInt(val, 10);
      if (n >= 1 && n <= 31) {
        const adj = plain(rowCells[col === 1 ? 2 : 1] ?? "").trim();
        const adjRight = plain(rowCells[col + 1] ?? "").trim();
        if (WEEKDAY_RE.test(adj) || WEEKDAY_RE.test(adjRight) || /^[2-8]$/.test(adj)) {
          return true;
        }
      }
    }
  }
  return false;
}

function isDatedTitleBanner(rowCells: Record<number, string>, activeCols: number[]): boolean {
  const first = plain(rowCells[1] ?? "").trim();
  const second = plain(rowCells[2] ?? "").trim();
  if (!DATE_LIKE_RE.test(first) || (second && second !== first)) return false;
  return activeCols.filter((col) => {
    const value = rowCells[col] ?? "";
    return value && !PRICE_CELL_RE.test(plain(value)) && extractTitleFromCombined(value, true);
  }).length >= 2;
}

function findHeaderLimit(rows: RowMap): number | null {
  const sortedRows = Object.keys(rows).map(Number).sort((a, b) => a - b);
  for (let idx = 0; idx < sortedRows.length; idx++) {
    const r = sortedRows[idx];
    if (isCalendarDayRow(rows[r])) {
      if (r >= 4) return r;
      const nextRows = sortedRows.slice(idx + 1, idx + 3);
      if (nextRows.some((nr) => isCalendarDayRow(rows[nr]))) return r;
    }
  }
  return null;
}

function isPureSpec(text: string): boolean {
  const p = plain(text).trim();
  if (!p) return true;
  if (looksLikeAddress(text)) return false;
  const specs = parseSpecs(text);
  if (specs.bedrooms === null && specs.beds === null && specs.bathrooms === null) {
    return false;
  }
  let rem = p.replace(
    /\b\d+\s*(?:pn\+?|phong\s*ngu|phong|p|beds?|beb|giuong|duong|g|wc|wx|toil?et|nvs|khach|kh|k|nguoi|ng|pax|nl|te|be|lon|m2|m|nem|them)\b/g,
    "",
  );
  rem = rem.replace(
    /\b(?:co|sofa\s*bed|studio|ho\s*boi|tieu\s*chuan|chuan|nhan|toi\s*da|suc\s*chua|can|gia|ban|lon|nho|trong|ngoai|vip|cuc\s*rong|cach\s*bien|free|view|thap|bien|xeo|pho|noi\s*khu|nhieu|dem|ban\s*cong|rong)\b/g,
    "",
  );
  rem = rem.replace(/[\d\W_]+/g, "");
  return rem.length < 3;
}

function stripLeadingSpecIfNamed(cleaned: string): string | null {
  const p = plain(cleaned);
  if (!LEADING_SPEC_RE.test(p)) return cleaned;
  if (isPureSpec(cleaned)) return null;
  const stripped = cleaned
    .replace(/^\d{1,2}\s*(?:pn\+?|phòng\s*ngủ|phòng|giường|beds?|wc|toilet)\b[\s\-–:,./]*/i, "")
    .replace(/^[\s\-–:,.]+|[\s\-–:,.]+$/g, "");
  if (!stripped || isPureSpec(stripped)) return null;
  const sp = plain(stripped);
  if (looksLikeAddress(stripped) || NAME_CUE_RE.test(sp) || extractUnitCode(stripped)) {
    return stripped;
  }
  return null;
}

function isCalendarDateStr(p: string): boolean {
  const m = /^(\d{1,2})\s*([./\-])\s*(\d{1,2})(?:\s*[./\-]\s*(\d{2,4}))?$/.exec(p);
  if (!m) return false;
  const d = parseInt(m[1], 10);
  const sep = m[2];
  const mo = parseInt(m[3], 10);
  const yr = m[4];
  if (!(d >= 1 && d <= 31 && mo >= 1 && mo <= 12)) return false;
  if (sep === "." && !yr) return false;
  return true;
}

export function cleanName(text: string, allowShortCode = false): string | null {
  let cleaned = safeTitle(text);
  if (!cleaned) return null;
  let p = plain(cleaned);
  if (!p || NON_NAME_CELL_RE.test(p) || PRICE_CELL_RE.test(p)) return null;
  if (GENERIC_ONLY_RE.test(p)) return null;
  if (LEADING_SPEC_RE.test(p)) {
    const res = stripLeadingSpecIfNamed(cleaned);
    if (!res) return null;
    cleaned = res;
    p = plain(cleaned);
  }
  if (isCalendarDateStr(p) || WEEKDAY_RE.test(p)) return null;
  if (/^[\d\s.,:/\-+()]+$/.test(p)) {
    if (allowShortCode && /^\d{1,2}[.\-]\d{2}$/.test(p)) return cleaned;
    return null;
  }
  cleaned = cleaned
    .replace(/\s*[(\-–]?\s*\d{1,2}\s*(?:người|khách|kh|pax)\b.*$/i, "")
    .replace(/^[\s\-|,(]+|[\s\-|,(]+$/g, "");
  p = plain(cleaned);
  if (!p || GENERIC_ONLY_RE.test(p)) return null;
  if (LEADING_SPEC_RE.test(p)) {
    const res = stripLeadingSpecIfNamed(cleaned);
    if (!res) return null;
    cleaned = res;
  }
  if (isPureSpec(cleaned)) return null;
  if (cleaned.length < 4) {
    if (allowShortCode && UNIT_CODE_RE.test(plain(cleaned))) return cleaned;
    return null;
  }
  return cleaned;
}

export function extractTitleFromCombined(text: string, allowShortCode = true): string | null {
  const lines = String(text ?? "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  // A property header can contain a name on its first line and tier prices or
  // capacity notes (e.g. "12kh/4pn") below it. Price detection on the joined
  // cell would incorrectly discard the entire property.
  if (lines.length >= 2 && PRICE_CELL_RE.test(plain(text)) && !PRICE_CELL_RE.test(plain(lines[0])) && lines.slice(1).some((line) => {
    const specs = parseSpecs(line);
    return specs.bedrooms !== null || specs.bathrooms !== null || specs.beds !== null;
  })) {
    const firstLine = cleanName(lines[0], allowShortCode);
    if (firstLine) return firstLine;
  }
  if (lines.length >= 2 && /(?:\d[\s.\-]*){9,}/.test(text) && !/(?:\d[\s.\-]*){9,}/.test(lines[0])) {
    const firstLineTitle = cleanName(lines[0], allowShortCode);
    if (firstLineTitle) return firstLineTitle;
  }
  const cleaned = safeTitle(text);
  if (!cleaned) return null;
  const p = plain(cleaned);
  if (NON_NAME_CELL_RE.test(p) || PRICE_CELL_RE.test(p)) return null;
  if (LEADING_SPEC_RE.test(p)) {
    const named = stripLeadingSpecIfNamed(cleaned);
    return named ? cleanName(named, allowShortCode) : null;
  }
  if (/^[A-Za-z0-9.\- ]{2,25}\s+studio\b/i.test(p)) {
    const base = cleaned
      .split(/\b(?:co\s*ghe|view|\d+\s*(?:pn|wc|giuong|bed|khach))\b/i)[0]
      .replace(/^[\s\-|,(]+|[\s\-|,(]+$/g, "");
    if (base && base.length >= 3) return base;
  }
  const inlineAfter = /^([A-Za-zÀ-ỹ\s]{2,25}?)\s+\d{1,2}\s*pn\+?\s+([A-Z0-9][A-Z0-9.\-]{1,7})\b/i.exec(cleaned);
  if (inlineAfter && !/^(?:view|wc|bed|g|kh|khach|nguoi)/i.test(plain(inlineAfter[2]))) {
    const combined = `${inlineAfter[1].trim()} ${inlineAfter[2].trim()}`;
    const title = cleanName(combined, allowShortCode);
    if (title) return title;
  }
  const splitIdx = cleaned.search(SPEC_SPLIT_RE);
  const prefix = (splitIdx >= 0 ? cleaned.slice(0, splitIdx) : cleaned)
    .replace(/^[\s(,.\-–:]+|[\s(,.\-–:]+$/g, "");
  const title = cleanName(prefix, allowShortCode);
  if (title) return title;
  return cleanName(cleaned, allowShortCode);
}

export function extractUnitCode(title: string): string | null {
  const t = normalizeDisplayText(title);
  if (!t) return null;
  if (UNIT_CODE_RE.test(plain(t))) return t.toUpperCase();
  let m = /\b((?:PALM|AMY|FIRA|MISA|TSC|TS|VIP|DC|ROMA|P)\s*[.\-]?\s*\d{1,3}(?:[.\-]\d{1,2})?[A-Z]?)\b/i.exec(t);
  if (m) return m[1].toUpperCase().replace(/\s+/g, " ");
  m = /\b([A-Z]\d[.\-]\d{1,2}|\d{1,2}[.\-]\d{2}[A-Z]?|\d{1,2}[A-Z])\b/.exec(t);
  if (m) return m[1].toUpperCase();
  return null;
}

function isGroupOrBannerRow(rowCells: Record<number, string>, activeCols: number[]): boolean {
  const vals = activeCols
    .filter((c) => c in rowCells && plain(rowCells[c]).trim().length > 0)
    .map((c) => plain(rowCells[c]).trim());
  if (vals.length === 0) return true;
  if (vals.length === 1 && activeCols.length >= 3) return true;
  const uniqueVals = new Set(vals);
  const runs = vals.filter((v, i) => i === 0 || v !== vals[i - 1]);
  const runUniqueness = new Set(runs).size / runs.length;
  if (vals.length >= 3 && uniqueVals.size <= 2) return true;
  if (vals.length >= 4 && uniqueVals.size / vals.length < 0.4) return true;
  if (runs.length >= 3 && runUniqueness < 0.65) return true;
  const genericHits = vals.filter((v) => GENERIC_ONLY_RE.test(v) || NON_NAME_CELL_RE.test(v)).length;
  if (genericHits >= Math.max(1, vals.length * 0.6)) return true;
  return false;
}

function scoreTitleRow(
  r: number,
  rowCells: Record<number, string>,
  activeCols: number[],
  specRow: number | null,
): number {
  if (isCalendarDayRow(rowCells) && !isDatedTitleBanner(rowCells, activeCols)) return -100.0;
  const label1 = plain(rowCells[1] ?? "").trim();
  const label2 = plain(rowCells[2] ?? "").trim();
  if (label1 && NON_TITLE_ROW_LABEL_RE.test(label1) && !LEGEND_LABEL_RE.test(label1)) return -100.0;
  if (!label1 && label2 && NON_TITLE_ROW_LABEL_RE.test(label2) && !LEGEND_LABEL_RE.test(label2)) return -100.0;
  if (isGroupOrBannerRow(rowCells, activeCols)) return -50.0;

  const rawVals = activeCols
    .filter((c) => c in rowCells && String(rowCells[c]).trim().length > 0)
    .map((c) => [c, rowCells[c]] as [number, string]);
  if (rawVals.length === 0) return -100.0;

  const allowShort = TITLE_ROW_LABEL_RE.test(label1) || rawVals.length >= 2;
  const validNames: string[] = [];
  let cueHits = 0;
  let addrHits = 0;
  let codeHits = 0;
  let amenityOnlyHits = 0;

  for (const [, text] of rawVals) {
    const p = plain(text).trim();
    if (NON_NAME_CELL_RE.test(p) || PRICE_CELL_RE.test(p)) continue;
    const name = extractTitleFromCombined(text, allowShort);
    if (!name) continue;
    const np = plain(name);
    if (parseAmenities(name).length > 0 && !NAME_CUE_RE.test(np) && !looksLikeAddress(name) && !extractUnitCode(name)) {
      amenityOnlyHits += 1;
      continue;
    }
    validNames.push(np);
    if (NAME_CUE_RE.test(np)) cueHits += 1;
    if (looksLikeAddress(name)) addrHits += 1;
    if (UNIT_CODE_RE.test(np) || extractUnitCode(name)) codeHits += 1;
  }

  if (validNames.length === 0) return -100.0;

  const runs = validNames.filter((v, i) => i === 0 || v !== validNames[i - 1]);
  const uniqueness = new Set(runs).size / runs.length;
  if (validNames.length >= 3 && new Set(validNames).size <= 2) return -40.0;
  if (runs.length >= 3 && uniqueness < 0.65) return -40.0;

  let score = validNames.length * 2.5 + uniqueness * 10.0 + cueHits * 1.8 + addrHits * 1.5 + codeHits * 1.5 - amenityOnlyHits * 3.0;
  if (TITLE_ROW_LABEL_RE.test(label1)) score += 18.0;
  // Some booking sheets label the unit-name row "Địa chỉ" and put street addresses directly below it.
  else if (ADDRESS_ROW_LABEL_RE.test(label1)) score += cueHits >= 2 && cueHits >= validNames.length / 2 ? 45.0 : 9.0;

  if (specRow !== null) {
    if (r < specRow) score += 4.0 - Math.min(specRow - r, 4) * 0.4;
    else if (r === specRow) score += 1.5;
    else score -= 2.0;
  }
  return score;
}

function detectSidebarCols(headerRows: RowMap, dataRows: RowMap, candidateCols: number[]): Set<number> {
  const sidebar = new Set<number>();
  const hKeys = Object.keys(headerRows).map(Number).sort((a, b) => a - b);
  const dKeys = Object.keys(dataRows).map(Number).sort((a, b) => a - b);

  for (const col of candidateCols) {
    const texts: string[] = [];
    for (const r of hKeys) if (col in headerRows[r]) texts.push(headerRows[r][col]);
    for (const r of dKeys) if (col in dataRows[r]) texts.push(dataRows[r][col]);
    if (texts.length === 0) continue;
    const joined = texts.slice(0, 6).map((t) => plain(t)).join(" ");
    if (/\b(?:noi\s*quy|gio\s*check\s*in|phu\s*thu\s*(?:gio|nguoi|ve\s*sinh)|thong\s*tin\s*chi\s*tiet|dinh\s*vi\s*map)\b/.test(joined)) {
      sidebar.add(col);
    }
    const dayHeaders = texts.slice(0, 4).filter((t) => DAY_HEADER_LABEL_RE.test(plain(t).trim())).length;
    const nonEmpty5 = texts.slice(0, 5).map((t) => plain(t).trim()).filter(Boolean);
    if (
      dayHeaders >= 1 &&
      nonEmpty5.every((pt) => DAY_HEADER_LABEL_RE.test(pt) || DATE_LIKE_RE.test(pt) || WEEKDAY_RE.test(pt))
    ) {
      sidebar.add(col);
    }
  }
  return sidebar;
}

function cleanSingleSheetTitle(sheetTitle: string): string {
  let t = safeTitle(sheetTitle);
  t = t.replace(/^(?:lich\s*book(?:ing)?|booking|bang\s*gia|lich)\s*[:\-–]?\s*/i, "");
  t = t.replace(/^(?:lịch\s*book(?:ing)?|lịch\s*hệ\s*thống|lịch|bảng\s*giá|booking)\s*[:\-–]?\s*/i, "");
  t = t.replace(/\s*\d{1,2}[./\-]\d{1,2}(?:[./\-]\d{2,4})?\s*[-–]\s*\d{1,2}[./\-]\d{1,2}(?:[./\-]\d{2,4})?\s*/g, " ");
  t = t.replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").replace(/\s{2,}/g, " ");
  t = t.replace(/\s*(?:\-?\s*20\d{2}|official|calendar)\s*$/i, "").replace(/^[\s\-|·•:]+|[\s\-|·•:]+$/g, "");
  return t || safeTitle(sheetTitle);
}

function propagateGroups(headerRows: RowMap, activeCols: number[], titleRow: number | null): Record<number, string[]> {
  const groups: Record<number, string[]> = {};
  if (activeCols.length === 0) return groups;
  const maxCol = Math.max(...activeCols);
  const activeSet = new Set(activeCols);

  for (const r of Object.keys(headerRows).map(Number).sort((a, b) => a - b)) {
    if (titleRow !== null && r >= titleRow) continue;
    const label1 = plain(headerRows[r][1] ?? "").trim();
    if (label1 && NON_TITLE_ROW_LABEL_RE.test(label1) && label1 !== "phan loai" && label1 !== "chung cu") {
      continue;
    }
    const rowCells = headerRows[r];
    const entries = Object.keys(rowCells)
      .map(Number)
      .sort((a, b) => a - b)
      .filter((c) => c >= 3 && rowCells[c].trim().length > 0)
      .map((c) => [c, normalizeDisplayText(rowCells[c])] as [number, string]);
    if (entries.length === 0) continue;

    const groupLike = entries.filter(([, v]) =>
      /\b(?:the\s*song|csj|oasky|mermaid|aria|blue\s*sea|oceanami|sanctuary|villa|nha\s*pho|can\s*(?:ho|\d)|chuan|bai\s*sau|bai\s*truoc|long\s*cung|ho\s*tram|long\s*hai)\b/.test(
        plain(v),
      ),
    ).length;
    if (groupLike === 0) continue;

    let current = "";
    for (let col = 3; col <= maxCol; col++) {
      if (col in rowCells && rowCells[col].trim()) {
        const val = normalizeDisplayText(rowCells[col]);
        if (!NON_NAME_CELL_RE.test(plain(val))) current = val;
      }
      if (current && activeSet.has(col)) {
        if (!groups[col]) groups[col] = [];
        groups[col].push(current);
      }
    }
  }
  return groups;
}

function isCurated(sheet: { id: string; title?: string }): boolean {
  const tLower = (sheet.title || "").toLowerCase();
  return CURATED_SOURCE_IDS.has(sheet.id) || CURATED_SOURCE_MARKERS.some((m) => tLower.includes(m.toLowerCase()));
}

export interface SheetHeaderInput {
  id: string;
  title?: string;
  tab?: string;
  cells: Array<[number, number, string]>;
  header_limit?: number | null;
  single_price_column?: number;
  include_col2?: boolean;
}

export interface ExtractedHeaderProperty {
  id: string;
  source: string;
  code: string | null;
  title: string;
  category: PropertyCategory;
  bedrooms: number | null;
  beds: number | null;
  bathrooms: number | null;
  standard_guests: number | null;
  max_guests: number | null;
  address: string | null;
  area: string | null;
  weekday_price_vnd: number | null;
  saturday_price_vnd: number | null;
  amenities: string[];
  photos: string[];
  description: string | null;
  extra: Record<string, any>;
}

function findSubcodeForCol(col: number, headerRows: RowMap, titleRow: number | null): string | null {
  for (const r of Object.keys(headerRows).map(Number).sort((a, b) => a - b)) {
    if (r === titleRow) continue;
    const val = safeTitle(headerRows[r][col] ?? "");
    if (!val) continue;
    const p = plain(val);
    if (NON_NAME_CELL_RE.test(p) || DATE_LIKE_RE.test(p)) continue;
    if (/^(?:\d{3,4}[a-z]?|[a-z]{0,3}\d{1,2}[.\-]\d{2}[a-z]?|\d{1,2}[a-z])$/.test(p)) {
      return val.toUpperCase();
    }
  }
  return null;
}

function enrichAndDisambiguateTitles(
  found: ExtractedHeaderProperty[],
  headerRows: RowMap,
  titleRow: number | null,
): void {
  if (found.length === 0) return;

  for (const item of found) {
    const col = item.extra.sheet_column as number;
    const tPlain = plain(item.title);
    if (item.code === null && /^(?:can(?:\s*ho)?|phong)\s+\d?\s*(?:pn|moi|view)/.test(tPlain)) {
      const subcode = findSubcodeForCol(col, headerRows, titleRow);
      if (subcode) {
        const grp = String(item.extra.group || "");
        const prefix = grp ? grp.split(" · ").pop()!.trim() : "Căn";
        item.code = subcode;
        item.title = `${prefix} ${subcode}`.trim();
      }
    }
  }

  const counts: Record<string, ExtractedHeaderProperty[]> = {};
  for (const item of found) {
    const k = plain(item.title).trim();
    if (!counts[k]) counts[k] = [];
    counts[k].push(item);
  }
  for (const dupItems of Object.values(counts)) {
    if (dupItems.length < 2) continue;
    // First try subcode from auxiliary header rows
    const subcodes = dupItems.map((it) => findSubcodeForCol(it.extra.sheet_column, headerRows, titleRow));
    if (subcodes.every(Boolean) && new Set(subcodes).size === dupItems.length) {
      dupItems.forEach((it, i) => {
        const sc = subcodes[i]!;
        it.code = it.code || sc;
        it.title = `${it.title} ${sc}`;
      });
      continue;
    }

    // Check for adjacent 2-column (or 3-column) same-villa room-tier pricing ("đóng bớt phòng" vs "full"):
    // e.g. Col 3 = Villa A (4PN · 12 khách), Col 4 = Villa A (6PN · 18 khách).
    // Merge into 1 physical property carrying `extra.tier_columns` so booking either column locks the villa!
    const sortedDups = [...dupItems].sort((a, b) => a.extra.sheet_column - b.extra.sheet_column);
    const areAdjacent = sortedDups.every(
      (it, idx) => idx === 0 || it.extra.sheet_column === sortedDups[idx - 1].extra.sheet_column + 1,
    );
    const hasDistinctTierSpecs =
      new Set(sortedDups.map((it) => `${it.bedrooms ?? "x"}:${it.standard_guests ?? "x"}`)).size === sortedDups.length &&
      sortedDups.some((it) => it.bedrooms !== null || it.standard_guests !== null);

    if (areAdjacent && sortedDups.length <= 3 && hasDistinctTierSpecs) {
      const tierColumns = sortedDups.map((it, idx) => {
        const parts: string[] = [];
        if (it.bedrooms !== null) parts.push(it.bedrooms === 0 ? "Studio" : `${it.bedrooms}PN`);
        if (it.standard_guests !== null) parts.push(`${it.standard_guests} khách`);
        return {
          column: it.extra.sheet_column as number,
          label: parts.join(" · ") || `Gói ${idx + 1}`,
          bedrooms: it.bedrooms,
          standard_guests: it.standard_guests,
          max_guests: it.max_guests,
        };
      });
      const primary = sortedDups[0];
      const maxBedrooms = sortedDups.reduce<number | null>(
        (mx, it) => (it.bedrooms !== null && (mx === null || it.bedrooms > mx) ? it.bedrooms : mx),
        null,
      );
      const maxStdGuests = sortedDups.reduce<number | null>(
        (mx, it) => (it.standard_guests !== null && (mx === null || it.standard_guests > mx) ? it.standard_guests : mx),
        null,
      );
      const maxMaxGuests = sortedDups.reduce<number | null>(
        (mx, it) => (it.max_guests !== null && (mx === null || it.max_guests > mx) ? it.max_guests : mx),
        null,
      );
      primary.bedrooms = maxBedrooms ?? primary.bedrooms;
      primary.standard_guests = maxStdGuests ?? primary.standard_guests;
      primary.max_guests = maxMaxGuests ?? primary.max_guests;
      primary.extra.tier_columns = tierColumns;
      for (const extraIt of sortedDups.slice(1)) {
        for (const am of extraIt.amenities || []) {
          if (!primary.amenities.includes(am)) primary.amenities.push(am);
        }
        const rmIdx = found.indexOf(extraIt);
        if (rmIdx >= 0) found.splice(rmIdx, 1);
      }
      continue;
    }

    const tiers = dupItems.map((it) => it.bedrooms);
    if (tiers.every((t) => t !== null) && new Set(tiers).size === dupItems.length) {
      dupItems.forEach((it, i) => {
        it.title = `${it.title} (${tiers[i]}PN)`;
      });
      continue;
    }
    dupItems.forEach((it, idx) => {
      it.title = `${it.title} (#${idx + 1})`;
    });
  }
}

export function extractSheet(
  sheet: SheetHeaderInput,
  opts: { curated_only?: boolean } = {},
): ExtractedHeaderProperty[] {
  if (opts.curated_only && !isCurated(sheet)) return [];

  const allRows: RowMap = {};
  for (const [row, col, text] of sheet.cells || []) {
    const txt = String(text ?? "").trim();
    if (txt) {
      const r = Number(row);
      const c = Number(col);
      if (!allRows[r]) allRows[r] = {};
      allRows[r][c] = txt;
    }
  }
  if (Object.keys(allRows).length === 0) return [];

  const headerLimit = sheet.header_limit ?? findHeaderLimit(allRows);
  const headerRows: RowMap = {};
  const dataRows: RowMap = {};
  for (const rStr of Object.keys(allRows)) {
    const r = Number(rStr);
    if (headerLimit !== null ? r < headerLimit : r <= 12) {
      headerRows[r] = allRows[r];
    } else {
      dataRows[r] = allRows[r];
    }
  }

  if (Object.keys(headerRows).length === 0) return [];

  const minPropCol = sheet.include_col2 ? 2 : 3;
  const candColSet = new Set<number>();
  for (const cols of Object.values(headerRows)) {
    for (const cStr of Object.keys(cols)) {
      const c = Number(cStr);
      if (c >= minPropCol) candColSet.add(c);
    }
  }
  if (sheet.single_price_column === 2) candColSet.add(2);
  const candidateCols = Array.from(candColSet).sort((a, b) => a - b);
  const sidebarCols = detectSidebarCols(headerRows, dataRows, candidateCols);
  const activeCols = sheet.single_price_column === 2
    ? [2]
    : candidateCols.filter((c) => !sidebarCols.has(c));

  const specRowHits: Record<number, Record<number, ReturnType<typeof parseSpecs>>> = {};
  for (const rStr of Object.keys(headerRows)) {
    const r = Number(rStr);
    const cols = headerRows[r];
    const label1 = plain(cols[1] ?? "").trim();
    if (label1 && /^(?:hinh|anh|link|tạm|tam\s*giu|da\s*ban|co\s*khach|chot)\b/.test(label1)) continue;
    const hits: Record<number, ReturnType<typeof parseSpecs>> = {};
    for (const c of activeCols) {
      if (!(c in cols)) continue;
      const sp = parseSpecs(cols[c]);
      if (sp.bedrooms !== null || sp.bathrooms !== null || sp.beds !== null) {
        hits[c] = sp;
      }
    }
    if (Object.keys(hits).length > 0) specRowHits[r] = hits;
  }

  let specRow: number | null = null;
  const specRowKeys = Object.keys(specRowHits).map(Number);
  if (specRowKeys.length > 0) {
    specRowKeys.sort((a, b) => {
      const strongA = Object.values(specRowHits[a]).filter(
        (sp) => sp.bedrooms !== null && (sp.bathrooms !== null || sp.beds !== null),
      ).length;
      const strongB = Object.values(specRowHits[b]).filter(
        (sp) => sp.bedrooms !== null && (sp.bathrooms !== null || sp.beds !== null),
      ).length;
      if (strongA !== strongB) return strongB - strongA;
      const lenA = Object.keys(specRowHits[a]).length;
      const lenB = Object.keys(specRowHits[b]).length;
      if (lenA !== lenB) return lenB - lenA;
      return a - b;
    });
    specRow = specRowKeys[0];
  }

  const titleScores: Array<[number, number]> = [];
  for (const rStr of Object.keys(headerRows)) {
    const r = Number(rStr);
    const score = scoreTitleRow(r, headerRows[r], activeCols, specRow);
    if (score > 0) titleScores.push([score, r]);
  }
  titleScores.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  let titleRow: number | null = titleScores.length > 0 ? titleScores[0][1] : null;

  if (sheet.id === "1oeq5-E_IpYoqsACZGAXVsmocBYjIqJWNurpzVIj4Pq4" && 5 in headerRows) {
    titleRow = 5;
  }

  let propCols: number[] = [];
  if (titleRow !== null) {
    for (const c of activeCols) {
      const val = headerRows[titleRow][c] ?? "";
      if (!val) continue;
      if (NOTE_COLUMN_RE.test(plain(val))) continue;
      if (extractTitleFromCombined(val, true)) propCols.push(c);
    }
  }

  const colTitleRow: Record<number, number> = {};
  if (specRow !== null && specRow !== titleRow) {
    const sHits = specRowHits[specRow] || {};
    for (const cStr of Object.keys(sHits)) {
      const c = Number(cStr);
      if (!propCols.includes(c) && activeCols.includes(c)) {
        const tVal = titleRow !== null ? headerRows[titleRow]?.[c] ?? "" : "";
        const sVal = headerRows[specRow][c] ?? "";
        if ((tVal && extractTitleFromCombined(tVal, true)) || (sVal && extractTitleFromCombined(sVal, false))) {
          propCols.push(c);
          if (!tVal) colTitleRow[c] = specRow;
        }
      }
    }
    propCols.sort((a, b) => a - b);
  }

  // Per-column multi-row title fallback
  if (propCols.length > 0 || Object.keys(headerRows).length > 0) {
    const propSetNow = new Set(propCols);
    const rowValCounts: Record<number, Record<string, number>> = {};
    for (const rStr of Object.keys(headerRows)) {
      const r = Number(rStr);
      const counts: Record<string, number> = {};
      for (const cc of activeCols) {
        const v = plain(headerRows[r][cc] ?? "").trim();
        if (v) counts[v] = (counts[v] || 0) + 1;
      }
      rowValCounts[r] = counts;
    }

    const sortedHKeys = Object.keys(headerRows).map(Number).sort((a, b) => a - b);
    const dataRowValues = Object.values(dataRows);

    for (const c of activeCols) {
      if (propSetNow.has(c)) continue;
      const colHeaders = sortedHKeys
        .filter((r) => c in headerRows[r])
        .map((r) => [r, headerRows[r][c]] as [number, string]);
      if (colHeaders.length === 0) continue;
      if (colHeaders.some(([, v]) => NOTE_COLUMN_RE.test(plain(v)))) continue;
      const cHasData = dataRowValues.some((dr) => c in dr);

      const orderedRows = [...colHeaders].sort((a, b) => {
        const da = titleRow !== null ? Math.abs(a[0] - titleRow) : a[0];
        const db = titleRow !== null ? Math.abs(b[0] - titleRow) : b[0];
        return da - db || a[0] - b[0];
      });

      for (const [r, val] of orderedRows) {
        if (isCalendarDayRow(headerRows[r]) && !isDatedTitleBanner(headerRows[r], activeCols)) continue;
        const label1 = plain(headerRows[r][1] ?? "").trim();
        const label2 = plain(headerRows[r][2] ?? "").trim();
        if ((label1 && NON_TITLE_ROW_LABEL_RE.test(label1)) || (label2 && NON_TITLE_ROW_LABEL_RE.test(label2))) {
          continue;
        }
        if ((rowValCounts[r]?.[plain(val).trim()] ?? 0) >= 3) continue;
        const candTitle = extractTitleFromCombined(val, cHasData);
        if (candTitle) {
          propCols.push(c);
          propSetNow.add(c);
          colTitleRow[c] = r;
          break;
        }
      }
    }
    propCols.sort((a, b) => a - b);
  }

  if (titleRow !== null && 2 in headerRows[titleRow]) {
    const c2Val = headerRows[titleRow][2];
    if (looksLikeAddress(c2Val) && activeCols.includes(3) && !propCols.includes(3)) {
      headerRows[titleRow][3] = c2Val;
      propCols = Array.from(new Set([...propCols, 3])).sort((a, b) => a - b);
    }
  }

  const companionCols: Record<number, number> = {};
  if (propCols.length > 0) {
    const propSet = new Set(propCols);
    for (const c of propCols) {
      const nxt = c + 1;
      if (propSet.has(nxt) || sidebarCols.has(nxt)) continue;
      const nxtHeaders = Object.values(headerRows).filter((cols) => nxt in cols).map((cols) => cols[nxt]);
      const nxtData = Object.values(dataRows).filter((cols) => nxt in cols).map((cols) => cols[nxt]);
      const isNoteHeader = nxtHeaders.some((t) => NOTE_COLUMN_RE.test(plain(t)));
      const hasContSpec =
        specRow !== null &&
        nxt in (specRowHits[specRow] || {}) &&
        (titleRow === null || !(nxt in (headerRows[titleRow] || {})));
      const hasDataWithoutTitle = nxtData.length > 0 && nxtHeaders.length === 0 && propSet.has(c + 2);
      if (isNoteHeader || hasContSpec || hasDataWithoutTitle) {
        companionCols[c] = nxt;
      }
    }
  }

  let singlePropertyMode = sheet.single_price_column === 2;
  if (singlePropertyMode) propCols = [2];
  if (propCols.length === 0) {
    const dataColSet = new Set<number>();
    for (const cols of Object.values(dataRows)) {
      for (const cStr of Object.keys(cols)) {
        const c = Number(cStr);
        if (c >= 3 && !sidebarCols.has(c)) dataColSet.add(c);
      }
    }
    const dataCols = Array.from(dataColSet).sort((a, b) => a - b);
    const firstCol = activeCols[0] ?? dataCols[0] ?? null;
    const hasAnyVillaSignal =
      NAME_CUE_RE.test(plain(sheet.title || "")) ||
      looksLikeAddress(sheet.title || "") ||
      Object.keys(specRowHits).length > 0 ||
      Object.keys(dataRows).length > 0;
    if (firstCol !== null && hasAnyVillaSignal && (Object.keys(dataRows).length > 0 || Object.keys(specRowHits).length > 0 || Object.keys(headerRows).length >= 2)) {
      propCols = [firstCol];
      singlePropertyMode = true;
      if (activeCols.includes(firstCol + 1)) {
        const nxtHeaders = Object.values(headerRows)
          .filter((cols) => firstCol + 1 in cols)
          .map((cols) => cols[firstCol + 1]);
        if (nxtHeaders.some((t) => NOTE_COLUMN_RE.test(plain(t)))) {
          companionCols[firstCol] = firstCol + 1;
        }
      }
    }
  }

  if (propCols.length === 0) return [];

  const groups = propagateGroups(headerRows, propCols, titleRow);
  const source = `google:${sheet.id}:${sheet.tab || "unknown"}`;
  const found: ExtractedHeaderProperty[] = [];
  const sortedHKeys = Object.keys(headerRows).map(Number).sort((a, b) => a - b);

  for (const col of propCols) {
    const compCol = companionCols[col] ?? null;
    const colsForUnit = compCol !== null ? [col, compCol] : [col];

    let title: string | null = null;
    const effTitleRow = colTitleRow[col] ?? titleRow;
    if (!singlePropertyMode && effTitleRow !== null && col in (headerRows[effTitleRow] || {})) {
      title = extractTitleFromCombined(headerRows[effTitleRow][col], true);
    }
    if (!title && !singlePropertyMode && titleRow !== null && col in (headerRows[titleRow] || {})) {
      title = extractTitleFromCombined(headerRows[titleRow][col], true);
    }
    if (!title && specRow !== null && col in (headerRows[specRow] || {})) {
      title = extractTitleFromCombined(headerRows[specRow][col], false);
    }
    if (!title && singlePropertyMode) {
      title = cleanSingleSheetTitle(sheet.title || "");
    }
    if (title && titleRow !== null && ADDRESS_ROW_LABEL_RE.test(plain(headerRows[titleRow]?.[1] ?? ""))) {
      const typeLabel = safeTitle(headerRows[titleRow]?.[col] ?? "");
      if (GENERIC_ONLY_RE.test(plain(typeLabel)) && (looksLikeAddress(title) || /^\d/.test(title))) {
        title = `${typeLabel} ${title}`;
      }
    }
    if (!title) continue;

    if (sheet.id === "1QxwdOsTxupXK0Vqs5laxAg1_-EoFtF8lDXWitLYIh_4") {
      const palm = /\bPALM\s+\d+\b/i.exec(title);
      if (!palm) continue;
      title = palm[0].toUpperCase();
    }

    let bedrooms: number | null = null;
    let beds: number | null = null;
    let bathrooms: number | null = null;
    let stdGuests: number | null = null;
    let maxGuests: number | null = null;
    let address: string | null = null;
    let areaView: string | null = null;
    let distanceM: number | null = null;
    let mapLat: number | null = null;
    let mapLng: number | null = null;
    let mapUrl: string | null = null;
    const amenities: string[] = [];
    const rawHeaderNotes: string[] = [];

    const unitGroupLabels = groups[col] || [];
    const groupStr = unitGroupLabels.join(" · ");

    const scanTexts: Array<[string, string]> = [];
    let singleSheetDescription: string | null = null;
    if (singlePropertyMode) {
      scanTexts.push(["title", sheet.title || ""]);
      for (const r of sortedHKeys) {
        for (const cIdx of [1, 2]) {
          if (cIdx in headerRows[r]) scanTexts.push([`r${r}c${cIdx}`, headerRows[r][cIdx]]);
        }
        // Also scan banner/sidebar cells in headerRows (e.g. D2 address, G12 map url)
        for (const [cStr, cellVal] of Object.entries(headerRows[r])) {
          const cNum = Number(cStr);
          if (cNum >= 3 && !colsForUnit.includes(cNum)) {
            const [cLat, cLng, cUrl] = parseMapLocation(cellVal);
            if (cLat !== null && cLng !== null && mapLat === null) {
              mapLat = cLat;
              mapLng = cLng;
            }
            if (cUrl && !mapUrl) mapUrl = cUrl;
            if (looksLikeAddress(cellVal)) scanTexts.push([`banner_r${r}c${cNum}`, cellVal]);
          }
        }
      }
      // Scan footer key-value spec rows & right-side info blocks in dataRows
      const sortedDKeys = Object.keys(dataRows).map(Number).sort((a, b) => a - b);
      for (const r of sortedDKeys) {
        const rowCells = dataRows[r];
        const isDay = isCalendarDayRow(rowCells);
        if (!isDay) {
          const k1 = plain(rowCells[1] ?? "").trim();
          const v3 = (rowCells[3] ?? rowCells[2] ?? "").trim();
          if (k1 && v3) {
            if (/^so\s*phong\s*ngu\b/.test(k1) && /^\d{1,2}$/.test(v3)) {
              scanTexts.push(["footer_pn", `${v3} phòng ngủ`]);
            } else if (/^so\s*(?:toilet|wc|phong\s*tam)\b/.test(k1) && /^\d{1,2}$/.test(v3)) {
              scanTexts.push(["footer_wc", `${v3} wc`]);
            } else if (/^so\s*giuong\b/.test(k1) && /^\d{1,2}$/.test(v3)) {
              scanTexts.push(["footer_bed", `${v3} giường`]);
            } else if (/^suc\s*chua/.test(k1) && /^\d{1,3}$/.test(v3)) {
              const gNum = parseInt(v3, 10);
              if (maxGuests === null) maxGuests = gNum;
              scanTexts.push(["footer_guests", `Sức chứa tối đa ${v3} khách`]);
            } else if (/^dia\s*chi\b/.test(k1)) {
              scanTexts.push(["dia chi", v3]);
            } else if (/^(?:tien\s*ich|ho\s*boi|bep|bai\s*xe)\b/.test(k1)) {
              scanTexts.push(["footer_am", `${rowCells[1]}: ${v3}`]);
            }
          }
        }
        // Scan right-side info/map/description columns (c >= col + 2)
        for (const [cStr, cellVal] of Object.entries(rowCells)) {
          const cNum = Number(cStr);
          if (cNum < col + 2 || !cellVal) continue;
          const [cLat, cLng, cUrl] = parseMapLocation(cellVal);
          if (cLat !== null && cLng !== null && mapLat === null) {
            mapLat = cLat;
            mapLng = cLng;
          }
          if (cUrl && !mapUrl) mapUrl = cUrl;
          if (/\b(?:phong\s*ngu|\bpn\b|ho\s*boi|tien\s*ich|villa|giuong|wc|khach|bbq|dia\s*chi)\b/i.test(plain(cellVal))) {
            scanTexts.push([`side_r${r}c${cNum}`, cellVal]);
            if (cellVal.length >= 80 && (!singleSheetDescription || cellVal.length > singleSheetDescription.length)) {
              singleSheetDescription = cellVal.trim();
            }
          }
        }
      }
    } else {
      // Multi-property sheets with a specification table below the calendar days
      // (e.g. Trần Duy Villa: Col 1/2 = PHÒNG, GIƯỜNG, WC, TIÊU CHUẨN, TỐI ĐA, ĐỊA CHỈ, CÁCH BIỂN, HỒ BƠI, BI-A, KARAOKE...)
      const sortedDKeys = Object.keys(dataRows).map(Number).sort((a, b) => a - b);
      for (const r of sortedDKeys) {
        const rowCells = dataRows[r];
        if (isCalendarDayRow(rowCells)) continue;
        const rowLabelRaw = (rowCells[2] || rowCells[1] || "").trim();
        const rowLabel = plain(rowLabelRaw).trim();
        if (!rowLabel) continue;
        const val = (rowCells[col] ?? "").trim();
        if (!val) continue;
        const leadNumM = /^(\d{1,3})(?:\b|[a-z])/.exec(plain(val).trim());
        const leadNum = leadNumM ? parseInt(leadNumM[1], 10) : null;

        if (/^(?:so\s*)?(?:phong(?:\s*ngu)?|pn)\b/.test(rowLabel) && leadNum !== null && leadNum > 0 && leadNum <= 30) {
          if (bedrooms === null) bedrooms = leadNum;
        } else if (/^(?:so\s*)?(?:giuong|beds?)\b/.test(rowLabel) && leadNum !== null && leadNum > 0 && leadNum <= 50) {
          if (beds === null) beds = leadNum;
        } else if (/^(?:so\s*)?(?:wc|toilet|phong\s*tam)\b/.test(rowLabel) && leadNum !== null && leadNum > 0 && leadNum <= 40) {
          if (bathrooms === null) bathrooms = leadNum;
        } else if (/^tieu\s*chuan\b/.test(rowLabel) && leadNum !== null && leadNum > 0 && leadNum <= 100) {
          if (stdGuests === null) stdGuests = leadNum;
        } else if (/^(?:toi\s*da|suc\s*chua)\b/.test(rowLabel) && leadNum !== null && leadNum > 0 && leadNum <= 150) {
          if (maxGuests === null) maxGuests = leadNum;
        } else if (/^dia\s*chi\b/.test(rowLabel) && !NON_NAME_CELL_RE.test(plain(val))) {
          if (address === null) address = safeTitle(val);
        } else if (/^cach\s*bien\b/.test(rowLabel)) {
          if (distanceM === null) distanceM = parseDistanceToBeach(val);
          if (areaView === null) {
            const v = parseViewOrArea(val);
            if (v) areaView = v;
          }
        } else if (/^(?:ho\s*boi|bi[\-\s]*a|bida|karaoke|bbq|thang\s*may|khac|tien\s*ich)\b/.test(rowLabel)) {
          const hasCheck = /[✔✓☑]|^(?:co|x|yes|ok)\b/i.test(plain(val)) || val.includes("✔") || val.includes("✓");
          if (hasCheck) {
            if (/^ho\s*boi\b/.test(rowLabel) && !amenities.includes("Hồ bơi")) amenities.push("Hồ bơi");
            else if (/^(?:bi[\-\s]*a|bida)\b/.test(rowLabel) && !amenities.includes("Bida")) amenities.push("Bida");
            else if (/^karaoke\b/.test(rowLabel) && !amenities.includes("Karaoke")) amenities.push("Karaoke");
            else if (/^bbq\b/.test(rowLabel) && !amenities.includes("BBQ")) amenities.push("BBQ");
            else if (/^thang\s*may\b/.test(rowLabel) && !amenities.includes("Thang máy")) amenities.push("Thang máy");
          }
          for (const am of parseAmenities(`${rowLabelRaw} ${val}`)) {
            if (!amenities.includes(am)) amenities.push(am);
          }
        }
      }
    }
    for (const gText of unitGroupLabels) scanTexts.push(["group", gText]);

    for (const r of sortedHKeys) {
      const label1 = plain(headerRows[r][1] ?? "").trim();
      for (const cIdx of colsForUnit) {
        if (!(cIdx in headerRows[r])) continue;
        const val = headerRows[r][cIdx];
        scanTexts.push([label1 || `r${r}`, val]);
        const [cLat, cLng, cUrl] = parseMapLocation(val);
        if (cLat !== null && cLng !== null && mapLat === null) {
          mapLat = cLat;
          mapLng = cLng;
        }
        if (cUrl && !mapUrl) mapUrl = cUrl;
        if (r !== titleRow && !NON_NAME_CELL_RE.test(plain(val))) {
          rawHeaderNotes.push(val);
        }
      }
    }

    const orderedForSpecs: Array<[string, string]> = [];
    if (specRow !== null && specRow in headerRows) {
      for (const cIdx of colsForUnit) {
        if (cIdx in headerRows[specRow]) {
          orderedForSpecs.push(["spec_row", headerRows[specRow][cIdx]]);
        }
      }
    }
    orderedForSpecs.push(...scanTexts.filter((x) => x[0] !== "group" && x[0] !== "title"));
    orderedForSpecs.push(...scanTexts.filter((x) => x[0] === "group" || x[0] === "title"));

    for (const [label, text] of orderedForSpecs) {
      const sp = parseSpecs(text);
      if (bedrooms === null && sp.bedrooms !== null) bedrooms = sp.bedrooms;
      if (beds === null && sp.beds !== null) beds = sp.beds;
      if (bathrooms === null && sp.bathrooms !== null) bathrooms = sp.bathrooms;

      const [sg, mg] = parseGuests(text);
      if (stdGuests === null && sg !== null) stdGuests = sg;
      if (maxGuests === null && mg !== null) maxGuests = mg;

      if (distanceM === null) distanceM = parseDistanceToBeach(text);

      if (address === null) {
        if (ADDRESS_ROW_LABEL_RE.test(label) && !NON_NAME_CELL_RE.test(plain(text))) {
          address = safeTitle(text);
        } else if (looksLikeAddress(text) && label !== "group") {
          address = safeTitle(text);
        }
      }

      if (areaView === null) {
        if (label === "view" && !NON_NAME_CELL_RE.test(plain(text))) {
          areaView = normalizeDisplayText(text);
        } else {
          const v = parseViewOrArea(text);
          if (v) areaView = v;
        }
      }

      for (const am of parseAmenities(text)) {
        if (!amenities.includes(am)) amenities.push(am);
      }
    }

    // Hào Ý lists 33C separately from Villa 33, but its column only gives
    // guest capacity and daily prices. The owner confirmed 33C has 5 bedrooms.
    if (
      sheet.id === "1-KSz9csdsHE95fuG53CXFRYJw8yx7h4olIaRUKfdNEk" &&
      plain(title).trim() === "33c phan huy ich" &&
      bedrooms === null
    ) {
      bedrooms = 5;
    }

    const headerNotesStr = rawHeaderNotes.join(" ");
    let category = inferCategory(title, sheet.title || "", groupStr, {
      header_notes: headerNotesStr,
      bedrooms,
      standard_guests: stdGuests,
    });
    if (sheet.id === "1QxwdOsTxupXK0Vqs5laxAg1_-EoFtF8lDXWitLYIh_4") {
      category = "villa";
    } else if (sheet.id === "1Qvp6wT9ew967pyCnOf2Nk7AQhZwi8a_p6rPNCCZvABE") {
      category = col <= 6 ? "villa" : "can-ho";
    }

    const code = extractUnitCode(title);
    const hasFullSpecs = bedrooms !== null && bathrooms !== null;
    const hasSomeSpecs = bedrooms !== null || beds !== null || bathrooms !== null || stdGuests !== null;
    const confidence = hasFullSpecs && !singlePropertyMode ? "high" : hasSomeSpecs || address !== null || code !== null ? "medium" : "low";
    const needsReview = confidence === "low" || (bedrooms === null && bathrooms === null);

    const extra: Record<string, any> = {
      sheet_title: safeTitle(sheet.title || ""),
      sheet_column: col,
      review: needsReview,
      confidence,
      spec_row: specRow,
      title_row: titleRow,
    };
    if (compCol !== null) extra.note_column = compCol;
    if (distanceM !== null) extra.distance_to_beach_m = distanceM;
    if (unitGroupLabels.length > 0) extra.group = groupStr;
    if (singlePropertyMode) extra.single_property_sheet = true;
    if (mapLat !== null && mapLng !== null) {
      extra.lat = mapLat;
      extra.lng = mapLng;
    }
    if (mapUrl) extra.map_url = mapUrl;

    found.push({
      id: uuid5Url(`${source}:${col}`),
      source,
      code,
      title,
      category,
      bedrooms,
      beds,
      bathrooms,
      standard_guests: stdGuests,
      max_guests: maxGuests,
      address,
      area: areaView,
      weekday_price_vnd: null,
      saturday_price_vnd: null,
      amenities,
      photos: [],
      description: singleSheetDescription,
      extra,
    });
  }

  enrichAndDisambiguateTitles(found, headerRows, titleRow);
  return found;
}
