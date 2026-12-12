/**
 * Pure-fetch Google OAuth 2.0 + Google Sheets v4 + Google Drive v3 client for Cloudflare Workers.
 * Uses permanent OAuth Refresh Token (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`)
 * with zero third-party SDK dependencies.
 */
import type { Env } from "./types";

let cachedToken: { accessToken: string; expiresAt: number } | null = null;

export function hasGoogleOAuthConfig(env: Env): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REFRESH_TOKEN);
}

export async function getGoogleAccessToken(env: Env): Promise<string> {
  if (!hasGoogleOAuthConfig(env)) {
    throw new Error(
      "Chưa cấu hình Google OAuth (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN) trong Cloudflare secrets / .dev.vars.",
    );
  }
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now + 60_000) {
    return cachedToken.accessToken;
  }

  const body = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    client_secret: env.GOOGLE_CLIENT_SECRET!,
    refresh_token: env.GOOGLE_REFRESH_TOKEN!,
    grant_type: "refresh_token",
  });

  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Không thể làm mới Google OAuth token (HTTP ${resp.status}): ${errText.slice(0, 180)}`);
  }

  const data = (await resp.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error("Google OAuth không trả về access_token.");
  }

  cachedToken = {
    accessToken: data.access_token,
    expiresAt: now + Math.max(300, Number(data.expires_in || 3600)) * 1000,
  };
  return cachedToken.accessToken;
}

export async function googleApiFetch(
  env: Env,
  url: string,
  params?: Record<string, string>,
  maxRetries = 2,
): Promise<Response> {
  const token = await getGoogleAccessToken(env);
  const fullUrl = new URL(url);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      fullUrl.searchParams.set(k, v);
    }
  }

  let lastResp: Response | null = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const resp = await fetch(fullUrl.toString(), {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    });
    lastResp = resp;
    if ((resp.status === 429 || resp.status === 503) && attempt < maxRetries) {
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      continue;
    }
    return resp;
  }
  return lastResp!;
}

export async function googleJsonGet<T = any>(
  env: Env,
  url: string,
  params?: Record<string, string>,
): Promise<T> {
  const resp = await googleApiFetch(env, url, params);
  if (!resp.ok) {
    const txt = await resp.text();
    if (
      resp.status === 400 &&
      /FAILED_PRECONDITION|not supported for this document/i.test(txt)
    ) {
      throw new Error(
        "File này đang ở định dạng Excel (.xlsx) tải lên Google Drive nên Google Sheets API không đọc trực tiếp được. Bạn hãy mở file → Tệp (File) → 'Lưu dưới dạng Google Trang tính' rồi dán link mới vào nhé.",
      );
    }
    throw new Error(`Google API HTTP ${resp.status}: ${txt.slice(0, 200)}`);
  }
  return (await resp.json()) as T;
}

export async function getDriveFileStamp(env: Env, spreadsheetId: string): Promise<Response> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(spreadsheetId)}`;
  return googleApiFetch(env, url, {
    fields: "id,name,modifiedTime,version",
    supportsAllDrives: "true",
  });
}
