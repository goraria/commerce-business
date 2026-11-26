# Tích hợp hai ứng dụng với SSO và chi nhánh hỗn hợp

Cập nhật 2026-11-05. Không khôi phục IAM nội bộ Commerce. SSO là nguồn organization/team/member; Commerce chỉ giữ sso_organization_id và sso_team_id trên hồ sơ nghiệp vụ.

Một organization có nhiều chi nhánh khác loại. Migration 20261105-store-business-kind.sql thêm business_kind cấp store (retail/restaurant), backfill và giữ giá trị merchant cũ làm default tương thích. Storefront chọn loại ở chi nhánh trước LIMIT, lọc offer theo loại và kiểm tra detail trực tiếp. Danh sách private/workbench vẫn cần quyền hiện tại; catalog công khai chỉ trả nội dung active.

List merchant lọc organizationId; list store/workbench lọc teamId/storeId. Warehouse, stock, movement, procurement và studio dùng cùng phạm vi chi nhánh cho list/count. Owner/admin org có quyền rộng; member không được truy cập đối tượng ngoài team từ việc sửa query.

Catalog, SKU, supplier, tax/promotion là dữ liệu dùng chung cấp org; quyền ghi merchant-wide được giữ ở cấp org. Quyền manager/nhân viên cấp team áp dụng trên các thao tác warehouse/order/fulfillment được service cho phép. Các app phản ánh quyền server, không dùng role local hoặc ngữ cảnh đã lưu để mở quyền.

Theo xác nhận xóa dữ liệu chưa liên kết, script remove-unlinked-profile.mjs đã xóa 692 hàng phụ thuộc; không có order trong tập xóa. Fingerprint dữ liệu ngoài tập được đối chiếu trong transaction. Script migrate giữ an toàn các schema ngoài Commerce và auth không bị tạo lại.

Client Restaurant thực tế gorth-restaurant-chain-management đã được chấp nhận bên cạnh ID legacy để không làm hỏng caller cũ. Import service dùng namespace @gorth-io theo package đã cài; không sửa lockfile hoặc thư viện.

Kiểm thử: 64 unit test qua; 77 cloud test qua trên database đang cấu hình; TypeScript và Nitro build qua. Cloud test dùng UUID fixture riêng và cleanup theo ownership; authority/provider được kiểm soát trong fixture, không phải giao dịch sandbox thật.

Hướng dẫn triển khai/SSO/storage và kết quả toàn hệ: [báo cáo Marketplace](../../online-marketplace-solution/docs/ecosystem-organization-integration.vi.md). Không có secret storage trong Commerce hoặc metadata profile.
