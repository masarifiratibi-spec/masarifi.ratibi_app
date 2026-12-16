import React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { coreFinanceKeys } from '@/features/core-finance/core-finance-queries';
import type { ReviewItem } from '@/domain/automatic-tracking';
import { currentLocale, translate, translateDynamic } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { formatDateTime } from '@/utils/format-financial-value';
import { automaticTrackingService } from '@/services/automatic-tracking-service';
import { automaticTrackingKeys } from '@/state/automatic-tracking-view-state';
import {
  fixtureAccounts,
  fixtureCategories,
  fixtureTransactions
} from '@/test-utils/core-finance-fixtures';
import { renderWithQueryData } from '@/test-utils/render';
import { DuplicateComparison } from './DuplicateComparison';
import { ReviewDetail } from './ReviewDetail';
import { firstDuplicateByEvent } from './tracking-display';
import { IosShortcutReviewQueue } from './IosShortcutReviewQueue';
import { ReviewQueue } from './ReviewQueue';
import { QueryClient } from '@tanstack/react-query';
import { invalidateTrackingScopes } from './useAutomaticTracking';
import { TrackingReviewFields } from './TrackingReviewFields';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() }
}));

describe('ReviewJourney', () => {
  it.each(['tracking.reviews', 'tracking.duplicates'])(
    'refreshes completed SMS import counts on %s decisions',
    async (scope) => {
      const client = new QueryClient();
      const key = ['tracking', 'sms-history', 'run', { ownerId: 'owner' }];
      client.setQueryData(key, { review: 1, processed: 1 });
      await invalidateTrackingScopes(client, [scope]);
      expect(client.getQueryState(key)?.isInvalidated).toBe(true);
      client.clear();
    }
  );
  it('requires two distinct accounts and settlement before confirming a card repayment', () => {
    const source = {
      ...fixtureAccounts[0],
      id: 'source',
      name: 'Funding account',
      currencyCode: 'SAR',
      status: 'active'
    };
    const card = {
      ...source,
      id: 'card',
      name: 'Credit card',
      type: 'credit_card'
    };
    const item = {
      id: 'review-repayment',
      status: 'pending',
      reasonCodes: [],
      missingFields: [],
      proposedValues: {
        kind: 'transfer',
        currency: 'SAR',
        amountMinor: 10000,
        classification: {
          subtype: 'card_repayment',
          direction: 'outgoing',
          status: 'unknown'
        }
      }
    };
    renderWithQueryData(<ReviewDetail id={item.id} />, [
      [automaticTrackingKeys.reviewItem(item.id), item],
      [coreFinanceKeys.accounts(true), [source, card]],
      [coreFinanceKeys.accounts(false), [source, card]],
      [coreFinanceKeys.categories(true), []]
    ]);
    const confirm = () =>
      screen.getByLabelText(translate('tracking.action.confirm'));
    expect(confirm()).toBeDisabled();
    fireEvent.press(
      screen.getByLabelText(translate('coreFinance.transaction.account'))
    );
    fireEvent.press(screen.getByLabelText(source.name));
    expect(confirm()).toBeDisabled();
    fireEvent.press(screen.getByLabelText('الحساب المستلم'));
    fireEvent.press(screen.getByLabelText(card.name));
    expect(confirm()).toBeDisabled();
    fireEvent.press(screen.getByLabelText('تأكيد اكتمال المعاملة'));
    expect(confirm()).toBeEnabled();
    fireEvent.press(
      screen.getByLabelText(
        translate('coreFinance.transaction.account') + ' ' + source.name
      )
    );
    fireEvent.press(screen.getByLabelText(card.name));
    expect(confirm()).toBeDisabled();
  });
  it('requires an explicit currency and eligible account, then reports queued posting', async () => {
    const account = {
      ...fixtureAccounts[0],
      name: 'Eligible euro account',
      id: 'eligible-euro',
      currencyCode: 'EUR',
      automaticTrackingEnabled: true,
      status: 'active' as const
    };
    const item: ReviewItem = {
      id: 'review-source-currency',
      detectedEventId: 'event-source-currency',
      status: 'pending',
      reasonCodes: ['source_currency_required'],
      missingFields: ['currencyCode', 'accountId'],
      proposedValues: {
        sourceAmountDecimal: '12.340', kind: 'expense', occurredAt: '2026-12-11T12:34:00Z'
      },
      selectedDuplicateResolution: null,
      selectedObligationId: null,
      resolutionErrorCode: null,
      createdAt: 1,
      resolvedAt: null,
      updatedAt: 1
    };
    const resolve = jest.spyOn(automaticTrackingService, 'resolveReview')
      .mockResolvedValue({
        value: { ...item, status: 'resolved', postingStatus: 'queued' },
        affectedScopes: []
      });
    try {
      renderWithQueryData(<ReviewDetail id={item.id} />, [
        [automaticTrackingKeys.reviewItem(item.id), item],
        [coreFinanceKeys.accounts(true), [
          account,
          { ...account, id: 'closed', name: 'Closed account', status: 'closed' },
          { ...account, id: 'disabled', name: 'Tracking disabled', automaticTrackingEnabled: false },
          { ...account, id: 'another-currency', name: 'Matching USD account', currencyCode: 'USD' }
        ]],
        [coreFinanceKeys.categories(true), []]
      ]);
      const confirm = () => screen.getByLabelText(translate('tracking.review.sourceCurrency.confirm'));
      const date = formatDateTime(
        Date.parse('2026-12-11T12:34:00Z'), currentLocale(), usePreferenceStore.getState().timeZone
      );
      expect(screen.getByText('12.340')).toBeOnTheScreen();
      expect(screen.getByText(`${translate('coreFinance.type.expense')} · ${date}`)).toBeOnTheScreen();
      expect(screen.queryByText(translate('coreFinance.transaction.category'))).toBeNull();
      expect(screen.queryByText(translate('tracking.review.notDetected'))).toBeNull();
      expect(screen.getByText(translate('tracking.reason.source_currency_required'))).toBeOnTheScreen();
      expect(screen.getByText(translate('tracking.review.sourceCurrency.why'))).toBeOnTheScreen();
      expect(screen.getByTestId('source-currency-not-recorded')).toHaveTextContent(
        translate('tracking.review.sourceCurrency.notRecorded')
      );
      expect(screen.getByText(translate('tracking.review.sourceCurrency.chooseCurrencyFirst'))).toBeOnTheScreen();
      expect(confirm()).toBeDisabled();
      fireEvent.press(screen.getByRole('button', {
        name: `${translate('coreFinance.accounts.currency')} ${translate('tracking.review.sourceCurrency.chooseCurrency')}`
      }));
      fireEvent.press(screen.getByRole('button', { name: 'EUR' }));
      expect(confirm()).toBeDisabled();
      expect(screen.getByText(translate('tracking.review.sourceCurrency.chooseAccount'))).toBeOnTheScreen();
      fireEvent.press(screen.getByRole('button', {
        name: `${translate('coreFinance.transaction.account')} ${translate('tracking.review.sourceCurrency.chooseAccount')}`
      }));
      expect(screen.queryByRole('button', { name: 'Closed account' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Tracking disabled' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Matching USD account' })).toBeNull();
      fireEvent.press(screen.getByRole('button', { name: new RegExp(account.name) }));
      expect(screen.queryByText(translate('tracking.review.sourceCurrency.chooseAccount'))).toBeNull();
      expect(resolve).not.toHaveBeenCalled();
      fireEvent.press(confirm());
      await waitFor(() => expect(resolve).toHaveBeenCalledWith(item.id, {
        action: 'confirm', values: { accountId: account.id, currency: 'EUR' }
      }));
      expect(await screen.findByText(translate('tracking.review.sourceCurrency.queued'))).toBeOnTheScreen();
      // Accepting the choice is not a posting: the result says the money is not recorded yet.
      expect(screen.getByText(translate('tracking.review.sourceCurrency.queuedDetail'))).toBeOnTheScreen();
      expect(screen.queryByText(translate('tracking.review.sourceCurrency.confirmed'))).toBeNull();
      fireEvent.press(screen.getByText(translate('appShell.navigation.back')));
      expect(router.back).toHaveBeenCalled();
      expect(resolve).toHaveBeenCalledTimes(1);
    } finally {
      resolve.mockRestore();
    }
  });

  it('shows a currency read from the message and tells same-name accounts apart', () => {
    const base = {
      ...fixtureAccounts[0],
      name: 'Rajhi',
      currencyCode: 'SAR',
      automaticTrackingEnabled: true,
      status: 'active' as const
    };
    const item: ReviewItem = {
      id: 'review-ambiguous',
      detectedEventId: 'event-ambiguous',
      status: 'pending',
      reasonCodes: ['source_currency_account_ambiguous'],
      missingFields: ['accountId'],
      proposedValues: {
        sourceAmountDecimal: '1500', currency: 'SAR', kind: 'expense', occurredAt: '2026-12-11T12:34:00Z'
      },
      selectedDuplicateResolution: null,
      selectedObligationId: null,
      resolutionErrorCode: null,
      createdAt: 1,
      resolvedAt: null,
      updatedAt: 1
    };
    renderWithQueryData(<ReviewDetail id={item.id} />, [
      [automaticTrackingKeys.reviewItem(item.id), item],
      [coreFinanceKeys.accounts(true), [
        { ...base, id: 'rajhi-bank', type: 'bank' },
        { ...base, id: 'rajhi-card', type: 'debit_card', lastFour: '1234' },
        { ...base, id: 'rajhi-card-2', type: 'debit_card', lastFour: '4567' }
      ]],
      [coreFinanceKeys.categories(true), []]
    ]);
    expect(screen.getByText('1,500\u00a0SAR')).toBeOnTheScreen();
    expect(screen.getByLabelText(
      `${translate('coreFinance.accounts.currency')} SAR, ${translate('tracking.review.sourceCurrency.fromMessage')}`
    )).toBeOnTheScreen();
    expect(screen.queryByRole('button', {
      name: `${translate('coreFinance.accounts.currency')} ${translate('tracking.review.sourceCurrency.chooseCurrency')}`
    })).toBeNull();
    fireEvent.press(screen.getByRole('button', {
      name: `${translate('coreFinance.transaction.account')} ${translate('tracking.review.sourceCurrency.chooseAccount')}`
    }));
    expect(screen.getByText(translate('coreFinance.accountType.bank'))).toBeOnTheScreen();
    expect(screen.getAllByText(translate('coreFinance.accountType.debit_card'))).toHaveLength(2);
    expect(screen.getByRole('button', { name: /Rajhi.*1234/ })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /Rajhi.*4567/ })).toBeOnTheScreen();
    expect(screen.getByLabelText(translate('tracking.review.sourceCurrency.confirm'))).toBeDisabled();
  });

  it('sends the owner to accounts when no account can take the message currency', () => {
    const item: ReviewItem = {
      id: 'review-no-account',
      detectedEventId: 'event-no-account',
      status: 'pending',
      reasonCodes: ['source_currency_account_required'],
      missingFields: ['accountId'],
      proposedValues: { sourceAmountDecimal: '25', currency: 'KWD', kind: 'expense' },
      selectedDuplicateResolution: null,
      selectedObligationId: null,
      resolutionErrorCode: null,
      createdAt: 1,
      resolvedAt: null,
      updatedAt: 1
    };
    renderWithQueryData(<ReviewDetail id={item.id} />, [
      [automaticTrackingKeys.reviewItem(item.id), item],
      [coreFinanceKeys.accounts(true), [
        { ...fixtureAccounts[0], currencyCode: 'SAR', automaticTrackingEnabled: true, status: 'active' }
      ]],
      [coreFinanceKeys.categories(true), []]
    ]);
    expect(screen.getByText(translate('tracking.review.sourceCurrency.noAccounts'))).toBeOnTheScreen();
    expect(screen.queryByText(translate('tracking.review.sourceCurrency.chooseAccount'))).toBeNull();
    expect(screen.getByLabelText(translate('tracking.review.sourceCurrency.confirm'))).toBeDisabled();
    fireEvent.press(screen.getByText(translate('tracking.review.sourceCurrency.openAccounts')));
    expect(router.push).toHaveBeenCalledWith('/accounts');
  });

  it('lets the owner correct an invalid embedded transaction date', () => {
    const onChange = jest.fn();
    renderWithQueryData(
      <TrackingReviewFields
        proposed={{
          currency: 'SAR',
          kind: 'expense',
          occurredAt: null,
          classification: {
            status: 'completed',
            timeProvenance: 'embedded',
            reasonCodes: ['date_ambiguous']
          }
        }}
        edits={{}}
        onChange={onChange}
      />,
      []
    );
    const field = screen.getByLabelText('وقت المعاملة مع المنطقة الزمنية');
    fireEvent.changeText(field, '2026-10-22T00:00:00+03:00');
    expect(onChange).toHaveBeenCalledWith({
      occurredAt: '2026-10-22T00:00:00+03:00'
    });
  });
  it('indexes duplicates without changing the first match for an event', () => {
    const first = { detectedEventId: 'event', id: 'first' };
    const next = { detectedEventId: 'event', id: 'second' };
    expect(firstDuplicateByEvent([first, next]).get('event')).toBe(first);
    expect(firstDuplicateByEvent([first, next]).get('absent')).toBeUndefined();
    expect(firstDuplicateByEvent(undefined).size).toBe(0);
  });

  it.each([
    ['Android', ReviewQueue, automaticTrackingKeys.review()],
    ['iOS', IosShortcutReviewQueue, automaticTrackingKeys.review({ status: 'pending', pageScope: 'all' })]
  ] as const)('masks amounts in %s queue labels and text', (_, Queue, key) => {
    const previous = usePreferenceStore.getState().hideBalances;
    usePreferenceStore.setState({ hideBalances: true });
    try {
      const view = renderWithQueryData(<Queue />, [
        [automaticTrackingKeys.duplicates(), []],
        [key, { items: [{
          id: 'row', status: 'pending', detectedEventId: 'e', reasonCodes: ['duplicate'],
          proposedValues: { amountMinor: 12500, currencyCode: 'SAR' }
        }], total: 1, nextCursor: null }]
      ]);
      expect(view.getByText(translate('planning.state.hidden'))).toBeOnTheScreen();
      expect(view.queryByText(/125/)).toBeNull();
      expect(view.queryByLabelText(/125/)).toBeNull();
      view.unmount();
    } finally {
      usePreferenceStore.setState({ hideBalances: previous });
    }
  });

  it('opens review items and renders duplicate actions accessibly', () => {
    renderWithQueryData(<ReviewQueue />, [
      [
        automaticTrackingKeys.duplicates(),
        [
          {
            id: 'duplicate-1',
            detectedEventId: 'event-1',
            existingTransactionId: 'transaction-1',
            probabilityBasisPoints: 9_200,
            reasonCodes: ['amount'],
            resolution: null,
            status: 'pending',
            resolvedAt: null
          }
        ]
      ],
      [
        automaticTrackingKeys.review(),
        {
          items: [
            {
              id: 'review-1',
              detectedEventId: 'event-1',
              status: 'pending',
              reasonCodes: ['duplicate'],
              missingFields: [],
              proposedValues: {
                amountMinor: 12_500,
                currencyCode: 'SAR',
                merchant: 'Corner Market'
              },
              selectedDuplicateResolution: null,
              selectedObligationId: null,
              resolutionErrorCode: null,
              createdAt: 1,
              resolvedAt: null,
              updatedAt: 1
            }
          ],
          total: 1,
          nextCursor: null
        }
      ]
    ]);

    fireEvent.press(
      screen.getByLabelText(new RegExp(translate('tracking.reason.duplicate')))
    );
    expect(router.push).toHaveBeenCalledWith(
      '/tracking/duplicates/duplicate-1'
    );
    expect(
      screen.getByText(translate('tracking.reason.duplicate'))
    ).toBeOnTheScreen();
    expect(screen.getByText('Corner Market')).toBeOnTheScreen();
    expect(screen.getByText(/125/)).toBeOnTheScreen();
    expect(screen.queryByText('duplicate')).toBeNull();

    const comparison = renderWithQueryData(<DuplicateComparison id="duplicate-1" />, [
      [automaticTrackingKeys.review({ status: 'pending', pageScope: 'all' }), {
        items: [{
          detectedEventId: 'event-1', status: 'pending', reasonCodes: ['duplicate'],
          proposedValues: { kind: 'expense', amountMinor: 12500, currencyCode: 'SAR', merchant: 'Proposed market' }
        }]
      }],
      [
        automaticTrackingKeys.duplicate('duplicate-1'),
        {
          id: 'duplicate-1',
          detectedEventId: 'event-1',
          existingTransactionId: 'transaction-1',
          probabilityBasisPoints: 9_200,
          reasonCodes: ['amount'],
          resolution: null,
          status: 'pending',
          resolvedAt: null
        }
      ],
      [coreFinanceKeys.transaction('transaction-1'), { ...fixtureTransactions[1], amountMinor: 12500, currencyCode: 'SAR', type: 'expense' }]
    ]);

    const amounts = comparison.getAllByText(/125/);
    expect(amounts).toHaveLength(2);
    expect(amounts[0].props.children).toEqual(amounts[1].props.children);
    expect(screen.getByText('Proposed market')).toBeOnTheScreen();
    expect(
      screen.getByLabelText(translate('tracking.duplicate.keepExisting'))
    ).toBeOnTheScreen();
    expect(
      screen.getByLabelText(translate('tracking.duplicate.merge'))
    ).toBeOnTheScreen();
    expect(screen.queryByText('transaction-1')).toBeNull();
  });

  it('masks both amounts and excludes unrelated pending events in duplicate comparison', () => {
    const previous = usePreferenceStore.getState().hideBalances;
    usePreferenceStore.setState({ hideBalances: true });
    try {
      renderWithQueryData(<DuplicateComparison id="candidate" />, [
        [automaticTrackingKeys.duplicate('candidate'), {
          id: 'candidate', detectedEventId: 'match', existingTransactionId: 'existing',
          status: 'pending', reasonCodes: ['amount']
        }],
        [coreFinanceKeys.transaction('existing'), { ...fixtureTransactions[1], amountMinor: 72500 }],
        [automaticTrackingKeys.review(), {
          items: ['other', 'match'].map(detectedEventId => ({
            detectedEventId, status: 'pending', reasonCodes: ['duplicate'],
            proposedValues: { amountMinor: 72600, currencyCode: 'SAR', merchant: detectedEventId }
          }))
        }]
      ]);
      expect(screen.getByText('match')).toBeOnTheScreen();
      expect(screen.queryByText('other')).toBeNull();
      expect(screen.getByLabelText(translate('designSystem.privacy.hidden'))).toBeOnTheScreen();
      expect(screen.getByText(translate('planning.state.hidden'))).toBeOnTheScreen();
      expect(screen.queryByText(/725|726/)).toBeNull();
    } finally {
      usePreferenceStore.setState({ hideBalances: previous });
    }
  });

  it('shows the localized direction and date in the source-currency review queue', () => {
    const occurredAt = '2026-12-11T12:34:00Z';
    renderWithQueryData(<ReviewQueue />, [
      [automaticTrackingKeys.duplicates(), []],
      [automaticTrackingKeys.review(), {
        items: [{
          id: 'source-review', status: 'pending',
          reasonCodes: ['source_currency_account_required'],
          proposedValues: { kind: 'income', occurredAt, sourceAmountDecimal: '10.50', currency: 'EUR' }
        }],
        total: 1, nextCursor: null
      }]
    ]);
    const date = formatDateTime(Date.parse(occurredAt), currentLocale(), usePreferenceStore.getState().timeZone);
    expect(screen.getByText(`${translate('coreFinance.type.income')} · ${date}`)).toBeOnTheScreen();
    expect(screen.getByText('10.50\u00a0EUR')).toBeOnTheScreen();
    expect(screen.getByText(translate('tracking.reasonShort.source_currency_account_required'))).toBeOnTheScreen();
    expect(screen.getByTestId('review-queue-summary')).toHaveTextContent(
      translateDynamic('tracking.review.queueCount', { count: 1 })
    );
  });

  it('says when more reviews wait behind the first page', () => {
    const items = Array.from({ length: 50 }, (_, index) => ({
      id: `source-review-${index}`, status: 'pending',
      reasonCodes: ['source_currency_required'],
      proposedValues: { kind: 'expense', occurredAt: '2026-12-11T12:34:00Z', sourceAmountDecimal: `${index + 1}` }
    }));
    renderWithQueryData(<ReviewQueue />, [
      [automaticTrackingKeys.duplicates(), []],
      [automaticTrackingKeys.review(), { items, total: 50, nextCursor: 'next-page' }]
    ]);
    expect(screen.getByTestId('review-queue-summary')).toHaveTextContent(
      translateDynamic('tracking.review.queueMore', { count: 50 })
    );
    expect(screen.getByRole('button', { name: translate('coreFinance.action.retry') })).toBeEnabled();
  });

  it('shows an unavailable queue amount until the currency is detected', () => {
    renderWithQueryData(<ReviewQueue />, [
      [automaticTrackingKeys.duplicates(), []],
      [
        automaticTrackingKeys.review(),
        {
          items: [
            {
              id: 'review-missing-currency',
              detectedEventId: 'event-missing-currency',
              status: 'pending',
              reasonCodes: ['missing_fields'],
              missingFields: ['currency'],
              proposedValues: {
                amountMinor: 12_500,
                merchant: 'Corner Market'
              },
              selectedDuplicateResolution: null,
              selectedObligationId: null,
              resolutionErrorCode: null,
              createdAt: 1,
              resolvedAt: null,
              updatedAt: 1
            }
          ],
          total: 1,
          nextCursor: null
        }
      ]
    ]);

    expect(
      screen.getByText(translate('tracking.review.notDetected'))
    ).toBeTruthy();
    expect(screen.queryByText(/SAR/)).toBeNull();
  });

  it('shows an unavailable detail amount until the currency is detected', () => {
    const item = {
      id: 'review-detail-missing-currency',
      detectedEventId: 'event-detail-missing-currency',
      status: 'pending' as const,
      reasonCodes: ['missing_fields'],
      missingFields: ['currency'],
      proposedValues: {
        amountMinor: 12_500,
        merchant: 'Corner Market',
        accountId: fixtureAccounts[0].id,
        categoryId: 'food'
      },
      selectedDuplicateResolution: null,
      selectedObligationId: null,
      resolutionErrorCode: null,
      createdAt: 1,
      resolvedAt: null,
      updatedAt: 1
    };
    renderWithQueryData(<ReviewDetail id={item.id} />, [
      [automaticTrackingKeys.reviewItem(item.id), item],
      [coreFinanceKeys.accounts(true), fixtureAccounts],
      [coreFinanceKeys.categories(true), fixtureCategories]
    ]);

    expect(
      screen.getByText(translate('tracking.review.notDetected'))
    ).toBeTruthy();
    expect(screen.queryByText(/SAR/)).toBeNull();
  });
});
