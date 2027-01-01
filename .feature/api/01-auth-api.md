# Đặc Tả API Xác Thực & Phiên Đăng Nhập — Module `Auth` (`/api/auth`)

> **Controller**: [`auth.controller.ts`](file:///c:/Users/Admin/Desktop/bonzstore/apps/api/src/modules/auth/auth.controller.ts)
> **Service**: [`auth.service.ts`](file:///c:/Users/Admin/Desktop/bonzstore/apps/api/src/modules/auth/auth.service.ts)
> **Security Service**: [`login-security.service.ts`](file:///c:/Users/Admin/Desktop/bonzstore/apps/api/src/modules/auth/login-security.service.ts)
> **Trang Dashboard sử dụng**: [`LoginPage` (`/login`)](../dashboard/01-login-page.md), [`AppHeader`](file:///c:/Users/Admin/Desktop/bonzstore/apps/dashboard/src/components/layout/AppHeader.tsx), [`AuthContext`](file:///c:/Users/Admin/Desktop/bonzstore/apps/dashboard/src/features/auth/context/AuthContext.tsx)

---

## Cơ Chế Phòng Chống Tấn Công Mạng Trên Module `Auth`

1. **Rate Limiting theo IP (Sliding Window)**:
   - Tối đa `15` yêu cầu/phút/IP cho `login` / `register` / `refresh`; tối đa `25` yêu cầu/phút/IP cho `captcha`. Vượt ngưỡng trả `429 Too Many Requests` kèm header `Retry-After`.
2. **Chống Brute-Force & Khóa Tạm Thời + Progressive Delay**:
   - Đếm số lần đăng nhập sai trong cửa sổ **15 phút** theo **IP** và theo **Email**.
   - Từ lần sai **thứ 3** trở đi: bắt buộc xác thực **CAPTCHA** (`requiresCaptcha: true`).
   - Đạt **5 lần sai / IP** hoặc **8 lần sai / Email**: khóa tạm thời **15 phút** (`code: 'LOGIN_LOCKED'`, HTTP `429`).
   - Chèn độ trễ tăng dần (`250ms`–`1200ms` + random jitter) sau mỗi lần sai để làm chậm công cụ dò mật khẩu tự động.
3. **CAPTCHA Xác Thực Phía Server (Single-Use, IP-Bound, TTL 3 phút)**:
   - Sinh mã ngẫu nhiên 5 ký tự bằng `crypto.randomBytes`, dựng ảnh SVG Base64, lưu hash SHA-256 trên server và so sánh hằng số thời gian (`timingSafeEqual`).
   - Xóa ngay thử thách sau 1 lần kiểm tra để chống **Replay Attack**.
4. **Chống Timing Attack & User Enumeration**:
   - Khi email không tồn tại, hệ thống vẫn chạy `bcrypt.compare` với hash giả (`DUMMY_PASSWORD_HASH`) để giữ thời gian phản hồi đồng nhất và trả thông báo lỗi chung.
5. **Bẫy Bot (Honeypot) & Chống DoS**:
   - Từ chối request nếu trường ẩn `website` có giá trị (`code: 'BOT_DETECTED'`).
   - Giới hạn độ dài email/mật khẩu tối đa `128` ký tự (chống bcrypt CPU DoS) và giới hạn body HTTP `100kb`.
6. **Bảo vệ Header & Phát hiện Đánh cắp Refresh Token**:
   - Gắn `Cache-Control: no-store, no-cache, must-revalidate, private`, `Pragma: no-cache`, cùng `Helmet` (`frameguard: deny`, `noSniff`, `referrerPolicy: no-referrer`, `CSP`).
   - Nếu một `refreshToken` đã bị thu hồi (`revoked = true`) bị gửi lại (dấu hiệu đánh cắp token), hệ thống tự động thu hồi **toàn bộ Refresh Token còn hiệu lực** của tài khoản đó và ghi log cảnh báo bảo mật.

---

## Danh Sách Endpoints

### 1. `GET /api/auth/captcha` — Tạo thử thách CAPTCHA
- **Quyền truy cập**: `@Public()` (có Rate Limit theo IP)
- **Response (`200 OK`)**:
  ```json
  {
    "captchaId": "uuid",
    "imageDataUrl": "data:image/svg+xml;base64,...",
    "expiresInSeconds": 180
  }
  ```

---

### 2. `GET /api/auth/login-security-status` — Kiểm tra trạng thái bảo vệ theo IP
- **Quyền truy cập**: `@Public()` *(chỉ kiểm tra theo IP, không nhận email để tránh dò tài khoản)*
- **Response (`200 OK`)**:
  ```json
  {
    "requiresCaptcha": false,
    "failedAttempts": 0,
    "maxAttempts": 5,
    "remainingAttempts": 5,
    "captchaThreshold": 3,
    "lockoutRemainingSeconds": 0
  }
  ```

---

### 3. `POST /api/auth/admin/login` — Đăng nhập Admin Dashboard
- **Quyền truy cập**: `@Public()`
- **Mục đích**: Xác thực tài khoản cho cổng **Admin Dashboard** (`apps/dashboard`).
- **Request Body (`LoginDto`)**:
  ```json
  {
    "email": "name@bonzstore.com",
    "password": "********",
    "captchaId": "optional-uuid-when-required",
    "captchaAnswer": "OPTIONAL-5-CHARS",
    "website": ""
  }
  ```
- **Quy tắc kiểm tra nghiêm ngặt theo thứ tự**:
  1. Kiểm tra Rate Limit theo IP → Honeypot (`website`) → Trạng thái khóa Brute-Force (`429`).
  2. Nếu `requiresCaptcha = true` → kiểm chứng `captchaId` & `captchaAnswer` 1 lần duy nhất (`400` nếu thiếu/sai/hết hạn).
  3. Kiểm tra email & mật khẩu bằng `bcrypt.compare` hằng số thời gian (`401` nếu sai, trả kèm `security` snapshot).
  4. Kiểm tra `user.status === 'ACTIVE'` (nếu `LOCKED` hoặc `INACTIVE` → trả về `403 Forbidden`).
  5. **Kiểm tra quyền vào Dashboard**: Bắt buộc `user.role.isAdminPanel === true` hoặc `user.role.code === 'SUPER_ADMIN'` hoặc có quyền `dashboard.view`.
  6. Nếu là tài khoản **Khách hàng (`CUSTOMER`)** → trả về `403 Forbidden`: *"Tài khoản này không có quyền truy cập vào trang Quản trị (Admin Dashboard)"*.
  7. Thành công → xóa bộ đếm sai và cấp cặp `accessToken` + `refreshToken`.
- **Response (`200 OK`)**:
  ```json
  {
    "accessToken": "eyJhbGciOiJIUzI1NiIs...",
    "refreshToken": "f47ac10b-58cc-4372-...",
    "expiresIn": "1d",
    "user": {
      "id": "uuid",
      "email": "name@bonzstore.com",
      "fullName": "BonzStore Super Admin",
      "status": "ACTIVE",
      "role": {
        "id": "uuid",
        "code": "SUPER_ADMIN",
        "name": "Super Admin",
        "isAdminPanel": true
      },
      "permissions": [
        "dashboard.view",
        "users.read",
        "users.create",
        "users.update",
        "users.delete",
        "roles.read",
        "roles.manage",
        "products.read",
        "products.manage",
        "orders.read",
        "orders.manage"
      ]
    }
  }
  ```

---

### 4. `GET /api/auth/me` — Lấy Hồ Sơ & Quyền Hiện Tại
- **Quyền truy cập**: Yêu cầu `Bearer <accessToken>`
- **Mục đích**: Được `AuthProvider` trên Dashboard gọi mỗi khi tải lại trang (F5) để đồng bộ lại trạng thái tài khoản, vai trò và danh sách `permissions` mới nhất từ Database.

---

### 5. `POST /api/auth/refresh` — Làm Mới Access Token & Gia Hạn Phiên Trượt 7 Ngày
- **Quyền truy cập**: `@Public()` (có Rate Limit theo IP)
- **Request Body**: `{ "refreshToken": "..." }`
- **Mục đích**: Thu hồi Refresh Token cũ (`revoked = true`), kiểm tra tài khoản còn `ACTIVE`, cập nhật `lastLoginAt` và cấp cặp `accessToken` + `refreshToken` mới kèm `sessionExpiresAt` (`+7 ngày`, cấu hình qua `SESSION_IDLE_DAYS`) và hồ sơ `user`. Nếu người dùng không hoạt động quá 7 ngày, token hết hạn và bắt buộc đăng nhập lại bằng mật khẩu. Tự động phát hiện và thu hồi toàn bộ phiên nếu token cũ bị tái sử dụng.

---

### 6. `POST /api/auth/logout` — Đăng Xuất
- **Quyền truy cập**: Yêu cầu `Bearer <accessToken>`
- **Mục đích**: Đánh dấu `revoked = true` cho Refresh Token trong bảng `refresh_tokens`.

---

### 7. `POST /api/auth/login` & `POST /api/auth/register` — Dành cho Web Storefront
- Dành cho khách hàng (`CUSTOMER`) đăng ký và đăng nhập trên `apps/web` (cổng `3000`), áp dụng chung Rate Limit và phòng chống Brute-Force/CAPTCHA.
