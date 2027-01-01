# Web Storefront Rules (`apps/web`)

Áp dụng cho mọi thay đổi trong `apps/web` (Next.js App Router + React + TailwindCSS + TanStack React Query).

## Bắt Buộc Trước & Trong Khi Code

1. **Tham chiếu skill & hợp đồng API**:
   - Kích hoạt `vercel-react-best-practices`, `vercel-composition-patterns`, `web-design-guidelines`.
   - Mọi dữ liệu gọi từ `apps/api` phải khớp hợp đồng trong `.feature/api/*.md`.
2. **Thống nhất Giao diện, SEO & Hiệu năng**:
   - Tuân thủ hệ màu/token trong `src/app/globals.css`, tái sử dụng các thành phần trong `src/components/ui/`, `src/components/layout/`, `src/components/commerce/`.
   - Ưu tiên Server Components cho nội dung tĩnh/SEO; chỉ dùng `'use client'` khi cần tương tác hoặc state.
   - Đảm bảo đầy đủ trạng thái `Loading`, `Empty`, `Error`, responsive mượt mà từ Mobile đến Desktop và chuẩn hóa metadata/JSON-LD SEO.
3. **Bảo mật & Trải nghiệm**:
   - Không lưu hoặc hiển thị thông tin nhạy cảm/mật khẩu mẫu trên client; xử lý lỗi API rõ ràng, thân thiện người dùng.
   - Duy trì ngôn ngữ nhất quán và sẵn sàng mở rộng đa ngôn ngữ khi tích hợp i18n trên Storefront.

