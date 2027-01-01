# Phân Hệ Video Đóng Gói / Trả Hàng & Liên Kết YouTube Live (`OrderVideosPage`)

> **Route**: `/order-videos`
> **Files liên quan**:
> - Page: [`apps/dashboard/src/pages/OrderVideosPage.tsx`](file:///c:/Users/Admin/Desktop/bonzstore/apps/dashboard/src/pages/OrderVideosPage.tsx)
> - Feature Components: `apps/dashboard/src/features/order-videos/components/` (`YouTubeConnectionCard.tsx`, `OrderVideoPlayerModal.tsx`, `BarcodeScanDialog.tsx`, `VideoFrequencyAnalytics.tsx`)
> - Hooks: [`useOrderVideos.ts`](file:///c:/Users/Admin/Desktop/bonzstore/apps/dashboard/src/features/order-videos/hooks/useOrderVideos.ts)
> - API Endpoint tương ứng: `/api/order-videos/*` (Xem [`.feature/api/07-order-videos-youtube-api.md`](../api/07-order-videos-youtube-api.md))

---

## 1. Mục Đích & Quy Tắc Nghiệp Vụ (BA Spec)

1. **Giải quyết bài toán bằng chứng đóng gói & hoàn trả trên TikTok Shop / Shopee**:
   - Shop quay livestream liên tục trên **YouTube Live** tại bàn đóng gói và bàn kiểm hàng hoàn.
   - Hệ thống liên kết trực tiếp với kênh YouTube của shop qua **OAuth 2.0 + YouTube Data API v3** (hỗ trợ cả video `PUBLIC`, `UNLISTED`, `PRIVATE`), **tuyệt đối không dùng fake data / sandbox giả lập**.
   - Khóa YouTube dùng **1 bộ tên biến chuẩn duy nhất** (`YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REDIRECT_URI`) và tách theo 2 file môi trường: **Dev (`apps/api/.env.example`)** và **Production (`apps/api/.env.production.example` → `.env` khi deploy)**.
2. **Quy tắc tự động nhận diện loại video theo tần suất xuất hiện mã đơn hàng**:
   - Khi tra cứu một mã đơn hàng (`orderCode` / mã vận đơn TikTok Shop hoặc Shopee):
     - **Xuất hiện 1 lần** (tại mốc thời gian `A`) → Hệ thống tự động gắn nhãn **`PACKING` (Video Đóng Gói)**.
     - **Xuất hiện ≥ 2 lần** ở các khoảng thời gian khác nhau (`A` sớm hơn → `B` muộn hơn, có thể trong cùng 1 livestream hoặc khác livestream):
       - Lần đầu tiên (`A`) → **`PACKING` (Video Đóng Gói)**.
       - Từ lần thứ 2 trở đi (`B`, ...) → **`RETURN` (Video Trả Hàng / Hoàn Hàng)**.
   - **3 nguồn ghi nhận mốc thời gian kết hợp**:
     1. **Máy quét mã vạch (`BARCODE_SCANNER`)**: Nhân viên bắn mã vận đơn khi đóng gói/kiểm hoàn, hệ thống tự chấm mốc giây vào livestream đang chạy (mặc định cắt khung `[t - 10s, t + 45s]`).
     2. **Quét tự động OCR / Barcode khung hình (`OCR_AUTO`)**: Chạy tác vụ quét trích xuất mã vận đơn TikTok/Shopee trên video YouTube đã đồng bộ.
     3. **Đánh dấu & chỉnh sửa thủ công (`MANUAL`)**: Quản lý/Admin tự nhập hoặc điều chỉnh mốc `startSec` / `endSec` và có quyền ghi đè nhãn `PACKING` / `RETURN` khi cần.
   - **Tự động cắt khoảng clip theo mốc đơn kế tiếp**:
     - Khi đánh dấu các mã vận đơn trong cùng 1 livestream theo định dạng `MM:SS` / `HH:MM:SS`: ví dụ mã `XXXX` bắt đầu ở `01:00`, mã mới xuất hiện ở `02:00` → hệ thống tự động tính đoạn clip gói hàng của `XXXX` là **`01:00 → 02:00`** (hỗ trợ cắt & tải file MP4 bằng 1 cú bấm qua `yt-dlp` + `ffmpeg`).
   - **Đồng bộ đầy đủ & Popup Quét AI + Cắt Tải Livestream**:
     - Đồng bộ phân trang toàn bộ sự kiện phát trực tiếp (bao gồm cả video `Riêng tư / Private` quay từ thiết bị di động qua Uploads Playlist + `liveStreamingDetails` + `liveBroadcasts`).
     - Bấm vào bất kỳ dòng livestream nào sẽ mở **Popup Xem, Quét AI & Cắt Clip** gồm:
       1. Trình phát YouTube nhúng + đường dẫn `https://youtube.com/live/{id}` + nút Copy link / Mở YouTube.
       2. **Quét & Phân tích Video tự động (`yt-dlp` + `ffmpeg` + AI Vision `GEMINI_API_KEY` / `zbarimg`)**: chọn khoảng phút quét (`00:00 → 05:00` hoặc toàn bộ video) và tần suất khung hình (`3s / 5s / 10s / 15s`), theo dõi thanh tiến độ realtime, tự note toàn bộ mốc mã vận đơn phát hiện được và tự tính đoạn đến đơn kế tiếp (`01:00 → 02:00`).
       3. **Cắt & Tải đoạn tùy chọn (MP4)** và nút **Cắt & Tải MP4** ngay trên từng mã vận đơn.
3. **Tính năng Cắt ghép & Xem video bằng chứng**:
   - Xem trực tiếp từng đoạn `[startSec → endSec]` hoặc **ghép phát liên tiếp nhiều đoạn (`Video Gói (A)` → `Video Trả (B)`)** ngay trên trình phát YouTube nhúng trong Dashboard.
   - Cho phép chỉnh điểm bắt đầu/kết thúc, lưu lại thành **Clip Bằng Chứng** (`SINGLE` hoặc `STITCHED`).
   - Hỗ trợ kích hoạt **Xuất file MP4 thực tế qua `yt-dlp` + `ffmpeg`** ở Backend để tải về nộp khiếu nại lên TikTok Shop / Shopee.
4. **Phân quyền RBAC nghiêm ngặt (Page Access + Action Access)**:
   - **CHỈ `SUPER_ADMIN` và `STORE_MANAGER` (`ADMIN_MANAGER_ROLES`)** mới được nhìn thấy menu Sidebar, truy cập `/order-videos` và gọi các API `/api/order-videos/*`.
   - `STAFF` và `CUSTOMER` bị ẩn khỏi Sidebar và bị chặn hoàn toàn với `403 Forbidden` (chuyển hướng `/forbidden` trên Frontend).
5. **Thống kê tần suất video (Video Frequency Analytics)**:
   - Theo dõi tổng số video livestream, tổng đơn đã nhận diện, tỷ lệ đơn có video hoàn trả (`RETURN`), biểu đồ tần suất video & lượt đóng gói/hoàn trả theo ngày, phân bổ theo sàn (`TikTok Shop` / `Shopee`) và theo nguồn nhận diện (`Barcode` / `OCR` / `Thủ công`).

---

## 2. Cấu Trúc Giao Diện (`/order-videos`)

1. **Header & Thanh Liên Kết YouTube (`YouTubeConnectionCard`)**:
   - Hiển thị trạng thái kết nối kênh YouTube (`OAuth 2.0`), badge môi trường **`ENV: DEV`** / **`ENV: PRODUCTION`**, trạng thái cấu hình OAuth `.env`, `Callback URI` và thời điểm đồng bộ gần nhất.
   - Các nút thao tác: **Kết nối YouTube (OAuth 2.0)**, **Đồng bộ Livestream**, **Thêm link YouTube thật**, **Quét mã vạch chấm mốc**, **Ngắt kết nối**.
2. **4 Thẻ Chỉ Số Tổng Quan (`StatCard`)**:
   - Tổng Video Live đã đồng bộ · Tổng Đơn Hàng nhận diện · Đơn chỉ có Video Gói (1 lần) · Đơn có Video Gói & Trả (≥ 2 lần).
3. **4 Tab Nghiệp Vụ Chính**:
   - **Tab 1 — Tra cứu Đơn hàng (`Orders Audit`)**:
     - Ô tìm kiếm mã đơn có **Debounce `400ms`**, lọc theo sàn (`TikTok Shop` / `Shopee` / `Nội bộ`) và phân loại (`Tất cả` / `Chỉ Video Gói (1 lần)` / `Có Gói & Trả (≥2 lần)`).
     - Mỗi đơn hiển thị rõ danh sách mốc thời gian `A` (`PACKING`), `B` (`RETURN`), nguồn nhận diện và nút bấm mở nhanh **Trình phát & Cắt ghép Video**.
     - Phân trang chuẩn (`Tổng số hàng: N | < 1 > | 10/Trang, 20/Trang, 50/Trang`).
   - **Tab 2 — Video YouTube Live (`Live Videos`)**:
     - Danh sách livestream đã đồng bộ (Thumbnail, tiêu đề, ngày quay, thời lượng, chế độ `PRIVATE`/`UNLISTED`/`PUBLIC`, số đơn đã nhận diện, trạng thái OCR).
     - Click vào dòng/nút mở **Popup Video (`VideoDetailPopupModal`)**: trình phát YouTube nhúng + đường dẫn trực tiếp, **Tìm kiếm đơn hàng trực tiếp trong video này** có **bộ chọn nhanh Sàn thương mại (`Tất cả` / `Shopee` / `TikTok Shop` / `Nội bộ`)** để lọc tức thì và định hướng AI Vision 2 bước tìm nhanh & chuẩn hơn (`Bước 1: Nhận bill` → `Bước 2: Dán bill lên Box / Bao bì` xác nhận thao tác cuối, kèm ảnh chụp đối chứng B1 & B2, tự tua đúng mốc và 1 chạm **Cắt & Tải MP4**), nút **Nạp file `cookies.txt` 1 chạm** cho video Riêng tư, thanh **Cắt & Tải clip MP4 tùy chọn**, và danh sách mốc mã vận đơn trong video. *(Các nút Quét mã vạch chấm mốc & khung Đánh dấu nhanh thủ công hiện đang ở trạng thái tạm tắt `disabled` theo luồng ưu tiên tìm AI.)*
   - **Tab 3 — Kho Clip Cắt Ghép (`Saved Clips`)**:
     - Danh sách các đoạn cắt đơn (`SINGLE`) và video ghép đối chiếu (`STITCHED: Gói + Trả`).
     - Nút **Phát ghép ngay**, **Xuất MP4 (`ffmpeg`)**, **Tải MP4** (khi đã xuất xong) và **Xóa**.
   - **Tab 4 — Thống kê Tần suất (`Frequency Analytics`)**:
     - Biểu đồ cột tần suất video & lượt đóng gói/trả hàng theo ngày, phân bổ theo sàn TikTok/Shopee, phân bổ nguồn nhận diện và Top video nhiều đơn nhất.
4. **Hỗ trợ Đa ngôn ngữ, Thông báo, Tái sử dụng Component & Giao diện**:
   - 100% nhãn, nút bấm, trạng thái, thông báo và lỗi API hỗ trợ **Song ngữ `VI / EN`** và **Sáng / Tối (`Light / Dark Mode`)**.
   - **Hệ thống thông báo 2 lớp (Chuông Thông Báo + Toast tức thì)**:
     - Mọi thao tác nghiệp vụ video (đồng bộ livestream, thêm video, nạp `cookies.txt`, hoàn tất quét AI 2 bước, đánh dấu/cập nhật/xóa mốc đơn hàng, tạo/xuất/xóa clip MP4) đều ghi nhận vào **Trung tâm Thông báo (`ORDER_VIDEOS`)** và có công tắc bật/tắt `CREATE / UPDATE / DELETE` trong **Cài đặt thông báo**.
     - Phản hồi **Toast tức thì** cho từng hành động trên Popup Video: tua trình phát (`Play Segment`), đang cắt & xuất MP4 (`loading → success`), tải file MP4, hủy quét, báo lỗi quét AI nền (`FAILED`) và tóm tắt kết quả 2 bước.
   - Chuẩn hóa toàn bộ trường chọn mốc thời gian (`Từ phút`, `Đến phút`, `Mốc thời gian`) dùng component dùng chung **`RHFTimeDurationInput`** (`apps/dashboard/src/components/ui/time-duration-input.tsx`, re-export từ `rhf-fields.tsx`) tích hợp `react-hook-form`: hỗ trợ nhập tay linh hoạt (`1:30`, `1.30`, `90`), phím mũi tên `↑/↓` (`±1s`, giữ `Shift ±10s`) và Popover kéo thanh trượt timeline + tăng giảm Giờ/Phút/Giây + nút nhảy nhanh (`-30s/-10s/-5s/+5s/+10s/+30s/+1m/+5m`).

