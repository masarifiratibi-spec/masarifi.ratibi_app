import { randomUUID } from 'expo-crypto';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { FormField } from '@/design-system/components/forms/FormField';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { leadingTextStyle } from '@/design-system/direction';
import { DesignIcon } from '@/design-system/icons';
import { radius, spacing } from '@/design-system/tokens';
import { checkAffordability, type AffordCheck } from '@/domain/can-afford';
import { useCategories } from '@/features/core-finance/core-finance-queries';
import { useSalaryOverview } from '@/features/financial-planning/financial-planning-queries';
import { useZonedToday } from '@/features/filters/useZonedToday';
import { parseManualAmount } from '@/features/transactions/manual-transaction-input';
import {
  currentLocale,
  translate,
  translateDynamic
} from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { useTheme } from '@/state/theme-context';
import { formatMinorAmount } from '@/utils/format-financial-value';
import { minorToMajorAmountText } from '@/domain/currencies';

const tones = { green: 'success', yellow: 'warning', red: 'danger' } as const;

/**
 * T47 "أقدر أتحمّل؟": the user types what they want to buy and sees whether the
 * cycle can take it. Nothing is recorded; "I bought it" opens the add screen
 * filled with the same amount, description and category.
 */
export function CanAffordScreen() {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed } = useSensitiveVisibility();
  const locale = currentLocale();
  const today = useZonedToday(timeZone);
  const overview = useSalaryOverview(today, timeZone);
  const categories = useCategories();
  const [amountText, setAmountText] = useState('');
  const [description, setDescription] = useState('');
  const [showCategories, setShowCategories] = useState(false);
  const [categoryId, setCategoryId] = useState('');
  const [submittedMinor, setSubmittedMinor] = useState<number | null>(null);

  const cycle = overview.data;
  const currencyCode =
    cycle?.remaining.status === 'available'
      ? cycle.remaining.value.currencyCode
      : null;
  const amountMinor = currencyCode
    ? parseManualAmount(amountText, currencyCode)
    : null;
  const result =
    submittedMinor !== null && cycle
      ? checkAffordability(cycle, submittedMinor)
      : null;
  const unavailable =
    cycle !== undefined &&
    checkAffordability(cycle, 1).status === 'unavailable';
  const expenseCategories = useMemo(
    () =>
      (categories.data ?? [])
        .filter(
          (item) => item.status === 'active' && item.financialType === 'expense'
        )
        .sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite))
        .slice(0, 8),
    [categories.data]
  );
  const selectedCategory = expenseCategories.find((item) => item.id === categoryId);
  const categoryLabel = selectedCategory
    ? locale === 'ar' ? selectedCategory.labelAr : selectedCategory.labelEn
    : undefined;
  const text = leadingTextStyle(direction);
  const secondary = { color: theme.colors.content.secondary };
  const money = (minor: number) =>
    hideBalances && !revealed
      ? translate('planning.state.hidden')
      : formatMinorAmount(minor, currencyCode ?? 'SAR', locale);

  const check = () => {
    setSubmittedMinor(amountMinor);
  };
  const record = (affordCheck: AffordCheck, minor: number) => {
    router.push({
      pathname: '/(tabs)/add',
      params: {
        prefillId: randomUUID(),
        type: 'expense',
        amount: minorToMajorAmountText(minor, affordCheck.currencyCode),
        ...(description.trim() ? { title: description.trim() } : {}),
        ...(categoryId ? { categoryId } : {})
      }
    });
  };

  return (
    <View
      style={[styles.screen, { backgroundColor: theme.colors.surfaces.page }]}
    >
      <AppBar
        title={translate('planning.canAfford.title')}
        onBack={() => router.back()}
        direction={direction}
      />
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <StyledText variant="body" style={[text, secondary]}>
          {translate('planning.canAfford.intro')}
        </StyledText>
        {overview.isError && !cycle ? (
          <StyledText variant="body" style={text}>
            {translate('planning.canAfford.error')}
          </StyledText>
        ) : null}
        {unavailable ? (
          <SurfaceCard style={styles.card}>
            <StyledText variant="body" style={text}>
              {translate('planning.canAfford.needsSalary')}
            </StyledText>
            <ActionButton
              variant="secondary"
              label={translate('planning.canAfford.openSalary')}
              onPress={() => router.push('/salary')}
            />
          </SurfaceCard>
        ) : null}
        {currencyCode && !unavailable ? (
          <>
            <FormField
              label="planning.canAfford.amount"
              placeholder={translate('common.amountPlaceholder')}
              keyboardType="decimal-pad"
              value={amountText}
              suffix={currencyCode}
              onChangeText={(value) => {
                setAmountText(value);
                setSubmittedMinor(null);
              }}
              errorText={
                amountText.trim() && amountMinor === null
                  ? translate('planning.canAfford.amountInvalid')
                  : undefined
              }
            />
            <FormField
              label="planning.canAfford.description"
              value={description}
              maxLength={120}
              onChangeText={setDescription}
            />
            {expenseCategories.length > 0 ? (
              <View style={{ gap: spacing.sm }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showCategories }}
                  onPress={() => setShowCategories((open) => !open)}
                  style={[styles.categoryPicker, { direction, backgroundColor: theme.colors.surfaces.card }]}
                >
                  <View style={{ flex: 1 }}>
                    <StyledText variant="subtitle" style={leadingTextStyle(direction)}>
                      {translate('planning.canAfford.category')}
                    </StyledText>
                    {categoryLabel ? (
                      <StyledText style={[leadingTextStyle(direction), { color: theme.colors.primary }]}>
                        {categoryLabel}
                      </StyledText>
                    ) : null}
                  </View>
                  <View style={{ transform: [{ rotate: showCategories ? '180deg' : '0deg' }] }}>
                    <DesignIcon name="chevronDown" decorative color={theme.colors.primary} />
                  </View>
                </Pressable>
                {showCategories && (
                  <View style={styles.chips}>
                    {expenseCategories.map((item) => {
                      const selected = item.id === categoryId;
                      const label = locale === 'ar' ? item.labelAr : item.labelEn;
                      return (
                        <Pressable
                          key={item.id}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          accessibilityLabel={label}
                          onPress={() => {
                            setCategoryId(selected ? '' : item.id);
                            setShowCategories(false);
                          }}
                          style={[
                            styles.chip,
                            {
                              borderColor: selected
                                ? theme.colors.primary
                                : theme.colors.borders.default,
                              backgroundColor: selected
                                ? theme.colors.surfaces.brandSubtle
                                : theme.colors.surfaces.card
                            }
                          ]}
                        >
                          <StyledText variant="body" style={{textAlign: 'center', width:'100%'}}>{label}</StyledText>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>
            ) : null}
            {!amountText.trim() && (
              <StyledText variant="caption" style={{color:theme.colors.textSecondary}}>
                {translate('planning.canAfford.enterAmount')}
              </StyledText>
            )}
            <ActionButton
              size="large"
              label={translate('planning.canAfford.check')}
              style={amountMinor === null ? { opacity: 1, backgroundColor: theme.colors.surfaces.inset, borderColor: theme.colors.border } : {marginTop: spacing.sm}}
              labelStyle={amountMinor === null ? {color:theme.colors.textSecondary} : undefined}
              disabled={amountMinor === null}
              onPress={check}
            />
          </>
        ) : null}
        {result?.status === 'ready' && submittedMinor !== null ? (
          <SurfaceCard
            testID="can-afford-result"
            style={[
              styles.card,
              {
                borderColor: theme.colors.status[tones[result.check.tone]],
                borderWidth: 2
              }
            ]}
          >
            <StyledText
              variant="subtitle"
              accessibilityRole="header"
              style={[
                text,
                { color: theme.colors.status[tones[result.check.tone]] }
              ]}
            >
              {translate(`planning.canAfford.tone.${result.check.tone}`)}
            </StyledText>
            <StyledText variant="body" style={text}>
              {translateDynamic(
                `planning.canAfford.toneBody.${result.check.tone}`
              )}
            </StyledText>
            <AffordRow
              textStyle={text}
              secondary={secondary}
              label={translate('planning.canAfford.dailyAfter')}
              value={translateDynamic('planning.canAfford.perDay', {
                amount: money(result.check.dailyAfterMinor)
              })}
            />
            <AffordRow
              textStyle={text}
              secondary={secondary}
              label={translate('planning.canAfford.dailyNow')}
              value={translateDynamic('planning.canAfford.perDay', {
                amount: money(result.check.dailyBeforeMinor)
              })}
            />
            <AffordRow
              textStyle={text}
              secondary={secondary}
              label={translate('planning.canAfford.obligations')}
              value={money(result.check.reservedMinor)}
            />
            {result.check.forecastAfterMinor !== null &&
            result.check.forecastBeforeMinor !== null ? (
              <AffordRow
                textStyle={text}
                secondary={secondary}
                label={translate('planning.canAfford.forecast')}
                value={`${money(result.check.forecastBeforeMinor)} ← ${money(result.check.forecastAfterMinor)}`}
              />
            ) : null}
            <StyledText variant="caption" style={[text, secondary]}>
              {translateDynamic('planning.canAfford.days', {
                days: result.check.daysRemaining
              })}
            </StyledText>
            {result.check.tone === 'red' ? (
              <StyledText
                variant="body"
                testID="can-afford-suggestion"
                style={text}
              >
                {translateDynamic('planning.canAfford.postpone', {
                  amount: money(result.check.postponedDailyMinor)
                })}
              </StyledText>
            ) : null}
            <ActionButton
              variant="secondary"
              label={translate('planning.canAfford.bought')}
              onPress={() => record(result.check, submittedMinor)}
            />
            <StyledText variant="caption" style={[text, secondary]}>
              {translate('planning.canAfford.nothingSaved')}
            </StyledText>
          </SurfaceCard>
        ) : null}
      </ScrollView>
    </View>
  );
}

function AffordRow({
  label,
  value,
  textStyle,
  secondary
}: {
  label: string;
  value: string;
  textStyle: ReturnType<typeof leadingTextStyle>;
  secondary: { color: string };
}) {
  return (
    <View style={styles.row}>
      <StyledText
        variant="caption"
        style={[textStyle, secondary, styles.shrink]}
      >
        {label}
      </StyledText>
      <StyledText variant="body" style={styles.amount}>
        {value}
      </StyledText>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.lg },
  card: { gap: spacing.sm },
  categoryPicker: {
    minHeight: 52,
    padding: spacing.md,
    borderRadius: radius.control,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    flexBasis: '46%', flexGrow: 1,
    minHeight: 48,
    minWidth: 48,
    maxWidth: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.xs
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm
  },
  shrink: { flexShrink: 1 },
  amount: { writingDirection: 'ltr' }
});
