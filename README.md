# Update Calendar — B2.50 (Mộc Nhiên Villa) → Booking.com iCal Sync

Tự động đọc lịch trống / đã đặt của căn **B2.50 (Mộc Nhiên Villa)** từ Google Sheets bằng GitHub Actions (mỗi 20 phút) và xuất file lịch chuẩn RFC 5545 (`docs/b250.ics`) để đồng bộ trực tiếp vào **Booking.com Extranet**.

## Cấu hình 3 bước

1. **Thêm 3 GitHub Secrets** tại **Settings → Secrets and variables → Actions → New repository secret**:
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_REFRESH_TOKEN`
   *(Tuỳ chọn đổi sheet: thêm Variable `B250_SPREADSHEET_ID`)*

2. **Bật GitHub Pages** tại **Settings → Pages**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` · **Folder:** `/docs` → **Save**
   - Link iCal công khai: `https://longdev1701.github.io/Update_calendar/b250.ics`

3. **Gắn vào Booking.com Extranet (căn B2.50)**:
   - Vào **Rates & Availability → Sync calendars → Add calendar connection → Import calendar**
   - Dán link `https://longdev1701.github.io/Update_calendar/b250.ics`

## Chạy thủ công
- Trên GitHub: vào tab **Actions → Sync B2.50 iCal for Booking.com → Run workflow**.
- Ở máy local (có file `.dev.vars`):
  ```bash
  npm install
  npm run ical:b250
  ```
