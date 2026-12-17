import React, { useMemo, useState } from 'react';
import { FlatList, SectionList, StyleSheet } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { StateView } from '@/design-system/components/feedback/StateView';
import { PickerNoResults, PickerSearch } from '@/design-system/components/forms/PickerSearch';
import type { Category } from '@/domain/core-finance';
import { CategoryRow } from '@/features/categories/CategoryRow';
import {
  matchesCategorySearch,
  projectCategory
} from '@/features/categories/category-presentation';
import { useCategories } from '@/features/core-finance/core-finance-queries';
import { currentLocale, translate } from '@/localization/i18n';
import { hasReadableSnapshot } from '@/services/read-snapshot';

export function CategoryFilterPicker({
  financialType,
  selectedId,
  selectedIds = [],
  excludedIds = [],
  groupFavorites = false,
  onSelect
}: {
  financialType?: 'expense' | 'income';
  selectedId?: string;
  selectedIds?: string[];
  excludedIds?: string[];
  groupFavorites?: boolean;
  onSelect?: (category: Category) => void;
}) {
  const categories = useCategories(financialType === undefined);
  const [search, setSearch] = useState('');
  const locale = currentLocale();
  const byId = useMemo(
    () =>
      new Map<string, Category>(
        ((categories.data ?? []) as Category[]).map((item) => [item.id, item])
      ),
    [categories.data]
  );
  const eligible = useMemo(
    () =>
      ((categories.data ?? []) as Category[])
        .filter(
          (category) =>
            category.status === 'active' &&
            (!financialType || category.financialType === financialType) &&
            !excludedIds.includes(category.id)
        )
        .map((category) =>
          projectCategory(
            category,
            locale,
            category.parentId ? byId.get(category.parentId) : undefined
          )
        )
        .sort(
          (a, b) =>
            Number(b.category.isFavorite) - Number(a.category.isFavorite) ||
            a.label.localeCompare(b.label)
        ),
    [byId, categories.data, excludedIds, financialType, locale]
  );
  const filtered = useMemo(
    () => eligible.filter((category) => matchesCategorySearch(category, search)),
    [eligible, search]
  );
  if (categories.isError && !hasReadableSnapshot(categories)) {
    return (
      <StateView
        state="error"
        title={translate('coreFinance.state.error')}
        actionLabel={translate('coreFinance.action.retry')}
        onAction={() => void categories.refetch()}
      />
    );
  }
  const header = eligible.length === 0 ? null : (
    <PickerSearch
      label={translate('coreFinance.categories.search')}
      value={search}
      onChangeText={setSearch}
    />
  );
  const empty = !categories.isLoading && eligible.length ? (
    <PickerNoResults
      title={translate('coreFinance.categories.noSearchResults')}
      hint={translate('coreFinance.categories.searchHint')}
    />
  ) : (
    <StateView
      state={categories.isLoading ? 'loading' : 'empty'}
      title={translate(
        categories.isLoading ? 'coreFinance.state.loading' : 'coreFinance.categories.noEligible'
      )}
    />
  );
  const row = (
    item: (typeof filtered)[number],
    index: number,
    count: number
  ) => (
    <CategoryRow
      groupedPosition={
        count === 1
          ? 'only'
          : index === 0
            ? 'first'
            : index === count - 1
              ? 'last'
              : 'middle'
      }
      presentation={item}
      compactChoice={financialType !== undefined}
      selected={
        selectedId === item.category.id ||
        selectedIds.includes(item.category.id)
      }
      onPress={() => onSelect?.(item.category)}
    />
  );

  if (groupFavorites) {
    const sections = [
      {
        key: 'favorites',
        title: translate('coreFinance.categories.mostUsed'),
        data: filtered.filter((item) => item.category.isFavorite)
      },
      {
        key: 'other',
        title: translate('coreFinance.categories.other'),
        data: filtered.filter((item) => !item.category.isFavorite)
      }
    ].filter((section) => section.data.length > 0);

    return (
      <SectionList
        keyboardShouldPersistTaps="handled"
        ListHeaderComponentStyle={header ? styles.header : undefined}
        contentContainerStyle={styles.stack}
        sections={sections}
        keyExtractor={(item) => item.category.id}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        renderSectionHeader={({ section }) => (
          <StyledText style={styles.sectionHeader} variant="subtitle">
            {section.title}
          </StyledText>
        )}
        renderItem={({ item, index, section }) =>
          row(item, index, section.data.length)
        }
      />
    );
  }

  return (
    <FlatList
      keyboardShouldPersistTaps="handled"
      ListHeaderComponentStyle={header ? styles.header : undefined}
      contentContainerStyle={styles.stack}
      data={filtered}
      keyExtractor={(item) => item.category.id}
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
      renderItem={({ item, index }) => row(item, index, filtered.length)}
    />
  );
}

const styles = StyleSheet.create({
  stack: { paddingTop: 4, paddingBottom: 8 },
  header: { marginBottom: 12 },
  sectionHeader: { paddingBottom: 8, paddingTop: 16 }
});
