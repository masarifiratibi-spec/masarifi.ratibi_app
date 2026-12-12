import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { changeLocale, translate } from '@/localization/i18n';
import { completeCategorySelection } from '@/features/categories/category-selection-session';
import { fixtureProposalGroup } from '@/services/mocks/voice-fixtures';
import {
  fixtureAccounts,
  fixtureCategories
} from '@/test-utils/core-finance-fixtures';
import { renderWithProviders } from '@/test-utils/render';
import { VoiceReview } from './VoiceReview';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

beforeEach(() => jest.clearAllMocks());

it('limits live review to supported transaction types and offers date and note correction', () => {
  const proposal = fixtureProposalGroup({
    scenario: 'clear_en',
    sessionId: 'live',
    recordedAt: Date.now(),
    timezoneOffsetMinutes: 0
  }).proposals[0];
  renderWithProviders(
    <VoiceReview
      live
      proposal={proposal}
      accounts={fixtureAccounts}
      categories={fixtureCategories}
      onChange={jest.fn()}
      onConfirmField={jest.fn()}
      onRemove={jest.fn()}
    />
  );
  expect(
    screen.queryByText(translate('voice.review.paymentMethod'))
  ).toBeNull();
  expect(screen.queryByText(translate('coreFinance.type.transfer'))).toBeNull();
  expect(screen.queryByText(translate('voice.category.always'))).toBeNull();
  expect(screen.getByLabelText(translate('voice.review.date'))).toBeTruthy();
  expect(
    screen.getByLabelText(translate('coreFinance.form.note'))
  ).toBeTruthy();
});

it('separates payment method and account and confirms uncertainty', () => {
  const proposal = fixtureProposalGroup({
    scenario: 'low_confidence',
    sessionId: 's',
    recordedAt: Date.now(),
    timezoneOffsetMinutes: 0
  }).proposals[0];
  const change = jest.fn();
  const confirm = jest.fn();
  renderWithProviders(
    <VoiceReview
      proposal={proposal}
      accounts={fixtureAccounts.filter((item) => item.status === 'active')}
      categories={fixtureCategories}
      onChange={change}
      onConfirmField={confirm}
      onRemove={jest.fn()}
    />
  );
  expect(
    screen.getByText(translate('voice.review.paymentMethod'))
  ).toBeTruthy();
  expect(screen.getByText(translate('voice.review.account'))).toBeTruthy();
  expect(screen.queryByText(fixtureAccounts[1].name)).toBeNull();
  expect(screen.queryByText(fixtureCategories[1].labelAr)).toBeNull();
  fireEvent.press(screen.getByText(translate('voice.review.confirmField')));
  expect(confirm).toHaveBeenCalledWith('amount');
});

it('returns a canonical category choice through the existing proposal update', () => {
  changeLocale('en');
  const proposal = fixtureProposalGroup({
    scenario: 'clear_en',
    sessionId: 'category',
    recordedAt: Date.now(),
    timezoneOffsetMinutes: 0
  }).proposals[0];
  const change = jest.fn();
  renderWithProviders(
    <VoiceReview
      proposal={proposal}
      accounts={fixtureAccounts.filter((item) => item.status === 'active')}
      categories={fixtureCategories}
      onChange={change}
      onConfirmField={jest.fn()}
      onRemove={jest.fn()}
    />
  );

  fireEvent.press(screen.getByLabelText(/Category Fuel/));
  const route = jest.mocked(router.push).mock.calls.at(-1)?.[0] as unknown as {
    params: { requestId: string };
  };
  completeCategorySelection(route.params.requestId, 'shopping');

  expect(change).toHaveBeenCalledWith(
    expect.objectContaining({ categoryId: 'shopping' })
  );
});

it('derives a missing proposal currency from its account before parsing amount edits', () => {
  const account = { ...fixtureAccounts[0], currencyCode: 'OMR' };
  const proposal = {
    ...fixtureProposalGroup({
      scenario: 'clear_en',
      sessionId: 'missing-currency',
      recordedAt: Date.now(),
      timezoneOffsetMinutes: 0
    }).proposals[0],
    accountId: account.id,
    amountMinor: null,
    currencyCode: null
  };
  const change = jest.fn();
  renderWithProviders(
    <VoiceReview
      proposal={proposal}
      accounts={[account]}
      categories={fixtureCategories}
      onChange={change}
      onConfirmField={jest.fn()}
      onRemove={jest.fn()}
    />
  );

  fireEvent.changeText(
    screen.getByLabelText(translate('voice.review.amount')),
    '12.345'
  );

  expect(change).toHaveBeenLastCalledWith(
    expect.objectContaining({ amountMinor: 12_345 })
  );
});

function EditableReview() {
  const [proposal, setProposal] = React.useState(() => ({
    ...fixtureProposalGroup({
      scenario: 'clear_en',
      sessionId: 'currency-review',
      recordedAt: Date.now(),
      timezoneOffsetMinutes: 0
    }).proposals[0],
    amountMinor: 1250 as number | null,
    currencyCode: 'SAR' as string | null
  }));
  return (
    <VoiceReview
      live
      proposal={proposal}
      accounts={fixtureAccounts}
      categories={fixtureCategories}
      onChange={(patch) =>
        setProposal((previous) => ({ ...previous, ...patch }))
      }
      onConfirmField={jest.fn()}
      onRemove={jest.fn()}
    />
  );
}

it('keeps keyboard separators, Arabic digits and word boundaries during voice corrections', () => {
  renderWithProviders(<EditableReview />);
  const amount = screen.getByLabelText(translate('voice.review.amount'));
  for (const text of ['٠', '٠٫', '٠٫٥', '٠٫٥٠']) {
    fireEvent.changeText(amount, text);
    expect(amount.props.value).toBe(text);
  }
  const notes = screen.getByLabelText(translate('coreFinance.form.note'));
  for (const text of ['وجبة', 'وجبة ', 'وجبة غداء ']) {
    fireEvent.changeText(notes, text);
    expect(notes.props.value).toBe(text);
  }
  fireEvent(notes, 'blur');
  expect(notes.props.value).toBe('وجبة غداء');
});

it('keeps the displayed major amount when the currency scale changes and rejects excess precision', () => {
  const proposal = {
    ...fixtureProposalGroup({
      scenario: 'clear_en',
      sessionId: 'scales',
      recordedAt: Date.now(),
      timezoneOffsetMinutes: 0
    }).proposals[0],
    amountMinor: 1250,
    currencyCode: 'SAR'
  };
  const change = jest.fn();
  renderWithProviders(
    <VoiceReview
      proposal={proposal}
      accounts={fixtureAccounts}
      categories={fixtureCategories}
      onChange={change}
      onConfirmField={jest.fn()}
      onRemove={jest.fn()}
    />
  );
  const currency = screen.getByLabelText(translate('voice.review.currency'));
  fireEvent.changeText(currency, 'omr');
  expect(change).toHaveBeenLastCalledWith(
    expect.objectContaining({
      currencyCode: 'OMR',
      amountMinor: 12500
    })
  );
  fireEvent.changeText(currency, 'JPY');
  expect(change).toHaveBeenLastCalledWith(
    expect.objectContaining({
      currencyCode: 'JPY',
      amountMinor: null
    })
  );
});
