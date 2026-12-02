# Acceptance record · fixtures agreed in review

The owner approved the cases below, including exclusion of a partial receipt day. Amounts are SAR. Each opening pace describes a separate fixture.

## Authenticated Android qualification

On 2 December 2026 the Redmi reached the branch API at revision `1c883342` in live client mode using a dedicated Clerk development account. Five distinct HTTP 200 planning-summary responses matched the captured screen: green 600 SAR, 100 SAR spent so far today with forecast still 600, two complete days with no forecast or colour, pending refund with a 200 SAR shortfall, and the same confirmed refund with a 100 SAR surplus. The opening threshold stayed at 240 SAR across both refund states. The [device report, original screenshots and response captures](device-qa-live/README.md) document the isolated server and seeded data. iPhone qualification remains outstanding and merge is deferred.

## Independent review on 2 December 2026

- A disposable PostgreSQL 17.6 clone on loopback port 55532 passed all 48 existing salary and automatic-receipt integration tests, both on the original main code and on the feature branch after installing the forecast migration.
- The mobile calculation matched the nine new-cycle, morning, partial-day and refund results used in the independent arithmetic check. A further 2,160 comparisons exercised positive, zero and negative available funds, three to 29 observed days, one to 27 remaining days and capped daily spending reductions.
- The full mobile frontend quality boundary check passed. Device results are tracked separately. The owner prioritized Android and deferred iPhone testing; both platforms must qualify before merging.

|Scenario|Inputs|Expected forecast|Expected status|
|---|---|---:|---|
|New cycle|6,000 available, 30 days, suggested daily 200, no completed day|unavailable|neutral|
|Start of day 3|Only 2 complete days|unavailable|neutral|
|Start of day 4|Complete days 150, 200, 100; A=5,550; N=27; P=150|1,500|green|
|Morning reference|A=2,400; N=10; P=180; H=240|600|green|
|Reference scenario, reduce pace by 30|Same morning, 150 per day for ten days|900 simulated; baseline 600|baseline green|
|Small margin|Same opening, P=230|100|yellow|
|Break even|Same opening, P=240|0|yellow|
|Deficit|Same opening, P=260|−200|red|
|Partial day|Opening 2,400; N=10; P=180; S=100; A=2,300; 80 expected today|600|green|
|Above pace|Same opening; S=250; A=2,150; zero expected today|530|green|
|Heavy day|Same opening; S=600; A=1,800; H still 240|180|yellow|
|Refund pending|Opening 2,400; N=10; P=260; S=0; pending 300|−200|red|
|Refund confirmed|Same opening; confirmed 300; A=2,700|100|yellow|
|Alternative refund|Same opening; confirmed 500 instead of 300; A=2,900|300|green|
|Threshold equality|H=240; F=240.00 or 239.99|as given|green or yellow respectively|
|Covered zero-spend days|Three complete days 300, 0, 0|use P=100|derive from F|
|Last day|A=150; N=1; P=180; S=80; H=230|50|yellow|

Additional qualification: delayed/linked salary, missing profile or cycle, receipt mid-day, confirmed extra income, late corrections/refunds, reopened or settled obligations, transfers, old clients, offline/reconnect, rollover in owner timezone, currency isolation, owner switch, hidden amounts and assistive labels. Verify today's threshold survives reopening the app, another device, a refund and a reservation change. Record request/response evidence, build revision, test output and iOS/Android results separately.
