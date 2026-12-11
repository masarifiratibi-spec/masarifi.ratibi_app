import React from 'react';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { Transaction } from '@/domain/core-finance';
import { changeLocale } from '@/localization/i18n';
import { coreFinanceService } from '@/services/mocks/core-finance-service';
import { financialPlanningService } from '@/services/mocks/financial-planning-service';
import { usePreferenceStore } from '@/state/preferences';
import { fixtureGoal } from '@/test-utils/financial-planning-fixtures';
import { renderWithProviders } from '@/test-utils/render';

import { SavingsMovementForm } from './SavingsMovementForm';

jest.mock('expo-crypto', () => ({
  ...jest.requireActual('expo-crypto'),
  randomUUID: jest.requireActual<typeof import('node:crypto')>('node:crypto').randomUUID
}));
jest.mock('expo-router', () => ({
  ...jest.requireActual('expo-router'),
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() }
}));

// The fixture goal "goal-emergency" saves in SAR into its linked account.
const transfer = {
  id: 'tx-into-goal',
  type: 'transfer',
  status: 'posted',
  title: 'Savings: Emergency fund',
  currencyCode: 'SAR',
  amountMinor: 25_000,
  accountId: 'some-other-account',
  destinationAccountId: fixtureGoal.linkedAccountId,
  occurredAt: Date.parse('2026-12-09T10:00:00Z')
} as Transaction;

describe('linking a transaction to a goal movement', () => {
  beforeEach(() => {
    changeLocale('en');
    usePreferenceStore.setState({ hideBalances: false, timeZone: 'Asia/Riyadh' });
    jest
      .spyOn(coreFinanceService, 'listTransactions')
      .mockResolvedValue({ items: [transfer], nextCursor: null } as never);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    Object.assign(financialPlanningService.metadata, { kind: 'mock' });
  });

  it('asks for the transaction in live mode, then records the chosen one', async () => {
    Object.assign(financialPlanningService.metadata, { kind: 'live' });
    const preview = jest
      .spyOn(financialPlanningService, 'previewGoalMovement')
      .mockResolvedValue({
        previewId: 'p1',
        goalId: 'goal-emergency',
        kind: 'contribution',
        amountMinor: 25_000
      });
    const screen = renderWithProviders(
      <SavingsMovementForm goalId="goal-emergency" />
    );
    // Typing is not offered: the amount and date come from the chosen transaction.
    const amountField = await screen.findByLabelText('Movement amount');
    expect(amountField.props.editable).toBe(false);
    expect(screen.getByText('The amount (SAR) and date come from the transaction you choose above.')).toBeTruthy();
    fireEvent.press(screen.getByText('Review movement'));
    expect(
      await screen.findByText('Choose the transaction first.')
    ).toBeTruthy();
    expect(preview).not.toHaveBeenCalled();

    fireEvent.press(await screen.findByTestId('savings-link-tx-into-goal'));
    expect(screen.getByLabelText('Movement amount').props.value).toBe('250');
    fireEvent.press(screen.getByText('Review movement'));
    await waitFor(() =>
      expect(preview).toHaveBeenCalledWith({
        goalId: 'goal-emergency',
        kind: 'contribution',
        amountMinor: 25_000,
        movementDate: '2026-12-09',
        linkedTransactionId: 'tx-into-goal'
      })
    );
    expect(
      await screen.findByText('From: Savings: Emergency fund')
    ).toBeTruthy();
  });

  it('confirms once, then leaves the review for the goal instead of offering to edit', async () => {
    Object.assign(financialPlanningService.metadata, { kind: 'live' });
    // Resolve without recording, so the shared mock keeps the transaction for later tests.
    const confirm = jest.spyOn(financialPlanningService, 'confirmGoalMovement')
      .mockResolvedValue({ value: {} as never, affectedScopes: [] });
    const screen = renderWithProviders(<SavingsMovementForm goalId="goal-emergency" />);
    fireEvent.press(await screen.findByTestId('savings-link-tx-into-goal'));
    fireEvent.press(screen.getByText('Review movement'));
    const button = await screen.findByText('Confirm movement');
    fireEvent.press(button);
    fireEvent.press(button);
    expect(await screen.findByText('Added to the goal')).toBeTruthy();
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(screen.getByText('From: Savings: Emergency fund')).toBeTruthy();
    expect(screen.getByText(
      'It was recorded once in the goal progress. A movement moves no money; the linked transaction did.'
    )).toBeTruthy();
    expect(screen.queryByText('Confirm movement')).toBeNull();
    expect(screen.queryByText('Edit')).toBeNull();
    fireEvent.press(screen.getByText('Back to the goal'));
    expect(router.replace).toHaveBeenCalledWith({
      pathname: '/savings/[goalId]',
      params: { goalId: 'goal-emergency' }
    });
  });

  it('keeps the selected amount hidden during entry, review, and changing movement kind', async () => {
    usePreferenceStore.setState({ hideBalances: true });
    Object.assign(financialPlanningService.metadata, { kind: 'live' });
    const preview = jest.spyOn(financialPlanningService, 'previewGoalMovement');
    const screen = renderWithProviders(<SavingsMovementForm goalId="goal-emergency" />);
    fireEvent.press(await screen.findByTestId('savings-link-tx-into-goal'));
    expect(screen.getByLabelText('Movement amount').props.value).not.toContain('250');
    fireEvent.press(screen.getByText('Review movement'));
    await screen.findByText('Confirm movement');
    expect(preview).toHaveBeenCalledWith(expect.objectContaining({ amountMinor: 25_000 }));
    fireEvent.press(screen.getByText('Edit'));
    fireEvent.press(screen.getByText('Withdrawal'));
    expect(screen.getByLabelText('Movement amount').props.value).not.toContain('250');
  });

  it('says an offline transfer is waiting for sync instead of reporting no matches', async () => {
    usePreferenceStore.setState({ hideBalances: true });
    Object.assign(financialPlanningService.metadata, { kind: 'live' });
    jest.mocked(coreFinanceService.listTransactions).mockResolvedValue({
      items: [{ ...transfer, id: 'offline-transfer', syncStatus: 'pending' }],
      nextCursor: null
    } as never);
    const screen = renderWithProviders(<SavingsMovementForm goalId="goal-emergency" />);
    expect(await screen.findByTestId('savings-link-waiting-sync')).toHaveTextContent(
      'Saved on this phone and waiting to sync: 1. You can select each transaction after it syncs.'
    );
    expect(screen.queryByTestId('savings-link-offline-transfer')).toBeNull();
    expect(screen.queryByText('No matching transactions in the last 90 days.')).toBeNull();
    expect(screen.queryByText(/250/)).toBeNull();
  });

  it('explains what holds when the goal cannot load, as when offline', async () => {
    jest.spyOn(financialPlanningService, 'getGoal').mockRejectedValue(new Error('offline'));
    const screen = renderWithProviders(<SavingsMovementForm goalId="goal-emergency" />);
    expect(await screen.findByText('We could not open the savings movement')).toBeTruthy();
    expect(screen.getByText(
      'Confirming a movement needs a connection so it counts once. A transfer you saved offline is kept on this phone; come back once you are online and it syncs.'
    )).toBeTruthy();
    expect(screen.queryByText('Confirm movement')).toBeNull();
  });

  it('offers retry instead of reporting no matches when the first read fails', async () => {
    jest.mocked(coreFinanceService.listTransactions).mockRejectedValueOnce(new Error('offline'));
    const screen = renderWithProviders(<SavingsMovementForm goalId="goal-emergency" />);
    const retry = await screen.findByText('Retry');
    expect(screen.queryByText('No matching transactions in the last 90 days.')).toBeNull();
    fireEvent.press(retry);
    expect(await screen.findByTestId('savings-link-tx-into-goal')).toBeTruthy();
  });

  it('shows progress through unmatched pages and lets a failed page retry', async () => {
    const other = { ...transfer, destinationAccountId: 'unrelated' };
    jest.mocked(coreFinanceService.listTransactions)
      .mockResolvedValueOnce({ items: [other], nextCursor: 'older' })
      .mockResolvedValueOnce({ items: [{ ...other, id: 'other' }], nextCursor: 'last' })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ items: [{ ...transfer, id: 'match' }], nextCursor: null });
    const screen = renderWithProviders(<SavingsMovementForm goalId="goal-emergency" />);
    expect(await screen.findByText('Transactions checked so far: 1')).toBeTruthy();
    const more = () => fireEvent.press(screen.getByText('Show older transactions'));
    more();
    expect(await screen.findByText('Transactions checked so far: 2')).toBeTruthy();
    more();
    expect(await screen.findByText(/Could not load older transactions/)).toBeTruthy();
    more();
    expect(await screen.findByTestId('savings-link-match')).toBeTruthy();
    expect(screen.queryByText(/Could not load older transactions/)).toBeNull();
  });

  it('can select the ninth match from a later page', async () => {
    jest.mocked(coreFinanceService.listTransactions)
      .mockResolvedValueOnce({ items: [], nextCursor: 'older' })
      .mockResolvedValue({ items: Array.from({ length: 9 }, (_, i) => ({ ...transfer, id: 'older-' + i })), nextCursor: null });
    const screen = renderWithProviders(<SavingsMovementForm goalId="goal-emergency" />);
    // The first page had no match, but older ones remain: do not claim none in 90 days.
    expect(await screen.findByText(
      'No matching transaction among your latest ones. Tap “Show older transactions” to search the rest of the last 90 days.'
    )).toBeTruthy();
    expect(screen.queryByText('No matching transactions in the last 90 days.')).toBeNull();
    fireEvent.press(await screen.findByText('Show older transactions'));
    fireEvent.press(await screen.findByTestId('savings-link-older-8'));
    expect(screen.getByLabelText('Movement amount').props.value).toBe('250');
  });

  it('opens on the review when it arrives with the transfer a quick save recorded', async () => {
    jest.mocked(coreFinanceService.listTransactions).mockResolvedValue({ items: [], nextCursor: null });
    jest.spyOn(coreFinanceService, 'getTransaction').mockResolvedValue({ ...transfer, occurredAt: Date.now() });
    const preview = jest.spyOn(financialPlanningService, 'previewGoalMovement');
    const screen = renderWithProviders(
      <SavingsMovementForm goalId="goal-emergency" transactionId="tx-into-goal" />
    );
    expect(await screen.findByText('Confirm movement')).toBeTruthy();
    expect(preview).toHaveBeenCalledWith(
      expect.objectContaining({
        amountMinor: 25_000,
        linkedTransactionId: 'tx-into-goal'
      })
    );
  });
});
