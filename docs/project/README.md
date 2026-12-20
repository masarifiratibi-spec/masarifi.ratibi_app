> اتدمج توحيد Android وiOS في [طلب الدمج 10](https://github.com/masarifiratibi-spec/masarifi.ratibi_app/pull/10) يوم 28 نوفمبر 2026. ابدأ الشغل الجديد من `main` واتّبع [طريقة العمل والإصدار](release-workflow.md). [النسخ المنشورة المرصودة](deployed-versions.md) مستقلة عن حالة الكود.

# Masarifi maintained project guide

Start with the [release workflow](release-workflow.md), [acceptance gates](single-main-acceptance.md), [approved source inputs](single-main-inputs.md), and [candidate path decisions](single-main-decisions.csv). The approved target is one permanent `main` source branch for API, Admin, Android and iOS, with temporary feature branches.

[PR 10](https://github.com/masarifiratibi-spec/masarifi.ratibi_app/pull/10) merged at `9eea02a0` on 2026-11-28. The old operating, Play and iOS heads are recovery references. The [consolidation receipt](single-main-acceptance.md) distinguishes integrated sources from release evidence.

The candidate preserves current API runtime, Admin, packages, SQL, ops and Docker content. The API workflow-policy test and branch-governance document are updated for main. Mobile combines Android production Firebase configuration with Apple authentication, consent and Shortcuts. Zod stays on major 3. Android keeps its existing assistant and deletion flow; Apple-only consent keeps its future-review comment.

The following table records the earlier November 26 audit only. It is not the current branch instruction or a current store/runtime receipt.

| Role | Source reviewed | What differs |
|---|---|---|
| Operating base | `3a2b30c3` | Shared product and operating source, with the tracking setup guide updates. |
| Google Play | `dd6dd687` | Directly includes the operating base plus two mobile commits for production Firebase sender selection and localized tracking text alignment. |
| iOS | `844c960f` | Platform line shares ancestor `3fd103c7` with operating. Contains Apple authentication, Store signing/qualification and Shortcuts integration. |

The API, Admin, packages, ops and Supabase directories have identical Git trees on the three reviewed commits. Runtime receipts apply only to the artifact and environment they identify. See [Arabic project status](status-ar.md).


| Question | Start here |
|---|---|
| Which features work on which platform? | [Feature and acceptance matrix](features.md) |
| Where do requests and financial data go? | [System architecture](../architecture/current-system.md) |
| Which defects and release checks remain open? | [Audit, findings and decisions](audit.md) |
| Which paths and documents were inventoried? | [Source and documentation inventory](inventory.md) |
| What checks ran during this review? | [Verification](verification.md) |

Use reviewed requirements for intent, source/configuration for implemented behavior, and signed artifact or environment records for release status. A newer commit needs its own acceptance evidence. Prototype plans and dated handoffs remain searchable design and incident history.
