# Commerce — chuẩn hoá Organization/Team theo Better Auth

Cập nhật: 04/11/2026. Chỉ sửa `commerce-business`. Phiên bản đã cài: Bun 1.4.4, Better Auth 1.7.16, Nitro 3.0.261103-rc, Drizzle 1.0.0-rc.4 và Vitest 5.1.0. Không cài dependency, sửa lockfile, chỉnh SSO hay các ứng dụng khác. [Bản tiếng Anh](better-auth-organization.en.md).

## Kết quả và ranh giới trách nhiệm

Commerce đã dùng **Organization plugin native của Better Auth**, với Drizzle adapter, cho các luồng tạo/list/get/update/full organization, tạo team và sửa team bằng org admin, danh sách member, invitation của org admin, nhận/từ chối/hủy invitation và chọn active organization/team.

Instance plugin nằm trong `lib/auth/organization.ts`, chỉ được gọi ở backend. **Không export hoặc mount HTTP handler đăng nhập của Better Auth.** Mỗi route public vẫn khai báo riêng `requireAuth("read")` hoặc `requireAuth("write")`; luồng xác thực bearer OAuth qua SSO hiện có được giữ lại.

Role ở từng team, quyền manager mời nhân viên trong team, chuyển primary owner và phân quyền order/inventory là phần mở rộng Commerce. Chúng không phải khả năng mặc định tự có khi bật plugin.

## Schema hiện tại

Tên bảng vật lý dùng snake_case trong namespace PostgreSQL `commerce`, tương ứng quy ước adapter; các field Drizzle dùng camelCase và map vào model key native như `organization`, `member`, `team`, `teamMember`.

| Bảng                      | Cột native                                                             | Phần mở rộng Commerce                                                                                        |
| ------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `organization`            | `id`, `name`, `slug`, `logo`, `metadata`, `created_at`                 | Primary owner, currency, business kind, status                                                               |
| `member`                  | `id`, `organization_id`, `user_id`, `role`, `created_at`               | Unique org/user; role org giới hạn owner/admin/member                                                        |
| `team`                    | `id`, `name`, `organization_id`, timestamps, `member_count`            | Code, địa chỉ, phí giao hàng, active của chi nhánh/store                                                     |
| `team_member`             | `id`, `team_id`, `user_id`, `created_at`, `membership_key`             | `role` và `organization_id` dùng bảo vệ tenant                                                               |
| `invitation`              | ID, org, email, role, status, team, inviter, thời hạn và thời gian tạo | Invitation chỉ cấp role member; một lời mời pending/org/email                                                |
| `session`                 | ID, token, user, thời hạn/timestamps, IP/user-agent, active org/team   | `context_key` băm theo user/client/phiên SSO đã xác thực                                                     |
| `user`                    | ID, name, email, email_verified, image, timestamps                     | SSO subject duy nhất, status, synced_at đã có                                                                |
| `account`, `verification` | Các cột core native yêu cầu                                            | Bảng nền cho validation của adapter; Commerce không lưu password/provider token hay mở API đăng nhập vào đây |

Membership đã có **UUID primary key riêng** và `created_at`, đồng thời giữ unique `(organization_id,user_id)` và `(team_id,user_id)`. Không tạo thêm tài khoản cho người thuộc nhiều team.

`team_member.organization_id` là field bổ sung cho ràng buộc bảo mật. Trigger lấy org từ team, từ chối org giả; composite FK bắt buộc user và team thuộc cùng org. FK member được deferred vì native accept-invitation tạo team assignment trước org member trong cùng transaction. `membership_key` được tính cùng cách với bản plugin đang cài.

Counter team được native adapter quản lý và được đồng bộ sau các thao tác membership riêng của Commerce. Nâng thành owner/admin sẽ dọn assignment dư; xóa org member sẽ cascade assignment và dọn active selection. Gán owner/admin org vào team bị từ chối.

Các cột `merchant_id`/`store_id` ở order, cart, warehouse và dữ liệu nghiệp vụ được giữ để bảo toàn contract và tham chiếu. FK của chúng hiện trỏ đến `organization`/`team`; chúng không phải các bảng membership trùng lặp.

## Phân quyền

```text
Organization
├── member: owner / admin / member
└── Team (chi nhánh nhà hàng hoặc store)
    └── team_member: member / manager / staff / role nghiệp vụ
```

| Chủ thể                                              | Quyền hiệu lực                                                                          |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Owner/admin org                                      | Mọi team trong org, không cần team_member, được chọn qua lại các team                   |
| Org member chưa phân công                            | Không có quyền nghiệp vụ chi nhánh                                                      |
| Team member mới                                      | Được chọn team đã phân công; chưa có quyền ghi nghiệp vụ khi chưa được cấp role phù hợp |
| Team manager                                         | Quản lý nghiệp vụ chi nhánh, mời và đổi role nhân viên thường trong team của mình       |
| Staff                                                | Đọc đơn và fulfillment trong team được giao                                             |
| Catalog/inventory/fulfillment/finance/support/viewer | Quyền theo chức năng và đúng phạm vi chi nhánh                                          |

Một user có thể là manager ở A, staff ở B. **Manager vẫn là `member` cấp org**, không trở thành org admin. Manager không tự sửa assignment, cấp manager/admin, sửa manager khác hoặc mời người vào team khác. Owner/admin org được phân công manager; chỉ owner được cấp/gỡ org admin.

Chuyển owner là transaction Commerce: nâng một member đang active thành owner, đổi primary owner của business, hạ owner trước thành admin và dọn assignment dư cùng nhau. Primary/last owner không được bị xóa hoặc rời org trước khi chuyển. Chính sách Commerce giữ một primary owner và một org role/member.

Catalog/SKU dùng chung, giá/thuế/promotion, cấu hình và báo cáo toàn org vẫn do org admin quản lý. Quyền chi nhánh không bypass state, version, stock/reserve, số tiền hoặc idempotency. Danh sách toàn bộ member/invitation/full org dành cho org admin; manager dùng danh sách có scope team. Hard delete organization được tắt trong cấu hình plugin; API active/inactive của chi nhánh vẫn có.

## Luồng mời và cấp role

1. Owner/admin mời một email qua native plugin, có thể chọn một team. Manager có endpoint mở rộng được kiểm tra quyền để chỉ mời vào team mình quản lý.
2. Khi nhận lời mời, role org và team đều mặc định **member**. Role cao hơn được cấp riêng sau khi nhận lời mời; payload invitation không được cấp admin/owner/manager.
3. Native plugin kiểm tra đúng email nhận, email đã được SSO xác minh, status và thời hạn; accept/reject/cancel và chống nhận lại được kiểm thử. Hai request nhận đồng thời chỉ tạo một membership.
4. Commerce kiểm tra lại quyền hiện tại của người mời và trạng thái team trước khi chấp nhận. Lời mời pending từ manager đã bị thu hồi quyền không tiếp tục cấp quyền được.
5. Thời hạn lời mời: 48 giờ. Giới hạn pending: 100/org; org membership và team capacity: 1.000. Khi người đủ quyền chủ động mời lại cùng org/email, lời mời pending đã hết hạn của người nhận đó được hủy trước khi tạo lời mời mới.

API trả invitation ID gắn với người nhận; app có thể dùng trong link nhận lời mời. **Chưa gửi email hoặc bật provider email** trong thay đổi này. Lời mời do manager tạo có event trong outbox hiện có; consumer chịu trách nhiệm giao nhận. Tạo invitation thành công không có nghĩa email đã được giao.

## Active organization/team và bảo mật

Middleware bearer cung cấp subject, client/application, session ID và thời hạn access token đã xác thực. `AsyncLocalStorage` giữ ngữ cảnh riêng cho request và đưa actor này vào private native API. Body/header của browser không được chọn actor. User local vẫn phải active và khớp SSO subject.

`context_key` là giá trị băm theo user/client/session. Có claim `sid` thì active selection được giữ qua refresh token trong cùng phiên SSO. Không có `sid` thì selection gắn với access token hiện tại và có thể reset khi token đổi. User, ứng dụng và các phiên SSO khác nhau không dùng chung selection.

Token session native là giá trị ngẫu nhiên chỉ ở server, không trả về làm thông tin đăng nhập. Hiệu lực context không vượt access token đã xác thực. Mỗi lần gọi đều nạp lại và kiểm tra membership/trạng thái team; selection không còn quyền bị xóa. Active IDs chỉ là ngữ cảnh giao diện, không thay thế kiểm tra quyền order/stock.

Private plugin host dùng khóa ký ngẫu nhiên theo process cho các response cookie nội bộ bị bỏ đi. Các cookie đó không được nhận ở route public. Vì vậy không cần thêm secret auth lâu dài hay sửa luồng đăng nhập SSO của hai app; cấu hình authority/audience và confidential OAuth hiện có được giữ nguyên.

Không thêm job dọn session/hủy invitation hàng loạt: bộ duyệt tự động từ chối side effect xóa/hủy toàn cục tùy chọn này. Kiểm tra hết hạn và quyền tại mỗi request vẫn hoạt động.

## API

Prefix `/commerce/organization`, dùng bearer SSO hiện có. Tên thao tác native được giữ; response theo envelope Commerce `{data: ...}`. Danh sách member/invitation theo team trả `{data,pagination}`. Đây không phải endpoint cookie có thể cắm trực tiếp `organizationClient()` mà không có adapter; frontend cần gọi backend cùng origin đã xác thực của ứng dụng.

| Method | Suffix                                                           | Nội dung chính                                                            |
| ------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------- |
| POST   | `/create`                                                        | Name, slug, optional currency/businessKind/logo/metadata; actor làm owner |
| GET    | `/list`, `/get-organization`                                     | Org của user / metadata org theo organizationId                           |
| GET    | `/get-full-organization`                                         | Full org, chỉ owner/admin org                                             |
| POST   | `/update`                                                        | organizationId và data name/slug/logo/metadata                            |
| GET    | `/list-members`                                                  | organizationId, limit/offset/searchValue; member ID và total native       |
| GET    | `/get-active-member`                                             | Role org hiện tại                                                         |
| POST   | `/update-member-role`, `/remove-member`                          | organizationId/memberId; role admin/member theo quyền caller              |
| POST   | `/leave`, `/transfer-ownership`                                  | Rời org hoặc chuyển primary owner cho memberId                            |
| POST   | `/set-active`, `/set-active-team`                                | Chọn org/team hoặc null, có kiểm tra quyền                                |
| GET    | `/active-context`                                                | Chỉ active org/team IDs, không có token                                   |
| POST   | `/create-team`, `/update-team`                                   | Tạo team; sửa tên theo scope                                              |
| GET    | `/list-teams`                                                    | Team active được truy cập, tối đa 100; API branch cũ có offset pagination |
| POST   | `/add-team-member`                                               | teamId/userId; mặc định member, phải thuộc org trước                      |
| POST   | `/update-team-member-role`, `/remove-team-member`                | Đổi/gỡ role team có kiểm tra phạm vi                                      |
| GET    | `/list-team-members`                                             | teamId/q/limit/offset, manager hoặc org admin                             |
| POST   | `/invite-member`                                                 | organizationId/email, optional teamId; role bỏ trống hoặc member          |
| GET    | `/list-invitations`                                              | Toàn org, chỉ org admin                                                   |
| GET    | `/list-team-invitations`                                         | teamId/q/limit/offset, đúng scope manager/org admin                       |
| GET    | `/list-user-invitations`, `/get-invitation`                      | Lời mời của người nhận / xem theo invitationId                            |
| POST   | `/accept-invitation`, `/reject-invitation`, `/cancel-invitation` | Vòng đời lời mời theo invitationId                                        |

Payload có field lạ bị từ chối. Không thể chọn creator userId, đổi owner/currency qua generic update, ghi context key hoặc dùng owner/admin làm role team.

Các route `/commerce/merchant/...` và nghiệp vụ chi nhánh cũ vẫn dùng được, đã chuyển query sang bảng chuẩn hoá. Không tạo view tương thích hoặc giữ bảng lõi cũ trùng lặp. Giao diện Restaurant/Marketplace không nằm trong phạm vi chỉnh sửa lượt này.

## Migration và kiểm thử

Các file triển khai chính: `database/schema.ts` và hai migration SQL mới quản lý lưu trữ; `lib/auth/organization.ts` quản lý private plugin/bridge actor SSO; `schemas/organization.ts`, `services/organization.ts`, `controllers/organization.ts` và `routes/[...path].ts` quản lý contract/API và nghiệp vụ. Các query permission, branch, studio/storefront, stock/order và importer hiện có đã được nối sang bảng lõi mới. Import package cũ `@gorth/...` được đổi sang public export `@gorth-com/...` đã được cài sẵn.

Đã chạy trực tiếp trên Neon do cấu hình hiện tại trỏ tới bằng `bun run database:migrate`:

- `20261104-better-auth-organization.sql`: giữ business IDs, đổi bảng lõi, thêm field/ID/constraint native, invitation/session context và trigger bảo vệ tenant/role/context.
- `20261104-organization-adapter.sql`: thêm các bảng core rỗng mà native Drizzle adapter yêu cầu khi validation.

Runner dùng transaction, advisory lock, checksum và đối chiếu schema ngoài Commerce. Không sửa migration cũ đã áp, reset DB hoặc import lại dữ liệu thật.

Dùng migration runner khi triển khai. Constraint membership deferred và các trigger bảo vệ là thành phần của luồng nhận lời mời native; không thay thế bằng schema reset/push chưa được rà soát.

Các lệnh xác minh: `bun run test`, `bun run typecheck`, `bun run build`, `bun run test:cloud` và chạy lại migration. Test cloud dùng fixture UUID riêng và chỉ dọn dữ liệu của chính test. Phạm vi kiểm chứng gồm native adapter, vòng đời invitation, phân quyền, active context, chuyển owner và hồi quy order/payment/stock/procurement.

Những test này không chứng minh SSO production đã phát token trong một lần đăng nhập thật, email đã giao, provider thanh toán thật hoặc giao diện hai app đã nối vào API mới.

### Kết quả đã ghi nhận

| Kiểm tra                            | Kết quả                                                                                                                                  |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run test`                      | **79/79** test, 10 file                                                                                                                  |
| `bun run test:cloud`                | **107/107** test, 4 file, một lượt đầy đủ thành công                                                                                     |
| `bun run typecheck`                 | Đạt                                                                                                                                      |
| `bun run build`                     | Đạt, production bundle Nitro                                                                                                             |
| Chạy lại `bun run database:migrate` | Đạt; checksum hợp lệ, schema ngoài Commerce giữ nguyên                                                                                   |
| Chạy production bundle bằng Bun     | Health 200; org list/invite không bearer trả 401; internal sign-up không mount trả 404; response no-store                                |
| Đối chiếu Neon sau test             | Bảng lõi mới tồn tại; merchant/store/org_member/store_member cũ không còn; tenant FK deferred đúng; không còn user fixture của bốn suite |
| Bảng core adapter                   | Account và verification đều rỗng                                                                                                         |

Trong quá trình chạy đã phát hiện và sửa query chi nhánh còn tên cột cũ và lỗi đồng bộ active context trong cùng request. Lượt cloud đầy đủ cuối đã xanh; các lượt lỗi trước đó không được tính là bằng chứng đạt. Build còn thông báo trace tùy chọn `pg-native`, không làm build lỗi; không sửa dependency để che thông báo. Server Bun tạm dùng để smoke test đã được dừng.

Tài liệu đối chiếu: [Organization](https://better-auth.com/docs/plugins/organization), [Schema](https://better-auth.com/docs/plugins/organization#schema) và source/schema của Better Auth 1.7.16 đã cài — nguồn kiểm tra field/hành vi đúng phiên bản triển khai.
