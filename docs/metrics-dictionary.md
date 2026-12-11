# DeweyMKTapp — Marketing Metrics Dictionary

## 1. Core Meta Delivery & Engagement Metrics

| Metric | Calculation / Source | Definition & Business Meaning |
|---|---|---|
| **Spend** | Meta Insights `spend` | Total advertising expenditure in VND. |
| **Impressions** | Meta Insights `impressions` | Total number of times ads appeared on screen. |
| **Reach (Cộng dồn)** | `SUM(InsightsDaily.reach)` | Cumulative reach: the sum of daily, per-object reach over the filtered period/accounts. It is **not** deduplicated — a person reached on several days or through several accounts is counted again. Always labelled **"Reach (Cộng dồn)"** with a disclaimer (see §5). |
| **Clicks** | Meta Insights `clicks` | Total clicks across all parts of the ad (including link, profile, expansion). |
| **CTR** | `(Clicks / Impressions) * 100` | Click-Through Rate expressed as a percentage. |
| **CPC** | `Spend / Clicks` | Average cost per click in VND. |
| **CPM** | `(Spend / Impressions) * 1000` | Cost per 1,000 impressions in VND. |
| **Frequency** | `Total Impressions / Total Reach (Cộng dồn)`; `null` (N/A) when reach = 0 | Average per-day repetition over cumulative reach. Usually lower than the period frequency in Meta Ads Manager, which divides by deduplicated reach. Never defaulted to 1.0. |
| **CTR vs Benchmark** (`ctrVsBenchmark`) | `((CTR - benchmarkCtr) / benchmarkCtr) * 100` | Fast-testing CTR check for 1–2 day ad tests (see §6). |

## 2. Lead & Conversion Metrics

### 2.1 Meta Leads vs CRM Qualified Leads
A strict boundary is maintained between **Meta advertising leads** and **downstream CRM admissions leads**:
- **Meta Leads**: High-funnel inbound contacts captured directly through Meta advertising channels (Instant Forms, Messenger conversations, Website Pixel forms).
- **CRM Qualified Leads (QL)**: Admissions candidates verified by school admissions counselors meeting Dewey enrollment criteria.

### 2.2 Meta Action Types Mapping
Meta returns conversion events in the `actions` array `[{ action_type, value }]`. These must be mapped without double-counting:

| Business Metric | Meta `action_type` | Description |
|---|---|---|
| **Instant Form Leads** | `lead`, `onsite_conversion.lead_grouped` | Submissions via native Facebook/Instagram Lead Forms. |
| **Website Leads** | `offsite_conversion.fb_pixel_lead` | Submissions via Dewey landing pages tracked by Meta Pixel / CAPI. |
| **Messaging Conversations** | `onsite_conversion.messaging_conversation_started_7d` | New messaging conversations initiated via Messenger / Direct. |
| **Messaging First Replies** | `onsite_conversion.messaging_first_reply` | Initial customer response in messaging funnel. |
| **Landing Page Views** | `landing_page_view` | Successful page load following an ad click. |
| **Link Clicks** | `link_click` | Clicks redirecting to destination URLs. |

### 2.3 Cost Per Result Metrics
- **CPL (Cost Per Lead)**:
  $$\text{CPL} = \frac{\text{Spend}}{\text{Meta Leads}}$$
- **Cost per Messaging Conversation**:
  $$\text{Cost per Conversation} = \frac{\text{Spend}}{\text{Messaging Conversations}}$$

## 3. Handling Unavailable CRM Metrics
Meta Leads always come from `InsightsDaily.leads` (overview and executive use the same rows and filters, so their totals match). CRM metrics depend on a 3-state `crmStatus`:

| `crmStatus` | Condition | QL, CPQL, Lead→QL %, QL→Enrolled % | Alerts |
|---|---|---|---|
| `NO_DATA` | CRM not imported for the scope: `CrmLead` table empty **and** no `CRM_CSV_IMPORT` log, **or** Meta leads exist in the period/filters with no CRM leads for it (`NO_CRM_LEADS_IN_PERIOD`) | `null` → `N/A` + "Chưa có dữ liệu CRM" | Lead-quality / QL alerts disabled (Funnel, Recommendations) |
| `IMPORT_ERROR` | Only an actual import failure: the latest `CRM_CSV_IMPORT` failed (`severity = ERROR` / `status = FAILED`) | `null` → `N/A` + "Lỗi nhập dữ liệu CRM" | Import warning shown instead of ad-quality alerts |
| `CONNECTED` | Otherwise | Actual values | Normal funnel diagnostics |

- **Rule**: Never replace unavailable CRM metrics with `0` or `0%`.

## 4. Aggregation Rules
1. **Reach is cumulative and labelled**: Summing daily reach over $N$ days yields gross touchpoints, not unique reach. The app reports `SUM(reach)` only under the label "Reach (Cộng dồn)" with the tooltip/footnote in §5; it is never presented as unique reach.
2. **Action Type Deduplication**: If a campaign tracks both `onsite_conversion.lead_grouped` and `lead`, the sync engine must ensure events are not double-counted when aggregating total Meta Leads.
3. **Pacing & Forecasting**:
   - Pacing: Percentage of allocated budget consumed relative to elapsed campaign duration.
   - Forecast: Projected end-of-period spend based on 7-day trailing velocity.

4. **KPI Targets (dashboards)**: Overview and Executive read `KpiTarget` rows with `grade = 'ALL'` only (per-grade dashboard targets are deferred). A campus view uses that campus' rows; the system view uses a `campus = 'ALL'` summary row when present, otherwise the sum of campus rows — never both. When no row matches, target and attainment % are `null` (N/A + "Chưa đặt KPI"); no default (e.g. 150 leads / 50M) is fabricated.

## 5. Cumulative Reach Disclosure (UI copy)
- **Label**: `Reach (Cộng dồn)` on KPI cards (Overview, Executive) and table headers (Optimization, Content).
- **Reach tooltip**: "Tổng lượt tiếp cận cộng dồn theo từng ngày và từng chiến dịch trong khoảng thời gian lọc. Một người dùng nhìn thấy quảng cáo ở nhiều ngày hoặc nhiều tài khoản khác nhau có thể được tính lặp lại."
- **Footnote** (shown when the range is ≥ 2 days or > 1 account is in scope): "Số liệu Reach cộng dồn theo ngày/tài khoản, chưa khử trùng lặp người dùng xuyên suốt kỳ."
- **Frequency tooltip**: "Tần suất hiển thị trung bình tính trên tổng Reach cộng dồn (Tổng Impressions / Tổng Reach cộng dồn). Chỉ số này phản ánh mức độ lặp lại trung bình theo ngày, thường thấp hơn tần suất tích lũy cả kỳ trên Meta Ads Manager."

## 6. CTR vs Benchmark (`ctrVsBenchmark`)
Built for high-budget, 1–2 day ad tests (replaces the 3-day CTR trend):
1. If the ad/object has **< 1,000 impressions** in the selected period → `null` (UI: `N/A`, subtext "Đang lấy mẫu").
2. `benchmarkCtr` = rolling **14-day** weighted CTR, `SUM(clicks) / SUM(impressions) * 100`, over ad-level `InsightsDaily` of the **same `AdAccount` and `Campaign.objective`**, window ending on the selected end date.
3. If the account has **< 10,000 impressions** in that 14-day window (or the objective group has none) → `benchmarkCtr = 1.5%` (marked `FALLBACK`, shown with `*`).
4. `ctrVsBenchmark = ((adCtr - benchmarkCtr) / benchmarkCtr) * 100`. The UI shows both the % variance and the benchmark value. The REFRESH_CREATIVE rule fires when frequency ≥ threshold and `ctrVsBenchmark < -20%`.

## 7. Channel Classification (`AdSet.destinationType`)
Channels (Messenger / LeadAds / Conversion) come from the ad set conversion location synced from Meta (`destination_type`), never from campaign-name keywords:

| Priority | Source | Mapping |
|---|---|---|
| 1 | `AdSet.destinationType` | `MESSENGER`, `INSTAGRAM_DIRECT`, `WHATSAPP` → Messenger; `ON_AD` → LeadAds; `WEBSITE` → Conversion. Other values (e.g. `PHONE_CALL`) → unknown. |
| 2 | `InsightsDaily.actionsJson` (legacy rows, destinationType null) | `onsite_conversion.messaging_conversation_started_7d` → Messenger; any `offsite_conversion.*` → Conversion; `lead` / `onsite_conversion.lead_grouped` → LeadAds. Website is checked before `lead` because Meta's aggregate `lead` also counts pixel leads. |
| 3 | `Campaign.objective` | `MESSAGES` → Messenger; `LEAD_GENERATION` → LeadAds; `CONVERSIONS`, `OUTCOME_SALES` → Conversion. `OUTCOME_LEADS` is ambiguous and not mapped. |
| — | none matched | "Chưa xác định" (shown as its own bucket; excluded when a channel filter is applied). |

`destination_type`, `objective` and ad creatives are read during Meta Sync with read-only `GET /?ids=...` batches (50 IDs per call).
