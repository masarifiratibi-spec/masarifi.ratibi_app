import { z } from 'zod';

import { FinancialPlanningError, type PlanningDraft } from '@/domain/financial-planning';
import { openDatabase, runExclusiveDatabaseTransaction } from './database';
import { readPlanningDraft } from './planning-draft-storage';

const allocation = z.object({ scheduleItemId: z.string(), amountMinor: z.number().int().positive() });
const submissionSchema = z.object({
  ownerId: z.string().min(1),
  operationId: z.string().min(1).max(128),
  paidDate: z.string(),
  dueDay: z.string().optional(),
  scheduleItemId: z.string().optional(),
  currencyCode: z.string(),
  preview: z.object({
    previewId: z.string(),
    obligationId: z.string(),
    amountMinor: z.number().int().positive(),
    expectedVersion: z.number().int(),
    case: z.enum(['full', 'partial', 'over', 'early', 'settlement', 'correction']),
    allocations: z.array(allocation)
  }),
  allocations: z.array(allocation),
  body: z.record(z.unknown())
});
export type PaymentSubmission = z.infer<typeof submissionSchema>;
type Owner = { userId: string; assertCurrent(): Promise<void> };
const journalId = (id: string) => 'payment-submission:' + id;
const stale = () => new FinancialPlanningError('stale_preview');

function decode(draft: PlanningDraft, owner: Owner, obligationId: string) {
  const saved = submissionSchema.parse(draft.payload);
  if (saved.ownerId !== owner.userId || saved.preview.obligationId !== obligationId) throw stale();
  return saved;
}

export const obligationPaymentJournal = {
  async read(owner: Owner, obligationId: string) {
    const draft = await readPlanningDraft(owner, journalId(obligationId));
    return draft && decode(draft, owner, obligationId);
  },
  async reserve(owner: Owner, entry: PaymentSubmission) {
    if (owner.userId !== entry.ownerId) throw stale();
    submissionSchema.parse(entry);
    const id = journalId(entry.preview.obligationId);
    const db = await openDatabase(owner.userId);
    const updatedAt = Date.now();
    const draft: PlanningDraft = { id, kind: 'payment', entityId: entry.preview.obligationId,
      status: 'saving', payload: entry, updatedAt };
    await runExclusiveDatabaseTransaction(db, async tx => {
      await owner.assertCurrent();
      await tx.runAsync('INSERT INTO planning_drafts(id,payload,kind,status,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING',
        id, JSON.stringify(draft), draft.kind, draft.status, updatedAt);
      const row = await tx.getFirstAsync<{payload: string}>('SELECT payload FROM planning_drafts WHERE id=?', id);
      if (!row || JSON.stringify(JSON.parse(row.payload).payload) !== JSON.stringify(entry)) throw stale();
      await owner.assertCurrent();
    });
  },
  async clear(owner: Owner, entry: PaymentSubmission, acknowledged: boolean) {
    const db = await openDatabase(owner.userId);
    await runExclusiveDatabaseTransaction(db, async tx => {
      await owner.assertCurrent();
      const result = await tx.runAsync(
        "DELETE FROM planning_drafts WHERE id=? AND json_extract(payload,'$.payload.operationId')=?",
        journalId(entry.preview.obligationId), entry.operationId);
      if (acknowledged && result.changes) {
        const suffix = entry.scheduleItemId ? ':' + entry.scheduleItemId : '';
        await tx.runAsync('DELETE FROM planning_drafts WHERE id=?',
          'planning-form-payment:' + entry.preview.obligationId + suffix);
      }
      await owner.assertCurrent();
    });
  }
};
