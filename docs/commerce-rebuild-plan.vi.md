# Commerce rebuild — phương án đã được phê duyệt

Người dùng đã cho phép migration bỏ IAM nội bộ Commerce, gồm session/account/verification và cột identity dư, giữ dữ liệu thương mại; đồng thời mở rộng phạm vi sang API quyền SSO.

Phương án này đã được triển khai và migration cloud đã commit ngày 2026-11-04. Báo cáo hiện hành: [Tiếng Việt](commerce-rebuild.vi.md), [English](commerce-rebuild.en.md).

Các lần bộ duyệt từ chối trước xác nhận đã được giải quyết bằng migration bổ sung có checksum/transaction, kiểm tra fingerprint dữ liệu thương mại và nguồn quyền SSO thật. Không xóa lịch sử migration đã áp hoặc khôi phục IAM vào runtime Commerce.
