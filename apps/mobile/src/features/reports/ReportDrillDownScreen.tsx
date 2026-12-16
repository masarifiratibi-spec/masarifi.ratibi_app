import { useReportAnchorDate } from './useReportAnchorDate';
import React from 'react';
import {
  PixelRatio,
  useWindowDimensions,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native';
import { router } from 'expo-router';

import { iosTextLayoutStyle, layoutDirectionStyle } from '@/design-system/direction';
import { StyledText } from '@/components/StyledText';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { StateView } from '@/design-system/components/feedback/StateView';
import { ReportLocalStatus } from './ReportLocalStatus';
import { AppIcon, IconBadge } from '@/design-system/icons';
import {
  borderWidth,
  controlHeight,
  minTouchTarget,
  radius,
  spacing,
  typography
} from '@/design-system/tokens';
import { formatDate } from '@/utils/format-financial-value';
import { currentLocale, translate, translateDynamic } from '@/localization/i18n';
import { useCoreFinanceViewState } from '@/state/core-finance-view-state';
import { useAccounts } from '@/features/core-finance/core-finance-queries';
import { usePreferenceStore } from '@/state/preferences';
import { useReportsViewState } from '@/state/reports-view-state';
import { useTheme } from '@/state/theme-context';
import type { ReportBreakdown, ReportBreakdownItem } from '@/domain/reports';
import type { MoneyValue } from '@/domain/core-finance';
import { formatMinorAmount } from '@/utils/format-financial-value';
import { useReport, useReportInput } from './report-queries';
import {
  reportBreakdownItemLabel,
  reportBreakdownMemberLabels
} from './report-labels';

export function ReportDrillDownScreen() {
  const anchorDate = useReportAnchorDate();
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const baseCurrencyCode = usePreferenceStore((state) => state.baseCurrencyCode);
  const selectedAccountId = useCoreFinanceViewState((state) => state.selectedAccountId);
  const accounts = useAccounts(false);
  const currencyCode = accounts.data?.find((account) => account.id === selectedAccountId)?.currencyCode ?? baseCurrencyCode;
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const selectedKind = useReportsViewState((state) => state.selectedKind);
  const returnContext = useReportsViewState((state) => state.returnContext);
  const setReturnContext = useReportsViewState((state) => state.setReturnContext);
  const editFilters = useCoreFinanceViewState((state) => state.editFilters);
  const applyFilters = useCoreFinanceViewState((state) => state.applyFilters);
  const input = useReportInput(selectedKind, anchorDate, currencyCode, selectedAccountId ? [selectedAccountId] : []);
  const reportQuery = useReport(input);
  const report = reportQuery.data;
  const breakdown =
    report?.breakdowns.find(
      (candidate: ReportBreakdown) =>
        candidate.dimension === returnContext?.dimension
    ) ?? report?.breakdowns[0];

  const openItem = (item: ReportBreakdownItem) => {
    setReturnContext(item.drillDown.returnContext);
    if (item.drillDown.kind === 'obligation') {
      router.push(`/obligations/${item.drillDown.obligationId}`);
      return;
    }
    editFilters(item.drillDown.filters);
    applyFilters();
    router.push({
      pathname: '/(tabs)/transactions',
      params: { returnTo: '/(tabs)/reports' }
    });
  };

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={styles.stack}
    >
      <SurfaceCard style={styles.headerCard}>
        <View
          style={[
            styles.headerRow,
            {
              direction: 'ltr',
              flexDirection: direction === 'rtl' ? 'row-reverse' : 'row'
            }
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={translate('appShell.navigation.back')}
            hitSlop={8}
            onPress={() => router.back()}
            style={[styles.backButton, { borderColor: theme.colors.border }]}
          >
            <AppIcon
              name="back"
              label={translate('appShell.navigation.back')}
              size="sm"
              color={theme.colors.primary}
              direction={direction}
              decorative
            />
          </Pressable>
          <IconBadge
            icon="reports"
            label={translate('reports.drillDown.title')}
            tone="primary"
            size="md"
            decorative
          />
          <View style={styles.headerCopy}>
            <StyledText
              variant="title"
              style={{ textAlign: direction === 'rtl' ? 'right' : 'left' }}
            >
              {translate('reports.drillDown.title')}
            </StyledText>
            {report ? (
              <Text
                style={[
                  styles.periodText,
                  {
                    color: theme.colors.textSecondary,
                    textAlign: direction === 'rtl' ? 'right' : 'left',
                    writingDirection: 'ltr'
                  }
                ]}
              >
                {`${formatDate(report.period.startInstant, currentLocale(), report.period.timeZone)} – ${formatDate(report.period.endExclusiveInstant - 1, currentLocale(), report.period.timeZone)}`}
              </Text>
            ) : null}
          </View>
        </View>
      </SurfaceCard>

      <ReportLocalStatus report={report} />
      {breakdown ? (
        <SurfaceCard style={styles.listCard}>
          <Text
            style={[
              styles.sectionTitle,
              {
                direction: 'ltr',
                color: theme.colors.textPrimary,
                textAlign: direction === 'rtl' ? 'right' : 'left'
              },
              iosTextLayoutStyle(direction, styles.sectionTitle)
            ]}
          >
            {translateDynamic(breakdown.questionKey)}
          </Text>
          {breakdown.items.length === 0 ? <StateView state="empty" title={translate('reports.state.empty')} /> : null}
          {breakdown.items.map((item: ReportBreakdownItem, index) => (
            <DrillDownRow
              key={item.id}
              direction={direction}
              hidden={hideBalances}
              index={index}
              breakdownItem={item}
              onPress={() => openItem(item)}
            />
          ))}
        </SurfaceCard>
      ) : (
        <StateView
          state={reportQuery.isError ? 'error' : reportQuery.isPending ? 'loading' : 'empty'}
          title={translate(reportQuery.isError ? 'reports.state.error' : reportQuery.isPending ? 'reports.state.loading' : 'reports.state.empty')}
          actionLabel={reportQuery.isError ? translate('reports.action.retry') : undefined}
          onAction={() => void reportQuery.refetch()}
        />
      )}
    </ScrollView>
  );
}

function DrillDownRow({
  direction,
  hidden,
  index,
  breakdownItem,
  onPress
}: {
  direction: 'ltr' | 'rtl';
  hidden: boolean;
  index: number;
  breakdownItem: ReportBreakdownItem;
  onPress: () => void;
}) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const largeText = PixelRatio.getFontScale() >= 1.5 || (width > 0 && width < 350);
  const label = reportBreakdownItemLabel(breakdownItem);
  const memberLabels = reportBreakdownMemberLabels(breakdownItem);
  const transactionCount = breakdownItem.transactionCount ?? breakdownItem.transactionIds.length;
  const valueText = hidden
    ? translate('designSystem.privacy.hidden')
    : formatReportMoney(breakdownItem.value.value);
  return (
    <Pressable
      testID={`report-drill-down-row-${index}`}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${valueText}, ${translate('reports.drillDown.recordCount')} ${transactionCount}`}
      onPress={onPress}
      style={[
        styles.row,
        {
          alignItems: largeText ? 'stretch' : 'center',
          borderColor: theme.colors.borders.subtle,
          flexDirection: largeText
            ? 'column'
            : direction === 'rtl'
              ? 'row-reverse'
              : 'row'
        }
      ]}
    >
      <View
        style={[
          styles.rankBadge,
          { backgroundColor: theme.colors.surfaceMuted }
        ]}
      >
        <Text style={[styles.rankText, { color: theme.colors.content.primary }]}>
          {index + 1}
        </Text>
      </View>
      <View style={styles.rowCopy}>
        <Text
          numberOfLines={largeText ? undefined : 2}
          style={[
            styles.rowTitle,
            {
              color: theme.colors.textPrimary,
              textAlign: direction === 'rtl' ? 'right' : 'left'
            }
          ]}
        >
          {label}
        </Text>
        <Text
          numberOfLines={
            largeText ? undefined : memberLabels.length ? 2 : 1
          }
          style={[
            styles.rowMeta,
            {
              color: theme.colors.textSecondary,
              textAlign: direction === 'rtl' ? 'right' : 'left'
            }
          ]}
        >
          {memberLabels.length
            ? `${translate('reports.drillDown.otherMembers')}: ${memberLabels.join(', ')}`
            : `${translate('reports.drillDown.recordCount')} ${transactionCount}`}
        </Text>
      </View>
      <View
        testID={`report-drill-down-amount-${index}`}
        style={[
          styles.amountCopy,
          largeText
            ? { alignItems: direction === 'rtl' ? 'flex-start' : 'flex-end' }
            : null
        ]}
      >
        <Text
          style={[
            styles.amountText,
            {
              color: hidden ? theme.colors.textSecondary : theme.colors.financial.expense,
              textAlign: direction === 'rtl' ? 'left' : 'right'
            }
          ]}
        >
          {valueText}
        </Text>
      </View>
      <AppIcon
        name="chevronEnd"
        label={label}
        size="sm"
        color={theme.colors.textSecondary}
        direction={direction}
        decorative
      />
    </Pressable>
  );
}

function formatReportMoney(amount: MoneyValue | null): string {
  return amount
    ? formatMinorAmount(amount.minorUnits, amount.currencyCode, currentLocale())
    : translate('reports.state.unavailable');
}

const styles = StyleSheet.create({
  stack: {
    gap: spacing.md,
    padding: spacing.lg,
    paddingBottom: spacing.xxl
  },
  headerCard: {
    borderRadius: radius.card,
    gap: spacing.md
  },
  headerRow: {
    alignItems: 'center',
    gap: spacing.md
  },
  headerCopy: {
    flex: 1,
    gap: spacing.xs
  },
  periodText: {
    fontSize: 14,
    lineHeight: 22
  },
  backButton: {
    alignItems: 'center',
    borderRadius: radius.pill,
    borderWidth: borderWidth.default,
    height: minTouchTarget,
    justifyContent: 'center',
    width: minTouchTarget
  },
  listCard: {
    borderRadius: radius.card,
    gap: spacing.sm
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 24,
    marginBottom: spacing.xs
  },
  row: {
    ...layoutDirectionStyle('ltr'),
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: spacing.md,
    minHeight: controlHeight.lg,
    paddingVertical: spacing.md
  },
  rankBadge: {
    alignItems: 'center',
    borderRadius: radius.pill,
    minHeight: 34,
    justifyContent: 'center',
    minWidth: 34
  },
  rankText: {
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 22
  },
  rowCopy: {
    flex: 1,
    gap: spacing.xs,
    minWidth: 0
  },
  rowTitle: {
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 24
  },
  rowMeta: {
    fontSize: 14,
    lineHeight: 22
  },
  amountCopy: {
    alignItems: 'flex-end',
    gap: spacing.xs,
    maxWidth: '100%',
    flexShrink: 1
  },
  amountText: {
    ...typography.amount,
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 22,
    writingDirection: 'ltr'
  }
});
