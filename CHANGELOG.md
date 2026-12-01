# PicDF Studio — Changelog & Architecture Report

## v2.0.0 — 2026 Studio Rebuild (2026-11-30)

### 1. Critical P0 Bug Fixes & Security Hardening
- **Đồng bộ 100% hợp đồng HTML ↔ CSS ↔ JS**: Thiết kế lại toàn bộ hệ thống thẻ `.card-item` (thumbnail tỷ lệ 4:3, nền caro hiển thị ảnh trong suốt, badge thứ tự, kích thước/dung lượng, thanh công cụ luôn dễ bấm trên Desktop & Mobile) và thay thế modal cũ bị lệch class `.open`/`.show`.
- **Native `<dialog>` WYSIWYG Preview (`#previewDialog`) & Confirm (`#confirmDialog`)**:
  - Sử dụng `dialog.showModal()`, `closedby="any"` kèm fallback `pointerdown`/`pointerup` cho Safari, khóa scroll nền bằng `overscroll-behavior: contain` trên `dialog:modal` và `dialog::backdrop`.
  - Hỗ trợ phím `Esc`, `ArrowLeft` / `ArrowRight`, cơ chế **request-token cancellation** chống race-condition khi chuyển trang liên tục.
  - Dựng bản xem trước WYSIWYG chuẩn tỷ lệ giấy (A4 / US Letter / Fit), hướng trang, căn lề, bố cục 1-up/2-up/4-up, bộ lọc scan, dấu mờ tiếng Việt và số trang.
- **Kéo thả sắp xếp lại thẻ & Dán nhanh `Ctrl+V`**:
  - Hỗ trợ kéo thả trực tiếp `.card-item` với chỉ báo chèn trái/phải rõ ràng, kết hợp nút di chuyển bàn phím (trái/phải) và công cụ sắp xếp A–Z / Đảo ngược.
  - Hỗ trợ dán ảnh chụp màn hình từ bộ nhớ tạm (`window.addEventListener('paste', ...)`) với tên tệp tự động theo giờ địa phương và thông báo Toast.
- **Bảo mật & Quản lý bộ nhớ**:
  - Loại bỏ hoàn toàn nguy cơ XSS: dựng toàn bộ thẻ, badge, toast bằng DOM API (`createElement`, `textContent`) thay vì nội suy tên tệp vào `innerHTML`.
  - Tô nền trắng `#ffffff` lên Canvas trước khi vẽ ảnh và xuất JPEG — sửa triệt để lỗi ảnh PNG/WEBP trong suốt bị nền đen.
  - Nạp tệp hàng loạt giữ đúng thứ tự gốc bằng `Promise.allSettled`, tự bỏ qua tệp hỏng kèm thông báo.
  - Lưu trữ `File` + `URL.createObjectURL` thay cho chuỗi Base64 nặng RAM; thu hồi `objectUrl` ngay khi xóa mục, Xóa tất cả và sự kiện `pagehide`; giải phóng Canvas offscreen (`canvas.width = canvas.height = 0`) sau xử lý; giới hạn độ phân giải theo mức chất lượng (`3200px` / `2400px` / `1600px`).
- **Sửa lỗi biên (Edge Cases)**:
  - Loại bỏ hậu tố `.pdf` thừa và ký tự không hợp lệ trước khi thêm `.pdf` (không còn lỗi `.pdf.pdf`).
  - Dùng ngày/giờ địa phương của thiết bị (`YYYYMMDD`) thay cho UTC `toISOString()`.
  - Vô hiệu hóa đúng trạng thái ban đầu của `#generateBtn`, `#previewBtn`, `#clearAllBtn` khi danh sách trống.
  - Giới hạn an toàn vùng vẽ `availW`/`availH` ở chế độ `fit` có lề, đồng thời chừa dải an toàn `9.5 mm` cho số trang để không bao giờ đè lên ảnh dù `margin = 0`.

### 2. Nâng cấp Tính năng PDF Studio 2026
- **Dấu mờ & Đánh số trang tiếng Việt không lỗi font (Zero Mojibake)**:
  - Vẽ dấu mờ tiếng Việt (tùy chỉnh nội dung, màu sắc, góc nghiêng, cỡ chữ, độ mờ, chế độ lặp lưới Tiled) và số trang (`Trang X / Y` ở Dưới giữa / Dưới phải / Trên phải) lên Canvas độ phân giải cao dùng font hệ thống Unicode rồi ghép dạng PNG trong suốt vào từng trang PDF.
- **Ghép tệp PDF có sẵn & Bố cục nhiều ảnh trên trang (1-up / 2-up / 4-up)**:
  - Nạp lười `pdf-lib@1.17.1` (`crossorigin="anonymous"`) hỗ trợ trộn ảnh (`JPG, PNG, WEBP, GIF, BMP`) cùng tệp `.pdf` gốc (giữ nguyên nội dung vector của PDF nguồn).
  - Tích hợp sẵn bộ xuất **PDF 1.4 nhị phân thuần JS (zero-dependency)** làm lớp dự phòng ngoại tuyến cho ảnh khi chạy qua `file:///` không có mạng.
  - Hỗ trợ bố cục `1 ảnh / trang`, `2 ảnh / trang (2-up)`, và `4 ảnh / trang (Lưới 2×2)`.
- **Bộ lọc Scan tài liệu & Chỉnh sửa nhanh từng ảnh**:
  - `Bản gốc (Original)`, `Tăng sáng tài liệu (Magic Enhance)`, `Xám sắc nét (Grayscale)`, và `Scan tài liệu B&W` sử dụng thuật toán phân ngưỡng thích ứng cục bộ qua Integral Image ($O(W \times H)$).
  - Thanh chỉnh sửa trực tiếp trong Modal Xem trước: Xoay 90°, Lật ngang, Độ sáng, Tương phản và Đặt lại.
- **Tiến trình biên dịch không đóng băng UI**:
  - Thanh tiến trình trực tiếp (`Đang xử lý trang X / Y...`) nhường luồng giao diện giữa mỗi trang, kèm banner báo dung lượng tệp PDF đầu ra và nút Tải lại nhanh.

### 3. Kiến trúc, Giao diện & Khả năng truy cập (A11y)
- **Giao diện Studio 2026 (Zero-FOUC Dark/Light)**:
  - Hệ thống 3 tầng Design Tokens (`Primitive → Semantic → Component`), đồng bộ `bari_theme` + `<meta name="color-scheme" content="light dark">` chống nháy trắng, lắng nghe `storage` và `prefers-color-scheme`.
  - Gỡ bỏ hoàn toàn CDN Font Awesome, sử dụng 100% biểu tượng inline SVG sắc nét ngoại tuyến.
  - Tích hợp nút quay lại `in4` gọn gàng ngay trong `<header>` (tự động phân giải đường dẫn `file:///` vs GitHub Pages).
  - Bố cục 2 cột Studio trên Desktop (sidebar cấu hình dính cố định) và thanh hành động dính đáy trên Mobile, đầy đủ `<label for="...">`, `:focus-visible`, `prefers-reduced-motion`, PWA `manifest.webmanifest` và `sw.js` (chỉ đăng ký trên HTTPS/localhost).

```
picdf/
├── css/
│   └── style.css            # 3-tier design tokens, dark/light studio theme, cards, <dialog>, responsive
├── js/
│   ├── image-processor.js   # White-fill JPEG, scan filters (integral adaptive B&W, magic enhance), Unicode overlays
│   ├── pdf-builder.js       # Shared 1/2/4-up layout planner, lazy pdf-lib engine, PDF merge & offline PDF 1.4 fallback
│   ├── preview-modal.js     # Native <dialog> WYSIWYG paper preview, request-token guard & quick image editor
│   └── app.js               # State, drag-drop reorder, Ctrl+V paste, theme sync, toast & native confirm dialog
├── index.html               # Semantic HTML5, zero-FOUC theme bootstrap, inline SVG icons, deferred scripts
├── manifest.webmanifest     # PWA metadata
├── sw.js                    # Offline cache service worker (HTTPS/localhost only)
└── CHANGELOG.md             # Release notes & architecture documentation
```
