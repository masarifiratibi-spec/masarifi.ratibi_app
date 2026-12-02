# Redmi salary forecast verification

The Android QA app opened the Arabic Salary screen through **المزيد → دورة الراتب** on 2 December 2026. The device used Android 15 and the Asia/Riyadh timezone.

| Fixture | Observed result | Device evidence |
| --- | --- | --- |
| Two complete days | The confirmed salary was 6,000 SAR, with 5,640 SAR available and 564 SAR per day over the next 10 days. The forecast explained the three-day requirement and showed no amount or status. | [Warm-up](warming.png) |
| Typical pace of 180 SAR | 2,400 SAR available, 240 SAR per day, 10 days until salary and a 600 SAR forecast. The green indicator and «ماشي على الخطة» appeared together. | [Green](green.png) |
| Spending reduced by 30 SAR per day | Expanded details showed the original 600 SAR forecast and a simulated 900 SAR. | [What-if](green-details.png) |
| Typical pace of 230 SAR | The forecast showed 100 SAR and an amber indicator labeled «الهامش قليل». | [Yellow](yellow.png) |
| Typical pace of 260 SAR | The forecast showed −200 SAR and a red indicator labeled «عجز متوقّع». | [Red](red.png) |
| 100 SAR already spent today | 2,300 SAR remained, and the current daily suggestion was 230 SAR. The forecast stayed at 600 SAR, with 80 SAR estimated for the rest of today and the opening threshold at 240 SAR. | [Partial day](partial-details.png) |
| 300 SAR refund pending | 2,400 SAR remained available and the forecast stayed at −200 SAR. The opening threshold was 240 SAR. | [Refund pending](refundPending-details.png) |
| The same 300 SAR refund posted | 2,700 SAR was available and the forecast rose to 100 SAR, with an amber indicator. The opening threshold still showed 240 SAR. | [Refund posted](refundConfirmed-details.png) |

The fixture supplied a confirmed SAR salary at midnight on 12 November and a next salary date of 12 December. The green, yellow and red cases used salary amounts of 6,000, 7,000 and 7,600 SAR, with completed-day purchase totals of 3,600, 4,600 and 5,200 SAR over 20 full days. There were no reservations before the next salary. The partial-day case added a posted 100 SAR purchase on 2 December. Both refund cases used the same 300 SAR refund against a historical purchase above 300 SAR. The warm-up fixture used a delayed receipt at midnight on 30 November and 360 SAR of purchases over two complete days.

The QA overlay supplied those app-local demo inputs to the candidate's demo adapters. The salary route and its forecast calculation, status rendering, simulation and Arabic strings came from the branch. Each case used fresh data in the isolated app database. The accessibility TSV next to each screenshot records Android's text and content-description nodes. The Arabic forecast was retested after the right-to-left alignment fix.

## Build and environment

- Candidate mobile JavaScript revision **4e645afcb6802a143888adfa7d24308dbbf45fbb**. The Salary forecast component SHA-256 was **0c88a6866ef95ade3fba28e0f8f9c6a6a37c048fee13ffc6c6b28eee75c9bd07**.
- Device **Redmi 23076RN8DY**, Android **15**, 1080 × 2460 pixels. The host Metro server ran on **8086** via USB reverse. The existing **8085** mapping remained available. The app used explicit **demo** mode and synthetic data.
- A fresh debug Gradle build ran into a host JVM native-memory allocation failure and a Gradle cache error on retry. Device testing used the existing Expo SDK 55 QA launcher from the T1 evidence, re-signed locally with Android package **com.masarifi.mobile.t2qa** and deep-link scheme **t2t3qaap**. Original APK SHA-256 **0a0fe08bb1d3ef1a412d49b4324f237af731183df9d3050475dcb83d30e351d0**. Installed QA APK SHA-256 **8cfba7ee75624e2258aeda18e2856a19644ddc0b4b5ae8a535a1d2e2d585ab1d**.
- The Android results qualify the candidate JavaScript journey with the demo adapter on a physical device. A freshly built native artifact, an authenticated device run against the test API and iPhone testing remain pending.

The local QA overlay is in `D:/CodexTemp/t2t3-device-qa`. With its demo Metro server still on 8086, the installed QA app can be opened with the following commands. The app icon can also reopen the existing QA session.

```powershell
adb -s <serial> reverse tcp:8086 tcp:8086
adb -s <serial> shell am start -a android.intent.action.VIEW -d 't2t3qaap://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8086' -p com.masarifi.mobile.t2qa
```
