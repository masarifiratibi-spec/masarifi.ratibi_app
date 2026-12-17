import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { layoutDirectionStyle } from '@/design-system/direction';
import { radius, spacing } from '@/design-system/tokens';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { DesignIcon } from '@/design-system/icons';
import { translate, translateDynamic } from '@/localization/i18n';
import { AppSheet } from '@/design-system/components/overlays/AppSheet';
import {
  NoSearchMatches,
  PickerSearch
} from '@/design-system/components/forms/PickerSearch';

/**
 * Emoji sections matching the reference visual groups.
 * Each entry has a section title key and an array of icon descriptors.
 * We map known DesignIconName values with an emoji character for the tile display.
 */
export interface EmojiIconTile {
  key: string; // passed as iconKey
  emoji: string;
  labelAr: string;
  labelEn: string;
}

const ICON_SECTIONS: {
  titleAr: string;
  titleEn: string;
  tiles: EmojiIconTile[];
}[] = [
  {
    titleAr: 'المصروفات',
    titleEn: 'SPENDING',
    tiles: [
      {
        key: 'shopping',
        emoji: '🛒',
        labelAr: 'أيقونة التسوق',
        labelEn: 'Shopping icon'
      },
      {
        key: 'food',
        emoji: '🍔',
        labelAr: 'أيقونة البرغر',
        labelEn: 'Burger icon'
      },
      {
        key: 'restaurants',
        emoji: '🍜',
        labelAr: 'أيقونة المطاعم',
        labelEn: 'Restaurant icon'
      },
      {
        key: 'coffee',
        emoji: '☕',
        labelAr: 'أيقونة القهوة',
        labelEn: 'Coffee icon'
      },
      {
        key: 'pizza',
        emoji: '🍕',
        labelAr: 'أيقونة البيتزا',
        labelEn: 'Pizza icon'
      },
      {
        key: 'cake',
        emoji: '🎂',
        labelAr: 'أيقونة الكعك',
        labelEn: 'Cake icon'
      },
      {
        key: 'health',
        emoji: '💊',
        labelAr: 'أيقونة الأدوية',
        labelEn: 'Medicine icon'
      },
      {
        key: 'charity',
        emoji: '🎁',
        labelAr: 'أيقونة الهدايا',
        labelEn: 'Gift icon'
      },
      {
        key: 'subscriptions',
        emoji: '💳',
        labelAr: 'أيقونة الاشتراكات',
        labelEn: 'Subscription icon'
      },
      {
        key: 'entertainment',
        emoji: '🎬',
        labelAr: 'أيقونة السينما',
        labelEn: 'Cinema icon'
      },
      {
        key: 'fees',
        emoji: '🏷️',
        labelAr: 'أيقونة الرسوم',
        labelEn: 'Fees icon'
      },
      {
        key: 'receipt',
        emoji: '🧾',
        labelAr: 'أيقونة الإيصال',
        labelEn: 'Receipt icon'
      }
    ]
  },
  {
    titleAr: 'المواصلات والتنقل',
    titleEn: 'GETTING AROUND',
    tiles: [
      {
        key: 'travel',
        emoji: '✈️',
        labelAr: 'أيقونة السفر الجوي',
        labelEn: 'Air travel icon'
      },
      {
        key: 'transportation',
        emoji: '🚗',
        labelAr: 'أيقونة السيارة',
        labelEn: 'Car icon'
      },
      {
        key: 'metro',
        emoji: '🚇',
        labelAr: 'أيقونة المترو',
        labelEn: 'Metro icon'
      },
      {
        key: 'bus',
        emoji: '🚌',
        labelAr: 'أيقونة الحافلة',
        labelEn: 'Bus icon'
      },
      {
        key: 'taxi',
        emoji: '🚕',
        labelAr: 'أيقونة سيارة الأجرة',
        labelEn: 'Taxi icon'
      },
      {
        key: 'fuel',
        emoji: '⛽',
        labelAr: 'أيقونة الوقود',
        labelEn: 'Fuel icon'
      },
      {
        key: 'scooter',
        emoji: '🛵',
        labelAr: 'أيقونة الدراجة النارية',
        labelEn: 'Scooter icon'
      },
      {
        key: 'bicycle',
        emoji: '🚲',
        labelAr: 'أيقونة الدراجة الهوائية',
        labelEn: 'Bicycle icon'
      }
    ]
  },
  {
    titleAr: 'المنزل والفواتير',
    titleEn: 'HOME & BILLS',
    tiles: [
      {
        key: 'housing',
        emoji: '🏠',
        labelAr: 'أيقونة المنزل',
        labelEn: 'Home icon'
      },
      {
        key: 'utilities',
        emoji: '💡',
        labelAr: 'أيقونة الكهرباء',
        labelEn: 'Electricity icon'
      },
      {
        key: 'water',
        emoji: '💧',
        labelAr: 'أيقونة المياه',
        labelEn: 'Water icon'
      },
      {
        key: 'fire',
        emoji: '🔥',
        labelAr: 'أيقونة الغاز',
        labelEn: 'Gas icon'
      },
      {
        key: 'communication',
        emoji: '📱',
        labelAr: 'أيقونة الهاتف',
        labelEn: 'Phone icon'
      },
      {
        key: 'internet',
        emoji: '📶',
        labelAr: 'أيقونة الإنترنت',
        labelEn: 'Internet icon'
      },
      {
        key: 'tv',
        emoji: '📺',
        labelAr: 'أيقونة التلفاز',
        labelEn: 'Television icon'
      },
      {
        key: 'obligations',
        emoji: '🧾',
        labelAr: 'أيقونة الالتزامات',
        labelEn: 'Obligations icon'
      }
    ]
  },
  {
    titleAr: 'الحياة والصحة',
    titleEn: 'LIFE & HEALTH',
    tiles: [
      {
        key: 'education',
        emoji: '🎓',
        labelAr: 'أيقونة التخرج',
        labelEn: 'Graduation icon'
      },
      {
        key: 'gym',
        emoji: '💪',
        labelAr: 'أيقونة الرياضة',
        labelEn: 'Fitness icon'
      },
      {
        key: 'books',
        emoji: '📚',
        labelAr: 'أيقونة الكتب',
        labelEn: 'Books icon'
      },
      {
        key: 'scissors',
        emoji: '✂️',
        labelAr: 'أيقونة العناية الشخصية',
        labelEn: 'Personal care icon'
      },
      {
        key: 'healthcare',
        emoji: '🏥',
        labelAr: 'أيقونة المستشفى',
        labelEn: 'Hospital icon'
      },
      {
        key: 'salary',
        emoji: '💰',
        labelAr: 'أيقونة الراتب',
        labelEn: 'Salary icon'
      },
      {
        key: 'income',
        emoji: '💵',
        labelAr: 'أيقونة الدخل',
        labelEn: 'Income icon'
      },
      {
        key: 'transfers',
        emoji: '🔄',
        labelAr: 'أيقونة التحويلات',
        labelEn: 'Transfers icon'
      }
    ]
  }
];

export function CategoryIconPickerSheet({
  visible,
  selectedKey,
  onSelect,
  onClose
}: {
  visible: boolean;
  selectedKey: string;
  onSelect: (key: string) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const locale = usePreferenceStore((state) => state.locale);
  const isRtl = direction === 'rtl';

  const [search, setSearch] = React.useState('');

  const [gridWidth, setGridWidth] = React.useState(0);
  if (!visible) return null;
  const columns = Math.max(1, Math.floor((gridWidth + spacing.sm) / (50 + spacing.sm)));
  const tileWidth = gridWidth
    ? (gridWidth - (columns - 1) * spacing.sm) / columns
    : 50;
  const dismiss = () => {
    setSearch('');
    onClose();
  };
  const term = search.trim().toLowerCase();
  const sections = ICON_SECTIONS.map((section) => ({
    ...section,
    tiles: section.tiles.filter((tile) =>
      [
        tile.labelAr,
        tile.labelEn,
        tile.emoji,
        section.titleAr,
        section.titleEn
      ].some((label) => label.toLowerCase().includes(term))
    )
  })).filter((section) => section.tiles.length > 0);

  const count = sections.reduce((total, section) => total + section.tiles.length, 0);

  return (
    <AppSheet
      appearance="picker"
      testIDPrefix="category-icon-picker"
      title={translate('coreFinance.categories.chooseIcon')}
      visible={visible}
      onDismiss={dismiss}
    >
      <PickerSearch
        label={translate('coreFinance.categories.searchIcons')}
        value={search}
        onChangeText={setSearch}
        testID="icon-search-input"
      />
      <ScrollView
        onLayout={({ nativeEvent }) => setGridWidth(nativeEvent.layout.width)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.scrollContent}
      >
        {term && count > 0 ? (
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.resultCount, { color: theme.colors.content.secondary, textAlign: isRtl ? 'right' : 'left' }]}
          >
            {count === 1
              ? translate('coreFinance.categories.oneIconResult')
              : translateDynamic('coreFinance.categories.iconResults', { count })}
          </Text>
        ) : null}
        {sections.length === 0 && <NoSearchMatches />}
        {sections.map((section) => (
          <View key={section.titleEn} style={styles.section}>
            {/* Section title */}
            <Text
              accessibilityRole="header"
              style={[
                styles.sectionTitle,
                layoutDirectionStyle('ltr'),
                {
                  color: theme.colors.content.primary,
                  textAlign: isRtl ? 'right' : 'left',
                  writingDirection: direction
                }
              ]}
            >
              {locale === 'ar' ? section.titleAr : section.titleEn}
            </Text>

            {/* Emoji grid */}
            <View
              style={[
                styles.grid,
                { flexDirection: isRtl ? 'row-reverse' : 'row' }
              ]}
            >
              {section.tiles.map((tile) => {
                const isSelected = selectedKey === tile.key;
                return (
                  <Pressable
                    key={tile.key}
                    accessibilityRole="button"
                    accessibilityLabel={
                      locale === 'ar' ? tile.labelAr : tile.labelEn
                    }
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => {
                      onSelect(tile.key);
                      dismiss();
                    }}
                    style={[
                      styles.tile,
                      term ? [styles.result, { flexDirection: isRtl ? 'row-reverse' : 'row' }] : { width: tileWidth },
                      {
                        backgroundColor: isSelected
                          ? theme.colors.surfaces.brandSubtle
                          : theme.colors.surfaces.grouped,
                        borderColor: isSelected
                          ? theme.colors.borders.selected
                          : theme.colors.borders.default,
                        borderWidth: isSelected ? 3 : 1
                      }
                    ]}
                  >
                    <Text maxFontSizeMultiplier={1.4} style={styles.tileEmoji}>{tile.emoji}</Text>
                    {isSelected ? (
                      <View
                        pointerEvents="none"
                        style={[styles.marker, isRtl ? { left: -4 } : { right: -4 }, { backgroundColor: theme.colors.primary }]}
                      >
                        <DesignIcon name="checkCircle" size="xs" color={theme.colors.textInverse} decorative />
                      </View>
                    ) : null}
                    {term ? (
                      <Text style={[styles.resultLabel, {
                        color: theme.colors.content.primary,
                        textAlign: isRtl ? 'right' : 'left',
                        writingDirection: direction
                      }]}>
                        {locale === 'ar' ? tile.labelAr : tile.labelEn}
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
      </ScrollView>
    </AppSheet>
  );
}

const styles = StyleSheet.create({
  marker: {
    position: 'absolute',
    top: -4,
    width: 18,
    height: 18,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center'
  },
  resultCount: {
    ...layoutDirectionStyle('ltr'),
    marginBottom: spacing.md,
    fontSize: 14,
    lineHeight: 22
  },
  scrollContent: {
    paddingTop: spacing.md,
    paddingBottom: spacing.xl
  },
  section: {
    marginBottom: spacing.xl
  },
  sectionTitle: {
    fontSize: 15,
    lineHeight: 23,
    fontWeight: '700',
    marginBottom: spacing.sm
  },
  grid: {
    ...layoutDirectionStyle('ltr'),
    flexWrap: 'wrap',
    gap: spacing.sm
  },
  tile: {
    alignItems: 'center',
    borderRadius: radius.lg,
    minHeight: 50,
    justifyContent: 'center',
    paddingVertical: spacing.xs
  },
  result: {
    width: '100%',
    paddingHorizontal: spacing.md,
    gap: spacing.sm
  },
  resultLabel: {
    ...layoutDirectionStyle('ltr'),
    flex: 1,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '600'
  },
  tileEmoji: {
    fontSize: 26
  }
});

/**
 * Resolve the display emoji for a given iconKey.
 * Falls back to a generic icon character if no emoji mapping found.
 */
export function resolveEmojiForKey(iconKey: string): string {
  for (const section of ICON_SECTIONS) {
    const found = section.tiles.find((t) => t.key === iconKey);
    if (found) return found.emoji;
  }
  return '📁';
}
