# T1 Credit Card Statement and Account Detail Redesign

## Problem Statement

Card owners see a raw balance, account terms and a payoff calculator before they can understand what belongs to the completed statement, when it is due, and what belongs to the next cycle. The recent activity preview cannot reliably calculate a statement. Positive ledger balances can be misinterpreted as debt.

## Solution

Extend the existing credit-card detail journey with a debt/credit overview, an estimated completed statement and due date, next-cycle activity and transaction drill-down. Record repayments through the existing transfer journey, with the card as destination. Place terms and the existing payoff calculator below the primary information.

The user approved an account-detail-to-payment acceptance journey, cutoff/refund tests and both Android and iOS validation. The prototype supplies interaction and visual direction. Its illustrative amounts and simplified calculations are not the financial contract.

## User Stories

1. As a card owner, I want the name, currency and masked identifier, so that I recognize the account.
2. As a card owner, I want debt distinguished from positive account credit, so that I understand my position.
3. As a card owner, I want estimated available credit when a limit is known, so that I understand capacity.
4. As a card owner, I want over-limit debt visible, so that a clamped indicator does not conceal it.
5. As a card owner, I want the completed statement identified by closing date, so that I recognize its period.
6. As a card owner, I want remaining statement debt beside its due date, so that I can plan repayment.
7. As a card owner, I want closing debt, repayments and other credits explained, so that I can reconcile the result.
8. As a card owner, I want purchases after cutoff shown separately, so that I understand the next cycle.
9. As a card owner, I want to open all relevant operations, so that totals are auditable.
10. As a card owner, I want refunds and corrections labeled correctly, so that they do not appear as repayments.
11. As a card owner, I want all pages included in the calculation, so that older transactions are counted.
12. As a card owner, I want dates interpreted in my timezone, so that cutoff-day entries are consistent.
13. As a card owner, I want backdated changes reflected, so that the estimate follows my records.
14. As a card owner, I want an estimate label and calculation time, so that I understand provenance.
15. As a card owner, I want an unavailable state for insufficient information, so that zero does not imply certainty.
16. As a card owner, I want to complete terms through the existing editor, so that I can enable the estimate.
17. As a card owner, I want opening/carried debt distinguished from purchases, so that totals are meaningful.
18. As a card owner, I want to record repayment from an eligible account to my card, so that both balances update.
19. As a card owner, I want to review source, destination, amount and date, so that the record is correct.
20. As a card owner, I want partial, full and excess repayments handled, so that balances remain correct.
21. As a card owner, I want retries to avoid duplicate transfers, so that connectivity does not duplicate records.
22. As a card owner, I want existing correction and undo actions, so that I can fix a mistaken entry.
23. As a card owner, I want all affected views refreshed after edits, so that the result is visible.
24. As a card owner, I want cached data labeled stale during an outage, so that I understand its age.
25. As a card owner, I want all sensitive amounts masked consistently, so that privacy preferences apply.
26. As an Arabic or English speaker, I want readable dates, numbers and actions in my language, so that I can use the feature confidently.
27. As a screen-reader user, I want labeled actions and text statuses, so that meaning is accessible.
28. As an Android or iPhone user, I want identical accounting outcomes, so that platform choice does not alter results.
29. As a cash or bank account owner, I want my established account journey preserved, so that it remains usable.
30. As an account owner, I want server-side ownership enforcement, so that other users cannot access my finances.

## Implementation Decisions

- Ledger owns accounting computation. Reference metadata supplies dates, limit and currency.
- Introduce an additive authenticated server statement read. Do not compute from the 25 recent summary transactions or three displayed rows.
- Use confirmed effective ledger state with existing reversal, revision, deletion and restoration semantics. Identify effective incoming transfers before classifying credits as repayments.
- Use one as-of horizon for all statement-read balances and activity. Existing account summaries can include committed operations timestamped slightly in the future; do not mix that raw balance with an as-of statement. Preserve the existing summary contract and reconcile any difference explicitly in tests.
- Money uses integer minor units. Keep exact PostgreSQL bigint arithmetic and publish safe JSON integers, matching the existing ledger API. Reject values outside the safe integer range before converting.
- Signed confirmed balance B gives debt max(0,-B) and credit max(0,B). With known limit L, estimated available credit is max(0,L+B). An unknown limit produces unavailable capacity. The prototype's positive 4,000 debt example is incorrect for this ledger.
- Cutoff is local midnight immediately after the configured closing day. A statement interval starts immediately after the previous closing day and ends at this cutoff, exclusively. Until the closing day finishes, use the previous month's completed statement.
- Due date is the first configured due day strictly after the closing date. This proposed convention uses recorded occurrence dates, not bank-confirmed posting metadata.
- Retain day range 1–28. Missing timezone or terms produces explicit unavailable reasons.
- Reconstruct the cutoff balance including known opening and carryover. Use Masarifi account creation as the earliest covered instant, including established zero-activity accounts. A midcycle creation yields incomplete status. Transaction-level import lineage cannot establish earlier full-period coverage, and supported revisions and refunds must still be reconstructed.
- A linked refund or reversal becomes effective for the estimate no earlier than its original's effective occurrence. Review this convention with the backdated linked-operation examples.
- Closing debt is max(0, negative signed cutoff balance). Replay effective post-cutoff activity chronologically. Credits reduce closing debt first, clamped at zero. New purchases increase current debt/new-cycle amounts without increasing closing debt. Label this an oldest-debt-first estimate.
- Separate actual repayments from refunds/other credits. Report new-cycle purchases, refunds and other debits distinctly. Opening balances and corrections must not appear as purchases.
- Backdated changes recompute the estimate and calculation timestamp. This read is not an immutable issued-bank statement.
- Transaction drill-down shares the calculation's rules. Pagination affects display only, and linked originals across periods remain resolvable.
- Add an optional destination-card prefill to the existing add/transfer journey. Choose another active same-currency source. Preserve ordinary add callers, fees, idempotency, confirmation and correction.
- Permit excess repayment if accepted by the established transfer contract. Explain account credit after overpayment.
- Label minimum payment as configured/recorded. Do not claim it is a verified bank minimum or invent a percentage.
- Reuse the existing payoff calculator and basis-point/minor-unit conversions. Do not copy the prototype formula.
- Follow the approved right-hand column in the [design reference](design-reference.html). Show the card identity and settings shortcut, debt or credit and capacity, the completed statement, next-cycle activity, then the collapsed terms and payoff tools. Recent activity and account management follow those panels. The settings shortcut opens and scrolls to the terms panel.
- Reuse typography, theme, formatting, masking and read-snapshot components. Cash-account behavior remains compatible.
- Older backends without the read produce unavailable statement functionality with existing account detail accessible.
- Do not assume a migration or backfill is required. Add an additive migration only for a demonstrated query/contract need, with disposable-database validation.

## Testing Decisions

The user approved these seams on 1 December 2026.

Primary seam is real account/operation setup through existing ledger commands in a disposable database, followed by the authenticated statement read. Assert externally visible totals, boundaries, ownership and payment effects using the existing live-database integration harness.

A mobile journey covers account detail, live mapping, source selection, preview, confirmation and refresh. Prior art includes account-detail, transfer, opening, refund/reversal, delete/restore and financial-invariant tests.

Supplement with focused pure boundary/allocation tests. Avoid tests of internal call counts, component hierarchy or cosmetic implementation.

Cover signed balances, opening debt, missing history, more than 100 operations, cutoff midnight, due-month rollover, DST, currency exponents, partial/full/excess payments, fees, cross-period refunds, outgoing transfers, adjustments, corrections, retries and ownership denial. Validate Arabic/English, accessibility and privacy on both platforms.

## Out of Scope

T2–T10 delivery including reminder scheduling; bank connectivity and actual money movement; card freeze/PIN/CVV; statement import/export and historical archives; immutable bank snapshots; changes to interest math or supported day ranges; production deployment, migration, OTA and store submission.

## Further Notes

Baseline is ratibi/main at 35b8a44150f8a03f215d7d59f2d5ff4892498f62. Device evidence was Android 1.0.1 build 176, which does not establish its source SHA.

Date, credit allocation and incomplete-history conventions are proposed implementation defaults, made explicit for review. The execution guide provides exact repository paths, ordered tasks, golden cases and senior-agent review gates. A ready-for-agent issue signals implementability, not completion.
