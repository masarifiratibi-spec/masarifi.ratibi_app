import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';

import { renderWithProviders } from '@/test-utils/render';
import { defaultKeywordRules } from '@/services/mocks/default-keywords';
import * as lists from '@/design-system/components/navigation/GroupedList';
import * as keywordRules from './keyword-rules';
import { KeywordEditor } from './KeywordEditor';

describe('KeywordEditor', () => {
  it('explains empty searches and ignores surrounding spaces', () => {
    renderWithProviders(<KeywordEditor onChange={jest.fn()} rules={defaultKeywordRules} />);
    fireEvent.press(screen.getByText('English'));
    const search = screen.getByLabelText('بحث في الكلمات');
    expect(search.props).toMatchObject({ autoCorrect: false, autoComplete: 'off', spellCheck: false, importantForAutofill: 'no' });
    fireEvent.changeText(search, 'xyzxyz');
    expect(screen.getByText(/لا توجد كلمات مطابقة/)).toBeOnTheScreen();
    fireEvent.changeText(search, ' Grocery ');
    expect(screen.getByText('Grocery')).toBeOnTheScreen();
    expect(screen.queryByText(/لا توجد كلمات مطابقة/)).toBeNull();
  });

  it('allows a disabled keyword to be enabled again', () => {
    const rule = { ...defaultKeywordRules[0], language: 'ar' as const, origin: 'custom' as const, enabled: false };
    const onChange = jest.fn();
    renderWithProviders(<KeywordEditor onChange={onChange} rules={[rule]} />);
    fireEvent.press(screen.getByRole('button', {name: /تفعيل$/}));
    expect(onChange).toHaveBeenCalledWith([{ ...rule, enabled: true }]);
  });

  it('shows the fixed state instead of offering a toggle for failed transaction rules', () => {
    const rule = { ...defaultKeywordRules[0], group: 'failed_transaction' as const, language: 'ar' as const, origin: 'default' as const };
    const onChange = jest.fn();
    renderWithProviders(<KeywordEditor onChange={onChange} rules={[rule]} />);
    expect(screen.getByRole('button', { name: /تعمل حتى حذفها$/ })).toBeDisabled();
    expect(screen.queryByText('إيقاف')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    const remove = screen.getByRole('button', { name: `حذف ${rule.value}` });
    expect(remove).toBeEnabled();
    fireEvent.press(remove);
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('reuses rule summaries and surviving rows while typing', () => {
    const groups = jest.spyOn(lists, 'GroupedList');
    const summaries = jest.spyOn(keywordRules, 'deriveKeywordRuleSummaries');
    try {
      renderWithProviders(<KeywordEditor onChange={jest.fn()} rules={defaultKeywordRules} />);
      fireEvent.press(screen.getByText('English'));
      expect(screen.getByText('Grocery')).toBeOnTheScreen();
      expect(groups.mock.calls.length).toBeGreaterThan(0);
      expect(summaries).toHaveBeenCalled();
      groups.mockClear();
      summaries.mockClear();
      for (const value of ['G', 'gR', 'gro']) {
        fireEvent.changeText(screen.getByLabelText('بحث في الكلمات'), value);
      }
      fireEvent.changeText(screen.getByLabelText('كلمة جديدة'), 'C');
      expect(screen.getByText('Grocery')).toBeOnTheScreen();
      expect([summaries.mock.calls.length, groups.mock.calls.length]).toEqual([0, 0]);
    } finally {
      groups.mockRestore();
      summaries.mockRestore();
    }
  });

  it('searches, filters, edits custom values, toggles defaults, and restores safely', () => {
    const onChange = jest.fn();
    renderWithProviders(<KeywordEditor onChange={onChange} rules={defaultKeywordRules} />);

    fireEvent.press(screen.getByText('English'));
    expect(screen.queryByText('راتب')).toBeNull();
    expect(screen.getAllByText('إيقاف').length).toBeGreaterThan(0);
    fireEvent.changeText(screen.getByLabelText('بحث في الكلمات'), 'grocery');
    expect(screen.getByText('Grocery')).toBeOnTheScreen();

    fireEvent.changeText(screen.getByLabelText('كلمة جديدة'), 'Cafe');
    fireEvent.press(screen.getByLabelText('إضافة كلمة'));
    expect(onChange).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ normalizedValue: 'cafe' })])
    );

    fireEvent.press(screen.getAllByLabelText(/إيقاف/)[0]);
    expect(onChange).toHaveBeenCalled();

    fireEvent.changeText(screen.getByLabelText('كلمة جديدة'), 'grocery');
    fireEvent.press(screen.getByLabelText('إضافة كلمة'));
    expect(screen.getByText('هذه الكلمة موجودة بالفعل.')).toBeOnTheScreen();

    fireEvent.press(screen.getByLabelText('استعادة الافتراضيات'));
    expect(onChange).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ origin: 'default', enabled: true })])
    );
  });
});
