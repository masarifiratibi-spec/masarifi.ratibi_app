# T1 execution guide for the implementation agent

Read spec.md first. This document maps that stable specification to the inspected source tree and prescribes delivery order. Work on codex/t1-credit-card-statement-plan in D:/Masarifi-t1-plan, based on ratibi/main at 35b8a44150f8a03f215d7d59f2d5ff4892498f62. Confirm the branch and SHA before editing. If the checkout has moved, record the new base and inspect differences in touched areas.

## 1. Inputs and operating rules

- Product requirement is T1 and the card-detail redesign discussed in this issue.
- design-reference.html is a self-contained interaction reference. Open it in a browser. Discard its synthetic transactions, account numbers, simplified payoff formula and in-memory payment logic when implementing.
- Read root AGENTS.md, both app AGENTS.md files, their .specify/memory/constitution.md, docs/project/release-workflow.md and docs/Back end/BACKEND_MASTER_PLAN.md.
- Preserve shared main architecture. Use platform guards only where needed. Keep Apple-only assistant consent and existing Android authentication/tracking behavior.
- Qualify against a disposable PostgreSQL 17 database with the repository schema and required extensions, using test accounts. The [operating runbook](../../operations/selfhost-runbook.md) records the production target as self-hosted PostgreSQL on the VPS. The Supabase CLI and `supabase/migrations` can provide a local test harness and schema history. They are independent of the production hosting target.
- The API constitution requires an active Spec Kit package. Before backend edits, add the T1 extension to the ledger-owned package with spec.md, plan.md, tasks.md and owner mapping. Inspect apps/api/specs/005-transactions-ledger-integrity first. Cross-reference this feature specification; document reference-account metadata as a dependency.
- No external patch bundle is an implementation source.

## 2. Verified navigation and source map

Existing route /accounts/[id] is implemented through apps/mobile/app/accounts/[id]/index.tsx and apps/mobile/src/features/accounts/AccountDetailScreen.tsx.
The screen currently renders a balance, card terms, inline payoff fields, the latest three operations and account actions.

Inspect these modules in order:

1. apps/api/src/ledger/ledger.controller.ts, ledger.service.ts, ledger.repository.ts — authenticated reads, GET /api/v1/accounts/:accountId/summary, transfer commands, owner context and transaction projection.
2. apps/api/src/reference/reference.dto.ts and reference.repository.ts — signed opening balance and card terms, days 1–28.
3. apps/api/specs/005-transactions-ledger-integrity/contracts/openapi.yaml — additive read contract and error conventions.
4. apps/mobile/src/services/contracts/core-finance-service.ts, services/live/core-finance-service.ts and services/mocks/core-finance-service.ts — typed service surface, validated wire mapping and runtime selection. A filename containing mocks does not establish that production uses mock data; trace the selector.
5. apps/mobile/src/features/core-finance/core-finance-queries.ts — query keys, authenticated caching and mutations.
6. apps/mobile/src/domain/core-finance.ts and domain/financial-period.ts — established money effects and local calendar utilities.
7. apps/mobile/src/features/accounts/AccountDetailScreen.tsx and AccountForm.tsx — UI and account terms.
8. apps/mobile/app/(tabs)/add.tsx and src/features/transactions/TransactionForm.tsx — existing transfer flow and draft handling.
9. apps/mobile/src/domain/credit-card-payoff.ts — exact existing payoff algorithm.
10. apps/mobile/src/design-system/typography.ts, state/SensitiveVisibilityProvider and utils/format-financial-value — actual fonts and privacy formatting.
11. apps/mobile/src/localization/messages/ar.ts and en.ts — every new UI string in both languages.

Critical facts:
- getAccountSummary returns at most 25 recent operations. This is not statement history.
- Current transfer navigation preselects this account as SOURCE. A card repayment requires this card as DESTINATION.
- Positive confirmedMinor is a credit balance. Debt is the negative side.
- occurredAt is the established transaction time. No bank posting date was established.
- Date helpers for a cycle starting on a day cannot be blindly used for a statement closing at that day's end.

## 3. Target read contract

See the ledger package's `contracts/t1-credit-card-statement.draft.yaml` for the Step A review contract. The existing OpenAPI stays authoritative for routes currently served.

Proposed new owner-authenticated route:
GET /api/v1/accounts/:accountId/credit-card-statement

Implement it under the ledger controller/service/repository. Use the repository's normal success/error envelope. The following describes required payload semantics, not an instruction to bypass existing DTO conventions.

Common fields:
- accountId, currencyCode, timeZone, calculatedAt and the owner-wide `ledgerVersion` from the same consistent snapshot as the estimate.
- status available, incomplete or unavailable; stable reason code for missing terms, missing timezone, insufficient history or unsupported account type.
- signedConfirmedMinor, debtMinor, creditBalanceMinor, all evaluated at calculatedAt from the same effective ledger snapshot.
- configuredCreditLimitMinor, estimatedAvailableMinor and overLimitMinor, nullable when the limit is unknown.
- configuredMinimumPaymentMinor, displayed as recorded metadata.

Available statement fields:
- closingDate, periodStartInclusive, periodEndExclusive, dueDate.
- closingDebtMinor, repaymentsAppliedMinor, otherCreditsAppliedMinor, remainingDueMinor.
- nextClosingDate, nextPeriodStartInclusive, newCyclePurchasesMinor, newCycleRefundsMinor, otherNewCycleDebitsMinor.
- estimationBasis recorded_occurrence_time and allocationPolicy oldest_debt_first.
- `signedCarryoverMinor` is the position before cycle start. `signedOpeningInPeriodMinor` is any opening inside the completed cycle. Keep both separately labeled and traceable without counting an opening twice.

Missing monetary information is null with a reason. Zero means a known computed zero. The screen can still display a known current balance when the statement is unavailable.

The existing ledger wire format uses JSON integers. Keep PostgreSQL bigint exact until safe-range validation, including sums and derived fields.

For drill-down, reuse current account filters and add a period selector or an exclusive upper bound where needed. Use the statement's interval and as-of horizon. Compare `ledgerVersion` with the transaction page and refresh both reads on a mismatch. Refresh across cutoff, any known future-effective record becoming effective, or a terms/timezone change even when no ledger write changes the version. A ledger version alone does not freeze a period or the passage of time. Never add a second transaction-write endpoint.

## 4. Date and accounting algorithm

1. Resolve the authenticated owner, account, account type, currency, timezone and terms.
2. Capture one as-of timestamp and one consistent database snapshot for related calculations. Exclude future-effective transactions.
3. Find the most recent configured closing day whose local day has fully ended as of now. Boundary is the next local midnight. Construct dates using timezone-aware utilities, not fixed 24-hour addition.
4. Previous boundary is the midnight after the previous month's closing day. Period is [previous boundary, latest boundary). Future cycle starts at latest boundary.
5. Due date is the earliest date with paymentDueDay strictly greater than closingDate. Equal day numbers mean next month. Do not claim this equals every bank's convention.
6. Read confirmed effective account effects, including linked originals, through a bounded number of database queries. Reuse existing ledger inclusion rules. Obtain cutoff balance from all effects before cutoff, including opening and carryover.
7. If account/history coverage does not span the cycle start, mark incomplete. Explicitly stored opening balances are accounting anchors, not purchases. Do not invent a coverage flag from the mere presence of one transaction.
8. Derive closing debt D=max(0,-balanceAtCutoff). Replay effective post-cutoff credits in deterministic order (occurredAt then stable transaction identity), allocating appliedMinor = min(max(0, creditAmountMinor), remainingDueMinor) to closing debt, then subtracting appliedMinor from remainingDueMinor and keeping any unapplied credit separate. Store allocations by actual kind so repayments and other credits reconcile. Negative new activity does not add to D.
9. Do not classify positive compensating postings from a revision as repayments. A deleted credit no longer reduces D. For the estimate, a linked refund or reversal becomes effective at the later of its own occurrence and its original's effective occurrence. This prevents a backdated correcting operation from changing the statement before its original exists. For an effective reversal of a post-cutoff operation, remove the original and the cancelling reversal from allocation eligibility, and preserve both balance effects. A reversal after cutoff of an operation before cutoff preserves the closing position and is a separate next-cycle correction. Replay other eligible credits after removing cancelled contributions.
10. Compute new-cycle activity with the same effective semantics. Refunds linked to previous-cycle purchases are presented as credits to prior debt, not silently subtracted from new-cycle purchases. Keep totals internally reconcilable.
11. If correction reconstruction cannot be established using existing read semantics, produce incomplete and escalate the exact case to the reviewer. Do not silently fall back to raw postings or raw transaction sums.
12. Compute current debt/credit/capacity from confirmed effective effects at the same as-of horizon. Existing account summaries include committed postings and may include operations up to five minutes in the future. Do not feed that unadjusted balance into an as-of calculation. Reconstruct the as-of balance through established ledger semantics, keep the existing summary API unchanged, and test the temporary difference. Keep the configured minimum distinct from the estimated due.
13. Return the estimate and calculation time. No bank-confirmed labels.

Examples in SAR minor units:
- Empty established account, no activity, valid terms: available, debt 0, due 0.
- Signed balance +400000: debt 0, credit 400000. With limit 1000000, available estimate 1400000.
- Signed balance -400000: debt 400000, credit 0, available 600000 with the same limit.
- Closing debt 320000, new purchases 80000: due 320000, current debt 400000.
- Then incoming transfer 100000: due 220000, current debt 300000. New purchases remain 80000.
- Then incoming transfer 220000: due 0, current debt 80000.
- Then incoming transfer 100000: due 0, current credit 20000. Excess transfer remains valid under existing transfer rules.
- Independent tiny-credit regression: closing debt 320000 and credit 100 gives due 319900, applied credit 100.
- Independent example: closing debt 320000, post-cutoff refund 50000 linked to a previous purchase: due 270000, repayments 0, other credits applied 50000.
- Closing day 5, due day 28, now 8 December: completed cutoff 6 December 00:00 local, due 28 December, next closing 5 January.
- Closing day 5, due day 3: due 3 January for a 5 December close.
- During 5 December before midnight, the completed close remains 5 November.
- New account opened 8 December with debt: current debt is known, the 5 December statement is unavailable/incomplete.

## 5. Ordered implementation tasks

### Step A — Baseline and source contract
Record base SHA and branch. Read the source map and run existing affected tests before changing code. Save commands, exit codes and failures in acceptance.md. Verify transfer direction and signed balance with an existing disposable-ledger test. Document effective-history handling. Create the required ledger spec extension and additive API schema.

Senior review gate A: approve exact money/date/history contract and golden cases before UI work. Reviewer checks source evidence, not only this document.

Gate A must identify the concrete source of history-coverage evidence (creation/opening/import provenance), including an established account with zero activity. If the source cannot establish coverage, document the precise missing metadata and the smallest additive solution before proceeding. Routine supported revisions/refunds must be reconstructed successfully; an always-incomplete response is not acceptance. Also confirm the common as-of horizon against existing future-timestamp tolerance.

### Step B — Server statement read
Add the owner-scoped read at the existing ledger boundary. Keep aggregation out of React. Reuse the read authorization and error response patterns. Add the server test matrix below with real commands. Inspect query plans for a long-history account; eliminate per-transaction queries. If an index is necessary, add a narrowly scoped migration and checksum using repository scripts.

Senior review gate B: test all golden cases, cross-period original lookup, effective corrections and two-owner isolation. Check bounded queries and snapshot consistency.

### Step C — Mobile contract and data
Add the service method and wire validation in contracts/live adapters. Add demo data only to the explicit mock/demo path. Add a query enabled only for credit cards. Include owner identity and account in its cache key. Reuse existing cached snapshot/stale/error treatment. Never reuse another owner's cached statement.
Invalidate/refetch after payment, refund, delete/restore, transaction edits, account terms changes, relevant sync updates, app resume across cutoff and timezone changes. If stale data is retained, mark it stale.

Senior review gate C: verify live wire mapping, owner-scoped cache, unavailable/error states and refresh after ledger changes before integrating the final screen.

### Step D — Card UI
Extract a small card-statement section from AccountDetail only when it keeps responsibilities clearer.
Use the existing screen header and account navigation.
Render:
1. Card identity and debt/credit headline. Show capacity only with a known limit; label it estimated.
2. Latest completed statement and its calculated remaining amount, due date and recorded minimum.
3. Record-payment and detail actions. Detail shows closing debt, actual repayments applied, other credits and remaining amount.
4. Next-cycle purchases and their operation drill-down.
5. Collapsed card settings with account terms and the expandable payoff calculator. Link the header settings button to this panel.
6. Existing recent activity and view-all navigation.
Keep existing edit/transfer/archive behavior reachable. Show card-specific layout only for credit_card accounts.
Use native UI components and existing typography, not a WebView of the prototype. Format all amounts through sensitive-value helpers. Mask the opened sections and accessibility labels too. Avoid passing raw financial values into analytics.
Use inline loading/unavailable/retry states for the new section so existing account detail remains usable.

Senior review gate D: inspect the rendered card states, native accessibility, masked amounts and cash-account regression against the source and design reference.

### Step E — Record repayment
Extend AddRoute with optional destinationAccountId and a narrow payment-origin indicator if required for return navigation. Validate one scalar ID, owner, active status, type and currency through the existing read/server boundaries.
Add initialDestinationAccountId to TransactionForm as an optional prop. For this entry, initialize transfer type and card destination. Source is a separate active same-currency account. Existing generic accountId keeps its meaning for old callers.
Preserve draft restoration. An incoming prefill must not overwrite a meaningful restored draft without the existing conflict/confirmation flow.
Reuse POST /api/v1/transfers and its preview/confirmation and operationId. Stable retries reuse the same operationId. Do not create a new operationId every retry.
Allow source selection, amount and date edits. Retain fee handling and source/destination currency rules. For backdated repayment, refresh the resulting estimate rather than predicting with an oversimplified subtraction.
On success, update/invalidate account balances, transactions and the statement query, then return to the originating card. Test background/resume and navigation cancellation.
Reuse existing reverse/delete/correct routes; do not invent a new undo ledger.

Senior review gate E: trace source debit and destination credit through the real transfer contract; verify duplicate prevention, draft behavior, cancellation and refreshed statement totals.

### Step F — Validate and review
Run targeted server and mobile tests, lint/type checks and required repository gates. Build/check Android and iOS as required by the release workflow. Use disposable records for device evidence.
Capture Arabic/English and hidden/revealed states. Run actual source-selection, payment confirmation and return-to-card journey.
Submit the exact diff, commands, passing/failing results and screenshots to the reviewer. A static screenshot is not proof of live accounting.

Senior review gate F: accept the exact candidate SHA only after the complete journey and required Android/iOS evidence pass. Record any unavailable platform check as a blocker, not a pass.

## 6. Test map and exact starting commands

Server prior art:
- apps/api/test/integration/ledger/ledger-read.integration.spec.ts
- apps/api/test/integration/ledger/account-opening.integration.spec.ts
- apps/api/test/integration/ledger/transfer.integration.spec.ts
- apps/api/test/integration/ledger/refund-reversal.integration.spec.ts
- apps/api/test/integration/ledger/refunded-revision.integration.spec.ts
- apps/api/test/integration/ledger/delete-restore.integration.spec.ts
- apps/api/test/integration/ledger/financial-invariants.integration.spec.ts
- apps/api/test/integration/ledger/concurrency.integration.spec.ts
- apps/api/test/contract/ledger/ledger-openapi.contract-spec.ts
- apps/api/test/contract/ledger/client-mapping.contract-spec.ts
- apps/api/test/security/ledger/ownership-boundary.spec.ts

Mobile prior art:
- apps/mobile/src/features/accounts/AccountDetailScreen.test.tsx
- apps/mobile/src/services/live/core-finance-service.test.ts
- apps/mobile/src/features/core-finance/core-finance-queries.test.ts
- apps/mobile/src/features/transactions/TransactionForm.test.tsx
- apps/mobile/src/domain/financial-period.test.ts

Create the statement-read integration test beside existing ledger tests. Use createLivePool/describeLiveDatabase and documented disposable DB setup. Never call a skipped DB suite a pass.

From apps/api:
- npm run typecheck
- npm run lint
- npm run test:ledger:integration
- npm run test:openapi
- npm run test:ledger:security

From apps/mobile:
- npm run typecheck
- npm run lint
- npm test -- --runInBand --runTestsByPath src/features/accounts/AccountDetailScreen.test.tsx src/services/live/core-finance-service.test.ts src/features/core-finance/core-finance-queries.test.ts src/features/transactions/TransactionForm.test.tsx
- npm run check:frontend-quality

Add the new test paths to targeted commands. Verify scripts against the checked-out package.json before execution. Run migration checks only when migrations change. If dependencies/platform build tools are missing, record the concrete blocker and finish independent checks.

Required tests beyond golden examples:
- 130 or more operations where the earliest operation affects the due amount.
- Boundary at cutoff minus 1 ms and exactly cutoff in owner timezone; year rollover and DST transition.
- Foreign-owner account ID and foreign-owner payment source both rejected.
- Unconfirmed/pending/review-required/conflicted operations excluded according to authoritative server semantics.
- Operation timestamped within the API's allowed five-minute future tolerance: exclude it consistently from all statement-read metrics until effective; reconcile the temporary difference from the existing account summary. Verify results after the timestamp is reached.
- Cross-cycle refund with original outside response page.
- Outgoing transfer from card increases card debt and does not count as repayment.
- Transfer fee debits source as existing contract specifies; card receives principal.
- Delete/restore/reverse/revise payment and purchase; figures recompute without counting compensating entries as payments.
- Retry identical operation, concurrent payments, stale preview, and response lost after server commit.
- Positive credit, unknown limit, over-limit, missing terms, incomplete history, unsupported account type and old-backend 404.
- All three prototype modes, dynamic text, RTL/LTR, screen reader, privacy masking and stale cache.
- Cash account detail, ordinary transfer and existing calculator regression.

## 7. Division of work and reviewer handoff

A lower-cost implementation agent completes one gate at a time and reports a compact evidence packet. Do not delegate one shared file to multiple concurrent editors.

Suggested packets:
1. API contract and ledger implementation with tests.
2. Mobile adapter/query and contract tests.
3. Card screen, localization and repayment entry.
4. Device evidence and final fixes.

The primary reviewer independently checks the diff at every gate, reruns targeted tests and traces one real payment. Specific review questions:
- Is positive balance ever shown as debt?
- Can a 26th/101st operation change an incorrectly truncated result?
- Can a revision create a fake repayment?
- Does a payment actually credit the card destination?
- Are hidden values leaked through breakdown, accessibility or logs?
- Are old API callers and cash accounts still valid?
- Are displayed due dates based on the explicit convention?
- Are any tests skipped, flaky or run against the wrong build?
- Does the exact tested artifact match the delivered SHA?

Do not mark T1 complete until accounting, live mobile flow and both platform gates have evidence. Explain blockers individually. After review, open a PR into main. Merge/release is a separate user-directed step.

## 8. Copyable prompt for the implementation model

Implement T1 using docs/plans/t1-credit-card/spec.md and this execution guide on codex/t1-credit-card-statement-plan. Read the repository instructions and source map first. Start with gate A and B; show the API/date/ledger contract and golden test outcomes before spending effort on UI. Use the reference HTML only for interaction/appearance. Respect positive-credit balance semantics, complete ledger history, cross-period refunds, existing transfer idempotency and card-as-destination repayment. Keep changes focused and readable. Run actual targeted tests and report skipped checks honestly. At each gate provide changed files, test commands/results, remaining uncertainty and the exact commit. Await the reviewer response at each review gate, then fix findings and continue. Finish with device evidence for both platforms and a PR-ready change summary.
