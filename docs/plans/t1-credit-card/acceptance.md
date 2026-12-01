# T1 Step A evidence

Status on 1 December 2026: submitted for user review. This record covers source and baseline verification. The [draft read contract](../../../apps/api/specs/005-transactions-ledger-integrity/contracts/t1-credit-card-statement.draft.yaml) is the proposed input to Step B.

- Branch `codex/t1-credit-card-statement-plan` in `D:/Masarifi-t1-plan`.
- Verified source base `35b8a44150f8a03f215d7d59f2d5ff4892498f62` from `ratibi/main`. Step A started at `cf1c0f7a` with a clean worktree and planning commits only.
- Scope and acceptance journey come from [T1 issue #16](https://github.com/masarifiratibi-spec/masarifi.ratibi_app/issues/16) and the [feature spec](spec.md). Later phases and device qualification are pending.

## What the source establishes

| Area | Source evidence and consequence |
|---|---|
| Signed balance and repayment | The [current transfer command](../../../supabase/migrations/20261023232451_report_closure_financial_semantics.sql#L18) debits source principal, credits destination principal, and debits the fee account separately. The fee account defaults to the source. The [mobile request](../../../apps/mobile/src/services/live/core-finance-service.ts#L1572) leaves that default in effect. A negative card balance is debt and an incoming transfer reduces it. The existing endpoint is [POST /api/v1/transfers](../../../apps/api/src/ledger/ledger.controller.ts#L129). |
| Existing card entry | The [card transfer action](../../../apps/mobile/src/features/accounts/AccountDetailScreen.tsx#L480) passes its account ID to the existing add control. [AddRoute](../../../apps/mobile/app/(tabs)/add.tsx#L9) forwards that ID as `initialAccountId`. [TransactionForm](../../../apps/mobile/src/features/transactions/TransactionForm.tsx#L172) initializes source and destination separately. This verifies the existing direction and the need for a destination prefill in a later stage. |
| History and display limits | [Account summary](../../../apps/api/src/ledger/ledger.repository.ts#L590) reads a projected confirmed balance and up to 25 recent rows. [Card display](../../../apps/mobile/src/features/accounts/AccountDetailScreen.tsx#L435) renders up to three. Neither supplies the historical calculation. [List filters](../../../apps/api/src/ledger/ledger.repository.ts#L502) use an inclusive upper bound. An operation exactly at the closing boundary must be in the new cycle, so drill-down must use an exclusive upper bound for the old cycle. Do not subtract one JavaScript millisecond from an inclusive filter because PostgreSQL can preserve finer precision. |
| Date and timezone | [Card terms](../../../apps/api/src/reference/reference.dto.ts#L177) accept nullable closing and due days from 1 to 28. [Profile](../../../supabase/migrations/20260827000500_identity_profiles_functions.sql#L12) stores the owner timezone with an Asia/Riyadh default. Validate the stored zone when formatting or constructing a cutoff. The [mobile current-cycle helper](../../../apps/mobile/src/domain/financial-period.ts#L60) starts a period on a configured day. The proposed statement closes after that day ends. [Timestamp validation](../../../apps/api/src/ledger/ledger.dto.ts#L42) allows up to five minutes ahead. [Balance application](../../../supabase/migrations/20260830080200_phase05_ledger_commands.sql#L47) immediately updates the projection when an operation commits. |
| Coverage markers | [Account schema](../../../supabase/migrations/20260829080000_reference_account_tables_functions.sql#L75) stores `created_at` and optional editable `opened_at`. [Account creation](../../../apps/api/src/ledger/ledger.repository.ts#L357) writes the opening at account creation time and the [opening command](../../../supabase/migrations/20260830080200_phase05_ledger_commands.sql#L254) creates no posting for a zero amount. [Tracking import items](../../../supabase/migrations/20260902120000_phase08_tracking_tables.sql#L150) can link imported operations to sessions and ledger transactions, with no proof of gap-free bank statement coverage. |
| Effective corrections | A [revision](../../../supabase/migrations/20260830080200_phase05_ledger_commands.sql#L305) can change account, amount or date and append compensating postings. [Refund and reversal commands](../../../supabase/migrations/20260830080200_phase05_ledger_commands.sql#L352) link to the original. A reversal also sets the original header to `reversed`. [Delete and restore](../../../supabase/migrations/20260830080200_phase05_ledger_commands.sql#L447) append compensation and update the original status. Effective calculation must resolve these identities before filtering for the statement period. Filtering only currently `confirmed` headers would lose a pre-cutoff expense with an effective reversal in the next cycle. |
| Wire precision | The current [ledger OpenAPI](../../../apps/api/specs/005-transactions-ledger-integrity/contracts/openapi.yaml#L255) uses safe JSON integers. The repository reads PostgreSQL bigint as decimal text before mapping to JavaScript numbers. The previous T1 specification's decimal-string wire wording was corrected. Keep database arithmetic exact and check each aggregate before JSON conversion. |

## Proposed conventions for review

1. Use the most recent completed local closing day. With day 5 in Riyadh, 5 December at 23:59:59 local still shows the November close. At 6 December 00:00 local, the December close becomes available. With due day 28 the due date is 28 December. With due day 3 or 5 it rolls to January. Use the owner timezone and half-open intervals, including a case in a DST zone. This is a Masarifi estimate based on recorded occurrence times.
2. For current stored cards, return `insufficient_history` if `created_at` is later than `periodStartInclusive`. Otherwise treat the Masarifi ledger as covered from creation, including a zero-activity account. Include opening at its recorded timestamp and leave any earlier `opened_at` out of coverage decisions. Current import lineage is transaction-level and provides no card-level history-start proof. Imported or tracked activity cannot change the classification. This resolves recorded coverage only. If complete pre-creation import coverage or flagged backfill gaps become required, add a trustworthy owner-scoped `recordedHistoryFrom` anchor and provenance rather than infer it from imported activity.
3. Resolve current effective contributions by transaction and account, and use the effective header occurrence time for edits and restored entries. Exclude a deleted transaction. Resolve linked originals across periods. Use the later of a linked refund or reversal timestamp and the original's effective timestamp for the estimate. A pre-cutoff reversal timestamp attached to a post-cutoff SAR 1,000 repayment therefore cannot inflate a SAR 3,200 closing debt. Once the reversal becomes effective, exclude the cancelled pair from allocation and replay surviving credits. A reversal after cutoff of a prior expense preserves the prior closing position and enters the next cycle as a correction. Cover revised dates across cutoff, reversed repayment, reversed prior expense and delete/restore with fixed literals in Step B.
4. Capture one `calculatedAt` and one database snapshot for the card estimate. A committed operation scheduled one minute in the future is outside the statement horizon until that minute. Verify that its temporary difference from the existing summary disappears when effective. The existing transaction wrapper alone does not promise a stable snapshot for several queries. Use one SQL read or an explicitly consistent read transaction within the existing owner boundary.
5. Apply eligible credits to older closing debt first. A closing debt of SAR 3,200 and SAR 800 of next-cycle purchases displays SAR 3,200 remaining. A SAR 1,000 incoming payment yields SAR 2,200 remaining and SAR 3,000 current debt. A SAR 1 credit reduces the remaining debt by SAR 1. A separately linked SAR 500 prior-cycle refund reduces the starting SAR 3,200 due to SAR 2,700 and records zero repayments. These are draft expected results. The new calculation receives live tests in Step B.

## Baseline checks

Node 24.16.0 and npm 11.17.0. The worktree reused installed API and mobile dependencies through ignored junctions after matching both lockfile hashes against the existing main checkout. Commands and outcomes are recorded below.

| Area and working directory | Command | Result |
|---|---|---|
| API `apps/api` | `npm.cmd run typecheck` | Exit 0. |
| API `apps/api` | `npm.cmd run lint` | Exit 0 on retry with `NODE_OPTIONS=--max-old-space-size=2048`. The first parallel invocation exited with Windows status `-1073740791`. |
| API `apps/api` | `npm.cmd run test:unit -- --testPathPatterns=ledger` | Exit 0, 166 passed in 9 suites. |
| API `apps/api` | `npm.cmd run test:contract -- --testPathPatterns=ledger` | Exit 0, 12 passed in 3 suites. |
| API `apps/api` | `npm.cmd run test:openapi` | Exit 0, 4 passed. This verifies current served OpenAPI. The proposed YAML was parsed and its local and canonical references resolved separately. |
| API `apps/api` | `npm.cmd run test:ledger:security` | Exit 0, 9 passed in 2 suites and 8 live tests skipped in 1 suite. |
| Mobile `apps/mobile` | `npm.cmd run typecheck` and `npm.cmd run lint` | Both exit 0. Existing lint output contains 114 warnings and zero errors. |
| Mobile `apps/mobile` | `npm.cmd test -- --runInBand --silent --runTestsByPath src/features/accounts/AccountDetailScreen.test.tsx src/services/live/core-finance-service.test.ts src/features/core-finance/core-finance-queries.test.ts src/features/transactions/TransactionForm.test.tsx src/domain/financial-period.test.ts` | Final run exit 0, 296 passed in 5 suites. A parallel run terminated and an earlier complete run timed out on one existing draft-refocus test. The same five-suite selection passed on rerun without changing the test or its timeout. |
| Rebuild of the clean local database | Disposable Supabase `db reset --local` on loopback port 55422 using an isolated project | The automatic reset could not finish. The original Git SQL used CRLF and `20261008100244_governed_ai_request_limit.sql` matched a multiline literal against LF text. Normalizing line endings in the temporary copies passed that step. A later migration failed when the CLI tried to write migration bookkeeping under its elevated local role. Applying the remaining normalized SQL and seed with `psql`, one transaction per file, completed the schema through `20261201120100_transfer_transaction_kind_revision.sql`. This qualifies the resulting disposable test schema and leaves the automatic reset issue open. |
| Existing live transfer integration `apps/api` | `npm.cmd run test:integration -- --runTestsByPath test/integration/ledger/transfer.integration.spec.ts` with `MASARIFI_LIVE_DATABASE_TESTS=1` against the isolated Supabase database | Exit 0, 2 passed for posting direction, fee, idempotency and ineligible transfers. The database had applied only through `20261007175659`, so this is partial baseline evidence. |
| Live ledger `apps/api` | `npm.cmd run test:ledger:integration` with `MASARIFI_LIVE_DATABASE_TESTS=1` on the completed disposable schema | Final run exit 0, 58 passed in 14 suites, no skips. The first full run had 54 passes and 4 fixture-setup failures because the existing iOS Shortcut suite accepts only local ports 54322 and 54522. The final run passed using a loopback-only port 54522 proxy to the same disposable database. No test or guard was changed. |
| Live API access checks `apps/api` | `npm.cmd run test:ledger:security` with `MASARIFI_LIVE_DATABASE_TESTS=1` on the completed disposable schema | Exit 0, 17 passed in 3 suites, no skips. |
| Isolated SQL smoke | PostgreSQL 18 loopback port 55442, `psql -X -q -v ON_ERROR_STOP=1 -1 -f smoke.sql` | Exit 0. The temporary cluster used relevant repo identity, account and ledger SQL plus the current `transfer_funds` definition. Supabase queue setup and unrelated migrations were excluded, so this verifies database command semantics, not the API integration suite. |

The SQL smoke created a bank account with 600,000 and a credit card with -400,000 minor units. A bank-to-card repayment of 100,000 with a 5-unit fee left the card at -300,000 and the bank at 499,995. A card-to-bank transfer of 50,000 moved the card to -350,000. A future credit of 1,000 moved the existing projection immediately to -349,000, while the preceding recorded-occurrence horizon stayed at -350,000. PostgreSQL timezone checks verified Riyadh local midnight and the 25-hour daylight-saving transition day in New York.

Verification procedure:

- Parse the draft and `contracts/openapi.yaml` with the API's installed `yaml` package. Traverse every `$ref` in the draft and resolve its JSON pointer in the draft or canonical YAML. Existing OpenAPI verification runs separately via `npm.cmd run test:openapi`.
- Extract `supabase/migrations` and `supabase/seed.sql` with `git archive HEAD` into a temporary workdir. Copy the Supabase config there and set a unique project ID, the local database port to 55422, and unused ports for the other services. Start only the disposable project database with `supabase --workdir <temp> start` excluding the optional API, Auth, storage, Studio and other services. Use `supabase --workdir <temp> db reset --local` and verify the target port before any reset. Point the test commands only at that local database with `MASARIFI_LIVE_DATABASE_TESTS=1`.
- In this run, only the scratch SQL file line endings were normalized. After the automatic reset stopped at `20261016170001`, apply files in version order with `psql -X -q -v ON_ERROR_STOP=1 -1 -f <file>`. The first two ran over the isolated loopback connection. Starting with `20261017085837`, run the same command via `docker exec -i` in the dedicated test database container using its local maintenance administrator. Supply each file via standard input using `-f -`. Apply the seed the same way. The CLI migration metadata records only its automatic portion, so treat this as a fixture for behavior tests rather than evidence that the release migration mechanism passed.
- For the existing iOS Shortcut fixture, expose the dedicated test database on its allowlisted loopback port 54522 or forward only `127.0.0.1:54522` to the temporary project port. Verify that the port reaches the same isolated test database before running the full suite.
- For the isolated SQL smoke, initialize a separate PostgreSQL cluster on loopback port 55442. Use the relevant definitions from `20260827000100`, `20260827000200`, `20260827000500`, `20260829062150`, `20260829080000`, `20260830080100`, `20260830080200` and `20261023232451`. The first two supply roles, schemas and the update/version trigger, excluding Supabase-only queue setup. The last migration supplies the current transfer function. Seed an active profile, SAR, one bank account and one credit card and use the same owner claim for both. Invoke the actual opening and transfer functions and compare the balance view and posting timestamps against the literals above.

## Production topology check

The [VPS operating runbook](../../operations/selfhost-runbook.md) and [cutover handoff](../../handoffs/2026-11-13-supabase-vps-final-handoff-ar.md) record self-hosted PostgreSQL 17 as authoritative for production. On 1 December, the [public readiness endpoint](https://api.masarifiratibi.com/health/ready) returned `ready` with database and queue `up`, and the API hostname resolved to the documented VPS address. These checks confirm the public service and readiness. Direct confirmation of the private database connection remains unobserved because strict SSH timed out and the provider console required sign-in. All ledger writes in this report were on disposable local fixtures.

## Review disposition

The source contract, draft and baseline evidence are ready for Step A review. The proposed cutoff, due-day rollover, recorded-coverage rule, linked correction treatment and safe JSON integer representation are design decisions for review. The new schema and reconstruction remain subject to live T1-specific tests in Step B.

The standards review findings were addressed in the T1 constitution dispositions, reproducible verification notes and positive-or-null configured minimum. The spec review findings were addressed in the explicit coverage rule, required owner ledger revision, known balances for available estimates and linked timestamp cases. Product decisions above remain pending at user review.

## Implementation on the T1 branch

The user subsequently authorized all stages on `codex/t1-credit-card-statement-plan`. The approved calculation design did not require a schema migration. Historical Step A evidence above remains a record of baseline verification. The current API contract is the [ledger OpenAPI](../../../apps/api/specs/005-transactions-ledger-integrity/contracts/openapi.yaml).

- Account detail shows the card position and estimate, completed statement, next-cycle activity, and existing terms and payoff tools. Other account types keep their existing journey. Completed and next-cycle operation lists open in `/accounts/[id]/statement-operations` with a virtualized list, paging, and signed effects.
- Repayment uses the existing transfer command. The card is the destination. The source picker filters by active status and currency, and the confirmation shows the selected date and accounts. A retry retains the existing operation identity and the card has its own draft. A confirmed receipt refreshes the card statement and existing views.
- Reads are owner scoped. The account estimate can retain a saved, stale-labeled snapshot in the existing owner-specific cache. Operations reconcile against the statement's ledger revision and are paginated separately. An authoritative denial clears the financial snapshot.
- Follow-up review addressed lifetime-history scans in statement periods and operations, native row virtualization, repayment and fee separation, repayment date interpretation in the profile timezone, correction labels, and restoration of saved estimates offline.

### Qualification results

Verified runtime source commit `2d623ddd93c395b81df8b5917833e90cad2dd723`. All implementation and review commits are on the same T1 branch.

| Gate | Evidence | Status |
|---|---|---|
| A Source decisions | Owner-local cutoff, recorded coverage, effective linked dates and safe minor-unit integers recorded above and used by the implementation. | Complete |
| B Ledger and contract | On isolated PostgreSQL 17, `test:ledger:integration` passed 65 tests, `test:ledger:security` passed 17, ledger unit tests passed 171, ledger contracts passed 12, and OpenAPI drift passed 4. Typecheck and targeted lint passed. Live cases include the exact cutoff, future effects, history, corrections, refunds, fee separation and owner isolation. | Complete |
| C Mobile data | The focused app run passed 362 tests across 10 suites. It verifies authenticated mapping, receipt invalidation, owner isolation and offline restoration. Mobile lint had zero errors, with 114 baseline warnings. Typecheck and the frontend quality checks passed. | Complete |
| D Native presentation | The account and operations tests cover signed amounts, reversed entries, privacy states, virtualized pagination, and preservation of the cash-account display. | Complete |
| E Repayment | The tests exercise fixed card destination, source selection, confirmation, profile-local date, response-lost retry with the same operation ID, return to the card and the refreshed estimate. Real transfer effects are checked separately in the live ledger suite. | Complete |
| F Platform acceptance | The Android and iOS JavaScript bundles exported with the T1 routes. The isolated Android debug APK installed and passed the repayment journey in demo mode on the attached Redmi. Verifying the server-backed statement on Android and repeating the journey in a native iOS build are still pending. | Android demo passed, full device acceptance pending |

The PostgreSQL plan reused the owner and transaction indexes. On the fixture with 1,000 older card postings, the statement ran in about 88 ms and the first operations page in about 12 ms. These local timings support the bounded query design and do not qualify a production latency target.

Android artifact `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`, package `com.masarifi.mobile.t1qa`, SHA-256 `0a0fe08bb1d3ef1a412d49b4324f237af731183df9d3050475dcb83d30e351d0`. This developer-client APK uses a local Metro server for JavaScript. The separate package and local Firebase-free build configuration are QA-only. The iOS export is a bundle check and requires a native build before installation. Bundle qualification used a local parser resolution override for the dependencies junction. That override is outside the committed application configuration.

### Android device smoke test on 1 December 2026

The first installation returned `INSTALL_FAILED_USER_RESTRICTED`. After the user made the phone available again, ADB installed the same verified APK and the app opened the branch's demo bundle from local Metro over USB.

From the Arabic account list, opened the demo credit card, selected the demo bank account as the source, and reviewed a 100.00 SAR repayment with the card as the destination. Confirmed once. The app returned to card detail and displayed one incoming 100.00 SAR transfer. Card debt changed from 320.00 SAR to 220.00 SAR, and the source balance changed from 9,697.26 SAR to 9,597.26 SAR.

The demo adapter displayed the expected unavailable state for the estimate. Exact statement cutoff, cycle operations, and the updated statement remainder still require a device run against an isolated T1 API and test account. The automated API and mobile qualification evidence above covers those behaviors separately.

### Visual review against the approved reference

Compared the Arabic screen on the Redmi with the right-hand phone in the [design reference](design-reference.html). The settings shortcut sits beside the card name. The balance panel shows used credit, a utilisation bar, estimated availability and the configured limit. The completed statement places the repayment and details actions side by side. The next-cycle panel and collapsed settings are both visible on the initial viewport.

The additional demo card “الأهلي” has two posted demo purchases totalling 4,000 SAR. On 1 December its completed November statement showed 3,200 SAR and its upcoming cycle showed 800 SAR. The next close was 5 December. Verified the settings shortcut and the drill-down to the 800 SAR purchase on the device. The earlier demo card and its recorded payment remained visible. This exercise qualifies the native Arabic layout using demo data. Server-backed device acceptance and native iPhone review remain open.

### Card navigation and repayment review on 1 December 2026

On the Redmi, opened the الأهلي card in the Arabic QA app. Expanded and collapsed the statement calculation using the full-width row, opened card settings and returned from the edit form, then opened the upcoming cycle and its 800 SAR purchase. Verified the transaction title clears the system bar and that Back returns to the cycle. The card shows 4,000 SAR used and 3,200 SAR remaining on the closed statement.

Selected the مصاريفي bank account and reviewed a 100 SAR demo repayment to الأهلي. Checked the funding label, amount, currency and destination on the device. Discarded the draft at the confirmation step and returned to the card.

All 213 focused mobile tests passed across 10 suites. Mobile TypeScript and frontend quality checks passed. The iOS demo JavaScript bundle exported successfully. Native iPhone and server-backed device acceptance remain pending.

### Functional review and repeatable user walkthrough

The [Arabic review and walkthrough](functional-review-ar.pdf) distinguishes device observations from automated checks. In the الأهلي demo fixture, a single 100 SAR transfer from مصاريفي reduced used credit from 4,000 to 3,900 SAR and the closed statement remainder from 3,200 to 3,100 SAR. Available credit rose from 6,000 to 6,100 SAR. The source balance fell by 100 SAR, applied repayments reached 100 SAR, and new purchases stayed at 800 SAR. The activity assertion checks both the original purchase and one incoming transfer.

The review corrected stale repayment confirmation after a denied account read, removed the transfer form's dependency on expense categories, and invalidated the payoff calculator result when any input changes. The sample card now uses its edited terms and retains the known balance when a period cannot be estimated. The ledger now rounds its next scheduled refresh up to the first millisecond at which the future posting is eligible.

The 13-suite mobile run passed 378 tests. After adding explicit checks on the funding balance, availability, and applied repayments, the demo service suite passed all 14 again. Mobile and API TypeScript, frontend quality checks, and the Android and iOS demo JavaScript exports passed. Nine statement and transfer integration tests passed against a disposable local PostgreSQL 17.6 copy, including the sub-millisecond refresh regression.

The prior Redmi run reached the payment review and discarded the draft on الأهلي. During this follow-up Android listed the USB device as unauthorized, so the new payment could not be confirmed on the phone. Native iPhone and a mobile session against an isolated server-backed account remain pending.

### Confirmed repayment on the Redmi after USB access was restored

In the isolated Android QA demo, the current cycle initially contained just the 800 SAR grocery purchase. On 1 December 2026, one 100 SAR repayment was confirmed from مصاريفي to الأهلي. The source balance fell from 9,597.26 to 9,497.26 SAR. Used credit fell from 4,000 to 3,900 SAR, available credit rose from 6,000 to 6,100 SAR, and the closed November statement remainder fell from 3,200 to 3,100 SAR. The purchase total for the next statement stayed at 800 SAR.

After force-stopping and relaunching the QA app, the card showed the same balances. The statement breakdown showed 100 SAR of applied repayments. The current cycle contained exactly one incoming 100 SAR transfer dated 1 December and the original 800 SAR purchase dated 7 November. Empty-form validation blocked review, and canceling an incomplete entry added no payment. The card was left open on the device. The [updated Arabic PDF](functional-review-ar.pdf) includes the before-and-after figures and device screenshots. This completes the on-device Android demo repayment check. Native iPhone and server-backed mobile acceptance remain pending.

### Server and iPhone readiness on 2 December 2026

The staging liveness endpoint returned release `a488f4adbf8f291ea49b09940baf5cdb4fe5f0e7`. That revision's source lacks the T1 statement endpoint. Its public readiness endpoint returned 404, as configured by the staging reverse proxy. The separately verified production endpoint reported another revision. No financial writes were sent to either host.

The compiled T1 API ran locally against an isolated PostgreSQL 17.6 clone and required authentication on the statement route. A development identity provider declined the reserved test phone's country code before signup completed. No server repayment was submitted. Mobile acceptance requires a T1-enabled test server and an authorized test login with recorded history covering a full closed period.

The attached physical device was the Redmi. No signed iOS build for the reviewed T1 revision was found. The existing TestFlight release predates T1. Native iPhone acceptance requires an installable T1 build pointing at the test environment and the card-to-repayment journey on an iPhone.

### Repayment screen navigation on the Redmi

The [original entry screen](screenshots/repayment-before-android.png) opened in the Add tab, leaving the main navigation visible beneath the review button. The card now opens a dedicated repayment screen in the accounts stack. The [updated entry](screenshots/repayment-after-android.png) keeps the amount, funding account and date visible and groups the optional description and note in one expandable row. The [review sheet](screenshots/repayment-review-android.png) stays within the same journey. Incoming transfers to the displayed card are identified as repayments in the cycle list.

Verified the entry and review after a cold start, the optional fields, returning to the card, and discarding the draft on the Redmi QA client. The card retained 3,900 SAR used, 3,100 SAR remaining on the statement, and one previously recorded repayment. No additional payment was confirmed. The nine-suite mobile verification, TypeScript, frontend quality checks and the iOS demo JavaScript export passed.

### Native card journey on 2 December 2026

The [Arabic device gallery](device-journey/index.html) contains original screenshots from the physical Redmi running the isolated Android QA app. The card was created from Accounts with a 6,000 SAR limit, zero used, closing day 5 and due day 28. The phone kept its real date. These figures came from the new card, QA-Card-0212 ending in 1234.

| Step on the Redmi | Used | Available | Evidence |
| --- | ---: | ---: | --- |
| Open the new card | 0 SAR | 6,000 SAR | [New card](device-journey/home-new.png) |
| Record one purchase | 250 SAR | 5,750 SAR | [Purchase receipt](device-journey/purchase-receipt.png) and [updated home](device-journey/home-purchase.png) |
| Confirm one repayment from مصاريفي | 150 SAR | 5,850 SAR | [Review](device-journey/review.png), [repayment receipt](device-journey/payment-receipt.png) and [updated home](device-journey/home-final.png) |

Both demo receipts identified the entries as pending synchronization. The [card activity screen](device-journey/activity.png) showed exactly one outgoing purchase of 250 SAR and one incoming repayment of 100 SAR. No financial operation was submitted to a server. The new card shows the first-statement waiting state until there is a full period of recorded history.

The automated demo clock test separately advances a newly created card through its first complete period. A 250 SAR purchase appears in the 5 January statement and a subsequent 100 SAR repayment brings the remaining statement amount to 150 SAR. Mobile validation included 392 passing tests across 37 suites, TypeScript, frontend quality boundaries and an iOS JavaScript export. A physical iPhone and an authenticated server-backed run remain pending.

The physical [November statement](device-journey/statement.png) and its [expanded calculation](device-journey/breakdown.png) were checked using the separate الأهلي demo card, which has a recorded closed cycle. Its closing balance was 3,200 SAR and applied repayments were 100 SAR, leaving 3,100 SAR due. The current used amount was 3,900 SAR and 6,100 SAR remained available.

The newly created QA card was also archived and restored during management-screen verification. It remained active with 150 SAR used. The confirmation page now includes a separate Cancel action that returns to card details.

After force-stopping and reopening the Android QA app, the new card still showed 150 SAR used and 5,850 SAR available. Its all-activity list still contained exactly two entries dated 2 December. Cancel on the revised archive confirmation returned to the active card identity without archiving it.

### Android server contract review on 2 December 2026

SOL submitted requests from a physical Redmi over USB to the branch API running on loopback against a disposable PostgreSQL 17.6 database. The service used its isolated single-owner QA authentication mode. An established test card had a 6,000 SAR limit. A purchase of 250 SAR one millisecond before the Riyadh cutoff appeared as the only closed-cycle entry. A purchase of 40 SAR at the cutoff entered the next cycle.

| Measured in SAR | Before repayment | After repayment |
|---|---:|---:|
| Remaining on the closed statement | 250 | 150 |
| Total card debt | 290 | 190 |
| Available credit | 5,710 | 5,810 |
| Funding account balance | 500 | 400 |

The device retried the same 100 SAR repayment with the original operation key. Both responses returned the same transfer ID and the database contained one confirmed transfer. Nine PostgreSQL integration tests and 228 focused mobile tests passed. The device used its HTTP client for this run. Native screen navigation was verified separately with the Android demo client. A signed-in app journey against a T1-enabled hosted test server and a physical iPhone run remain release checks.
