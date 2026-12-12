/** Cloudflare Workers environment bindings and shared domain types. */

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  PHOTOS?: R2Bucket;

  // Vars
  SCAN_FROM_TODAY_ONLY?: string;
  REALTIME_SYNC_ENABLED?: string;
  REALTIME_SYNC_INTERVAL_SEC?: string;
  REALTIME_SYNC_WATCH_ALL?: string;

  // Secrets (set via .dev.vars locally or `wrangler secret put`)
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REFRESH_TOKEN?: string;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
  ADMIN_SESSION_SECRET?: string;
  API_SHIELD_SECRET?: string;
}

export type PropertyCategory = "villa" | "nha-pho" | "can-ho" | "homestay";
export type PropertyStatus = "published" | "draft" | "paused";
export type DayStatus = "available" | "unavailable" | "unknown";
export type DayTier = "weekday" | "weekend" | "holiday";
export type DealStatus = "cancellation_deal" | "price_drop" | "price_increase";

export interface RgbColor {
  red?: number;
  green?: number;
  blue?: number;
}

export interface CellFormat {
  backgroundColor?: RgbColor;
  strikethrough?: boolean;
}

export interface SheetMerge {
  startRowIndex?: number;
  endRowIndex?: number;
  startColumnIndex?: number;
  endColumnIndex?: number;
}

export interface RoomTierColumn {
  column: number;
  label: string;
  bedrooms: number | null;
  standard_guests: number | null;
  max_guests: number | null;
}

export interface DayPriceTier {
  column: number;
  label: string;
  bedrooms: number | null;
  standard_guests: number | null;
  price_vnd: number | null;
  customer_price_vnd?: number | null;
}

export interface DayEntry {
  date: string;
  status: DayStatus;
  evidence: string;
  cell: string;
  note_cell?: string;
  bg_hex?: string;
  text_status?: DayStatus;
  text_evidence?: string;
  merged_nights?: boolean;
  price_vnd?: number;
  price_tiers?: DayPriceTier[];
  cell_deal_tag?: "huy" | "tro_coc" | "uu_dai" | null;
  reopened_from_locked?: boolean;
  prev_price_vnd?: number;
  base_price_vnd?: number;
  price_diff_vnd?: number;
  price_diff_pct?: number;
  deal_status?: DealStatus;
  day_tier?: DayTier;
  day_tier_label?: string;
}

export interface DaySummary {
  available_count: number;
  unavailable_count: number;
  unknown_count: number;
  available_dates: string[];
  unavailable_dates: string[];
  weekday_price_vnd: number | null;
  saturday_price_vnd: number | null;
  cancellation_deal_count?: number;
  price_drop_count?: number;
  price_increase_count?: number;
}

export interface DetectedColor {
  hex: string;
  count: number;
  role: "available" | "unavailable";
  source: string;
  samples?: string[];
  default_role?: "available" | "unavailable";
  default_source?: string;
}

export interface ExtractedTabProperty {
  property_id: string;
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
  amenities: string[];
  description?: string | null;
  lat?: number | null;
  lng?: number | null;
  map_url?: string | null;
  distance_to_beach_m?: number | null;
  confidence?: string;
  column: number;
  note_column: number | null;
  tier_columns?: RoomTierColumn[];
  summary: DaySummary;
  days: DayEntry[];
}

export interface UnassociatedColumn {
  column: number;
  summary?: Partial<DaySummary>;
  days: Array<{
    date: string;
    status: DayStatus;
    evidence: string;
    cell: string;
  }>;
}

export interface ExtractedTab {
  tab: string;
  year: number | null;
  month: number | null;
  day_column: string | null;
  detected_days?: number;
  has_color_legend?: boolean;
  detected_colors: DetectedColor[];
  properties: ExtractedTabProperty[];
  unassociated_columns: UnassociatedColumn[];
  diagnostic: string | null;
  year_basis?: string;
  read_bounds?: {
    rows: number;
    columns: number;
    truncated: boolean;
  };
  is_local_preview?: boolean;
}

export interface ExtractedWorkbook {
  spreadsheet_id: string;
  title: string;
  tabs: ExtractedTab[];
  errors: Array<{ tab: string; error: string }>;
  min_date?: string;
  synced_at?: string;
  is_local_preview?: boolean;
}

export interface PropertyRecord {
  id: string;
  source: string;
  spreadsheet_id: string | null;
  code: string | null;
  title: string;
  category: PropertyCategory;
  status: PropertyStatus;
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
  aliases: string[];
  description: string | null;
  extra: Record<string, any>;
}

export interface SiteSettings {
  brand_name: string;
  tagline: string;
  hotline: string;
  zalo_url: string;
  address: string;
  support_hours: string;
}
