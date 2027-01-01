# Cơ Cấu Đội Ngũ, Quy Trình Phát Triển & Quy Tắc Thống Nhất Ứng Dụng (BonzStore)

File quy tắc này định nghĩa **cơ cấu 3 nhóm vai trò** trong vòng đời phát triển sản phẩm (**SDLC**) của **BonzStore Monorepo** (`apps/api`, `apps/dashboard`, `apps/web` và định hướng mở rộng Mobile App), đồng thời thiết lập **bộ tiêu chuẩn bắt buộc để toàn bộ ứng dụng luôn thống nhất** từ ý tưởng, đặc tả, thiết kế giao diện, kiến trúc mã nguồn, API đến kiểm thử và vận hành.

Mọi thành viên trong team và mọi AI Agent khi tham gia phát triển dự án đều phải tuân thủ quy tắc này.

---

## 1. Cơ Cấu 3 Nhóm Vai Trò Trong Dự Án

### 1.1 Nhóm Định hướng & Thiết kế (Trước khi code)

> **Nguyên tắc**: Không bắt đầu viết code khi chưa rõ mục tiêu sản phẩm, tài liệu đặc tả nghiệp vụ và thiết kế giao diện/trải nghiệm.

| Vai trò | Trách nhiệm cốt lõi | Đầu ra bắt buộc (Deliverables) trong BonzStore |
| :--- | :--- | :--- |
| **PM / PO**<br>*(Project Manager / Product Owner)* | Quyết định app sẽ xây dựng tính năng gì, sắp xếp thứ tự ưu tiên theo giá trị kinh doanh, kiểm soát phạm vi (scope), tiến độ và ngân sách. | - Backlog & độ ưu tiên tính năng (`P0 / P1 / P2`).<br>- Mục tiêu nghiệp vụ, phạm vi release và tiêu chí nghiệm thu (Acceptance Criteria). |
| **BA**<br>*(Business Analyst)* | Chuyển hóa ý tưởng từ PM/PO/lãnh đạo thành tài liệu đặc tả chi tiết: luồng nghiệp vụ (flow), điều kiện rẽ nhánh, phân quyền, dữ liệu đầu vào/đầu ra (Input/Output), các trường hợp biên (edge cases) để team Dev và QC làm việc đồng nhất, tránh hiểu nhầm. | - Tài liệu đặc tả cập nhật tại `.feature/` (`.feature/docs.md`, `.feature/dashboard/*.md`, `.feature/api/*.md`).<br>- Bảng phân quyền RBAC, trạng thái dữ liệu, thông báo lỗi và quy tắc nghiệp vụ rõ ràng. |
| **UI/UX Designer** | Thiết kế giao diện thẩm mỹ, hiện đại và tối ưu trải nghiệm người dùng (dễ nhìn, dễ bấm, dễ hiểu, nhất quán luồng thao tác). Tránh tình trạng Dev tự vẽ giao diện dẫn đến thô cứng, thiếu đồng bộ và khó sử dụng. | - Wireframe / Mockup cho đầy đủ trạng thái: **Default, Hover, Active, Loading, Empty, Error, Success**.<br>- Thiết kế đồng nhất **Desktop & Mobile**, **Sáng / Tối (Light / Dark)** và **Song ngữ (`VI / EN`)** dựa trên Design System hiện có. |

---

### 1.2 Nhóm Kỹ thuật & Phát triển (Trong khi code)

> **Nguyên tắc**: Code sạch, tái sử dụng, bám sát tài liệu BA & thiết kế UI/UX, tuân thủ tuyệt đối kiến trúc Monorepo và bộ skills trong `.agents/skills/`.

| Vai trò | Trách nhiệm cốt lõi | Phạm vi & Tiêu chuẩn kỹ thuật tại BonzStore |
| :--- | :--- | :--- |
| **Frontend / Mobile Developer** | Phát triển toàn bộ phần giao diện và tương tác người dùng trực tiếp: Admin Dashboard, Web Storefront và ứng dụng Mobile (iOS/Android hoặc Flutter/React Native khi mở rộng). | - **`apps/dashboard`**: Vite + React + TypeScript + TailwindCSS + TanStack React Query + React Hook Form + Zod.<br>- **`apps/web`**: Next.js (App Router) + React + TailwindCSS + TanStack React Query.<br>- **Mobile (mở rộng)**: Dùng chung API Contract, luồng nghiệp vụ và ngôn ngữ thiết kế với Web.<br>- Tuân thủ `.agents/skills/frontend-component-guidelines`, `css-component-guidelines`, `vercel-react-best-practices`, `vercel-composition-patterns`, `web-design-guidelines`. |
| **Backend Developer**<br>*(Gộp chung thành 1 **Team Backend**, trong đó có **1 Senior Tech Lead**)* | Xử lý toàn bộ logic nghiệp vụ ngầm, thiết kế cơ sở dữ liệu (Database), bảo mật, phân quyền, thanh toán và xây dựng API chuẩn cho Frontend/Mobile gọi.<br>- **Senior Tech Lead Backend**: Định hướng kiến trúc tổng thể, review thiết kế DB/API Contract, kiểm soát hiệu năng, bảo mật và chất lượng code của cả team Backend (không tách rời thành 2 nhóm riêng biệt). | - **`apps/api`**: NestJS + Prisma + PostgreSQL + Redis.<br>- Bảo mật bằng 3 lớp Guard toàn cục (`JwtAuthGuard`, `RolesGuard`, `PermissionsGuard`), validation bằng `class-validator`, tài liệu API qua Swagger (`/api/docs`).<br>- Tuân thủ `.agents/skills/project-architecture` và `.agents/skills/nestjs-best-practices`. |
| **DevOps / Cloud Engineer** | Quản lý hạ tầng server, tên miền (domain), chứng chỉ SSL, tự động hóa build/test/deploy (**CI/CD**), quản lý biến môi trường/secrets, tối ưu chi phí máy chủ và đảm bảo hệ thống chịu tải ổn định khi lượng người dùng tăng cao. | - **Docker & Docker Compose** (`docker-compose.yml`, `docker-compose.prod.yml`), Turborepo build pipeline, GitHub Actions (`.github/workflows/`).<br>- Giám sát log, healthcheck, backup DB và tối ưu tài nguyên.<br>- Tuân thủ `.agents/skills/docker-deployment`. |

---

### 1.3 Nhóm Kiểm soát chất lượng (Sau khi code)

> **Nguyên tắc**: Không phát hành tính năng khi chưa đối chiếu đúng đặc tả BA và chưa kiểm thử đa thiết bị/đa quyền hạn.

| Vai trò | Trách nhiệm cốt lõi | Phạm vi kiểm thử bắt buộc tại BonzStore |
| :--- | :--- | :--- |
| **QC / Tester** | Kiểm thử toàn diện để phát hiện lỗi (bug) trước khi đến tay người dùng; đối chiếu hành vi thực tế khớp 100% với tài liệu BA đã viết; đảm bảo ứng dụng ổn định, không văng (crash) và hiển thị đúng trên nhiều trình duyệt, kích thước màn hình và các dòng điện thoại khác nhau. | - **Functional & BA Spec Test**: Happy path, edge cases, validate form, thông báo lỗi.<br>- **RBAC Security Test**: Kiểm tra đủ 4 vai trò (`SUPER_ADMIN`, `STORE_MANAGER`, `STAFF`, `CUSTOMER`) cả ở giao diện lẫn API trực tiếp.<br>- **Cross-device & Compatibility Test**: Desktop, Tablet, Mobile (iOS/Android), Light/Dark mode, `VI / EN`.<br>- **Regression & Build Gate**: Lint, typecheck, build, test tự động không lỗi và không làm hỏng tính năng cũ. |

---

## 2. Quy Trình Phối Hợp & Bàn Giao Chuẩn (End-to-End Pipeline)

Mọi tính năng mới hoặc nâng cấp lớn phải đi qua đúng luồng bàn giao một chiều rõ ràng (khi phát hiện sai lệch ở bước sau, quay lại cập nhật đúng nguồn ở bước trước thay vì tự ý "vá" cục bộ):

```text
[1. PM / PO] Chốt mục tiêu, phạm vi & thứ tự ưu tiên
      │
      ▼
[2. BA] Viết/cập nhật đặc tả chi tiết trong `.feature/` (Flow, RBAC, Input/Output, Edge cases)
      │
      ▼
[3. UI/UX Designer] Thiết kế màn hình & trạng thái UI theo Design System thống nhất
      │
      ▼
[4. Backend Team (Tech Lead duyệt)] Chốt Prisma Schema + API Contract (Swagger) + Guards
      │
      ▼
[5. Frontend / Mobile Dev] Triển khai UI, tái sử dụng component & tích hợp đúng API Contract
      │
      ▼
[6. QC / Tester] Nghiệm thu đối chiếu tài liệu BA, test RBAC, test đa thiết bị & chống crash
      │
      ▼
[7. DevOps / Cloud] Chạy CI/CD, kiểm tra môi trường, deploy & giám sát vận hành
```

---

## 3. Bộ Quy Tắc Bắt Buộc Để App Luôn Thống Nhất

Để tránh tình trạng mỗi màn hình một kiểu, mỗi API một định dạng, hoặc Web/Dashboard/Mobile lệch nghiệp vụ nhau, toàn bộ dự án phải tuân thủ **6 trụ cột thống nhất** sau:

### 3.1 Thống nhất Nguồn Chân Lý Duy Nhất (Single Source of Truth — SSOT)
- **Tài liệu nghiệp vụ**: Mọi quy tắc nghiệp vụ, luồng màn hình và đặc tả API đều tập trung tại `.feature/` (mục lục tại `.feature/docs.md`). Khi nghiệp vụ đổi, **BA/Dev phải cập nhật `.feature/` đồng thời với code**.
- **Hằng số RBAC**: Danh sách vai trò và mã quyền chỉ được định nghĩa tập trung tại `apps/api/src/common/constants/rbac.constants.ts` (Backend) và đồng bộ 1-1 với `apps/dashboard/src/constants/rbac.constants.ts` (Frontend). Không hardcode chuỗi role/permission rải rác.
- **Quy tắc chuyên biệt**: Mọi logic AI nội dung sản phẩm tuân thủ `.agents/rules/tiktok-product-ai-rules.md`.

### 3.2 Thống nhất Hợp đồng API & Dữ liệu (API Contract & Data Consistency)
- **Định dạng phản hồi chuẩn**:
  - Danh sách phân trang luôn trả về `{ success: true, data: [...], meta: { page, limit, total, totalPages, hasNextPage, hasPreviousPage } }`.
  - Lỗi luôn đi qua `AllExceptionsFilter` với cấu trúc thống nhất `{ success: false, statusCode, timestamp, path, message }`.
- **Tham số truy vấn danh sách thống nhất**: Dùng chung `page`, `limit`, `sortBy`, `sortOrder` (`asc` | `desc`), `search` trên toàn hệ thống.
- **Chuẩn dữ liệu**:
  - Khóa chính mặc định dùng **UUID**.
  - Mọi giá trị `enum` trạng thái trong Database & API luôn viết **CHỮ HOA** (`ACTIVE`, `INACTIVE`, `LOCKED`...); lớp UI chịu trách nhiệm map sang nhãn hiển thị thân thiện (`VI / EN`).
  - Mọi DTO đầu vào đều được validate chặt ở Backend (`ValidationPipe` với `whitelist: true, transform: true, forbidNonWhitelisted: true`) và khớp với schema validate ở Frontend (`zod`).

### 3.3 Thống nhất Phân quyền & Bảo mật Đa Tầng (RBAC Consistency)
- Áp dụng đồng nhất 4 vai trò: `SUPER_ADMIN`, `STORE_MANAGER`, `STAFF`, `CUSTOMER`.
- **Backend là chốt chặn bắt buộc**: Mọi endpoint (trừ `@Public()`) đều đi qua 3 lớp `JwtAuthGuard` → `RolesGuard` → `PermissionsGuard`. Không bao giờ phụ thuộc duy nhất vào việc ẩn nút trên giao diện.
- **Frontend đồng bộ 2 lớp UX**:
  - **Page Access**: Chỉ hiển thị menu Sidebar/BottomNav và cho phép vào route khi đủ quyền; thiếu quyền điều hướng về `/forbidden`.
  - **Action Access**: Ẩn hoặc vô hiệu hóa các nút Thêm / Sửa / Xóa / Đồng bộ khi thiếu quyền thao tác tương ứng.

### 3.4 Thống nhất Giao diện, Component & Trải nghiệm Người dùng (UI/UX Consistency)
- **Tái sử dụng trước khi tạo mới**: Luôn kiểm tra component dùng chung (`Button`, `Input`, `Select`, `Dialog`, `Pagination`, `ResponsiveTable`, `StatusBadge`, `PageHeader`...) và bộ CSS class chuẩn (`.agents/skills/css-component-guidelines`) trước khi viết component mới.
- **Hành vi trang danh sách đồng bộ toàn app**:
  - Ô tìm kiếm có **Debounce `400ms`**.
  - Thanh phân trang đồng bộ: `Tổng số hàng: N | < 1 2 ... > | 10/Trang, 20/Trang, 50/Trang`, đồng bộ URL query params (`?page=...&limit=...`).
  - Mọi thao tác bất đồng bộ phải có đầy đủ **4 trạng thái**: `Loading` (skeleton/spinner), `Empty` (trạng thái rỗng có hướng dẫn), `Error` (thông báo rõ + nút thử lại), `Success` (toast phản hồi nhất quán).
- **Đa giao diện & Đa ngôn ngữ (`i18n` — BẮT BUỘC 100%)**:
  - Hỗ trợ đồng bộ **Light / Dark Mode** bằng CSS tokens/variables (không hardcode mã màu tùy tiện phá vỡ Dark Mode).
  - **Luôn luôn có Translate (`VI / EN`) trên mọi màn hình & mọi tính năng mới**:
    - **Cấm hardcode chuỗi hiển thị** (nhãn, tiêu đề, placeholder, nút bấm, tooltip, `aria-label`, trạng thái rỗng/lỗi, toast, thông báo validate) trực tiếp trong JSX/TSX — bắt buộc đi qua `useI18n()` / `t('...')`.
    - Mọi khóa dịch mới phải được thêm **đồng thời và khớp 100%** ở cả [`vi.ts`](file:///c:/Users/Admin/Desktop/bonzstore/apps/dashboard/src/features/i18n/locales/vi.ts) và [`en.ts`](file:///c:/Users/Admin/Desktop/bonzstore/apps/dashboard/src/features/i18n/locales/en.ts).
    - Mọi thông báo lỗi hoặc validate mới trả về từ Backend API bắt buộc bổ sung rule dịch tương ứng trong `BACKEND_ERROR_MAP_EN` để khi chuyển sang `EN` không còn sót chuỗi tiếng Việt.
    - Luôn giữ nút chuyển đổi ngôn ngữ (`LanguageToggle`) khả dụng ở Header và các trang độc lập (như `/login`, `/forbidden`).
  - Responsive mượt mà từ **Desktop** sang **Mobile** (và giữ chung tư duy điều hướng khi phát triển Mobile App).

### 3.5 Thống nhất Kiến trúc & Tiêu chuẩn Kỹ thuật Giữa Các App
- **Frontend (`apps/dashboard`, `apps/web`)**: Tách bạch rõ `api/` (gọi REST) → `features/[feature]/hooks/` (TanStack Query) → `features/[feature]/components/` (UI nghiệp vụ) → `pages/` hoặc `app/` (route). Không gọi `axios`/`fetch` trực tiếp bên trong UI component.
- **Backend (`apps/api`)**: Mỗi tính năng là một NestJS Module chuẩn (`module`, `controller`, `service`, `dto/`), truy cập DB qua `PrismaService`, đặt route tĩnh (như `/stats`) trước route động (`/:id`), luôn biến đổi entity trả ra đúng format thống nhất.
- **DevOps & Môi trường**: Không commit secret; **không dùng fake data / sandbox giả lập cho tích hợp API bên thứ 3**; mọi khóa tích hợp (YouTube, sàn TMĐT, thanh toán...) dùng **1 bộ tên biến chuẩn duy nhất** và **tách theo 2 file cấu hình môi trường** (Dev: `.env.example` → `.env` local; Production: `.env.production.example` → `.env` trên server deploy), được validate rõ qua `Joi` (API) / `Zod` (Frontend); Docker build/deploy nhất quán giữa local và production.

### 3.6 Thống nhất Kiểm thử & Tiêu Chuẩn Hoàn Thành (Definition of Done — DoD)
Một tính năng chỉ được coi là **Hoàn thành (Done)** khi đạt đủ toàn bộ tiêu chí:
- [ ] **Đúng định hướng & đặc tả (PM/BA)**: Khớp yêu cầu ưu tiên và tài liệu `.feature/` đã được cập nhật đồng bộ.
- [ ] **Đúng thiết kế, thống nhất UI/UX & Translate (`VI / EN`)**: Tái sử dụng Design System/component chung, đủ 4 trạng thái (Loading/Empty/Error/Success), chuẩn Light/Dark, Responsive Desktop/Mobile, **100% chuỗi hiển thị đã qua i18n (`vi.ts` + `en.ts`) và mọi lỗi Backend mới đã có mapping trong `BACKEND_ERROR_MAP_EN`**.
- [ ] **Đúng kiến trúc & hợp đồng (BE/FE/Mobile)**: Schema, API response/error, Swagger, validation và RBAC đồng nhất giữa Backend và Client.
- [ ] **An toàn & chất lượng (QC)**: Đã kiểm thử luồng chính, trường hợp biên, kiểm tra đủ quyền hạn RBAC, không lỗi console/crash, `lint` / `typecheck` / `build` / `test` đạt.
- [ ] **Sẵn sàng vận hành (DevOps)**: Không thiếu biến môi trường, không phá vỡ Docker build hoặc CI/CD pipeline.

---

## 4. Nguyên Tắc Áp Dụng Cho AI Agent Khi Làm Việc Trên BonzStore

Khi nhận bất kỳ yêu cầu tính năng hoặc sửa lỗi nào từ người dùng, AI Agent phải tự động rà soát theo đủ **3 pha của đội ngũ**:

1. **Pha Định hướng & Thiết kế (PM / BA / UI-UX)**:
   - Xác định rõ mục tiêu, phạm vi, luồng rẽ nhánh, phân quyền RBAC và dữ liệu vào/ra; hỏi làm rõ nếu yêu cầu còn mơ hồ thay vì tự đoán sai nghiệp vụ.
   - Đọc tài liệu `.feature/` và kiểm tra Design System / component sẵn có trước khi đề xuất giao diện.
2. **Pha Kỹ thuật & Phát triển (FE / Mobile / BE Tech Lead / DevOps)**:
   - Kiểm tra sự thống nhất API Contract, Prisma schema, RBAC constants và component tái sử dụng giữa `apps/api`, `apps/dashboard`, `apps/web`.
   - **Luôn luôn viết Translate (`VI / EN`) đồng bộ** cho mọi UI text mới (`vi.ts` + `en.ts`) và mọi thông báo lỗi Backend mới (`BACKEND_ERROR_MAP_EN`); không bao giờ hardcode text trực tiếp trên giao diện.
   - Áp dụng đúng các skills hiện có trong `.agents/skills/` (không tạo chuẩn mới trái ngược với chuẩn dự án).
3. **Pha Kiểm soát chất lượng (QC)**:
   - Chạy kiểm tra (`lint`, `build`, `test` khi khả dụng), rà soát edge cases, phân quyền, trạng thái UI và cập nhật lại tài liệu `.feature/` nếu thay đổi hành vi hệ thống.

