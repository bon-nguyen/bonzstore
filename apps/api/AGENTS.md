# Backend API Rules (`apps/api`)

Áp dụng cho mọi thay đổi trong `apps/api` (NestJS + Prisma + PostgreSQL + Redis).

## Bắt Buộc Trước & Trong Khi Code

1. **Tham chiếu tài liệu & skill**:
   - Đọc [`.feature/api/00-api-standard-and-guards.md`](../../.feature/api/00-api-standard-and-guards.md) và file đặc tả module tương ứng trong `.feature/api/`.
   - Kích hoạt skill `nestjs-best-practices` và `project-architecture`.
2. **Chuẩn Kiến trúc Module**:
   - Mỗi nghiệp vụ tổ chức theo cấu trúc: `[feature].module.ts`, `[feature].controller.ts`, `[feature].service.ts`, `dto/`.
   - Truy cập DB qua `PrismaService` (`this.prisma.client.*`), không khởi tạo `new PrismaClient()` rời rạc.
   - Đặt route tĩnh (ví dụ `@Get('stats')`) trước route động (`@Get(':id')`).
3. **Chuẩn Hợp đồng API & Dữ liệu**:
   - Danh sách phân trang trả `{ data, meta: { page, limit, total, totalPages, hasNextPage, hasPreviousPage } }` (được `TransformInterceptor` tự bọc `success: true`).
   - Lỗi đi qua `AllExceptionsFilter` (có thể đính kèm `code` và `security` metadata).
   - Mọi enum trạng thái viết **CHỮ HOA** (`ACTIVE`, `INACTIVE`, `LOCKED`...); khóa chính dùng **UUID**.
4. **Bảo mật & Phòng Chống Tấn Công Mạng**:
   - Mọi route mặc định đi qua 3 lớp Guard toàn cục: `JwtAuthGuard` → `RolesGuard` → `PermissionsGuard`. Chỉ gắn `@Public()` khi thực sự cần.
   - Validate mọi DTO bằng `class-validator` kèm giới hạn `@MaxLength(...)` hợp lý; không rò rỉ mật khẩu thật trong Swagger `@ApiProperty`.
   - Mọi thông báo lỗi tiếng Việt mới trả về client phải được đồng bộ rule dịch sang tiếng Anh tại `apps/dashboard/src/features/i18n/locales/en.ts` (`BACKEND_ERROR_MAP_EN`).
   - Đồng bộ hằng số `ROLES` & `PERMISSIONS` giữa `apps/api/src/common/constants/rbac.constants.ts` và `apps/dashboard/src/constants/rbac.constants.ts`.
5. **Bắt Buộc Sau Khi Sửa**:
   - Cập nhật tài liệu module tương ứng trong `.feature/api/*.md`.
   - Xác minh biên dịch (`nest build` hoặc `yarn --cwd apps/api build`).

