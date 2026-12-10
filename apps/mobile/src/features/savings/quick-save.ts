import type { Account } from '@/domain/core-finance';
import type { LocalDate, SavingsGoal } from '@/domain/financial-planning';
import type { CoreFinanceService } from '@/services/contracts/core-finance-service';
import type { FinancialPlanningService } from '@/services/contracts/financial-planning-service';

/** T30: the quick amounts, in major units of the goal's currency. */
export const QUICK_SAVE_AMOUNTS = [100, 500] as const;

export interface QuickSaveReceipt {
  goalId: string;
  transactionId: string;
  movementId: string;
  amountMinor: number;
}

type Services = {
  finance: Pick<CoreFinanceService, 'createTransaction' | 'deleteTransaction'>;
  planning: Pick<
    FinancialPlanningService,
    'previewGoalMovement' | 'confirmGoalMovement' | 'reverseGoalMovement'
  >;
};

/** Accounts money can leave from: open, same currency, not the goal's own account, not a credit card. */
export function quickSaveSources(
  goal: Pick<SavingsGoal, 'currencyCode' | 'linkedAccountId'>,
  accounts: readonly Account[]
): Account[] {
  return accounts
    .filter(
      (account) =>
        account.status === 'active' &&
        account.id !== goal.linkedAccountId &&
        account.currencyCode === goal.currencyCode &&
        account.type !== 'credit_card'
    )
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

/**
 * Saves to a goal the same way as a manual deposit: a transfer from the
 * chosen account to the goal's linked account, recorded as a contribution.
 * If the contribution cannot be recorded, the transfer is removed again.
 */
export async function quickSaveToGoal(
  input: {
    goal: Pick<
      SavingsGoal,
      'id' | 'title' | 'currencyCode' | 'linkedAccountId'
    >;
    sourceAccountId: string;
    amountMinor: number;
    title: string;
    today: LocalDate;
    now?: number;
  },
  services: Services
): Promise<QuickSaveReceipt> {
  const { goal, amountMinor } = input;
  if (!goal.linkedAccountId) throw new Error('goal_not_linked');
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0)
    throw new Error('invalid_amount');
  const stamp = input.now ?? Date.now();
  const transfer = await services.finance.createTransaction(
    {
      type: 'transfer',
      amountMinor,
      currencyCode: goal.currencyCode,
      accountId: input.sourceAccountId,
      destinationAccountId: goal.linkedAccountId,
      transferPurpose: 'internal',
      title: input.title,
      occurredAt: stamp
    },
    `quick-save:${goal.id}:${stamp}`
  );
  try {
    const preview = await services.planning.previewGoalMovement({
      goalId: goal.id,
      kind: 'contribution',
      amountMinor,
      movementDate: input.today,
      linkedTransactionId: transfer.value.id
    });
    const outcome = await services.planning.confirmGoalMovement(
      preview.previewId,
      `goal-movement:${goal.id}:${preview.previewId}`
    );
    return {
      goalId: goal.id,
      transactionId: transfer.value.id,
      movementId: outcome.value.movement.id,
      amountMinor
    };
  } catch (error) {
    await services.finance.deleteTransaction(transfer.value.id).catch(() => {});
    throw error;
  }
}

/** Undo puts both back: the goal loses the amount and the account gets it back. */
export async function undoQuickSave(
  receipt: QuickSaveReceipt,
  services: Services,
  now = Date.now()
): Promise<void> {
  await services.planning.reverseGoalMovement(
    receipt.movementId,
    `goal-movement-reverse:${receipt.movementId}:${now}`
  );
  await services.finance.deleteTransaction(receipt.transactionId);
}
