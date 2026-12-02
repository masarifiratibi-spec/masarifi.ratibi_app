# Authenticated Redmi salary forecast verification

On 2 December 2026, the physical Redmi opened the Arabic Salary screen through **المزيد → دورة الراتب**. The app ran in live mode, authenticated to Clerk's development instance with a disposable test identity and used the normal mobile API client against the branch API and isolated database. Each scenario has a matching response record from the device's authenticated HTTPS request.

| Scenario | Observed on the device | Evidence |
| --- | --- | --- |
| Three completed days | 2,400 SAR available, 240 SAR suggested per day and 10 days left. The 600 SAR forecast was green. Expanded details showed a 180 SAR pace and a 900 SAR simulation after reducing future daily spending by 30 SAR. The baseline stayed 600 SAR. | [Screen and calculation](green-details.png) · [HTTP 200](green-response.json) |
| Partial day | After posting 100 SAR of spending, the app showed 2,300 SAR available, a 230 SAR current daily suggestion and 80 SAR estimated for the rest of today. The forecast stayed green at 600 SAR and the opening threshold stayed 240 SAR. | [Screen and calculation](partial-spend-details.png) · [HTTP 200](partial-spend-response.json) |
| Warm-up | The screen explained that three complete days are required. The API reported two complete days and returned empty forecast and status fields with reason **insufficient-history**. | [Screen](warm-up.png) · [HTTP 200](warm-up-response.json) |
| Pending 300 SAR refund | With a 260 SAR pace and 2,400 SAR available, the screen showed a red forecast of −200 SAR. The opening threshold was 240 SAR. | [Screen and calculation](red-pending-details.png) · [HTTP 200](red-pending-response.json) |
| Same refund confirmed | Available funds rose to 2,700 SAR and the forecast rose to 100 SAR with an amber indicator. The opening threshold stayed 240 SAR. | [Screen and calculation](yellow-confirmed-details.png) · [HTTP 200](yellow-confirmed-response.json) |

The database operator applied the synthetic fixture stages in order on the same disposable owner. The app reread each stage through the Salary route. The refund exercise qualified how Salary reflects pending and confirmed API state. Recording a refund through the transaction UI was outside this run.

## Environment and evidence

- Candidate mobile JavaScript and API source **1c8833429db4adf73eb9c5b0b589038b648b81ef**. The mobile QA overlay added a private-file Clerk ticket trigger for the disposable identity. The [normal sign-in screen](sign-in.png) was verified and the Clerk SDK activated a real development session before reaching the ordinary Salary route.
- **Redmi 23076RN8DY**, Android **15**, device timezone **Asia/Riyadh**. The Android shell was the isolated SDK 55 debug launcher with a dedicated QA CA for localhost/loopback and normal Android system trust for other hosts. APK SHA-256 **c43a936a934506f7e04a314db80e4a4d3908dcbc31fe341d675c6125df729c35**.
- Metro ran on device/host port **8087**. The Android HTTPS endpoint **https://localhost:8448** reached the loopback TLS proxy on host port **18448** through ADB reverse. The proxy forwarded to the isolated branch API on **3513**. A verified TLS host probe returned HTTP 200 for liveness and HTTP 401 for an unsigned Salary endpoint request.
- Captured responses contain the HTTP status, request ID, receipt time and allowlisted forecast fields. The accessibility TSVs contain visible Android text and content descriptions for these QA screens. Release builds, iOS and the normal Google OAuth sign-in flow remain outside this run.

## Home account opening-date control

The existing Clerk session restored after force-stop and relaunch. With the opening date populated on the synthetic account, Home displayed a financial data error and did not reach the per-account summary request. The API operator cleared only that test account's opening date. Tapping Retry then loaded the 2,700 SAR balance. The accounts list and per-account summary both returned HTTP 200. The control supports an account opening-date serialization issue on this fixture. Application source was unchanged during the control. [Error on Home](home-before-control.png) · [Home after retry](home-after-control.png) · [Allowlisted route statuses](home-route-status.jsonl)

The final Salary revisit after the cold start kept the forecast at 100 SAR with an amber indicator, 2,700 SAR available and the same opening threshold of 240 SAR. [Final Salary view](yellow-reopened-details.png) · [HTTP 200](yellow-reopened-response.json)
