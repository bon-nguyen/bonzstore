# BonzStore Monorepo — Agent Orchestration & Consistency Guide

Đây là tệp điều phối trung tâm (**Master Router**) của hệ thống **BonzStore Monorepo** (`apps/api`, `apps/dashboard`, `apps/web`). Mọi AI Agent khi thao tác trên dự án này đều phải tuân theo luồng móc nối dưới đây.

---

## 1. Thứ Tự Bắt Buộc Trước Khi Thực Thi Mọi Yêu Cầu

1. **Áp dụng cơ cấu đội ngũ & tính thống nhất**: Tuân thủ [`.agents/rules/team-roles-and-consistency.md`](.agents/rules/team-roles-and-consistency.md) theo đủ 3 pha:
   - **Pha 1 (PM / BA / UI-UX)**: Đọc mục lục đặc tả [`.feature/docs.md`](.feature/docs.md) và file đặc tả liên quan; làm rõ luồng nghiệp vụ, RBAC, dữ liệu vào/ra, trạng thái UI & bản dịch `VI / EN` trước khi sửa code.
   - **Pha 2 (Backend Tech Lead / Frontend / Mobile / DevOps)**: Kiểm tra mã hiện có để tái sử dụng trước khi tạo mới; giữ đồng nhất API Contract, Prisma Schema, RBAC constants và Design System.
   - **Pha 3 (QC / Tester)**: Chạy kiểm chứng biên dịch/lint/test khả dụng, kiểm tra parity khóa dịch `vi.ts`/`en.ts`, kiểm tra phân quyền RBAC 4 vai trò và cập nhật lại tài liệu `.feature/` đồng bộ với code.
2. **Không bao giờ bỏ qua nguồn chân lý (SSOT)**:
   - Đặc tả tính năng: `.feature/docs.md`, `.feature/dashboard/*.md`, `.feature/api/*.md`.
   - Hằng số RBAC đồng bộ 1-1: `apps/api/src/common/constants/rbac.constants.ts` ↔ `apps/dashboard/src/constants/rbac.constants.ts`.
   - Quy tắc AI sản phẩm TikTok Shop: `.agents/rules/tiktok-product-ai-rules.md`.

---

## 2. Bản Đồ Móc Nối Thư Mục → Tài Liệu → Skills

Khi làm việc ở phạm vi nào, Agent **bắt buộc** kích hoạt đúng tập tài liệu và skill tương ứng:

| Phạm vi thao tác | Rule cục bộ | Tài liệu `.feature/` | Skills cần kích hoạt (`.agents/skills/`) |
| :--- | :--- | :--- | :--- |
| **Tính năng mới End-to-End** | File này + `team-roles-and-consistency.md` | `.feature/docs.md` | `feature-delivery-pipeline`, `project-architecture` |
| **Backend (`apps/api/`)** | [`apps/api/AGENTS.md`](apps/api/AGENTS.md) | `.feature/api/*.md` | `nestjs-best-practices`, `project-architecture` |
| **Admin Dashboard (`apps/dashboard/`)** | [`apps/dashboard/AGENTS.md`](apps/dashboard/AGENTS.md) | `.feature/dashboard/*.md` | `frontend-component-guidelines`, `css-component-guidelines`, `vercel-react-best-practices`, `vercel-composition-patterns`, `web-design-guidelines` |
| **Web Storefront (`apps/web/`)** | [`apps/web/AGENTS.md`](apps/web/AGENTS.md) | `.feature/api/*.md` | `vercel-react-best-practices`, `vercel-composition-patterns`, `web-design-guidelines` |
| **Docker / CI-CD / Deploy** | `team-roles-and-consistency.md` | `README.md` | `docker-deployment`, `project-architecture` |

---

## 3. Các Luật Cứng Bắt Buộc Toàn Hệ Thống (Non-Negotiable)

1. **Luôn có Translate (`VI / EN` 100%)**: Cấm hardcode text hiển thị trong `apps/dashboard`. Mọi khóa dịch mới phải thêm đồng bộ ở cả `vi.ts` & `en.ts`, mọi lỗi Backend mới phải có rule dịch trong `BACKEND_ERROR_MAP_EN`.
2. **Bảo mật & Chống tấn công mạng**: Không để lộ tài khoản/mật khẩu mẫu trên **Production** (nếu có nút tài khoản mẫu RBAC Seed cho máy Dev bắt buộc bọc bằng `import.meta.env.DEV` để tự loại bỏ khi build Production); mọi endpoint quản trị phải được bảo vệ bởi chuỗi 3 Guard (`JwtAuthGuard`, `RolesGuard`, `PermissionsGuard`) và DTO validation.
3. **Không Fake Data thao tác & Quản lý Key qua file `.env` theo môi trường**: Cấm tạo dữ liệu giả / chế độ sandbox mock cho dữ liệu nghiệp vụ & tích hợp API ngoài. Mọi khóa tích hợp (YouTube OAuth, sàn TMĐT...) dùng **1 bộ tên biến chuẩn duy nhất** và tách theo **file môi trường** (Dev: `.env.example` → `.env` local; Production: `.env.production.example` → `.env` khi deploy).
4. **Đồng bộ Tài liệu `.feature/`**: Thay đổi endpoint, DTO, phân quyền hoặc hành vi màn hình bắt buộc cập nhật file `.feature/` tương ứng trong cùng lượt thay đổi.
5. **Kiểm soát tự động**: Hệ thống có sẵn hook kiểm tra tự động tại `.agents/hooks.json` (`verify-consistency.js`) chạy ở bước kết thúc lượt để bắt lỗi lệch khóa dịch `vi.ts`/`en.ts` và lỗi lộ thông tin đăng nhập mẫu.

