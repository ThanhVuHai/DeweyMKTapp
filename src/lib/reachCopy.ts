/**
 * Vietnamese UI copy for cumulative Reach / Frequency (DEW-302). Client-safe.
 * Reach in this app is SUM(InsightsDaily.reach): it is cumulative by day and by
 * object and is NOT deduplicated across the period like Ads Manager's reach.
 */

export const REACH_LABEL = 'Reach (Cộng dồn)';

export const REACH_TOOLTIP =
  'Tổng lượt tiếp cận cộng dồn theo từng ngày và từng chiến dịch trong khoảng thời gian lọc. Một người dùng nhìn thấy quảng cáo ở nhiều ngày hoặc nhiều tài khoản khác nhau có thể được tính lặp lại.';

export const REACH_FOOTNOTE =
  'Số liệu Reach cộng dồn theo ngày/tài khoản, chưa khử trùng lặp người dùng xuyên suốt kỳ.';

export const FREQUENCY_TOOLTIP =
  'Tần suất hiển thị trung bình tính trên tổng Reach cộng dồn (Tổng Impressions / Tổng Reach cộng dồn). Chỉ số này phản ánh mức độ lặp lại trung bình theo ngày, thường thấp hơn tần suất tích lũy cả kỳ trên Meta Ads Manager.';

/** Inclusive number of calendar days between two YYYY-MM-DD strings (1 for the same day). */
export function inclusiveDayCount(dateFrom: string, dateTo: string): number {
  const from = Date.parse(`${dateFrom}T00:00:00Z`);
  const to = Date.parse(`${dateTo}T00:00:00Z`);
  if (Number.isNaN(from) || Number.isNaN(to)) return 0;
  return Math.floor((to - from) / 86_400_000) + 1;
}

/** Footnote is shown when the range spans >= 2 days or more than one account is in scope. */
export function shouldShowReachFootnote(params: { dateFrom: string; dateTo: string; accountCount: number }): boolean {
  return inclusiveDayCount(params.dateFrom, params.dateTo) >= 2 || params.accountCount > 1;
}
