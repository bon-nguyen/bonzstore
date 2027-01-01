# Trang Đăng Nhập Quản Trị — `LoginPage` (`/login`)

> **Route**: `/login`
> **Files liên quan**:
> - Page: [`apps/dashboard/src/pages/LoginPage.tsx`](file:///c:/Users/Admin/Desktop/bonzstore/apps/dashboard/src/pages/LoginPage.tsx)
> - Form Component: [`apps/dashboard/src/features/auth/components/AdminLoginForm.tsx`](file:///c:/Users/Admin/Desktop/bonzstore/apps/dashboard/src/features/auth/components/AdminLoginForm.tsx)
> - API Hook: [`apps/dashboard/src/features/auth/hooks/useAuth.ts`](file:///c:/Users/Admin/Desktop/bonzstore/apps/dashboard/src/features/auth/hooks/useAuth.ts)
> - API Endpoint tương ứng: `POST /api/auth/admin/login`, `GET /api/auth/captcha`, `GET /api/auth/login-security-status` (Xem [`.feature/api/01-auth-api.md`](../api/01-auth-api.md))

---

## 1. Mục Đích & Quy Tắc Nghiệp Vụ Bảo Mật

1. **Cổng đăng nhập dành riêng cho nhân sự nội bộ**:
   - Chỉ cho phép **Admin** (`SUPER_ADMIN`, `STORE_MANAGER`) và **Nhân viên** (`STAFF`) có cờ `isAdminPanel = true` hoặc có quyền `dashboard.view`.
2. **Chặn hoàn toàn Khách hàng (`CUSTOMER`)**:
   - Tài khoản Khách hàng dù đúng mật khẩu vẫn bị API chặn với lỗi `403 Forbidden`: *"Tài khoản này không có quyền truy cập vào trang Quản trị (Admin Dashboard)"*.
3. **Chặn tài khoản bị khóa (`LOCKED` / `INACTIVE`)**:
   - Nếu nhân viên nghỉ việc hoặc bị Admin khóa tài khoản (`status = LOCKED` hoặc `INACTIVE`), hệ thống từ chối đăng nhập ngay lập tức.
4. **Kiểm soát tài khoản mẫu & không gợi ý mật khẩu ở Production**:
   - **Ô nhập mặc định luôn trống**: Không điền sẵn (prefill) email hay mật khẩu, vô hiệu hóa autofill trình duyệt (`autoComplete="off"` / `new-password`, `data-lpignore="true"`, `data-1p-ignore="true"`), và tự động xóa trắng ô mật khẩu sau mỗi lần đăng nhập thất bại.
   - **Chỉ hiển thị 4 nút tài khoản mẫu RBAC Seed khi chạy Development (`import.meta.env.DEV`)**: `1. Super Admin`, `2. Store Manager`, `3. Nhân viên (Staff)`, `4. Khách hàng (Chặn 403)` gắn nhãn `DEV ONLY` để kiểm thử nhanh 4 vai trò; khi build Production (`vite build`), toàn bộ khối này tự động bị loại bỏ khỏi bundle.
   - **Dữ liệu thao tác nghiệp vụ** (YouTube Live, Video Gói/Trả, Đơn hàng...) tuyệt đối **không dùng fake data**.
5. **CAPTCHA thích ứng khi đăng nhập sai nhiều lần**:
   - Từ **lần đăng nhập thất bại thứ 3 trở đi** (trong cửa sổ 15 phút), hệ thống bắt buộc hiển thị khối **Xác thực bảo mật (CAPTCHA)** được sinh và kiểm chứng hoàn toàn phía Server (`GET /api/auth/captcha`).
   - Mã CAPTCHA là ảnh **SVG Base64** (hiển thị qua `<img src="data:image/svg+xml;base64,...">`, không dùng `dangerouslySetInnerHTML`), dùng **1 lần duy nhất**, có thời hạn **3 phút**, gắn theo IP và cho phép bấm **Đổi mã**.
   - Khi tải lại trang (`F5`), giao diện gọi `GET /api/auth/login-security-status` để giữ nguyên trạng thái yêu cầu CAPTCHA hoặc đồng hồ khóa theo IP.
6. **Phòng chống tấn công mạng đa tầng (Cyber-Attack Defenses)**:
   - **Chống Brute-Force & Credential Stuffing**: Khóa tạm thời **15 phút** (`429 Too Many Requests` + đồng hồ đếm ngược `MM:SS`) sau **5 lần sai / IP** (hoặc **8 lần sai / Email**), kết hợp độ trễ tăng dần (Progressive Delay) ở Backend và cooldown chống spam submit (`2s`) ở Frontend.
   - **Chống DDoS / Spam Request (Rate Limiting)**: Giới hạn tốc độ gửi yêu cầu đăng nhập và tạo CAPTCHA theo IP (sliding window).
   - **Chống dò tài khoản & Timing Attack**: Luôn so sánh bcrypt thời gian hằng số kể cả khi email không tồn tại và trả về thông báo lỗi chung.
   - **Bẫy Bot tự động (Honeypot)**: Trường ẩn `website` trên form giúp phát hiện và từ chối bot điền form tự động.
   - **Chống XSS, Clickjacking & Cache rò rỉ**: Bật `Helmet` (`X-Frame-Options: DENY`, `CSP`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`), `Cache-Control: no-store` cho mọi API xác thực, giới hạn kích thước body (`100kb`) và giới hạn độ dài mật khẩu (`128` ký tự chống bcrypt DoS).
7. **Lưu phiên đăng nhập trượt 7 ngày (7-Day Sliding Session)**:
   - Khi đăng nhập thành công, Dashboard lưu `accessToken`, `refreshToken`, `sessionExpiresAt` (`+7 ngày`) và mốc hoạt động `lastActiveAt` trong `localStorage`.
   - Khi người dùng truy cập liên tục trong vòng **7 ngày**, hệ thống tự động gia hạn phiên trượt (`POST /api/auth/refresh` cơ chế Single-Flight chống trùng lặp) mỗi khi `accessToken` hết hạn (`401`) hoặc chủ động sau mỗi `12 giờ` hoạt động — người dùng không cần nhập lại mật khẩu.
   - Chỉ khi **ngừng truy cập / không hoạt động quá 7 ngày liên tục**, phiên hết hạn và hệ thống tự động xóa token, yêu cầu nhập lại mật khẩu tại `/login`.

---

## 2. Các Thành Phần Giao Diện (UI Elements)

1. **Header cổng Quản trị**:
   - Biểu tượng khiên bảo mật (`ShieldCheck`), nhãn `BonzStore Admin Portal`, tiêu đề `Đăng nhập Quản trị viên`, kèm nút chuyển đổi **Song ngữ `VI / EN`** và **Sáng / Tối (`ThemeToggle`)**.
2. **Khu vực cảnh báo trạng thái bảo mật**:
   - **Banner Khóa tạm thời (màu đỏ `rose`)**: Hiển thị khi vượt ngưỡng thử sai kèm bộ đếm ngược `MM:SS` và vô hiệu hóa toàn bộ form.
   - **Banner Lỗi xác thực (`AlertCircle`, màu đỏ `rose`)**: Hiển thị thông báo lỗi trả về từ Backend (đã dịch `VI / EN`).
   - **Banner Cảnh báo số lần thử còn lại (màu vàng `amber`)**: Nhắc người dùng biết còn bao nhiêu lần thử trước khi bị khóa tạm thời.
3. **Form đăng nhập an toàn**:
   - Ô nhập `Email Quản trị / Nhân viên` (trống mặc định, không gợi ý tài khoản thật, tối đa 128 ký tự).
   - Ô nhập `Mật khẩu` (trống mặc định, không autofill/gợi ý, có nút con mắt **Hiện / Ẩn mật khẩu**, tối đa 128 ký tự).
   - Trường ẩn Honeypot (`website`, ẩn khỏi người dùng thật và screen reader).
   - **Khối CAPTCHA bảo mật** *(tự động xuất hiện sau >= 3 lần sai)*: Ảnh SVG CAPTCHA, nút **Đổi mã (`RefreshCw`)** và ô nhập 5 ký tự viết hoa.
   - Nút submit **`Đăng nhập vào Dashboard`** (tự động disable khi đang gửi, đang cooldown chống spam hoặc đang bị khóa tạm thời).
4. **Footer trạng thái bảo vệ**:
   - Hiển thị 3 badge tóm tắt lớp bảo mật đang kích hoạt (`RBAC 3 tầng`, `Chống Brute-Force & Rate Limit`, `CAPTCHA tự động`) và ghi chú vô hiệu hóa đăng nhập nhanh / gợi ý mật khẩu.

---

## 3. Luồng Xử Lý Dữ Liệu (Data Flow)

```text
Mở trang /login
       │
       ├──► GET /api/auth/login-security-status
       │      └── Nếu IP đang yêu cầu CAPTCHA / bị khóa -> hiển thị ngay trên UI
       │
Người dùng nhập Email + Password (+ CAPTCHA nếu đang yêu cầu)
       │
       ▼
Gọi mutation useAdminLogin() ---> POST /api/auth/admin/login
       │
       ├── Thất bại (400 / 401 / 403 / 429):
       │      1. Xóa trắng ô Password & ô CAPTCHA
       │      2. Hiển thị thông báo lỗi + số lần thử còn lại
       │      3. Nếu `security.requiresCaptcha === true` -> gọi GET /api/auth/captcha tải mã mới
       │      4. Nếu `security.lockoutRemainingSeconds > 0` -> khóa form & chạy bộ đếm ngược
       │      5. Áp dụng cooldown ngắn chống bấm gửi liên tục
       │
       └── Thành công (200 OK):
              1. Backend xóa bộ đếm sai theo IP & Email
              2. Lưu accessToken ('bonzstore_admin_token') & refreshToken ('bonzstore_admin_refresh_token')
              3. Cập nhật state `user` (kèm `role` & `permissions[]`) vào AuthContext
              4. Redirect sang trang Tổng quan `/`
```
