# Commerce — báo cáo triển khai

> Báo cáo giai đoạn đầu. Schema Organization/Team, API membership và kết quả xác minh mới nhất được ghi riêng tại [bản EN](better-auth-organization.en.md) và [bản VI](better-auth-organization.vi.md).

Ngày kiểm chứng: 29/10/2026. Chỉ thay đổi repository `commerce-business`; không sửa Marketplace, Restaurant, SSO, shared package hoặc bảy service nền tảng.

## Kết quả

Đã thay Nitro starter bằng service Nitro 3/H3, TypeScript, Drizzle/PostgreSQL, Vitest; source ở root, dùng `middlewares/` và đăng ký middleware rõ trong `nitro.config.ts`. API không có prefix `/api`. Dependency đã có được sử dụng; không cài hoặc cập nhật dependency/lockfile để triển khai service.

Có **60 endpoint Commerce**, thêm health endpoint; **27 bảng Drizzle** trong schema `commerce`, cộng bảng quản lý migration. Chi tiết contract và ví dụ request nằm trong [README](../README.md), validation trong `schemas/commerce.ts` và khai báo route trong `routes/[...path].ts`.

| Module      | Phần đã có                                                                                                                                                                                   |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Catalog     | Product draft/active/archived, version khi sửa, variant/SKU theo merchant, price, typed attributes, category tree/chống cycle, media asset references, option group/choice có giá cho món ăn |
| Merchant    | Business, store/branch, metadata, currency cố định, member cấp/thu hồi; một membership/user/merchant dùng chung hai app                                                                      |
| Customer    | Local user đồng bộ SSO subject/email/name/status; customer một-một với user; profile/preferences; địa chỉ riêng và một địa chỉ mặc định                                                      |
| Cart        | Nhiều cart có ID rõ ràng theo customer/store; thêm/sửa/xóa line, variant/choice validation, version, quote server                                                                            |
| Order       | Checkout atomic/idempotent, chụp giá/thuế/địa chỉ/options, order history, cancel, giữ hàng 15 phút, xử lý payment reference, return/inspection/restock/refund confirmation                   |
| Inventory   | Warehouse thuộc merchant/store, balance on-hand/reserved, allocation qua nhiều warehouse, adjustment có idempotency, movement và release/consume reservation                                 |
| Fulfillment | Phân bổ line quantity, packing/shipped/delivered, tracking carrier/code, version, cancel trước shipped; order completed khi mọi line giao đủ                                                 |
| Pricing     | Variant price, integer minor units, voucher/automatic promotion, lịch hiệu lực, usage/per-customer limit, trần discount, thuế inclusive/exclusive theo country, delivery fee cấu hình        |

Không tạo bảng Media asset, review/comment, notification, discovery document, subscription hay payment-provider ledger. `payment_reference`, refund reference và outbox là liên kết/điều phối nghiệp vụ của order; Commerce không gọi Stripe/MoMo hoặc tự xác nhận giao dịch từ browser.

## Quyền và đồng bộ danh tính

Membership dùng hai cấp: org_member (owner/admin/member) và store_member (manager/staff hoặc role chức năng theo chi nhánh). Owner/admin quản lý toàn org mà không cần store assignment; member thường chỉ được thao tác tại chi nhánh được giao. Không lấy role SSO để tự nâng quyền. Xem [hợp đồng membership hiện tại](./org-store-membership.vi.md) để biết API, migration và cách consumer lấy quyền đúng cấp.

Khách hàng không cần là thành viên merchant để xem catalog đã publish hoặc mua hàng. Cart/address/order cá nhân ràng buộc customer của actor đã xác thực. Các thao tác quản trị và quan hệ product/category/variant/store/warehouse đều kiểm merchant ở server.

Native Better Auth OAuth helpers xác minh chữ ký/JWKS, issuer, audience, type, algorithm, TTL và scope/client. Có binding riêng cho hai client ID được liệt kê trong README. Machine endpoint yêu cầu client-credentials identity, scope đúng và không nhận browser context. Không có password/session/signing secret/auth server riêng trong Commerce.

UserInfo dùng khi provision/refresh, cache tối đa 10 phút. User local chỉ là projection danh tính tối thiểu; customer chứa thuộc tính nghiệp vụ. Không có hai bảng customer identity riêng cho Marketplace và Restaurant. Không tự import role hoặc dữ liệu cũ của hai app.

## Tính nhất quán nghiệp vụ

- Transaction khóa theo merchant để phối hợp thay đổi quyền, stock, checkout và promotion; stock balance không được âm hoặc thấp hơn reserved.
- Checkout kiểm lại giá từ variant và option configuration; browser chỉ gửi expected total để phát hiện thay đổi. Cùng idempotency key/payload trả cùng order; payload khác bị từ chối.
- Version bảo vệ cart/product/variant/fulfillment/return. Những cập nhật metadata cấu hình không có version được serialize theo merchant; lần cập nhật cuối cùng có hiệu lực.
- Payment đến sau khi đơn bị hủy/hết hạn không mở lại đơn: lưu reference, đặt `refund_pending`, ghi `commerce.payment.refund_required`. Payment consumer phải thực thi hoàn tiền thật rồi xác nhận bằng machine endpoint.
- Fulfillment không vượt line quantity; return không vượt số đã delivered và chưa return. Restock chỉ sau approved → received và không lặp lại khi retry.
- Goods refund là phần phân bổ theo tiền hàng/discount/tax, không hoàn shipping theo policy hiện tại. Tổng refund không được vượt paid goods balance; external refund reference được chống tái dùng giữa return/order callbacks.
- Outbox commit cùng mutation; claim/ACK theo từng consumer có lease 60 giây. Không dùng timestamp cursor làm cơ chế delivery nên transaction commit muộn không bị bỏ sót. Consumer phải idempotent theo event ID.

## Migration và cloud

Đã chạy trực tiếp trên database cloud do `DATABASE_URL` hiện tại trỏ tới:

1. `20261029-commerce.sql`: DDL xuất từ Drizzle schema cho các bảng nghiệp vụ.
2. `20261029-commerce-delivery.sql`: event delivery lease, late-payment refund reference và các index.

Migration nằm trong transaction, có advisory lock, checksum và bảng `commerce._migration`. Script kiểm tra metadata cột của mọi schema ngoài `commerce` trước/sau và rollback nếu thay đổi. Không reset database, không chạy `db:push` rộng, không sửa schema auth của ứng dụng khác.

Cloud tests tạo fixture UUID ngẫu nhiên, kiểm nhiều tài khoản/merchant và dọn đúng fixture đã tạo. Không seed/demo data vào catalog production. Expiration và event-claim tests có merchant filter nội bộ để không tác động order ngoài fixture; API scheduler thật vẫn xử lý các order đến hạn toàn service.

Không mở, in hoặc sao chép `.env.local`; giá trị chỉ được runtime environment module nạp khi chạy migration/test. Secret không xuất ra log hoặc client.

## Kiểm thử đã chạy

| Lệnh                    | Kết quả                                                                 |
| ----------------------- | ----------------------------------------------------------------------- |
| `pnpm test`             | **25 test đạt**, 3 file                                                 |
| `pnpm test:cloud`       | **37 test đạt** trên PostgreSQL cloud, 1 file                           |
| `pnpm typecheck`        | Đạt                                                                     |
| `pnpm build`            | Đạt; Nitro tạo Node production bundle                                   |
| `pnpm database:migrate` | Hai migration áp dụng thành công; schema ngoài Commerce được giữ nguyên |
| Chạy lại migration | Checksum hợp lệ, không nhân đôi DDL hoặc thay đổi schema ngoài Commerce |
| Smoke test artifact Node trên localhost | Health 200, route thiếu 404, thiếu bearer 401, body quá giới hạn 413; security/no-store headers giữ nguyên |

Tổng **62 test đạt**. Bao phủ role/member revocation, multi-tenant access, category cycle, SKU/attribute validation, private customer/address, default address đồng thời, option pricing, integer tax/discount, stale version/price, atomic rollback, checkout retry đồng thời, hai cart tranh tồn cuối, voucher race, paid-order consumption, fulfillment/return bounds, late payment/refund, lease fencing, digital item không tạo reservation, SSO profile refresh và token claims sai.

HTTP tests chạy qua router và native OAuth verifier với JWT ký thật bằng test key/JWKS giả lập; database là cloud thật. SSO production issuance/UserInfo/provider network được giả lập có chủ đích. Đây không phải bằng chứng đã đăng nhập/checkout từ giao diện hai app hoặc đã thu/hoàn tiền thật.

Build có cảnh báo upstream về tên nhóm code splitting và optional `pg-native`; không làm build thất bại. Artifact cần được build trên OS/architecture triển khai phù hợp. Không deploy trong đợt này.

## Cấu hình vận hành cần hoàn tất

1. Khai báo resource Commerce tại origin service (local `http://localhost:5059`, production HTTPS), scope Marketplace/Restaurant và quyền confidential client trong SSO theo README. Các dự án ngoài Commerce chưa được sửa nên registration đó chưa tự có.
2. Điền `NITRO_PUBLIC_SERVICE_URL`, `NITRO_PUBLIC_AUTH_URL` đúng môi trường. Giữ `DATABASE_URL` server-only. `.env.example` liệt kê toàn bộ biến được đọc.
3. Nếu chạy expiration worker, dùng confidential client Commerce hiện có với `commerce:maintenance`; điền ba biến OAuth server và chạy `pnpm worker`. Không thêm cron secret hay một họ worker client mới.
4. Khi tích hợp Payment/Notify/Discovery/Insight, các backend consumer dùng scope machine tương ứng, claim event, xử lý idempotent và ACK. Dispatcher/callback ở các service khác chưa được chỉnh vì ngoài phạm vi yêu cầu.
5. App upload qua Media theo policy hiện có, rồi truyền asset reference vào Commerce. Commerce hiện chỉ lưu UUID tham chiếu; chưa kiểm chứng ownership/ready state của asset qua Media production. Không trả URL ký hoặc credentials storage từ Commerce.

## Giới hạn được công bố

- Hiện là **prepaid checkout**. COD, POS pay-later, escrow/split settlement, multi-currency conversion, tự động replacement shipment và tax engine theo từng pháp vực chưa nằm trong implementation này.
- Kitchen/table/reservation/recipe/staff scheduling của Restaurant vẫn là domain riêng; không ép vào Commerce. Digital/service product được biểu diễn và checkout, nhưng việc cấp quyền tải file/đặt lịch thực tế thuộc ứng dụng hoặc service sở hữu nội dung.
- Price/stock/promotion locking theo merchant ưu tiên tính đúng đắn; chưa load-test quy mô lớn. Cần benchmark trước khi tinh chỉnh khóa.
- Chưa có global persistent rate-limit policy, retention tự động cho outbox/order, hay dead-letter/admin UI; cần chọn policy vận hành trước khi mở endpoint công khai. API có body limit 1 MiB và private no-store headers.
- Chưa di chuyển dữ liệu hay đổi client calls ở Marketplace/Restaurant. Hai app hiện chưa tự sử dụng Commerce chỉ vì service đã được tạo; phần tích hợp là đợt công việc riêng theo đúng giới hạn chỉ sửa repository này.

Các giới hạn trên không được báo cáo thành chức năng đã hoàn tất. Phần đã triển khai là các module/API backend và các invariant được kiểm chứng trong bảng test.
