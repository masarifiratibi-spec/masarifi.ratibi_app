# T2 and T3 · Salary-cycle forecast and financial status

## Problem Statement
The daily salary allowance tells a person how much they can spend. It does not answer “what will remain before my next salary if I continue at this pace?” A colour alone cannot explain the result.

## Solution
T2 estimates the signed balance of the current salary-cycle budget immediately before the next salary. T3 interprets that same estimate against one day's opening allowance. The amount, status and explanation share one calculation. The owner approved the UI concept and implementation plan on 2 December 2026.

## User Stories
1. As a salary user, I want my forecast to exclude savings accumulated before this cycle so I can understand this cycle's budget.
2. As a new-cycle user, I want to see when my forecast will become available so I can still use my daily allowance.
3. As a user with days of zero spending, I want those days included so the pace reflects my actual habits.
4. As a user spending today, I want purchases already accounted for in the estimate to replace today's expected spending.
5. As a user exceeding today's estimated spending, I want the excess reflected immediately.
6. As a user with bills, I want each commitment counted once so my balance is meaningful.
7. As a user receiving a refund, I want confirmed money restored once, while past purchases still inform my spending pace.
8. As a user approaching payday, I want to distinguish sufficient headroom, a narrow margin, and a projected shortfall.
9. As a user hiding amounts or relying on a screen reader, I want privacy and readable status text alongside its visual indicator.
10. As a user checking an old or incomplete cycle, I want to know when a current estimate is unavailable.
11. As a user adjusting spending, I want the explanation to show how a daily reduction changes the projected amount under the same assumptions.

## Implementation Decisions
- Use the current owner's salary-cycle budget, currency and local calendar. Exclude opening savings, the next salary, internal transfers and unconfirmed entries. Align available funds and reserved unpaid commitments with the salary screen for the same cycle and timestamp.
- Start forecasting after three completed, observed local days in this cycle. Count covered zero-spend days. Missing coverage is unknown. When the salary is received partway through the first day, begin counting on the following complete local day.
- Daily pace P = gross eligible discretionary purchases on completed days / number of those days. Paid obligations already budgeted are excluded from this pace and from today's discretionary purchases. Reuse ledger correction/deletion semantics. A real refund is distinct from a voided or corrected purchase.
- Let N be days through the final day before next salary, including today. Let A be currently available after posted effects and outstanding reservations. Let S be today's gross eligible purchases. Forecast F = A − max(0, P − S) − P × (N − 1). Include only effects visible at the calculation instant. Confirmed refunds enter A exactly once through net ledger effects. Refunds do not reduce P or S.
- Freeze today's colour threshold H at the start of the owner's local day: opening cycle availability after reservations / N. Use the salary allowance's currency-minor-unit floor, with negative threshold clamped to zero. Explicit zero forecast is yellow, including when H is zero. F < 0 is red; 0 ≤ F < H or F = 0 is yellow; positive F ≥ H is green. Fixed intraday H applies to refunds as well as spending. Threshold resets next local day.
- Engineering proposal for rounding: calculate projected spending with exact rational amounts, round the total once to nearest minor unit (half up), subtract from A, and classify the same signed amount displayed. Use audited opening inputs or a durable owner/cycle/day opening snapshot. Do not substitute current availability on first screen open. If opening evidence is unavailable, expose the reason and withhold the colour.
- Missing or expired cycle, invalid horizon, inconsistent scope or insufficient history must not produce a reassuring zero. Offline data must identify the timestamp and must not claim a fresh financial status.
- Optional reduction illustration uses the same horizon and inputs. Cap the adjusted pace at zero. It never changes ledger data.

## Testing Decisions
Use seeded ledger and obligations through the owner-authenticated planning summary as the principal financial acceptance seam. Verify the actual salary route renders the same forecast in monthly and other supported paths, including stale/hidden states, Arabic RTL and English. Test observable outcomes, not private helpers. The numeric acceptance record in the handoff accompanies this spec.

## Out of Scope
Implementation before design review, lock-screen widgets, push alerts, a bank-wide cash balance, T1 changes, T4 photo capture/upload, deployment and store release.

## Further Notes
The approved rules and numeric examples are binding. Opening reconstruction, receipt-to-cycle mapping and rounding need source verification in Step A. Escalate material differences before implementation continues. A screen change requires explicit preview approval.
