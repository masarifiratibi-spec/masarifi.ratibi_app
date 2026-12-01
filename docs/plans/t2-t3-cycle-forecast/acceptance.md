# Acceptance record · fixtures agreed in review

Status: planned examples, no implementation or device acceptance yet. Amounts below are SAR. Seed separate scenarios with consistent receipt dates, currency, prior spending and reservations. Never combine rows that use different opening paces.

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
