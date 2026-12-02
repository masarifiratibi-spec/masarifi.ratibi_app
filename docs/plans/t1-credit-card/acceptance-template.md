# T1 acceptance record template

## Candidate
- Base SHA
- Candidate SHA
- Branch
- Issue URL
- Test environment and disposable database
- Android artifact/version/device
- iOS artifact/version/device

## Review gates
| Gate | Implementer evidence | Reviewer finding | Resolution | Reviewer acceptance |
|---|---|---|---|---|
| A Source contract and golden accounting examples | Pending | Pending | Pending | Pending |
| B Server read and owner isolation | Pending | Pending | Pending | Pending |
| C Live adapter, caching and query invalidation | Pending | Pending | Pending | Pending |
| D Card UI, privacy and regression | Pending | Pending | Pending | Pending |
| E Repayment direction, idempotency and refresh | Pending | Pending | Pending | Pending |
| F Device and release-candidate acceptance | Pending | Pending | Pending | Pending |

## Commands
Record command, working directory, relevant environment, exit code and test count. State skipped suites and existing baseline failures explicitly.

## Device journeys
- Open existing credit card through account list.
- Inspect statement and all operation pages.
- Record partial repayment through selected source account and explicit confirmation.
- Return and reconcile balances and statement remainder.
- Retry a response-lost transfer with the same operation identity.
- Correct/reverse a payment through existing transaction actions.
- Repeat with hidden amounts and Arabic/English.
- Check positive-credit, over-limit, missing-terms and old-backend behavior.
- Verify cash account detail and normal transfer callers.

## Remaining findings
For each finding record severity, reproducible steps, expected/actual behavior and owner. Completion requires closure of correctness/privacy failures and both platform acceptance.
