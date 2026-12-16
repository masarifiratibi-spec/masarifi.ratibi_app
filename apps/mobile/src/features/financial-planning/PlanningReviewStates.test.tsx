import React from 'react';
import { changeLocale, translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { renderWithQueryData } from '@/test-utils/render';
import { fixturePlanningConflict, fixturePaymentMatch } from '@/test-utils/financial-planning-fixtures';
import { financialPlanningKeys } from './financial-planning-queries';
import { PlanningConflictScreen } from './PlanningConflictScreen';
import { PaymentMatchReviewScreen } from '../obligations/PaymentMatchReviewScreen';

it.each([true, false])('distinguishes the two revisions while respecting hidden amounts (%s)', (hidden) => {
  changeLocale('en');
  const previous = usePreferenceStore.getState().hideBalances;
  usePreferenceStore.setState({ hideBalances: hidden });
  const { id } = fixturePlanningConflict;
  const view = renderWithQueryData(<PlanningConflictScreen conflictId={id} />, [
    [financialPlanningKeys.conflict(id), fixturePlanningConflict]
  ]);
  try {
    expect(view.getByText('Version 1')).toBeTruthy();
    expect(view.getByText('Version 2')).toBeTruthy();
    if (hidden) {
      expect(view.getAllByText(translate('planning.state.hidden'))).toHaveLength(2);
      expect(view.queryByText(/5,000|4,500/)).toBeNull();
      expect(view.queryByLabelText(/5,000|4,500/)).toBeNull();
    } else {
      expect(view.getByText(/5,000\.00/)).toBeTruthy();
      expect(view.getByText(/4,500\.00/)).toBeTruthy();
    }
  } finally {
    view.unmount();
    usePreferenceStore.setState({ hideBalances: previous });
  }
});

it('never calls an incomplete payment match strong or clear', () => {
  changeLocale('en');
  const { id } = fixturePaymentMatch;
  const view = renderWithQueryData(<PaymentMatchReviewScreen matchId={id} />, [
    [financialPlanningKeys.paymentMatch(id), { ...fixturePaymentMatch, suggestedAllocation: null }]
  ]);
  expect(view.getByText('Review required')).toBeTruthy();
  expect(view.getByText('Review this match')).toBeTruthy();
  expect(view.queryByText('Strong match')).toBeNull();
  expect(view.getByRole('button', { name: 'Match payment' })).toBeDisabled();
});

it('offers a way back instead of a decision for an incomplete payment match link', () => {
  const view = renderWithQueryData(<PaymentMatchReviewScreen matchId="" />, []);
  expect(view.getByText(translate('planning.paymentMatch.missing'))).toBeTruthy();
  expect(view.getByRole('button', { name: translate('common.back') })).toBeEnabled();
  expect(view.queryByText(translate('planning.paymentMatch.ignore'))).toBeNull();
});
