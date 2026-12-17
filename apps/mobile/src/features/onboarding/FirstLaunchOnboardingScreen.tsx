import React, { useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View
} from 'react-native';

import { StyledText } from '@/components/StyledText';
import { layoutDirectionStyle } from '@/design-system/direction';
import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { AppIcon, IconBadge, type AppIconName } from '@/design-system/icons';
import {
  editorialFontFamilyForLocale,
  fontFamilyForLocale
} from '@/design-system/typography';
import { colorTokens } from '@/design-system/tokens';
import { translate } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';

interface TransactionExample {
  amount: string;
  icon: AppIconName;
  merchantKey:
    | 'firstLaunch.merchant.bankSms'
    | 'firstLaunch.merchant.applePay'
    | 'firstLaunch.merchant.transfer';
  source: string;
  sourceKey?:
    | 'firstLaunch.ios.source.manual'
    | 'firstLaunch.ios.source.voice'
    | 'firstLaunch.ios.source.transfer';
  tone: 'primary' | 'info' | 'transfer';
}

const examples: readonly TransactionExample[] = [
  {
    amount: 'SAR 126.50',
    icon: 'communication',
    merchantKey: 'firstLaunch.merchant.bankSms',
    source: 'BANK SMS',
    tone: 'primary'
  },
  {
    amount: 'AED 48.00',
    icon: 'card',
    merchantKey: 'firstLaunch.merchant.applePay',
    source: 'APPLE PAY',
    tone: 'info'
  },
  {
    amount: 'SAR 750.00',
    icon: 'transfer',
    merchantKey: 'firstLaunch.merchant.transfer',
    source: 'STC PAY',
    tone: 'transfer'
  }
];

const iosExamples: readonly TransactionExample[] = [
  {
    ...examples[0],
    icon: 'edit',
    source: 'manual',
    sourceKey: 'firstLaunch.ios.source.manual'
  },
  {
    ...examples[1],
    icon: 'voice',
    source: 'voice',
    sourceKey: 'firstLaunch.ios.source.voice'
  },
  {
    ...examples[2],
    source: 'transfer',
    sourceKey: 'firstLaunch.ios.source.transfer'
  }
];

const localeOptions = ['ar', 'en'] as const;

export function FirstLaunchOnboardingScreen({
  onStart,
  replay = false
}: {
  replay?: boolean;
  onStart: () => void | Promise<void>;
}) {
  const theme = useTheme();
  const isIos = Platform.OS === 'ios';
  const { width, fontScale } = useWindowDimensions();
  const savedStatusColor =
    theme.mode === 'dark'
      ? isIos ? theme.colors.status.success : colorTokens.dark.primaryEmphasis
      : colorTokens.raw['007A3D'];
  const wrapExample = width < 360 * fontScale;
  const visibleExamples = isIos ? iosExamples : examples;
  const savedLabel = translate(
    isIos ? 'firstLaunch.ios.example' : 'firstLaunch.savedAutomatically'
  );
  const locale = usePreferenceStore((state) => state.locale);
  const setLocale = usePreferenceStore((state) => state.setLocale);
  const [submitting, setSubmitting] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const startPending = useRef(false);
  const direction = locale === 'ar' ? 'rtl' : 'ltr';
  const textAlign = locale === 'ar' ? 'right' : 'left';
  const cardRadius = Math.round(theme.radius.card * 1.06);
  const controlRadius = Math.round(theme.radius.control * 1.06);

  async function completeOnboarding() {
    if (startPending.current) return;
    startPending.current = true;
    setSubmitting(true);
    setSaveFailed(false);
    try {
      await onStart();
    } catch {
      setSaveFailed(true);
    } finally {
      startPending.current = false;
      setSubmitting(false);
    }
  }

  const introduction = (
    <View
      testID="first-launch-copy"
      style={[
        styles.copy,
        isIos && styles.iosCopy,
        styles.physicalLtr,
        {
          alignItems: direction === 'rtl' ? 'flex-end' : 'flex-start',
          gap: theme.spacing.md
        }
      ]}
    >
      <StyledText
        accessibilityRole="header"
        variant="headline"
        style={[
          { textAlign, writingDirection: direction },
          !isIos && { alignSelf: 'stretch' },
          isIos && styles.iosHeadline,
          isIos && {
            fontFamily:
              locale === 'ar'
                ? editorialFontFamilyForLocale(locale, 700)
                : fontFamilyForLocale(locale, 700)
          }
        ]}
      >
        {translate(
          isIos ? 'firstLaunch.ios.headline' : 'firstLaunch.headline'
        )}
      </StyledText>
      <StyledText
        variant="body"
        style={[
          {
            color: !isIos && theme.mode === 'dark'
                ? theme.colors.content.primary
                : theme.colors.content.secondary,
            textAlign,
            writingDirection: direction
          },
          isIos && {
            alignSelf: 'stretch',
            fontSize: locale === 'ar' ? 22 : 19,
            lineHeight: 32
          }
        ]}
      >
        {translate(
          isIos ? 'firstLaunch.ios.supporting' : 'firstLaunch.supporting'
        )}
      </StyledText>
    </View>
  );

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.surfaces.page, direction }}
      contentContainerStyle={[
        styles.content,
        {
          backgroundColor: theme.colors.surfaces.page,
          padding: theme.spacing.lg
        }
      ]}
      testID="first-launch-content"
    >
      <View
        testID="first-launch-language"
        style={[
          styles.language,
          {
            backgroundColor: theme.colors.surfaces.brandSubtle,
            borderColor: theme.colors.surfaces.card,
            borderRadius: theme.radius.pill,
            direction: 'rtl',
            minHeight: theme.minTouchTarget,
            alignSelf: locale === 'ar' ? 'flex-start' : 'flex-end'
          }
        ]}
      >
        {localeOptions.map((option) => {
          const selected = option === locale;

          return (
            <Pressable
              key={option}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => {
                if (!selected) void setLocale(option);
              }}
              style={[
                styles.languageOption,
                {
                  backgroundColor: selected
                    ? theme.colors.surfaces.card
                    : 'transparent',
                  borderRadius: theme.radius.pill,
                  borderWidth: isIos ? 0 : 2,
                  borderColor: selected && !isIos ? theme.colors.primary : 'transparent'
                }
              ]}
            >
              <StyledText
                variant="body"
                style={{
                  color: selected
                    ? theme.colors.content.primary
                    : theme.colors.content.secondary,
                  writingDirection: option === 'ar' ? 'rtl' : 'ltr'
                }}
              >
                {translate(`firstLaunch.language.${option}`)}
              </StyledText>
            </Pressable>
          );
        })}
      </View>

      {!isIos && introduction}
      <View style={styles.visual}>
        {!isIos && (
          <StyledText
            variant="subtitle"
            style={[
              styles.physicalLtr,
              { textAlign, writingDirection: direction, marginBottom: theme.spacing.lg, width: '100%' }
            ]}
          >
            {translate('firstLaunch.examples')}
          </StyledText>
        )}
        <View style={[styles.cards, { gap: isIos ? theme.spacing.sm : theme.spacing.md }]}>
          {visibleExamples.map((example, index) => (
            <SurfaceCard
              key={example.source}
              testID={`transaction-example-${index + 1}`}
              style={[
                styles.card,
                !isIos && { width: '100%' },
                wrapExample && styles.wrapExample,
                styles.physicalLtr,
                {
                  backgroundColor: theme.colors.surfaces.card,
                  borderColor: isIos ? theme.colors.surfaces.card : theme.colors.borders.default,
                  borderRadius: cardRadius,
                  flexDirection: direction === 'rtl' ? 'row-reverse' : 'row',
                  gap: theme.spacing.md,
                  paddingHorizontal: theme.spacing.lg,
                  paddingVertical: theme.spacing.md,
                  shadowColor: theme.colors.primary
                }
              ]}
            >
              <IconBadge
                decorative
                icon={example.icon}
                label=""
                tone={example.tone}
                size="sm"
              />
              <View
                testID={`transaction-merchant-${index + 1}`}
                style={[
                  styles.merchant,
                  {
                    alignItems: direction === 'rtl' ? 'flex-end' : 'flex-start',
                    gap: theme.spacing.xs
                  }
                ]}
              >
                <StyledText
                  numberOfLines={wrapExample ? undefined : 1}
                  variant="caption"
                  style={{
                    color: theme.colors.content.secondary,
                    fontSize: 14,
                    lineHeight: 22,
                    textAlign,
                    writingDirection: isIos ? direction : 'ltr'
                  }}
                >
                  {example.sourceKey
                    ? translate(example.sourceKey)
                    : example.source}
                </StyledText>
                <StyledText
                  numberOfLines={wrapExample ? undefined : 1}
                  variant="subtitle"
                  style={{ textAlign, writingDirection: direction }}
                >
                  {translate(example.merchantKey)}
                </StyledText>
              </View>
              <View
                testID={`transaction-amount-${index + 1}`}
                style={[
                  styles.amount,
                  wrapExample && styles.fullAmount,
                  {
                    alignItems: wrapExample
                      ? direction === 'rtl' ? 'flex-end' : 'flex-start'
                      : direction === 'rtl' ? 'flex-start' : 'flex-end',
                    gap: theme.spacing.xs
                  }
                ]}
              >
                <StyledText variant="subtitle" style={styles.amountText}>
                  {example.amount}
                </StyledText>
                <View
                  testID={`transaction-saved-status-${index + 1}`}
                  style={[
                    styles.savedStatus,
                    styles.physicalLtr,
                    {
                      flexDirection:
                        direction === 'rtl' ? 'row-reverse' : 'row',
                      gap: theme.spacing.xs
                    }
                  ]}
                >
                  <AppIcon
                    color={savedStatusColor}
                    decorative
                    name="check"
                    size="xs"
                    testID={`transaction-saved-check-${index + 1}`}
                  />
                  <StyledText
                    accessibilityLabel={savedLabel}
                    numberOfLines={wrapExample ? undefined : 1}
                    variant="caption"
                    style={{
                      color: savedStatusColor,
                      fontSize: 14,
                      lineHeight: 22,
                      flexShrink: 1,
                      textAlign,
                      writingDirection: direction
                    }}
                  >
                    {savedLabel}
                  </StyledText>
                </View>
              </View>
            </SurfaceCard>
          ))}
        </View>
      </View>

      {isIos && introduction}
      <View style={styles.startActions}>
        {saveFailed ? (
          <StyledText
            accessibilityRole="alert"
            style={{ color: theme.colors.status.danger, textAlign }}
          >
            {translate('appShell.error.persistenceFailed')}
          </StyledText>
        ) : null}
        <ActionButton
          size="large"
          label={translate(replay ? 'firstLaunch.return' : 'firstLaunch.cta')}
          loading={submitting}
          onPress={() => void completeOnboarding()}
          style={{
            borderRadius: controlRadius,
            minHeight: theme.spacing.xxl + theme.spacing.xl,
            backgroundColor:
              theme.mode === 'light'
                ? colorTokens.onboarding.start
                : theme.colors.primary,
            borderColor:
              theme.mode === 'light'
                ? colorTokens.onboarding.start
                : theme.colors.primary
          }}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  physicalLtr: {
    ...layoutDirectionStyle('ltr'),
    writingDirection: 'ltr'
  },
  content: {
    flexGrow: 1,
    gap: 12,
    justifyContent: 'space-between'
  },
  language: {
    alignItems: 'center',
    borderWidth: 1,
    flexDirection: 'row',
    gap: 4,
    justifyContent: 'center'
  },
  languageOption: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    minWidth: 88,
    paddingHorizontal: 12,
    paddingVertical: 6
  },
  visual: {
    alignItems: 'center',
    marginVertical: 16
  },
  cards: {
    alignItems: 'center',
    width: '100%'
  },
  card: {
    alignItems: 'center',
    flexDirection: 'row',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.07,
    shadowRadius: 14,
    elevation: 3,
    width: '90%'
  },
  wrapExample: { flexWrap: 'wrap', width: '100%' },
  fullAmount: { width: '100%' },
  merchant: {
    flex: 1
  },
  amount: {
    flexShrink: 0
  },
  amountText: {
    writingDirection: 'ltr'
  },
  savedStatus: {
    alignItems: 'center',
    flexDirection: 'row'
  },
  startActions: {
    gap: 8
  },
  copy: {
    marginBottom: 0
  },
  iosCopy: {
    alignSelf: 'center',
    width: '90%',
    marginTop: 24,
    marginBottom: 8
  },
  iosHeadline: {
    alignSelf: 'stretch',
    fontSize: 30,
    lineHeight: 40
  }
});
