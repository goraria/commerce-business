# Commerce — membership cấp org và chi nhánh

> Báo cáo lịch sử của mô hình trước chuẩn hoá native. Schema/contract hiện tại đã chuyển sang `organization`, `member`, `team`, `team_member`; xem [báo cáo mới EN](better-auth-organization.en.md) / [VI](better-auth-organization.vi.md). Các kết quả kiểm thử bên dưới thuộc lượt triển khai cũ.

Ngày cập nhật: 04/11/2026. Phạm vi thay đổi: Commerce, không sửa đăng nhập/SSO hay database ứng dụng.

## Mô hình

```text
commerce.user                         Một ID cho mỗi subject SSO
commerce.merchant                     Org kinh doanh, giữ ID và endpoint hiện có
├── commerce.org_member(org_id, user_id, role)
└── commerce.store                    Store / chi nhánh nhà hàng
    └── commerce.store_member(org_id, store_id, user_id, role)
```

Không thêm bảng org thứ hai hoặc sao chép user. Merchant là organization nghiệp vụ hiện có; đường API /commerce/merchant vẫn giữ để không đổi ID, order/stock reference hoặc URL của consumer.

Org role: owner, admin, member. Branch role: manager, staff, catalog, inventory, fulfillment, finance, support, viewer.

FK (org_id,user_id) bắt buộc store member thuộc cùng org. FK (org_id,store_id) bắt buộc chi nhánh thuộc đúng org. Một user chỉ có một role tại mỗi chi nhánh nhưng có thể có các role khác nhau ở nhiều chi nhánh.

## Quyền

| Chủ thể | Phạm vi |
| --- | --- |
| Org owner/admin | Mọi chi nhánh của org, không cần store_member; tự thấy chi nhánh mới |
| Org member chưa được phân công | Có thể thấy org mình tham gia; không có quyền quản trị dữ liệu chi nhánh |
| Branch manager | Toàn bộ nghiệp vụ chi nhánh được giao; phân công member thường trong chi nhánh |
| Branch staff | Đọc đơn và thực hiện fulfillment tại chi nhánh, không có quyền finance/inventory |
| Branch inventory/finance/fulfillment/support/viewer/catalog | Theo chức năng được cấp tại đúng chi nhánh |
| Khách mua hàng | Catalog công khai và cart/address/order của chính mình, không cần org membership |

Owner/admin vẫn phải tuân thủ trạng thái đơn, expected total, phiên bản, reserve, idempotency và các giới hạn tồn. Không có quyền bypass quy tắc tài chính.

Danh mục, sản phẩm/SKU, tax/promotion, chương trình loyalty, supplier và báo cáo tổng org là **dữ liệu dùng chung cấp org**. Owner/admin quản lý các cấu hình này; branch manager không được sửa giá/cấu hình chung làm ảnh hưởng chi nhánh khác. Branch member đủ chức năng có thể đọc catalog dùng chung. Tồn, order, fulfillment, return, purchase và cost từ purchase được lọc theo branch được cấp quyền. Khách hàng và counter trong Studio chỉ tính đơn mà caller được phép xem.

Chỉ owner được cấp/gỡ admin cấp org. Owner không bị gỡ hoặc được tự cấp qua endpoint member. Manager không được tự sửa assignment, cấp manager, sửa manager khác hoặc cấp owner/admin. Muốn thêm manager chi nhánh cần owner/admin org.

## API

Tất cả endpoint private dùng native Better Auth bearer verification hiện có. Scope/application binding không thay đổi. Role hiệu lực đọc từ database, không từ role browser/JWT.

| Method | Endpoint | Hành vi |
| --- | --- | --- |
| GET/PUT | /commerce/merchant/:orgId/member | Danh sách/cấp/gỡ role cấp org; body PUT {userId,role:admin\|member\|null} |
| GET | /commerce/merchant/:orgId/store | Owner/admin thấy toàn bộ branch đang hoạt động; member chỉ thấy branch được giao |
| GET | /commerce/merchant/:orgId/store/:storeId/access?permission=read | Quyền hiệu lực {orgRole,role,storeId}; 403 nếu thiếu quyền |
| GET | /commerce/merchant/:orgId/store/:storeId/member | Danh sách member branch, search/limit/offset và total đúng scope |
| PUT | /commerce/merchant/:orgId/store/:storeId/member | Body {userId,role}; null thu hồi, role khác gán/cập nhật |

permission của /access: read, manage, member, inventory, fulfillment, finance, catalog. manage/member dành cho org owner/admin hoặc branch manager.

Ví dụ cho U1:
```json
{"userId":"<Commerce-user-UUID-U1>","role":"member"}
```
PUT vào /merchant/O1/member trước; sau đó:
```json
{"userId":"<Commerce-user-UUID-U1>","role":"manager"}
```
PUT vào /merchant/O1/store/A/member. Có thể PUT role staff vào store B mà không tạo tài khoản thứ hai.

Gỡ branch assignment chỉ xóa phân công, giữ user/org member và lịch sử. Gỡ org member cascade tất cả branch assignments của user trong org đó. Tham gia lại org không khôi phục quyền branch cũ. Nâng lên org admin dọn assignment branch dư thừa; hạ lại member không tự được phân công.

## Migration

Đã áp migration 20261030-org-store-membership.sql lên Neon hiện tại qua runner checksum/transaction. Schema ngoài Commerce được đối chiếu và giữ nguyên.

- Đổi commerce.member thành commerce.org_member và merchant_id thành org_id.
- Giữ nguyên user, merchant, store, product, order, payment reference và tồn.
- Owner/admin cũ giữ vai trò org, không tạo store assignment.
- Role nghiệp vụ cũ được chép thành store assignments cho những branch **đã tồn tại**, sau đó org role chuyển thành member. Đây là bảo toàn quyền đã có, không phải tự cấp toàn org.
- Branch tạo mới không tự gán member thường.
- Importer Marketplace cũng đã chuyển sang mô hình hai cấp. Không chạy import lại dữ liệu thật trong lượt này.
- Chạy lại pnpm database:migrate chỉ kiểm tra checksum và bỏ qua migration đã áp.

## Consumer cần dùng quyền đúng cấp

GET /merchant trả role cấp org. Consumer không được tiếp tục hiểu role này là inventory/finance/fulfillment của một chi nhánh.

UI chọn branch dùng GET /merchant/:id/store. Đối với thao tác chi nhánh, gọi /store/:id/access với permission phù hợp; quản lý nhân viên chi nhánh dùng /store/:id/member. Không suy ra quyền toàn org từ việc user xuất hiện trong danh sách member.

Lượt này chỉ sửa mô hình/API Commerce. Form member cũ của Restaurant/Marketplace cần được nối vào hai cấp endpoint này trong lượt cập nhật UI; không có thay đổi tự động ở các app hoặc auth. Các form gửi role nghiệp vụ vào endpoint org sẽ nhận validation error, không được âm thầm chuyển thành quyền toàn org.

## Kiểm chứng

- Vitest cục bộ: ma trận role/schema, chống body giả org/store, SQL row scope và các suite nền.
- Neon: hồi quy order/payment/stock hiện có; thêm test nhiều user/2 org/nhiều branch, owner/admin không assignment, member chưa phân công, role khác nhau, privacy/counter, stock transfer, procurement, thu hồi quyền, FK và manager escalation.
- Không gọi provider thanh toán thật; giao dịch trong test là fixture database. Fixture được dọn theo UUID do suite tạo.
- TypeScript và Nitro production build được chạy sau chỉnh sửa.

Test bổ sung kiểm tra đúng trường hợp một user là manager ở A nhưng staff ở B; tìm kiếm/phân trang member ở trang vượt cuối; nâng admin sẽ dọn assignment, hạ về member không khôi phục quyền cũ; và gửi lại stock command đã thành công sau khi bị thu hồi quyền vẫn bị từ chối.

HTTP test kiểm tra controller và validation bằng actor fixture, không thay thế kiểm thử đăng nhập hay token phát từ SSO thật. Quyền nghiệp vụ được kiểm chứng riêng bằng nhiều actor trên PostgreSQL cloud.

### Kết quả ngày 04/11/2026

| Kiểm tra | Kết quả |
| --- | --- |
| `pnpm database:migrate` | Thành công khi chạy lại; checksum hợp lệ, schema ngoài Commerce giữ nguyên |
| `pnpm test` | 57/57 test cục bộ, 8 file |
| `pnpm typecheck` | Thành công |
| `pnpm build` | Thành công, Nitro preset `node-server` |
| Hồi quy cloud lifecycle + procurement | 66/66 test đạt trong lần chạy đủ 3 file |
| `pnpm test:cloud tests/membership.cloud.test.ts` | 18/18 test đạt trong lần chạy lại riêng membership |

Tổng cộng 84 test cloud đã đạt qua các lượt chạy trên. Lượt chạy đủ 3 file ban đầu đạt 83/84 vì assertion mới dùng nhầm tên bảng `stock_movement`; đã sửa thành `movement` và chạy lại cả file membership thành công. Không coi lần chạy lỗi đó là một lần full suite xanh.

Đối chiếu Neon sau test: `org_member` và `store_member` tồn tại, bảng cũ `member` không còn; `store_member` có primary key, hai foreign key và role check. Không còn user fixture mang prefix của ba suite cloud sau cleanup.

Build còn thông báo của bundler về debug name cho code splitting và trace tùy chọn `pg-native`; không làm build thất bại. Không thay đổi dependency để xử lý các thông báo này.

