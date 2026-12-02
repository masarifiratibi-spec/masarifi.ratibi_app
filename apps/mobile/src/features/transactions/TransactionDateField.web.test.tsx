import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';
import { TransactionDateField } from './TransactionDateField.web';

it('updates from the web date input event', () => {
  const onChange = jest.fn();
  renderWithProviders(
    <TransactionDateField
      label="Start date"
      value={new Date(2026, 7, 1, 12).getTime()}
      onChange={onChange}
    />
  );

  fireEvent(screen.getByLabelText('Start date'), 'input', {
    currentTarget: { value: '2026-08-02' }
  });

  expect(new Date(onChange.mock.calls[0][0]).getDate()).toBe(2);
});

it('shows and changes the saved timezone day instead of the browser day', () => {
  const onChange = jest.fn();
  const maximumDate = new Date('2026-08-01T10:30:00Z');
  renderWithProviders(
    <TransactionDateField
      label="Repayment date"
      value={maximumDate.getTime()}
      timeZone="Pacific/Kiritimati"
      maximumDate={maximumDate}
      onChange={onChange}
    />
  );
  const input = screen.getByLabelText('Repayment date');
  expect(input).toHaveProp('value', '2026-08-02');
  expect(input).toHaveProp('max', '2026-08-02');
  fireEvent(input, 'input', { currentTarget: { value: '2026-08-01' } });
  expect(onChange).toHaveBeenCalledWith(Date.parse('2026-07-31T10:30:00Z'));
});
