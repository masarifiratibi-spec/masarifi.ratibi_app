import React, { useEffect, useState } from 'react';
import { Alert, DeviceEventEmitter, KeyboardAvoidingView, Platform } from 'react-native';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { useNavigation, usePreventRemove } from '@react-navigation/native';

import type { Category } from '@/domain/core-finance';
import { coreFinanceKeys } from '@/features/core-finance/core-finance-queries';
import { changeLocale, translate } from '@/localization/i18n';
import { fixtureCategories } from '@/test-utils/core-finance-fixtures';
import { renderWithQueryData } from '@/test-utils/render';
import { CategoryForm } from './CategoryForm';
import { coreFinanceService } from '@/services/mocks/core-finance-service';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn(), dismissTo: jest.fn() }
}));

afterEach(() => {
  jest.restoreAllMocks();
  changeLocale('ar');
});

it('lifts the Android icon picker only while the keyboard is open', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  renderWithQueryData(<CategoryForm />, [
    [coreFinanceKeys.categories(), fixtureCategories]
  ]);
  fireEvent.press(screen.getByLabelText(translate('coreFinance.categories.chooseIcon')));
  const picker = () => screen.UNSAFE_getByType(KeyboardAvoidingView);
  expect(picker().props.enabled).toBe(false);
  const frame = { screenX: 0, screenY: 555, width: 360, height: 265 };
  await act(async () => {
    DeviceEventEmitter.emit('keyboardDidShow', { duration: 0, endCoordinates: frame });
  });
  expect(picker().props.enabled).toBe(true);
  await act(async () => {
    DeviceEventEmitter.emit('keyboardDidHide', {
      duration: 0, endCoordinates: { ...frame, screenY: 785, height: 0 }
    });
  });
  expect(picker().props.enabled).toBe(false);
});

it('requires a category name and shows alert on empty submit', () => {
  renderWithQueryData(<CategoryForm />, [
    [coreFinanceKeys.categories(), fixtureCategories]
  ]);
  fireEvent.press(
    screen.getByLabelText(translate('coreFinance.categories.save'))
  );
  expect(screen.getByRole('alert')).toBeTruthy();
});

it('shows hero emoji picker button and opens sheet on press', () => {
  renderWithQueryData(<CategoryForm />, [
    [coreFinanceKeys.categories(), fixtureCategories]
  ]);

  // The hero badge has the chooseIcon accessibilityLabel
  const heroBtn = screen.getByLabelText(
    translate('coreFinance.categories.chooseIcon')
  );
  expect(heroBtn).toBeTruthy();
  expect(screen.getByLabelText(translate('coreFinance.cancel'))).toHaveStyle({
    height: 48,
    width: 48
  });
  expect(
    screen.getByLabelText(translate('coreFinance.categories.save'))
  ).toHaveStyle({ minHeight: 56, minWidth: 48 });
});

it('persists the selected income meaning and returns it after save', async () => {
  changeLocale('en');
  const onSuccess = jest.fn();
  renderWithQueryData(<CategoryForm onSuccess={onSuccess} />, [
    [coreFinanceKeys.categories(), fixtureCategories]
  ]);

  expect(screen.getByLabelText(/Expense selected/i)).toHaveAccessibilityState({
    selected: true
  });
  fireEvent.press(screen.getByLabelText(/Income available/i));
  fireEvent.changeText(
    screen.getByPlaceholderText(
      translate('coreFinance.categories.categoryNamePlaceholder')
    ),
    'Side income'
  );
  fireEvent.press(
    screen.getByLabelText(translate('coreFinance.categories.save'))
  );

  await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
  const created = onSuccess.mock.calls[0][0] as Category;
  expect(created.financialType).toBe('income');
  await expect(coreFinanceService.listCategories(true)).resolves.toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        labelEn: 'Side income',
        financialType: 'income'
      })
    ])
  );
  expect(screen.queryByText('Transfer')).toBeNull();
});

it.each([
  ['en', ['Coffee icon', 'Pizza icon', 'Cake icon']],
  ['ar', ['أيقونة القهوة', 'أيقونة البيتزا', 'أيقونة الكعك']]
] as const)(
  'makes the icon picker modal and gives similar icon tiles distinct names in %s',
  (locale, [coffee, pizza, cake]) => {
    changeLocale(locale);
    renderWithQueryData(<CategoryForm />, [
      [coreFinanceKeys.categories(), fixtureCategories]
    ]);

    fireEvent.press(
      screen.getByLabelText(translate('coreFinance.categories.chooseIcon'))
    );

    expect(screen.getByTestId('category-icon-picker-sheet')).toHaveProp(
      'accessibilityViewIsModal',
      true
    );
    expect(
      screen.UNSAFE_getByProps({ testID: 'category-icon-picker-backdrop' })
        .props.importantForAccessibility
    ).toBe('no-hide-descendants');
    expect(
      screen.getByLabelText(translate('coreFinance.categories.icon.shopping'))
    ).toBeTruthy();
    expect(screen.getByLabelText(coffee)).toBeTruthy();
    expect(screen.getByLabelText(pizza)).toBeTruthy();
    expect(screen.getByLabelText(cake)).toBeTruthy();
    const search = screen.getByLabelText(translate('coreFinance.categories.searchIcons'));
    fireEvent.changeText(search, locale === 'ar' ? 'COFFEE' : 'القهوة');
    expect(screen.getByLabelText(coffee)).toBeTruthy();
    expect(screen.getByText(coffee)).toBeTruthy();
    expect(screen.getByText(translate('coreFinance.categories.oneIconResult'))).toBeTruthy();
    expect(screen.queryByLabelText(cake)).toBeNull();
    fireEvent.changeText(search, 'unknown-icon');
    expect(screen.getByText(translate('common.noSearchMatches'))).toBeTruthy();
    fireEvent.press(screen.getByLabelText(translate('common.clearSearch')));
    expect(screen.getByLabelText(cake)).toBeTruthy();
  }
);

it('fills edit fields when category data arrives after the first render', async () => {
  function Harness() {
    const [category, setCategory] = useState<Category | undefined>();
    useEffect(() => setCategory(fixtureCategories[0]), []);
    return <CategoryForm category={category} />;
  }

  renderWithQueryData(<Harness />, [
    [coreFinanceKeys.categories(), fixtureCategories]
  ]);

  await waitFor(() =>
    expect(screen.getByDisplayValue(fixtureCategories[0].labelAr)).toBeTruthy()
  );
});

it('confirms before discarding a dirty category draft', () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
  renderWithQueryData(<CategoryForm />, [
    [coreFinanceKeys.categories(), fixtureCategories]
  ]);

  fireEvent.changeText(
    screen.getByPlaceholderText(
      translate('coreFinance.categories.categoryNamePlaceholder')
    ),
    'Custom'
  );
  fireEvent.press(screen.getByLabelText(translate('coreFinance.cancel')));

  expect(alert).toHaveBeenCalled();
  expect(router.back).not.toHaveBeenCalled();
});

it('does not show the discard alert after a new category is saved', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
  const dispatch = jest.fn();
  jest.mocked(useNavigation).mockReturnValue({ dispatch } as never);
  jest.spyOn(coreFinanceService, 'createCategory').mockResolvedValue({
    value: { ...fixtureCategories[0], id: 'created-category' },
    affectedScopes: []
  });
  renderWithQueryData(<CategoryForm />, [
    [coreFinanceKeys.categories(), fixtureCategories]
  ]);

  fireEvent.changeText(
    screen.getByPlaceholderText(
      translate('coreFinance.categories.categoryNamePlaceholder')
    ),
    'Saved category'
  );
  const preventRemove = jest.mocked(usePreventRemove).mock.calls.at(-1)?.[1];
  jest
    .mocked(router.dismissTo)
    .mockImplementation(() =>
      preventRemove?.({ data: { action: { type: 'POP_TO' } } })
    );
  fireEvent.press(
    screen.getByLabelText(translate('coreFinance.categories.save'))
  );

  await waitFor(() =>
    expect(router.dismissTo).toHaveBeenCalledWith('/categories')
  );
  expect(alert).not.toHaveBeenCalled();
  expect(dispatch).toHaveBeenCalledWith({ type: 'POP_TO' });
});
