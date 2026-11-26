# Commerce: tách IAM về SSO

Ngày kiểm chứng: 2026-11-04. Phạm vi thay đổi: Commerce và phần API quyền/team-role của SSO được người dùng bổ sung quyền thực hiện. Không sửa Marketplace, Restaurant, các app khác hoặc dependency/lockfile.

## Kết quả

- Lưu 117 file source, test, SQL, tài liệu và cấu hình cũ trong `legacy/`; kiểm tra lại SHA-256 toàn bộ: 0 sai lệch. Không lưu `.env.local`, credentials, dependencies hoặc lockfile. Đây là bản lưu source, không phải backup dữ liệu database.
- Root không còn Better Auth host riêng, module/API quản lý organization/team/member/invitation/active context hoặc bảng IAM nội bộ.
- Giữ module Catalog, Customer/address, Cart, Order/cancel/return/refund, Inventory/reservation/movement, Fulfillment/tracking, Pricing/promotion/tax, Procurement, Loyalty, Studio/Storefront, Media references và outbox tích hợp platform.
- Giữ `commerce.user` làm projection SSO subject để tham chiếu customer, actor và lịch sử nghiệp vụ. Đây không phải hệ thống đăng nhập riêng.
- Giữ `merchant_profile`/`store_profile` làm hồ sơ kinh doanh; chúng không lưu member, role, invitation hoặc session. Các cột `sso_organization_id`/`sso_team_id` chỉ tham chiếu danh tính SSO.

## Quyền và API SSO

Commerce vẫn dùng `verifyAccessTokenRequest` của `better-auth/oauth2` với issuer, JWKS, audience, client, scope, thời hạn và loại token hiện có. Không phát session/token hoặc dựng giao thức xác thực mới.

Sau bước xác minh, Commerce gọi **API mở rộng của Gorth tại SSO** `GET /external/organization/authorization`, gửi bearer đã có cùng `x-oauth-resource` và `x-oauth-client-id`. Đây không phải endpoint có sẵn của Better Auth. SSO xác minh bearer bằng module OAuth native, kiểm tra registry resource/client còn hoạt động và đọc membership hiện hành từ DB SSO.

Response gồm `subject`, `audience`, `authorization_details` với từng capability gắn `organization_id`, tùy chọn `team_id`, `locations` và `actions`. Đây là snapshot do API trả về, không giả định token hiện có chứa claim quyền này. Commerce chỉ gọi địa chỉ từ cấu hình server, không nhận URL tùy ý từ browser, không chuyển cookie, không theo redirect và không cache snapshot. Response được giới hạn kích thước; SSO lỗi, dữ liệu sai hoặc thiếu quyền đều từ chối.

SSO từ chối request có Cookie/Origin/Sec-Fetch-Site, token machine ở endpoint người dùng, client/audience/scope không khớp và user không hoạt động/bị ban. Hai client được hỗ trợ giống bộ xác minh Commerce hiện tại: `gorth-online-marketplace-solution`, `gorth-restaurant-chain-management-system`.

SSO tiếp tục sở hữu các API native `/auth/organization/*` của plugin Organization: tạo org/team, member, invitation, chuyển owner và active context. Không proxy hoặc tái tạo các API đó trong Commerce. Bổ sung endpoint plugin SSO `/auth/organization/update-team-member-role` dùng session middleware native; body `{teamId,userId,role}` nghiêm ngặt. `teamMember.role` mặc định `member`, không cho gán qua input tự do; cập nhật có audit trong cùng transaction.

| Nguồn quyền SSO | Hiệu lực tại Commerce |
|---|---|
| Org owner/admin | Toàn org và mọi chi nhánh, không cần team membership; có bằng chứng cặp org/team khi tạo store profile |
| Team manager | Quản lý chi nhánh được cấp; không được sửa cấu hình/catalog dùng chung toàn org bằng quyền team |
| Team staff/functional role | Capability riêng của team: order, fulfillment, inventory, finance… |
| Viewer | Đọc các danh sách cho phép viewer; không ghi và không đọc giá vốn chỉ dành inventory/finance |
| Org member chưa thuộc team | Không tự nhận quyền vận hành chi nhánh |
| Buyer | Đọc catalog công khai và thao tác cart/address/order của chính mình theo các kiểm tra nghiệp vụ sẵn có |

Admin org có thể đổi team role. Manager chỉ đổi role thường của member hiện có trong cùng team; không tự đổi role, cấp manager hoặc sửa manager/admin. Nguồn định nghĩa role/capability nằm ở SSO; Commerce chỉ thực thi action trên merchant/store/order/warehouse thật. Thu hồi membership có hiệu lực ở snapshot của request tiếp theo. Snapshot không thay cơ chế thu hồi OAuth token; JWT vẫn có giới hạn thời gian xác minh hiện hành.

Tham khảo tài liệu chính thức: [Organization](https://better-auth.com/docs/plugins/organization), [OAuth Provider](https://better-auth.com/docs/plugins/oauth-provider). Việc cấp quyền business cho order/inventory và API snapshot là phần tích hợp của Gorth, không phải plugin tự động áp quyền lên dữ liệu thương mại.

## Migration cloud đã áp

Commerce: `database/migrations/20261104-external-identity.sql`, chạy bằng `bun run database:migrate`.

1. Đổi bảng business cũ `organization` → `merchant_profile`, `team` → `store_profile`; đổi cột liên kết store thành `merchant_id`. Giữ ID và FK thương mại.
2. Thêm external SSO IDs nullable/unique. Không lấy ID IAM Commerce cũ giả làm ID SSO.
3. Bỏ `member`, `team_member`, `invitation`, `session`, `account`, `verification`, các trigger function IAM và cột owner/slug/logo/metadata/member_count đã được xác nhận loại bỏ.
4. Giữ lịch sử SQL đã áp và checksum bất biến. Runner dùng advisory lock, transaction, fingerprint toàn bộ bản ghi thương mại đã chuẩn hóa tên/cột và đối chiếu schema ngoài Commerce trước commit. Kết quả: dữ liệu thương mại không đổi, schema ngoài Commerce không đổi.

SSO: `database/migrations/20261104-commerce-team-role.sql`, đã chạy `bun database/migrate-commerce-authorization.mjs --apply`. Chỉ bổ sung `auth_team_member.role` cùng constraint; script đối chiếu schema khác trước commit. Không thay schema đăng nhập/session của SSO.

Migration bỏ IAM là thay đổi phá vỡ tương thích có chủ đích. Đảo code không khôi phục dữ liệu IAM đã xóa; source trong legacy không thay thế backup DB. Không chạy các module/SQL cũ riêng lẻ lên database hiện tại.

## Việc cấu hình/deploy còn phải thực hiện

Đã đọc registry cloud: **chưa có resource Commerce** (`http://localhost:5059` hoặc metadata `application=commerce`). Còn **16 merchant và 16 store cũ chưa liên kết SSO**. Dữ liệu thương mại này vẫn được giữ nguyên. Chưa thể tuyên bố luồng quản trị production đã chạy end-to-end.

1. Deploy SSO có API mới và team role trước Commerce. Giữ nguyên issuer và key hiện tại.
2. Qua quản trị OAuth native SSO, đăng ký chính xác URL Commerce bằng `adminCreateOAuthResource`/giao diện resource, metadata `{ "application": "commerce" }`, TTL không vượt 600 giây, allowed scopes `marketplace:read`, `marketplace:write`, `restaurant:read`, `restaurant:write`. Link đúng hai client hiện có bằng `adminLinkClientResource`/giao diện quản trị. Nếu client thiếu scope thì admin cập nhật ceiling của client tương ứng. Không đăng ký resource tùy ý qua browser hoặc tự cấp rộng cho app khác.
3. Đặt `NITRO_PUBLIC_AUTH_URL` trỏ đến SSO đã cập nhật. Commerce lấy audience và binding của các client đang bật từ SSO Application Directory. Đăng ký `http://localhost:5059` cho local và origin HTTPS đã triển khai cho production.
4. Tạo/chọn org/team/member trong SSO bằng API Organization có sẵn. Đối chiếu chủ sở hữu và chi nhánh trước khi lập mapping hồ sơ Commerce cũ. Không tự chuyển hoặc đoán quyền cũ.
5. Với client confidential của tác vụ vận hành, admin cấp đúng audience và machine scope `commerce:identity:link` theo cơ chế native SSO. Gọi `PUT /commerce/merchant/:merchantId/identity` body `{ "ssoOrganizationId": "<SSO UUID>" }`, sau đó `PUT /commerce/merchant/:merchantId/store/:id/identity` body `{ "ssoTeamId": "<SSO UUID>" }`. Endpoint chỉ nhận machine token, từ chối browser/user/cookie. Mapping đã liên kết không được đổi; replay cùng mapping an toàn. Scope này dành operator tin cậy, không cấp cho client browser. Không cần thêm loại secret riêng.
6. Profile mới vẫn dùng `/commerce/merchant` và `/commerce/merchant/:merchantId/store`, nhưng body bắt buộc external SSO ID. Các API IAM cũ trả 404. App đang gọi chúng phải chuyển sang SSO trong nhiệm vụ phía app riêng; nhiệm vụ này không sửa các app đó.

Importer Marketplace cũ tạo local IAM đã chuyển thành archive-only tại `legacy/scripts/import-marketplace.mjs`; không còn lệnh import sai schema ở root. Nguồn import tương lai cần mapping SSO được xác minh.

## Bằng chứng kiểm thử

| Kiểm tra | Kết quả |
|---|---|
| Commerce Vitest unit | **64 passed**, 7 file |
| Commerce Vitest Neon | **71 passed**: 47 lifecycle, 18 procurement, 6 external identity |
| SSO test quyền/bearer/plugin mới | **25 passed**, native JWT/JWKS, ma trận role và dispatch/session/validation qua Better Auth handler thật |
| SSO Vitest Neon | **6 passed**, canonical org/member/team, role khác nhau qua chi nhánh, thu hồi và ban |
| Commerce TypeScript + Nitro build | Passed; build cảnh báo optional `pg-native`, không làm build thất bại |
| SSO TypeScript | Passed |
| Bun HTTP bản build | Health 200; merchant thiếu bearer 401; API organization/member cũ 404 |
| SHA-256 archive | 117/117 khớp |

Cloud test chỉ tạo/dọn fixture UUID do test sở hữu. Commerce cloud dùng DB thật, native verifier và SSO response giả lập có kiểm soát cho HTTP; SSO cloud kiểm tra DB quyền thật. Các test này không thay thế đăng nhập nhiều user qua production SSO, kiểm thử UI hoặc sandbox payment/provider.

Bộ SSO tổng thể đã chạy: **327 passed / 8 failed** (54 file, 3 file có lỗi). Các lỗi nằm ở 6 ca `app-resource-contract.test.ts` (binding resource của các app), 1 ca `orbit-app-branding.test.ts` (màu GorCer), 1 ca `storage-credential.test.ts` (401 thay 403). Không đổi các policy/app/UI/storage ngoài phạm vi để làm xanh suite. Các suite quyền Commerce mới và TypeScript SSO đều qua.

Test cloud đã giúp sửa thêm hai lỗi: bật lại store đang inactive bị guard chặn; generic read vô tình bao gồm quyền đọc giá vốn. Hồi quy đã qua sau sửa.
