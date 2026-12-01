# T1 agent handoff

Branch: codex/t1-credit-card-statement-plan
Base: ratibi/main at 35b8a44150f8a03f215d7d59f2d5ff4892498f62

1. Read [spec.md](spec.md) for the feature contract.
2. Read [execution-guide.md](execution-guide.md) for source locations, task order, golden examples, commands and reviewer gates.
3. Open [design-reference.html](design-reference.html) for appearance and interactions. Its warning describes prototype limitations.
4. Start implementation with the copyable prompt at the end of execution-guide.md. Copy [acceptance-template.md](acceptance-template.md) to acceptance.md and record evidence there.

Planning artifact only. Implementation, device qualification and production release are tracked independently.

The user approved the test seams and selected both-platform test delivery. Cutoff convention, oldest-debt-first credit allocation and incomplete-history behavior are explicit proposed defaults for the reviewer to verify before implementation. The repository issue carries the ready-for-agent label.

Senior review is required at each accounting/data/UI delivery gate because the implementation will be delegated to a lower-cost model. A reviewer must inspect actual changes and test evidence before marking a gate passed.

Issue: [T1 implementation specification #16](https://github.com/masarifiratibi-spec/masarifi.ratibi_app/issues/16).
