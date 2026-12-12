/**
 * Shared text normalization and domain parsers for Vietnamese booking sheets.
 * Direct 1:1 port of `sheet_parsers.py`.
 */
import type { PropertyCategory } from "./types";

export const PHONE_RE = /(?<!\d)(?:\+?84|0)\d[\d .\-]{7,}\d/g;
export const URL_RE = /https?:\/\/\S+|www\.\S+|drive\.google\.com\S*/gi;

const PN_RE = /(?<!\d)(\d{1,2})\s*(?:pn\+?|phong\s*ngu|phong(?!\s*(?:tam|khach|bep|wc|ve\s*sinh|tang\s*tret|ban\s*le))|p\b(?=\s*[/\-,+(]|\s*\d|\s*$))/i;
const PN_PLUS_RE = /(?<!\d)(?:can\s*)?([1-9])\s*(?:pn)?\s*\+(?!\d)/i;
const STUDIO_RE = /\bstudio\b/i;
const SINGLE_DOUBLE_ROOM_RE = /(\d{1,2})\s*(don|doi)\b/gi;

const BED_EXPLICIT_RE = /(?<!\d)(\d{1,2})\s*(?:giuong|beds?|beb)\b/i;
const BED_SHORT_G_RE = /(?<!\d)(\d{1,2})\s*g(?=\b|\d|\s*[/\-+,.)])/i;
const BED_ITEM_RE = /(?<!\d)(\d{1,2})\s*(?:giuong|beds?)\b/gi;

const WC_RE = /(?<!\d)(\d{1,2})\s*(?:wc|wx|toil?et|tolet|nvs|phong\s*tam)\b/i;

const MAX_GUEST_RE = /(?:toi\s*da|max|suc\s*chua(?:\s*toi\s*da)?)\s*[:\-]?\s*(\d{1,2})\s*(?:khach|kh|nguoi|ng|pax|k\b)?/i;
const RANGE_GUEST_RE = /(?:nhan|chuan|tieu\s*chuan|gia)?\s*(\d{1,2})\s*[-–]\s*(\d{1,2})\s*(?:khach|kh\b|nguoi|pax)/i;
const ADULT_CHILD_RE = /(\d{1,2})\s*(?:nl|ngl|lon|l)\s*[+&, ]*\s*(\d{1,2})\s*(?:te|be|tre\s*em|b)\b/i;
const STD_GUEST_RE = /(?:tieu\s*chuan|chuan|so\s*luong|gia(?:\s*ban)?(?:\s*thu\s*7)?|nhan)?\s*[:/\-]?\s*(\d{1,2})\s*(?:khach|kh\b|pax\b|nguoi\b|ng\b|lon\s*be\b|k(?=\b|\s*[/\-+)]|$))/gi;

const BEACH_DIST_RE = /(?:cach\s*(?:bien|cot\s*co)?\s*(?:bai\s*(?:sau|truoc|tam|bien|dau|long\s*cung))?\s*(?:hon|khoang|tam)?|bien|🏖️?|bai\s*(?:sau|truoc|tam|bien|dau|long\s*cung))\s*[:\-]?\s*(\d{1,4})\s*(m|km)\b|(\d{1,4})\s*(m|km)\s*(?:ra\s*bien|den\s*bien|bai\s*(?:sau|truoc|tam|bien|dau|long\s*cung))/i;

const STREET_CUE_RE = /\b(?:tran\s*phu|vo\s*thi\s*sau|phan\s*chu\s*trinh|lac\s*long\s*quan|hoang\s*hoa\s*tham|thuy\s*duong|thi\s*sach|dang\s*thuy\s*tram|ho\s*quy\s*ly|bau\s*sen|nguyen\s*huu\s*canh|ngoc\s*tuoc|do\s*chieu|ba\s*vi|phan\s*huy\s*ich|phan\s*huy\s*chu|nguyen\s*thi\s*minh\s*khai|luong\s*van\s*can|mac\s*cuu|mac\s*thanh\s*dam|tran\s*thuong\s*xuyen|hoang\s*le\s*kha|nguyen\s*huu\s*tien|huynh\s*tinh\s*cua|thu\s*khoa\s*huan|tran\s*van\s*thoi|ha\s*huy\s*tap|tan\s*vien|nguyen\s*an\s*ninh|le\s*hong\s*phong|hoang\s*trung\s*thong|thuy\s*van|binh\s*gia|tran\s*binh\s*trong|hoang\s*huu\s*nam|hoang\s*cam|nguyen\s*hien|pho\s*(?:duc|d\.)\s*chinh|duong\s+[a-z]|phuong\s+\d|khu\s+a\s+chau|a\s+chau|long\s+cung|chi\s+linh)\b/i;
const SHORT_STREET_RE = /\b\d+[a-z]?(?:\/\d+[a-z]?)*\s+(?:llq|pct|hht|vts|ntmk|ttx|nnt|ndt|td\d)\b/i;

const VIEW_RE = /\b(view\s+(?:bien|truc\s*dien\s*bien|xeo\s*bien|pho|thanh\s*pho|noi\s*khu|ho\s*boi|song|nui|pullman|hung\s*thinh|thap)[^,;\n]{0,25}|truc\s*dien\s*bien|xeo\s*bien|noi\s*khu|bai\s*sau|bai\s*truoc|long\s*cung|ho\s*tram|long\s*hai)\b/i;

const AMENITY_RULES: Array<[string, RegExp, string | null]> = [
  ["Hồ bơi", /\bho\s*boi\b|\bpool\b/i, null],
  ["Bida", /\bbi\s*da\b|\bban\s*bia\b|\bbilli?ard/i, "🎱"],
  ["Karaoke", /\bkara(?:oke)?\b|\bloa\s*keo\b/i, "🎤"],
  ["BBQ", /\bbbq\b|\bbep\s*nuong\b/i, null],
  ["Sân vườn", /\bsan\s*vuon\b|\bsan\s*rong\b/i, null],
  ["Xông hơi", /\bxong\s*hoi\b|\bsauna\b/i, null],
  ["Sofa bed", /\bsofa\s*bed\b/i, null],
  ["Nhận thú cưng", /\bnhan\s*pet\b|\bthu\s*cung\b/i, null],
  ["Bồn tắm", /\bbon\s*tam\b/i, null],
  ["Free SUP", /\bfree\s*sup\b|\bcheo\s*sup\b/i, null],
  ["Xích đu", /\bxich\s*du\b/i, null],
  ["Gương toàn thân", /\bguong\s*(?:led\s*)?toan\s*than\b/i, null],
  ["Ghế tình yêu", /\bghe\s*tinh\s*yeu\b/i, null],
  ["Sát biển", /\bsat\s*bien\b|\bmat\s*tien\s*bien\b/i, null],
  ["Thang máy", /\bthang\s*may\b/i, null],
];

const YEAR_FIRST_TAB = /(?<!\d)(20\d{2}|[2-3]\d)\s*[-./ ]\s*(?:t(?:hang)?\s*)?(1[0-2]|0?[1-9])(?!\d)/i;
const MONTH_TAB = /(?<![a-z])(?:thang|th|t)\s*[.\- /]*(1[0-2]|0?[1-9])(?:\s*[.\-/ ]*(20\d{2}|[2-3]\d))?(?!\d)|(?<!\d)(1[0-2]|0?[1-9])\s*[./\-]\s*(20\d{2}|[2-3]\d)(?!\d)/i;
const TAB_HAS_YEAR = /(?<!\d)20\d{2}(?!\d)|(?<!\d)(?:1[0-2]|0?[1-9])\s*[./\-]\s*[2-3]\d(?!\d)|(?<!\d)[2-3]\d\s*[-./ ]\s*(?:t(?:hang)?\s*)?(?:1[0-2]|0?[1-9])(?!\d)/i;
const COPY_TAB_RE = /\bban\s*sao\s*cua\b|\bcopy\s*of\b/i;

const PRICE_AMOUNT_SOURCE =
  "(?<!\\d)(" +
  "\\d{1,2}\\s*(?:tr|trieu|t)\\s*\\d{1,2}" +
  "|\\d{1,2}[.,]\\d{1,2}\\s*(?:tr|trieu|t|m)\\b" +
  "|\\d{1,2}\\s*(?:tr|trieu|t)\\b" +
  "|\\d{1,3}(?:[.,]\\d{3}){1,2}\\s*(?:vnd|d|k|nt|ct)?\\b" +
  "|\\d{3,5}\\s*(?:k|nt|ct|vnd|d)?\\b" +
  "|\\d{1,2}[.,]\\d{1,2}(?!\\d)" +
  "|\\d{1,2}(?!\\s*(?:pn|p\\b|phong|wc|g\\b|giuong|bed|kh|k\\b|nguoi|pax|dem|d\\b|tieng|gio|m2|m\\b))" +
  ")";

const PRICE_AMOUNT_RE_GLOBAL = new RegExp(PRICE_AMOUNT_SOURCE, "gi");
const PRICE_AMOUNT_RE_START = new RegExp(`^${PRICE_AMOUNT_SOURCE}`, "i");

export function plain(text: unknown): string {
  if (text === null || text === undefined) return "";
  const normalized = String(text).normalize("NFKC");
  const decomposed = normalized.toLowerCase().normalize("NFD");
  const stripped = decomposed.replace(/\p{Mn}/gu, "");
  return stripped.replace(/đ/g, "d");
}

export function normalizeDisplayText(text: unknown): string {
  if (text === null || text === undefined) return "";
  const spaced = String(text).replace(/[\r\n\t]+/g, " ");
  const normalized = spaced.normalize("NFKC").normalize("NFC");
  const cleaned = normalized.replace(
    /[\p{Cf}\p{Cc}\p{Cs}\p{So}\p{Sk}\uFE00-\uFE0F\u{1F1E6}-\u{1F1FF}]/gu,
    "",
  );
  return cleaned.replace(/\s+/g, " ").trim();
}

export function safeTitle(text: unknown): string {
  let cleaned = normalizeDisplayText(text);
  cleaned = cleaned.replace(URL_RE, "");
  cleaned = cleaned.replace(PHONE_RE, "");
  cleaned = cleaned
    .replace(/\s+/g, " ")
    .replace(/^[\s\-|·•:,;]+|[\s\-|·•:,;]+$/g, "");
  return cleaned.slice(0, 140);
}

export function parseMonth(
  tab: unknown,
  reference?: Date,
): [number, number] | null {
  const ref = reference || new Date();
  const refYear = ref.getUTCFullYear();
  const refMonth = ref.getUTCMonth() + 1;
  const name = plain(tab).trim();
  if (!name) return null;

  let m = YEAR_FIRST_TAB.exec(name);
  if (m) {
    const rawYear = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    if (month >= 1 && month <= 12) {
      return [rawYear < 100 ? 2000 + rawYear : rawYear, month];
    }
  }
  m = MONTH_TAB.exec(name);
  if (!m) return null;
  const month = parseInt(m[1] || m[3], 10);
  const rawYearStr = m[2] || m[4];
  if (rawYearStr) {
    let year = parseInt(rawYearStr, 10);
    if (year < 100) year += 2000;
    if (year >= 2015 && year <= 2035) return [year, month];
    return null;
  }
  const choices = [refYear - 1, refYear, refYear + 1].map((y) => ({
    dist: Math.abs((y - refYear) * 12 + month - refMonth),
    year: y,
  }));
  choices.sort((a, b) => a.dist - b.dist || a.year - b.year);
  return [choices[0].year, month];
}

export function isCopyTab(tab: unknown): boolean {
  return COPY_TAB_RE.test(plain(tab));
}

export function tabHasExplicitYear(tab: unknown): boolean {
  return TAB_HAS_YEAR.test(plain(tab));
}

export interface ParsedSpecs {
  bedrooms: number | null;
  beds: number | null;
  bathrooms: number | null;
  is_studio: boolean;
  is_plus: boolean;
}

export function parseSpecs(text: unknown): ParsedSpecs {
  const p = plain(text);
  const result: ParsedSpecs = {
    bedrooms: null,
    beds: null,
    bathrooms: null,
    is_studio: false,
    is_plus: false,
  };
  if (!p) return result;

  if (/\b\d+(?:[.,]\d+)?\s*(?:tr|trieu|t)\d?\s*\//.test(p)) {
    return result;
  }

  const pnMatch = PN_RE.exec(p);
  if (pnMatch) {
    const val = parseInt(pnMatch[1], 10);
    if (val >= 0 && val <= 40) {
      result.bedrooms = val;
      if (/\d\s*pn\s*\+/.test(p)) {
        result.is_plus = true;
      }
    }
  }
  if (result.bedrooms === null) {
    const plusMatch = PN_PLUS_RE.exec(p);
    if (plusMatch) {
      result.bedrooms = parseInt(plusMatch[1], 10);
      result.is_plus = true;
    }
  }
  if (result.bedrooms === null && STUDIO_RE.test(p)) {
    result.bedrooms = 0;
    result.is_studio = true;
  }
  if (result.bedrooms === null) {
    const roomParts = Array.from(p.matchAll(SINGLE_DOUBLE_ROOM_RE));
    if (roomParts.length > 0 && (p.includes("co cau") || roomParts.length >= 2)) {
      const totalRooms = roomParts.reduce((acc, m) => acc + parseInt(m[1], 10), 0);
      if (totalRooms >= 1 && totalRooms <= 40) {
        result.bedrooms = totalRooms;
      }
    }
  }

  const multiPn = Array.from(p.matchAll(/(?<!\d)(\d{1,2})\s*pn\b/g));
  if (multiPn.length === 2 && p.includes("+") && !/[/\-]/.test(p)) {
    const total = parseInt(multiPn[0][1], 10) + parseInt(multiPn[1][1], 10);
    if (total <= 40) result.bedrooms = total;
  }

  const wcMatch = WC_RE.exec(p);
  if (wcMatch) {
    const val = parseInt(wcMatch[1], 10);
    if (val >= 1 && val <= 40) result.bathrooms = val;
  }

  const bedItems = Array.from(p.matchAll(BED_ITEM_RE));
  if (bedItems.length >= 2 && /1[.,][2468]m|m[2468]|don|doi|nho|lon/.test(p)) {
    const totalBeds = bedItems.reduce((acc, m) => acc + parseInt(m[1], 10), 0);
    if (totalBeds >= 1 && totalBeds <= 60) result.beds = totalBeds;
  }
  if (result.beds === null) {
    const bedMatch = BED_EXPLICIT_RE.exec(p);
    if (bedMatch) {
      const val = parseInt(bedMatch[1], 10);
      if (val >= 1 && val <= 60) result.beds = val;
    } else if (result.bedrooms !== null || result.bathrooms !== null) {
      const gMatch = BED_SHORT_G_RE.exec(p);
      if (gMatch) {
        const val = parseInt(gMatch[1], 10);
        if (val >= 1 && val <= 30) result.beds = val;
      }
    }
  }

  return result;
}

export function parseGuests(text: unknown): [number | null, number | null] {
  const p = plain(text);
  if (!p) return [null, null];

  let std: number | null = null;
  let maxG: number | null = null;

  const mMax = MAX_GUEST_RE.exec(p);
  if (mMax) {
    const val = parseInt(mMax[1], 10);
    if (val >= 1 && val <= 100) maxG = val;
  }

  const mRange = RANGE_GUEST_RE.exec(p);
  if (mRange) {
    const lo = parseInt(mRange[1], 10);
    const hi = parseInt(mRange[2], 10);
    if (lo >= 1 && lo <= hi && hi <= 100) {
      std = lo;
      maxG = maxG ?? hi;
    }
  }

  if (std === null) {
    const mAc = ADULT_CHILD_RE.exec(p);
    if (mAc) {
      const total = parseInt(mAc[1], 10) + parseInt(mAc[2], 10);
      if (total >= 1 && total <= 100) std = total;
    }
  }

  if (std === null) {
    for (const m of p.matchAll(STD_GUEST_RE)) {
      const val = parseInt(m[1], 10);
      if (val >= 1 && val <= 80) {
        const end = (m.index ?? 0) + m[0].length;
        const after = p.slice(end, end + 4);
        if (after.startsWith("/h") || after.startsWith("/g")) continue;
        std = val;
        break;
      }
    }
  }

  if (std !== null && maxG !== null && maxG < std) {
    maxG = null;
  }
  return [std, maxG];
}

export function parseDistanceToBeach(text: unknown): number | null {
  const p = plain(text);
  const raw = String(text ?? "");
  const m = BEACH_DIST_RE.exec(p);
  if (!m && raw.includes("🏖")) {
    const em = /🏖️?\s*(\d{1,4})\s*(m|km)\b/i.exec(raw);
    if (em) {
      const val = parseInt(em[1], 10);
      return em[2].toLowerCase() === "km" ? val * 1000 : val;
    }
  }
  if (!m) return null;
  const val = parseInt(m[1] || m[3], 10);
  const unit = (m[2] || m[4]).toLowerCase();
  const meters = unit === "km" ? val * 1000 : val;
  return meters > 0 && meters <= 20000 ? meters : null;
}

export function parseAmenities(text: unknown): string[] {
  const raw = String(text ?? "");
  const p = plain(raw);
  const found: string[] = [];
  for (const [label, pattern, emoji] of AMENITY_RULES) {
    if (pattern.test(p) || (emoji && raw.includes(emoji))) {
      found.push(label);
    }
  }
  return found;
}

export function parseViewOrArea(text: unknown): string | null {
  const p = plain(text);
  const m = VIEW_RE.exec(p);
  if (!m) return null;
  const disp = normalizeDisplayText(text);
  const hit = m[1].trim();
  const mapping: Record<string, string> = {
    "noi khu": "View nội khu",
    "xeo bien": "View xéo biển",
    "truc dien bien": "View trực diện biển",
    "bai sau": "Bãi Sau",
    "bai truoc": "Bãi Trước",
    "long cung": "Long Cung",
    "ho tram": "Hồ Tràm",
    "long hai": "Long Hải",
  };
  if (hit in mapping) return mapping[hit];
  if (hit.startsWith("view ")) {
    return hit.charAt(0).toUpperCase() + hit.slice(1);
  }
  return disp.length <= 60 ? disp : hit.charAt(0).toUpperCase() + hit.slice(1);
}

export function looksLikeAddress(text: unknown): boolean {
  const p = plain(text);
  if (!p || p.length > 120) return false;
  return STREET_CUE_RE.test(p) || SHORT_STREET_RE.test(p);
}

function parseSinglePriceToken(rawToken: string): number | null {
  const token = rawToken.trim();

  // Case 1: 2tr5, 2t5, 5t5
  const mInfix = /^(\d{1,2})\s*(?:tr|trieu|t)\s*(\d{1,2})$/i.exec(token);
  if (mInfix) {
    const whole = parseInt(mInfix[1], 10);
    const frac = mInfix[2];
    const val = whole * 1_000_000 + parseInt(frac, 10) * (frac.length === 1 ? 100_000 : 10_000);
    return val >= 100_000 && val <= 100_000_000 ? val : null;
  }

  // Case 2: 2.5tr / 3,5 trieu / 4tr / 5t
  const mTr = /^(\d{1,2})(?:[.,](\d{1,2}))?\s*(?:tr|trieu|t|m)$/i.exec(token);
  if (mTr) {
    const whole = parseInt(mTr[1], 10);
    const frac = mTr[2] || "";
    const add = frac ? parseInt(frac, 10) * (frac.length === 1 ? 100_000 : 10_000) : 0;
    const val = whole * 1_000_000 + add;
    return val >= 100_000 && val <= 100_000_000 ? val : null;
  }

  // Case 3: full VND or thousands with separators: 4.500.000, 400.000, 1.500
  const mSep = /^(\d{1,3}(?:[.,]\d{3}){1,2})\s*(?:vnd|d|k|nt|ct)?$/i.exec(token);
  if (mSep) {
    const digits = parseInt(mSep[1].replace(/[.,]/g, ""), 10);
    if (digits >= 100_000) return digits <= 100_000_000 ? digits : null;
    if (digits >= 100 && digits < 100_000) return digits * 1_000;
  }

  // Case 4: thousands shorthand without dot: 600, 800, 1000, 2000NT, 4500
  const mK = /^(\d{3,5})\s*(?:k|nt|ct|vnd|d)?$/i.exec(token);
  if (mK) {
    const num = parseInt(mK[1], 10);
    return num >= 150 && num <= 99_999 ? num * 1_000 : null;
  }

  // Case 5: decimal million shorthand: 1.3, 2.5, 4,5, 1,7
  const mDec = /^(\d{1,2})[.,](\d{1,2})$/.exec(token);
  if (mDec) {
    const whole = parseInt(mDec[1], 10);
    const frac = mDec[2];
    const val = whole * 1_000_000 + parseInt(frac, 10) * (frac.length === 1 ? 100_000 : 10_000);
    return val >= 200_000 && val <= 80_000_000 ? val : null;
  }

  // Case 6: bare integer million shorthand: 1, 2, 4, 6, 13
  const mInt = /^(\d{1,2})$/.exec(token);
  if (mInt) {
    const num = parseInt(mInt[1], 10);
    return num >= 1 && num <= 50 ? num * 1_000_000 : null;
  }

  return null;
}

const DEAL_CANCEL_RE = /\b(?:khach\s*huy|huy\s*coc|huy\s*lich|huy\s*phong|huy|bo\s*coc)\b/i;
const DEAL_SUPPORT_RE = /\b(?:ho\s*tro\s*coc|tro\s*coc|xa\s*coc|sang\s*coc|nhuong\s*coc|thanh\s*ly|xa\s*phong|xa\s*lich|xa\s*gia|xa)\b/i;
const DEAL_PROMO_RE = /\b(?:uu\s*dai|giam\s*gia|giam\s*con|ha\s*gia|giam|sale|flash\s*sale|khuyen\s*mai|km|gia\s*soc|gia\s*tot|gia\s*re|deal|ban\s*gap|con)\b/i;
const DEAL_ALL_TOKENS_RE = /\b(?:ho\s*tro\s*coc|tro\s*coc|xa\s*coc|sang\s*coc|nhuong\s*coc|huy\s*coc|khach\s*huy|huy\s*lich|huy\s*phong|huy|bo\s*coc|thanh\s*ly|xa\s*phong|xa\s*lich|xa\s*gia|xa|uu\s*dai|giam\s*gia|giam\s*con|ha\s*gia|giam|sale|flash\s*sale|khuyen\s*mai|km|gia\s*goc|gia\s*soc|gia\s*tot|gia\s*re|gia|deal|ban\s*gap|con\s*trong|con|trong|chi\s*con|chi)\b/gi;

export type CellDealTag = "huy" | "tro_coc" | "uu_dai" | null;

export function extractCellPriceAndDeal(
  text: unknown,
): [number | null, CellDealTag, boolean] {
  const p = plain(text).trim().replace(/\s+/g, " ");
  if (!p) return [null, null, false];

  let dealTag: CellDealTag = null;
  if (DEAL_CANCEL_RE.test(p)) {
    dealTag = "huy";
  } else if (DEAL_SUPPORT_RE.test(p)) {
    dealTag = "tro_coc";
  } else if (DEAL_PROMO_RE.test(p) || /->|=>|→/.test(String(text ?? ""))) {
    dealTag = "uu_dai";
  }

  let cleanedForPrices = p.replace(PHONE_RE, " ");
  cleanedForPrices = cleanedForPrices.replace(
    /(?<!\d)\d{1,2}\s*(?:pn|phong|p\b|wc|giuong|g\b|khach|kh\b|nguoi|ng\b|pax|dem|d\b|tieng|gio|m2)\b/gi,
    " ",
  );

  const prices: number[] = [];
  for (const m of cleanedForPrices.matchAll(PRICE_AMOUNT_RE_GLOBAL)) {
    const val = parseSinglePriceToken(m[1]);
    if (val !== null) prices.push(val);
  }

  if (prices.length === 0) return [null, dealTag, false];

  const priceVnd =
    prices.length >= 2 && (dealTag !== null || /->|=>|→|\bcon\b|\bgiam\b/.test(p))
      ? prices[prices.length - 1]
      : prices[0];

  let isCleanDeal = false;
  if (dealTag !== null) {
    let rem = p.replace(DEAL_ALL_TOKENS_RE, " ");
    rem = rem.replace(
      /\b(?:trieu|tr|t|vnd|d|pn|phong|p|khach|kh|k|pax|nguoi|ng|nl|ngl|te|be|lon|full|nt|ct|t[2-7]|cn|ngay|dem|tieng|gio|m|can|nguyen\s*can)\b|(?<=\d)(?:tr|trieu|t|k|p|pn|kh|nt|ct|d|m)(?=\d|\b|[^a-z])/gi,
      " ",
    );
    rem = rem.replace(/[\d\s.,:/;()+=\-–~<>!?*→]+/g, "");
    isCleanDeal = rem.length === 0;
  }

  return [priceVnd, dealTag, isCleanDeal];
}

export function parsePriceVnd(text: unknown): number | null {
  if (text === null || text === undefined) return null;
  const [val, , isClean] = extractCellPriceAndDeal(text);
  if (val !== null && isClean) return val;
  let p = plain(text).trim();
  if (!p) return null;
  p = p.replace(/^gia\s*[:=]?\s*/, "");
  const m = PRICE_AMOUNT_RE_START.exec(p);
  if (m) return parseSinglePriceToken(m[1]);
  return null;
}

const APARTMENT_TOWER_RE = /\b(?:can\s*ho|apartment|chung\s*cu|condotel|studio|penthouse|duplex|oasky|csj(?:\s*tower)?|the\s*song|mermaid|blue\s*sea|aria\s*apartment|melody|son\s*thinh|dic\s*phoenix|gold\s*sea|lapen|oyster|gateway|five\s*seasons|vinhomes|tsc\.|ts\s*\d)\b/i;
const APARTMENT_CUE_RE = /\b(?:view\s*(?:noi\s*khu|pullman|hung\s*thinh|thap)|noi\s*khu|tang\s*\d{1,2}|khong\s*ket\s*thang|can\s*goc|so\s*do\s*tang)\b/i;
const TOWNHOUSE_RE = /\b(?:nha\s*pho|townhouse|nha\s*nguyen\s*can|nha\s*pho\s*ho\s*boi)\b/i;
const HOMESTAY_RE = /\b(?:homestay|home\s*stay|phong\s*ban\s*le|phong\s*le|nha\s*nghi)\b/i;
const HOME_BRAND_RE = /\bhome\b/i;
const VILLA_RE = /\b(?:villa|biet\s*thu|sanctuary|oceanami|coastar)\b/i;
const APT_CODE_RE = /^(?:can\s*)?(?:\d{1,2}[.\-]\d{2}[a-z]?|\d{3,4}[a-z]?|\d{1,2}[a-z])$/i;

const MAP_URL_RE = /(https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.)?google\.com\/maps|maps\.google\.com)\S+)/i;
const COORD_PATTERNS = [
  /@(-?\d{1,2}\.\d{3,8}),\s*(-?\d{1,3}\.\d{3,8})/,
  /[?&](?:q|ll)=(-?\d{1,2}\.\d{3,8}),\s*(-?\d{1,3}\.\d{3,8})/,
  /!3d(-?\d{1,2}\.\d{3,8})!4d(-?\d{1,3}\.\d{3,8})/,
  /(?<!\d)(1[01]\.\d{3,8})\s*,\s*(10[678]\.\d{3,8})(?!\d)/,
];

export function parseMapLocation(
  text: unknown,
): [number | null, number | null, string | null] {
  const s = String(text ?? "").trim();
  if (!s) return [null, null, null];
  const mUrl = MAP_URL_RE.exec(s);
  const mapUrl = mUrl ? mUrl[1].replace(/[).,;"']+$/, "") : null;
  let lat: number | null = null;
  let lng: number | null = null;
  for (const pat of COORD_PATTERNS) {
    const m = pat.exec(s);
    if (m) {
      const candLat = parseFloat(m[1]);
      const candLng = parseFloat(m[2]);
      if (candLat >= 9.5 && candLat <= 11.5 && candLng >= 106.0 && candLng <= 108.5) {
        lat = Math.round(candLat * 1_000_000) / 1_000_000;
        lng = Math.round(candLng * 1_000_000) / 1_000_000;
        break;
      }
    }
  }
  return [lat, lng, mapUrl];
}

export function inferCategory(
  title: string,
  sourceTitle = "",
  groupLabel = "",
  opts: { header_notes?: string; bedrooms?: number | null; standard_guests?: number | null } = {},
): PropertyCategory {
  const t = plain(title);
  const g = plain(groupLabel);
  const n = plain(opts.header_notes ?? "");
  const s = plain(sourceTitle);
  const bedrooms = opts.bedrooms ?? null;
  const standardGuests = opts.standard_guests ?? null;

  if (TOWNHOUSE_RE.test(t)) return "nha-pho";
  if (APARTMENT_TOWER_RE.test(t)) return "can-ho";
  if (HOMESTAY_RE.test(t) || (HOME_BRAND_RE.test(t) && !VILLA_RE.test(t))) return "homestay";
  if (VILLA_RE.test(t)) return "villa";

  if (TOWNHOUSE_RE.test(g)) return "nha-pho";
  if (APARTMENT_TOWER_RE.test(g)) return "can-ho";
  if (HOMESTAY_RE.test(g)) return "homestay";
  if (VILLA_RE.test(g)) return "villa";

  if (TOWNHOUSE_RE.test(n)) return "nha-pho";
  if (APARTMENT_TOWER_RE.test(n) || APARTMENT_CUE_RE.test(n)) return "can-ho";
  if (HOMESTAY_RE.test(n)) return "homestay";
  if (VILLA_RE.test(n)) return "villa";

  if (APT_CODE_RE.test(t.trim())) {
    if (APARTMENT_TOWER_RE.test(s) || (bedrooms !== null && bedrooms <= 3)) {
      return "can-ho";
    }
  }

  if (/^(?:p|phong|vip|dc)[.\-\s]?\d{1,2}$/i.test(t.trim())) {
    return "homestay";
  }

  const hasAptSheet = APARTMENT_TOWER_RE.test(s);
  const hasVillaSheet = VILLA_RE.test(s);
  const hasTownhouseSheet = TOWNHOUSE_RE.test(s);
  const hasHomestaySheet = HOMESTAY_RE.test(s);

  if (hasAptSheet && !hasVillaSheet) return "can-ho";
  if (hasTownhouseSheet && !hasVillaSheet) return "nha-pho";
  if (hasHomestaySheet && !hasVillaSheet && !hasAptSheet) return "homestay";
  if (hasVillaSheet && !hasAptSheet && !hasTownhouseSheet && !hasHomestaySheet) return "villa";

  if (hasAptSheet && bedrooms !== null && bedrooms <= 3 && (standardGuests === null || standardGuests <= 10)) {
    return "can-ho";
  }
  if (hasHomestaySheet && bedrooms !== null && bedrooms <= 2) {
    return "homestay";
  }
  return "villa";
}
