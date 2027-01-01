# Đặc Tả API Video Đóng Gói / Trả Hàng & YouTube Live — Module `OrderVideos` (`/api/order-videos`)

> **Controller**: [`order-videos.controller.ts`](file:///c:/Users/Admin/Desktop/bonzstore/apps/api/src/modules/order-videos/order-videos.controller.ts)
> **Service**: [`order-videos.service.ts`](file:///c:/Users/Admin/Desktop/bonzstore/apps/api/src/modules/order-videos/order-videos.service.ts)
> **Trang Dashboard sử dụng**: [`OrderVideosPage` (`/order-videos`)](../dashboard/08-order-videos-page.md)
> **Phân quyền bắt buộc**: `@Roles('SUPER_ADMIN', 'STORE_MANAGER')` + `@RequirePermissions('dashboard.view')` *(Chặn hoàn toàn `STAFF` và `CUSTOMER` với `403 Forbidden`)*.

---

## 1. Cấu Trúc Dữ Liệu Lưu Trữ (PostgreSQL `app_kv_store` — Key `bonzstore_order_videos_v1`)

- **`youtubeConnection`**: Trạng thái kết nối kênh YouTube (`mode: 'OAUTH' | 'DISCONNECTED'`, `envMode: 'development' | 'production'`, `channelId`, `channelTitle`, `channelThumbnail`, `lastSyncedAt`; OAuth tokens chỉ lưu ở phía Server, **không trả ra API**). **Không sử dụng dữ liệu giả / sandbox.**
- **`videos[]` (`OrderLiveVideoRecord`)**: Danh sách video YouTube Live (`id`, `youtubeVideoId`, `title`, `thumbnailUrl`, `publishedAt`, `durationSeconds`, `visibility: 'PUBLIC' | 'UNLISTED' | 'PRIVATE'`, `liveStatus: 'LIVE' | 'COMPLETED' | 'UPCOMING'`, `ocrStatus`, `lastOcrAt`).
- **`occurrences[]` (`OrderVideoOccurrenceRecord`)**: Các mốc xuất hiện mã đơn hàng trong video (`id`, `orderCode`, `platform: 'TIKTOK_SHOP' | 'SHOPEE' | 'LOCAL'`, `videoId`, `timestampSec`, `startSec`, `endSec`, `classification: 'PACKING' | 'RETURN'`, `manualOverride`, `source: 'BARCODE_SCANNER' | 'OCR_AUTO' | 'MANUAL'`, `confidence`, `note`, `recordedAt`).
- **`clips[]` (`OrderVideoClipRecord`)**: Các đoạn clip cắt đơn hoặc ghép nhiều đoạn (`id`, `title`, `orderCode`, `clipType: 'SINGLE' | 'STITCHED'`, `segments: [{ videoId, youtubeVideoId, videoTitle, startSec, endSec, label, classification }]`, `exportStatus: 'VIRTUAL_READY' | 'EXPORTING' | 'EXPORTED' | 'EXPORT_FAILED'`, `exportFilePath`, `exportError`).

---

## 2. Quy Tắc Tự Động Phân Loại `PACKING` / `RETURN`

Mỗi khi thêm, sửa hoặc xóa một `occurrence` cho mã đơn `orderCode`:
1. Gom toàn bộ mốc thời gian của `orderCode` đó và sắp xếp tăng dần theo thời điểm thực tế (`publishedAt + timestampSec`).
2. Nếu chỉ có **1 lần xuất hiện** (và chưa bị ghi đè thủ công) → `classification = 'PACKING'`, trạng thái nhóm đơn = `PACKING_ONLY`.
3. Nếu có **≥ 2 lần xuất hiện** (`A` trước, `B` sau):
   - Lần thứ 1 (`A`) → `classification = 'PACKING'`.
   - Từ lần thứ 2 (`B`, ...) → `classification = 'RETURN'`.
   - Trạng thái nhóm đơn = `PACKING_AND_RETURN`.

---

## 3. Danh Sách Endpoints

| Method | Endpoint | Quyền | Mô tả |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/order-videos/youtube/status` | Admin / Manager | Lấy trạng thái kết nối kênh YouTube & trạng thái cấu hình 2 bộ key `DEV` / `PROD` |
| `GET` | `/api/order-videos/youtube/auth-url` | Admin / Manager | Sinh URL Google OAuth 2.0 theo bộ key `DEV`/`PROD` hiện hành (kèm CSRF `state` có TTL) |
| `GET` | `/api/order-videos/youtube/callback` | `@Public()` *(kiểm chứng `state`)* | Nhận `code` từ Google OAuth, đổi token, lưu thông tin kênh và redirect về Dashboard |
| `POST` | `/api/order-videos/youtube/disconnect` | Admin / Manager | Ngắt liên kết kênh YouTube và xóa OAuth token đã lưu |
| `POST` | `/api/order-videos/youtube/sync` | Admin / Manager | Đồng bộ phân trang toàn bộ sự kiện phát trực tiếp thật từ YouTube (Uploads Playlist + `liveStreamingDetails` + `liveBroadcasts`, lấy đủ cả video `PRIVATE` di động) |
| `GET` | `/api/order-videos/videos` | Admin / Manager | Danh sách video YouTube Live có phân trang, tìm kiếm, lọc trạng thái |
| `GET` | `/api/order-videos/system-capabilities` | Admin / Manager | Kiểm tra trạng thái sẵn sàng của `yt-dlp`, `ffmpeg`, `GEMINI_API_KEY`, `zbarimg`, `cookies` (`FILE`/`BROWSER`/`NONE`) trên máy chủ |
| `POST` | `/api/order-videos/youtube/cookies` | Admin / Manager | Nạp tệp `youtube-cookies.txt` (Netscape) trực tiếp từ Dashboard vào `apps/api/youtube-cookies.txt` (đã gitignore) để quét & cắt video `PRIVATE` không cần sửa `.env` hay restart server |
| `GET` | `/api/order-videos/videos/:id/occurrences` | Admin / Manager | Lấy danh sách mã vận đơn đã đánh dấu theo trình tự thời gian trong 1 video (hiển thị trong Popup) |
| `POST` | `/api/order-videos/videos/:id/analyze` | Admin / Manager | Khởi chạy tác vụ bất đồng bộ quét khung hình video thật theo **quy trình nhận diện 2 bước** (`Bước 1: Nhận bill` → `Bước 2: Dán bill lên Box/Bao bì = xác nhận thao tác cuối`), tự chốt mốc `startSec → endSec` & lưu metadata `billReceivedSec`, `billPastedSec`, `twoStepConfirmed`, `packageType` |
| `POST` | `/api/order-videos/videos/:id/search-order` | Admin / Manager | Tìm kiếm đơn hàng cụ thể (mã vận đơn, 4-6 số cuối hoặc từ khóa) bên trong 1 video bằng AI Vision 2 bước, trả kèm **ảnh chụp khung hình B1 (Nhận bill) & B2 (Dán lên Box/Bao bì)**, chờ xác nhận thao tác cuối trước khi dừng sớm |
| `POST` | `/api/order-videos/videos/:id/analyze-cancel` | Admin / Manager | Hủy tác vụ quét hoặc tìm đơn đang chạy của video |
| `GET` | `/api/order-videos/videos/:id/analyze-status` | Admin / Manager | Theo dõi tiến độ `%`, số khung hình đã quét, kết quả khớp mục tiêu kèm ảnh chụp khung hình |
| `POST` | `/api/order-videos/videos` | Admin / Manager | Thêm thủ công một video YouTube bằng URL hoặc Video ID |
| `POST` | `/api/order-videos/videos/:id/scan-ocr` | Admin / Manager | Chạy nhận diện mã đơn OCR/Barcode trên video và tự động phân loại Gói/Trả |
| `GET` | `/api/order-videos/orders` | Admin / Manager | Tra cứu mã đơn hàng (gom nhóm theo mã đơn, tự tính khoảng `startSec → endSec` theo mốc đơn kế tiếp, kèm phân trang) |
| `POST` | `/api/order-videos/occurrences/barcode-scan` | Admin / Manager | Chấm mốc nhanh từ máy quét mã vạch (tự tính khoảng clip đến đơn kế tiếp & tự phân loại) |
| `POST` | `/api/order-videos/occurrences` | Admin / Manager | Đánh dấu thủ công một mốc thời gian xuất hiện mã đơn trên video |
| `PATCH` | `/api/order-videos/occurrences/:id` | Admin / Manager | Chỉnh sửa khoảng cắt `startSec/endSec`, sàn, ghi chú hoặc ghi đè nhãn `PACKING`/`RETURN` |
| `DELETE` | `/api/order-videos/occurrences/:id` | Admin / Manager | Xóa mốc thời gian và tự động tính lại phân loại & khoảng cắt cho các mốc còn lại của đơn/video |
| `GET` | `/api/order-videos/clips` | Admin / Manager | Danh sách clip cắt/ghép bằng chứng đã lưu |
| `POST` | `/api/order-videos/clips` | Admin / Manager | Tạo clip đơn (`SINGLE`) hoặc clip ghép nhiều đoạn (`STITCHED`, VD: Gói A + Trả B) |
| `POST` | `/api/order-videos/clips/quick-export` | Admin / Manager | Cắt & xuất nhanh 1-click file MP4 cho đoạn video gói hàng (VD: `01:00 → 02:00`, hỗ trợ cookies cho video `PRIVATE`) |
| `POST` | `/api/order-videos/clips/:id/export-mp4` | Admin / Manager | Xuất file MP4 bằng chứng qua `yt-dlp` + `ffmpeg` (nếu máy chủ đã cài binary) |
| `GET` | `/api/order-videos/clips/:id/download` | Admin / Manager | Tải file MP4 đã xuất thành công |
| `DELETE` | `/api/order-videos/clips/:id` | Admin / Manager | Xóa clip đã lưu (và dọn file MP4 tạm nếu có) |
| `GET` | `/api/order-videos/analytics` | Admin / Manager | Thống kê tần suất video theo ngày, tỷ lệ Gói vs Trả, phân bổ sàn & nguồn nhận diện |

---

## 4. Cấu Hình Biến Môi Trường (Tách Theo 2 File Dev & Production, Không Trùng Tên Biến)

Dùng **1 bộ tên biến chuẩn duy nhất** trong code và tách theo 2 file cấu hình môi trường:
- **Môi trường Dev / Local**: mẫu tại `apps/api/.env.example` (copy sang `apps/api/.env` khi chạy máy local).
- **Môi trường Production**: mẫu tại `apps/api/.env.production.example` (copy sang `.env` trên server khi deploy).

```env
YOUTUBE_CLIENT_ID=""
YOUTUBE_CLIENT_SECRET=""
YOUTUBE_API_KEY=""
YOUTUBE_REDIRECT_URI="http://localhost:4000/api/order-videos/youtube/callback"
```

- NestJS `ConfigModule` nạp ưu tiên `[.env.${NODE_ENV}, .env]`.
- Trên Google Cloud Console → **Credentials → Create Credentials → OAuth client ID (Web application)**, chỉ cần thêm đúng `YOUTUBE_REDIRECT_URI` tương ứng cho môi trường đó.
- Hệ thống **không bao giờ tự sinh fake data**: chỉ lưu video và mốc đơn hàng thật từ YouTube Data API v3, máy quét mã vạch hoặc nhập thủ công.

