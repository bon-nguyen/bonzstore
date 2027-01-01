---
name: feature-delivery-pipeline
description: >-
  End-to-end feature delivery playbook for BonzStore Monorepo connecting PM/PO,
  BA (.feature specs), UI/UX (Design System & VI/EN i18n), Backend Tech Lead
  (NestJS/Prisma/RBAC/Security), Frontend/Mobile (React/Next.js), QC/Tester, and
  DevOps. Use whenever building a new feature, refactoring an existing flow
  across API and Dashboard/Web, or auditing cross-app consistency.
---

# BonzStore Feature Delivery Pipeline (End-to-End Orchestration)

Sử dụng quy trình 5 giai đoạn dưới đây để đảm bảo mọi vai trò, rule, skill và tài liệu `.feature/` luôn móc nối chặt chẽ với nhau trên toàn hệ thống BonzStore.

---

## Giai đoạn 1: Định hướng & Đặc tả (PM / PO + BA)

1. Đọc mục lục [`.feature/docs.md`](../../../.feature/docs.md) và file đặc tả liên quan trong `.feature/dashboard/` và `.feature/api/`.
2. Xác định rõ trước khi viết code:
   - Mục tiêu nghiệp vụ, phạm vi màn hình/endpoint bị ảnh hưởng.
   - Luồng chính (happy path), điều kiện rẽ nhánh, dữ liệu đầu vào/ra, và các trường hợp biên (edge cases).
   - Quyền RBAC bắt buộc trong `ROLES` & `PERMISSIONS` (`SUPER_ADMIN`, `STORE_MANAGER`, `STAFF`, `CUSTOMER`).
   - Yêu cầu bảo mật (rate limit, validation, chống XSS/brute-force nếu liên quan Auth/dữ liệu nhạy cảm).
3. Nếu yêu cầu còn mơ hồ ở điểm nghiệp vụ quan trọng, hỏi làm rõ trước thay vì đoán.

---

## Giai đoạn 2: Thiết kế Giao diện & Đa Ngôn Ngữ (UI/UX)

1. Đối chiếu skill `css-component-guidelines`, `frontend-component-guidelines` và `web-design-guidelines`.
2. Kiểm tra component sẵn có trong `apps/dashboard/src/components/ui/`, `apps/dashboard/src/features/shared/` hoặc `apps/web/src/components/` để **tái sử dụng trước khi tạo mới**.
3. Chốt đầy đủ:
   - 4 trạng thái UI: `Loading`, `Empty`, `Error`, `Success`.
   - Hiển thị chuẩn ở cả **Light Mode & Dark Mode** (dùng CSS tokens).
   - Responsive từ **Mobile đến Desktop**.
   - Danh sách khóa dịch mới cho cả `vi.ts` và `en.ts` (100% không hardcode text).

---

## Giai đoạn 3: Triển khai Kỹ thuật (Backend Tech Lead + Frontend / Mobile)

### 3A. Backend (`apps/api`) — Tham chiếu `apps/api/AGENTS.md` + `nestjs-best-practices`
1. Cập nhật `apps/api/prisma/schema.prisma` (nếu có thay đổi DB) & hằng số RBAC nếu có quyền mới.
2. Tạo/cập nhật DTO với `class-validator` (`@MaxLength`, `@IsString`, `@IsEmail`...) và Swagger `@ApiProperty` (không để lộ mật khẩu thật).
3. Implement Service & Controller theo chuẩn module, bảo vệ bằng `JwtAuthGuard`, `RolesGuard`, `PermissionsGuard`, giữ đúng định dạng phản hồi phân trang `{ data, meta }` và lỗi `AllExceptionsFilter`.

### 3B. Frontend (`apps/dashboard` / `apps/web`) — Tham chiếu `apps/dashboard/AGENTS.md` / `apps/web/AGENTS.md`
1. Đồng bộ hằng số RBAC (`rbac.constants.ts`) nếu có quyền mới.
2. Cập nhật TypeScript types (`src/api/types/`) → API endpoints (`src/api/endpoints/`) → React Query hooks (`src/features/*/hooks/`) → UI Components (`src/features/*/components/`) → Page/Route (`src/pages/`).
3. **Bắt buộc Translate (`VI / EN`)**:
   - Cập nhật đồng thời `apps/dashboard/src/features/i18n/locales/vi.ts` và `en.ts`.
   - Bổ sung mapping dịch lỗi Backend mới vào `BACKEND_ERROR_MAP_EN` (`en.ts`).
   - Đảm bảo không đưa tài khoản/mật khẩu mẫu hay đăng nhập nhanh vào mã nguồn Frontend.

---

## Giai đoạn 4: Đồng Bộ Tài Liệu (SSOT Sync)

1. Cập nhật đặc tả màn hình tại `.feature/dashboard/*.md` và đặc tả API tại `.feature/api/*.md`.
2. Nếu thêm trang mới hoặc module mới, cập nhật thêm mục lục tại `.feature/docs.md`.

---

## Giai đoạn 5: Kiểm Soát Chất Lượng & Vận Hành (QC / Tester + DevOps)

1. Chạy script kiểm tra tự động:
   ```bash
   node .agents/scripts/verify-consistency.js --cli
   ```
2. Chạy biên dịch/kiểm tra lỗi kiểu:
   - Dashboard: `yarn --cwd apps/dashboard build` (`tsc -b && vite build`)
   - API: `yarn --cwd apps/api build` (hoặc `nest build` nếu local API đang khóa DLL Prisma)
3. Đối chiếu checklist Definition of Done trong `.agents/rules/team-roles-and-consistency.md`:
   - [ ] Khớp đặc tả `.feature/` và đã cập nhật tài liệu đồng bộ.
   - [ ] `vi.ts` và `en.ts` khớp 100% khóa dịch; lỗi API mới đã có trong `BACKEND_ERROR_MAP_EN`.
   - [ ] Không có mật khẩu cứng / đăng nhập nhanh / lỗi bảo mật cơ bản.
   - [ ] Đủ phân quyền RBAC ở cả Backend Guards và Frontend Page/Action Access.
   - [ ] Không vỡ Docker build hoặc thiếu biến môi trường.

