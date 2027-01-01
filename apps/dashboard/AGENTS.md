# Admin Dashboard Rules (`apps/dashboard`)

Áp dụng cho mọi thay đổi trong `apps/dashboard` (Vite + React + TypeScript + TailwindCSS + TanStack React Query).

## Bắt Buộc Trước & Trong Khi Code

1. **Tham chiếu tài liệu & skill**:
   - Đọc [`.feature/dashboard/00-overview-navigation.md`](../../.feature/dashboard/00-overview-navigation.md) và file đặc tả trang tương ứng trong `.feature/dashboard/`.
   - Kích hoạt `frontend-component-guidelines`, `css-component-guidelines`, `vercel-react-best-practices`, `vercel-composition-patterns`.
2. **Tái sử dụng trước khi tạo mới**:
   - Luôn kiểm tra `src/components/ui/` (`Button`, `Input`, `FormField`, `Pagination`, `Dialog`...), `src/features/shared/` và các class chuẩn trong `src/index.css` (`stat-card`, `action-btn-primary`, `page-header`, `section-container`, `status-badge`, `input-field`...).
   - Tách lớp chuẩn: `src/api/endpoints/` → `src/features/[feature]/hooks/` → `src/features/[feature]/components/` → `src/pages/`. Không gọi `axios`/`fetch` trực tiếp trong component UI.
3. **Luật Cứng Translate (`VI / EN` 100%)**:
   - **Cấm tuyệt đối** hardcode chuỗi hiển thị trong JSX/TSX (label, placeholder, nút, tooltip, `aria-label`, toast, empty/error text). Luôn dùng `useI18n()` / `t('...')`.
   - Mọi key mới phải thêm **đồng thời** vào cả `src/features/i18n/locales/vi.ts` và `src/features/i18n/locales/en.ts` (khớp 100% số lượng key).
   - Mọi lỗi API mới phải có rule dịch trong `BACKEND_ERROR_MAP_EN` (`en.ts`).
   - Giữ sẵn `LanguageToggle` và `ThemeToggle` hoạt động tốt ở cả Light & Dark Mode.
4. **Chuẩn Trang Danh Sách, RBAC & Bảo Mật Client**:
   - Tìm kiếm có Debounce `400ms`; phân trang chuẩn `Tổng số hàng: N | < 1 2 ... > | 10/Trang, 20/Trang, 50/Trang` đồng bộ URL query params.
   - Đủ 4 trạng thái UI: `Loading`, `Empty`, `Error`, `Success`.
   - Đồng bộ 2 lớp RBAC (Page Access + Action Access) từ `src/constants/rbac.constants.ts`.
   - **Cấm** đưa `DEMO_ACCOUNTS`, nút đăng nhập nhanh, mật khẩu mẫu cứng hoặc `dangerouslySetInnerHTML` không an toàn vào mã nguồn Frontend.
5. **Bắt Buộc Sau Khi Sửa**:
   - Cập nhật tài liệu trang tương ứng trong `.feature/dashboard/*.md`.
   - Xác minh biên dịch (`yarn --cwd apps/dashboard build` / `tsc -b`).

