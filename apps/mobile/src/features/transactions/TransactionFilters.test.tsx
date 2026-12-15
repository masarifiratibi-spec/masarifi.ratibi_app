import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';

import { useCoreFinanceViewState } from '@/state/core-finance-view-state';
import { usePreferenceStore } from '@/state/preferences';
import { translate } from '@/localization/i18n';
import { renderWithProviders } from '@/test-utils/render';
import { TransactionFilters } from './TransactionFilters';

jest.mock('expo-router', () => ({ router: { back: jest.fn() } }));

beforeEach(() => {
  useCoreFinanceViewState.getState().clearFilters();
});

it('edits, applies, and clears filter fields from the modal surface', () => {
  renderWithProviders(<TransactionFilters />);
  fireEvent.press(screen.getByText(translate('coreFinance.type.expense')));
  fireEvent.press(screen.getByText(translate('coreFinance.filters.apply')));
  expect(useCoreFinanceViewState.getState().filters.types).toEqual(['expense']);
  fireEvent.press(screen.getByText(translate('coreFinance.filters.clear')));
  expect(useCoreFinanceViewState.getState().draftFilters.types).toEqual([]);
});

it('keeps applied filters unchanged when a draft is cleared or cancelled', () => {
  useCoreFinanceViewState.getState().editFilters({ types: ['income'] });
  useCoreFinanceViewState.getState().applyFilters();
  renderWithProviders(<TransactionFilters />);

  fireEvent.press(screen.getByText(translate('coreFinance.type.expense')));
  fireEvent.press(screen.getByText(translate('coreFinance.filters.clear')));
  expect(useCoreFinanceViewState.getState().filters.types).toEqual(['income']);
  fireEvent.press(screen.getByText(translate('coreFinance.cancel')));
  expect(useCoreFinanceViewState.getState().draftFilters.types).toEqual([
    'income'
  ]);
});

it('rejects an inverted amount range without applying it', () => {
  renderWithProviders(<TransactionFilters />);
  fireEvent.changeText(
    screen.getByLabelText(translate('coreFinance.filters.minimum')),
    '20'
  );
  fireEvent.changeText(
    screen.getByLabelText(translate('coreFinance.filters.maximum')),
    '10'
  );
  fireEvent.press(screen.getByText(translate('coreFinance.filters.apply')));

  expect(
    screen.getByText(translate('coreFinance.filters.rangeInvalid'))
  ).toBeTruthy();
  expect(useCoreFinanceViewState.getState().filters.minMinor).toBeNull();
});

it('summarizes collapsed filters and restores the default after clearing', () => {
  renderWithProviders(<TransactionFilters />);
  const toggleDetails = () =>
    fireEvent.press(screen.getByTestId('filter-details-toggle'));
  const summary = () => screen.getByTestId('filter-details-summary');
  expect(summary()).toHaveTextContent(
    translate('coreFinance.filters.reviewAll')
  );
  toggleDetails();
  expect(screen.queryByTestId('filter-details-summary')).toBeNull();
  fireEvent.press(screen.getByText(translate('coreFinance.sync.failed')));
  fireEvent.press(
    screen.getByText(translate('coreFinance.filters.reviewNotRequired'))
  );
  toggleDetails();
  expect(summary()).toHaveTextContent(
    [
      translate('coreFinance.sync.failed'),
      translate('coreFinance.filters.reviewNotRequired')
    ].join('، ')
  );
  fireEvent.press(screen.getByText(translate('coreFinance.filters.clear')));
  expect(summary()).toHaveTextContent(
    translate('coreFinance.filters.reviewAll')
  );
  expect(summary()).not.toHaveTextContent(translate('coreFinance.sync.failed'));
});

it('exposes exactly one checked radio when the sort order changes', () => {
  renderWithProviders(<TransactionFilters />);
  expect(screen.getByRole('radio', { checked: true })).toHaveAccessibleName(
    translate('coreFinance.filters.sort.newest')
  );
  const oldest = translate('coreFinance.filters.sort.oldest');
  fireEvent.press(screen.getByRole('radio', { name: oldest }));
  expect(screen.getByRole('radio', { checked: true })).toHaveAccessibleName(
    oldest
  );
});

it('edits the existing type, source, sync, review, and sort filters', () => {
  renderWithProviders(<TransactionFilters />);
  fireEvent.press(screen.getByText(translate('coreFinance.type.expense')));
  fireEvent.press(screen.getByText(translate('coreFinance.source.automatic')));
  expect(screen.queryByText(translate('coreFinance.sync.failed'))).toBeNull();
  fireEvent.press(screen.getByTestId('filter-details-toggle'));
  fireEvent.press(screen.getByText(translate('coreFinance.sync.failed')));
  fireEvent.press(screen.getByTestId('filter-details-toggle'));
  expect(
    screen.getByText(translate('coreFinance.filters.statusAndReview') + ' (1)')
  ).toBeTruthy();
  fireEvent.press(screen.getByTestId('filter-details-toggle'));
  fireEvent.press(
    screen.getByText(translate('coreFinance.filters.reviewRequired'))
  );
  fireEvent.press(
    screen.getByText(translate('coreFinance.filters.sort.amount_high'))
  );

  expect(useCoreFinanceViewState.getState().draftFilters).toMatchObject({
    types: ['expense'],
    sources: ['automatic'],
    syncStatuses: ['failed'],
    reviewRequired: true,
    sort: 'amount_high'
  });
});

it('exposes period, account, and category filters', () => {
  renderWithProviders(<TransactionFilters />);
  expect(screen.queryByText(translate('coreFinance.ledger.search'))).toBeNull();
  fireEvent.press(
    screen.getByRole('button', {
      name: new RegExp(translate('coreFinance.filters.period'))
    })
  );
  expect(
    screen.getByText(translate('coreFinance.home.period.choose'))
  ).toBeTruthy();
  expect(
    screen.getByText(translate('coreFinance.filters.accounts'))
  ).toBeTruthy();
  expect(
    screen.getByText(translate('coreFinance.filters.categories'))
  ).toBeTruthy();
  expect(
    screen.getByText(translate('coreFinance.filters.minimum'))
  ).toBeTruthy();
  expect(
    screen.getByText(translate('coreFinance.filters.maximum'))
  ).toBeTruthy();
  expect(screen.getAllByTestId('advanced-filter-section')).toHaveLength(5);
});

it.each([
  ['JPY', '12345'],
  ['SAR', '123.45'],
  ['OMR', '12.345']
])(
  'round-trips the %s base-currency amount range without changing minor units',
  (currencyCode, majorAmount) => {
    usePreferenceStore.setState({ baseCurrencyCode: currencyCode });
    useCoreFinanceViewState.getState().editFilters({
      minMinor: 12_345,
      maxMinor: 12_345
    });
    useCoreFinanceViewState.getState().applyFilters();

    renderWithProviders(<TransactionFilters />);

    expect(screen.getAllByDisplayValue(majorAmount)).toHaveLength(2);
    fireEvent.changeText(
      screen.getByLabelText(translate('coreFinance.filters.minimum')),
      majorAmount
    );
    fireEvent.changeText(
      screen.getByLabelText(translate('coreFinance.filters.maximum')),
      majorAmount
    );
    fireEvent.press(screen.getByText(translate('coreFinance.filters.apply')));

    expect(useCoreFinanceViewState.getState().filters).toMatchObject({
      amountCurrencyCode: currencyCode,
      minMinor: 12_345,
      maxMinor: 12_345
    });
  }
);

it('preserves decimal typing in Arabic and applies the range in minor units', () => {
  usePreferenceStore.setState({ baseCurrencyCode: 'SAR' });
  renderWithProviders(<TransactionFilters />);
  const minimum = screen.getByLabelText(
    translate('coreFinance.filters.minimum')
  );
  for (const text of ['١', '١٢', '١٢٫', '١٢٫٥', '١٢٫٥٠']) {
    fireEvent.changeText(minimum, text);
    expect(screen.getByDisplayValue(text)).toBeTruthy();
  }
  expect(useCoreFinanceViewState.getState().filters.minMinor).toBeNull();
  fireEvent.press(screen.getByText(translate('coreFinance.filters.apply')));
  expect(useCoreFinanceViewState.getState().filters).toMatchObject({
    minMinor: 1250,
    maxMinor: null,
    amountCurrencyCode: 'SAR'
  });
});

it('keeps an invalid amount visible without silently dropping the applied limit', () => {
  usePreferenceStore.setState({ baseCurrencyCode: 'SAR' });
  useCoreFinanceViewState
    .getState()
    .editFilters({ maxMinor: 999, amountCurrencyCode: 'SAR' });
  useCoreFinanceViewState.getState().applyFilters();
  const applied = jest.fn();
  renderWithProviders(<TransactionFilters onApplied={applied} />);
  const maximum = screen.getByLabelText(
    translate('coreFinance.filters.maximum')
  );
  fireEvent.changeText(maximum, '12.3456');
  fireEvent.press(screen.getByText(translate('coreFinance.filters.apply')));
  expect(screen.getByDisplayValue('12.3456')).toBeTruthy();
  expect(maximum.props.accessibilityHint).toContain('SAR');
  expect(applied).not.toHaveBeenCalled();
  expect(useCoreFinanceViewState.getState().filters.maxMinor).toBe(999);
  fireEvent.press(screen.getByText(translate('coreFinance.filters.clear')));
  expect(maximum.props.value).toBe('');
  fireEvent.press(screen.getByText(translate('coreFinance.filters.apply')));
  expect(applied).toHaveBeenCalledTimes(1);
  expect(useCoreFinanceViewState.getState().filters.maxMinor).toBeNull();
});

it('can remove just the period and shows all dates instead of the current month', () => {
  const state = useCoreFinanceViewState.getState();
  state.editFilters({
    types: ['expense'],
    periodStart: Date.UTC(2026, 6, 1),
    periodEnd: Date.UTC(2026, 7, 1) - 1
  });
  state.applyFilters();
  renderWithProviders(<TransactionFilters />);
  const allDates = translate('coreFinance.filters.allDates');
  fireEvent.press(screen.getByText(allDates));
  expect(
    screen.getByLabelText(
      translate('coreFinance.filters.period') + ' ' + allDates
    )
  ).toBeTruthy();
  fireEvent.press(screen.getByText(translate('coreFinance.filters.apply')));
  expect(useCoreFinanceViewState.getState().filters).toMatchObject({
    types: ['expense'],
    periodStart: null,
    periodEnd: null
  });
});
