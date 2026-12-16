import { formatDateTime } from '@/utils/format-financial-value';
import React, { useState } from 'react';
import { routeForTarget as notificationDestination } from './notification-response-controller';
import { AppState, FlatList, PixelRatio, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';

import type {
  NotificationEvent,
  NotificationListQuery,
  NotificationTarget
} from '@/domain/notifications';
import { ActionButton } from '@/design-system/components/ActionButton';
import { ChipSelector } from '@/design-system/components/forms/ChipControls';
import { IconButton } from '@/design-system/components/IconButton';
import { AppSheet } from '@/design-system/components/overlays/AppSheet';
import { leadingTextStyle } from '@/design-system/direction';
import { DesignIcon, type DesignIconName } from '@/design-system/icons';
import { radius, spacing } from '@/design-system/tokens';
import { SensitiveValue } from '@/design-system/components/SensitiveValue';
import { StatusBadge } from '@/design-system/components/StatusBadge';
import { StateView } from '@/design-system/components/feedback/StateView';
import { ConfirmationDialog } from '@/design-system/components/overlays/ConfirmationDialog';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { translate, translateDynamic, translateDynamicOr } from '@/localization/i18n';
import type { Locale } from '@/domain/foundation';
import { StyledText } from '@/components/StyledText';
import { EngagementApiError } from '@/services/live/engagement-service';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';

import {
  useDeleteNotification,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
  useResolveNotificationOpen,
  useUnreadNotificationCount
} from './notification-queries';

type NotificationListRow =
  | { kind: 'group'; id: string; label: string }
  | { kind: 'notification'; id: string; item: NotificationEvent };

const views: readonly { labelKey: string; icon?: DesignIconName; query: NotificationListQuery }[] = [
  { labelKey: 'notifications.center.filter.all', query: {} },
  {
    labelKey: 'notifications.center.filter.unread',
    query: { unreadOnly: true }
  },
  {
    labelKey: 'notifications.center.filter.transactions',
    icon: 'transactions',
    query: { category: 'transaction' }
  },
  {
    labelKey: 'notifications.center.filter.obligations',
    icon: 'calendar',
    query: { category: 'obligation' }
  },
  {
    labelKey: 'notifications.center.filter.budgets',
    icon: 'budget',
    query: { category: 'budget' }
  },
  {
    labelKey: 'notifications.center.filter.reports',
    icon: 'reports',
    query: { category: 'report' }
  },
  {
    labelKey: 'notifications.center.filter.assistant',
    icon: 'assistant',
    query: { category: 'assistant' }
  },
  {
    labelKey: 'notifications.center.filter.security',
    icon: 'security',
    query: { category: 'security' }
  }
];

export function NotificationCenterScreen() {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const largeText = PixelRatio.getFontScale() >= 1.5;
  const [choosingType, setChoosingType] = useState(false);
  const [viewIndex, setViewIndex] = useState(0);
  const [unavailableId, setUnavailableId] = useState<string | null>(null);
  const [revealedId, setRevealedId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NotificationEvent | null>(
    null
  );
  const hideFigures = usePreferenceStore(state => !state.hydrated || state.hideBalances);

  function selectView(index: number) {
    setRevealedId(null);
    setUnavailableId(null);
    setViewIndex(index);
  }
  const query = views[viewIndex].query;
  const notifications = useNotifications(query);
  const unread = useUnreadNotificationCount(notifications);
  const {
    mutate: markRead,
    isError: markReadError,
    isPending: markingRead
  } = useMarkNotificationRead();
  const markOne = React.useCallback(
    (id: string) => markRead({ id, read: true }),
    [markRead]
  );
  const markAllRead = useMarkAllNotificationsRead();
  const remove = useDeleteNotification();
  const { mutate: resolveOpen, isError: openError } = useResolveNotificationOpen();
  const hasSnapshot = hasReadableSnapshot(notifications);
  React.useEffect(() => {
    if (hideFigures || !hasSnapshot) setRevealedId(null);
  }, [hideFigures, hasSnapshot]);
  React.useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') setRevealedId(null);
    });
    return () => subscription.remove();
  }, []);
  const offline =
    notifications.fetchStatus === 'paused' ||
    (notifications.error instanceof EngagementApiError &&
      notifications.error.code === 'offline');

  const legacyData = notifications.data as unknown as
    { items?: NotificationEvent[]; total?: number } | undefined;
  const pages = notifications.data?.pages;
  const items = React.useMemo(
    () => {
      if (!pages) return legacyData?.items ?? [];
      const seen = new Set<string>();
      return pages.flatMap((page) => page.items).filter((item) => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      });
    },
    [pages, legacyData?.items]
  );
  const day = localDayStart();
  const locale = usePreferenceStore((state) => state.locale);
  const rows = React.useMemo(
    () => buildNotificationCenterRows(items, day, locale),
    [items, day, locale]
  );
  // The API supplies a global unread count, but ordinary pages only count their own items.
  const reported = pages?.[0]?.total ?? legacyData?.total ?? 0;
  const total = Math.max(items.length, reported);
  const partial = notifications.hasNextPage && reported <= items.length;
  const canMarkRead = hasSnapshot && !markingRead && !markAllRead.isPending &&
    !(hasReadableSnapshot(unread) && unread.data === 0) &&
    (items.some(item => item.readAt === null) || Boolean(notifications.hasNextPage));
  const count = hasSnapshot ? total.toLocaleString('en-US') : '—';
  const viewLabels = views.map((view) => t(view.labelKey));

  const openNotification = React.useCallback((item: NotificationEvent) => {
    setUnavailableId(null);
    resolveOpen(item.id, {
      onSuccess: (target) => {
        const destination = routeForTarget(target);
        if (!destination) {
          setUnavailableId(item.id);
          return;
        }
        if (item.readAt === null) markOne(item.id);
        router.push(destination);
      }
    });
  }, [resolveOpen, markOne]);

  const listHeader = (
    <View style={styles.stack}>
      <View
        testID="notification-center-header"
        style={[
          styles.header,
          largeText ? { alignItems: 'stretch', flexDirection: 'column' } : null
        ]}
      >
        <StyledText variant="title">appShell.shell.notifications</StyledText>
        <IconButton
          icon="settings"
          style={styles.iconButton}
          label={t('notifications.preferences.title')}
          onPress={() => router.push('/notifications/preferences')}
        />
      </View>
      <View
        accessibilityLabel={t('notifications.center.unreadLabel')}
        style={styles.badgeRow}
      >
        <Text style={[styles.unread, { color: theme.colors.textPrimary }]}>
          {hasReadableSnapshot(unread) ? unread.data : '—'}
        </Text>
        <StyledText style={{ color: theme.colors.textSecondary }}>
          notifications.center.shortCount
        </StyledText>
        <ActionButton
          label={t(query.category ? 'notifications.center.markCategoryRead' : 'notifications.center.markAllRead')}
          variant="quiet"
          style={styles.markAction}
          disabled={!canMarkRead}
          onPress={() =>
            markAllRead.mutate({
              filter: query,
              operationId: `mark-all-${Date.now()}`
            })
          }
        />
      </View>
      <View style={styles.filters}>
        <ChipSelector
          options={viewLabels.slice(0, 2)}
          selected={viewIndex < 2 ? [viewLabels[viewIndex]] : []}
          onToggle={(label) => selectView(viewLabels.indexOf(label))}
        />
        <ActionButton
          testID="notification-type-picker"
          accessibilityState={{ expanded: choosingType, selected: viewIndex >= 2 }}
          variant={viewIndex >= 2 ? 'primary' : 'secondary'}
          label={viewIndex >= 2 ? viewLabels[viewIndex] : t('notifications.center.categories')}
          icon={<DesignIcon name="chevronDown" size="sm" decorative color={viewIndex >= 2 ? theme.colors.textInverse : theme.colors.primary} />}
          style={styles.filterButton}
          onPress={() => setChoosingType(true)}
        />
      </View>
      {hasSnapshot ? <Text style={[styles.count, { color: theme.colors.textSecondary }]}>
        {partial
          ? `${t('notifications.center.loaded')} · ${count}`
          : total === 1
            ? t('notifications.center.countOne')
            : translateDynamic('notifications.center.countTotal', { count })}
      </Text> : null}
      <FinancialRefreshStatus query={notifications} />
      {openError ||
      markReadError ||
      markAllRead.isError ||
      remove.isError ? (
        <StyledText accessibilityRole="alert">
          {t('notifications.center.actionUnavailable')}
        </StyledText>
      ) : null}
    </View>
  );

  return (
    <View style={styles.container}>
      {choosingType ? (
        <AppSheet visible title={t('notifications.center.categories')} onDismiss={() => setChoosingType(false)}>
          <ScrollView contentContainerStyle={styles.typeList}>
            {viewLabels.slice(2).map((label, index) => {
              const position = index + 2;
              const selected = viewIndex === position;
              const { colors } = theme;
              return (
                <Pressable
                  key={views[position].labelKey}
                  testID={`notification-category-${views[position].query.category}`}
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  accessibilityState={{ selected }}
                  style={({ pressed }) => [
                    styles.typeRow,
                    {
                      direction,
                      backgroundColor: selected ? colors.surfaces.brandSubtle : colors.surfaceMuted,
                      borderColor: selected ? colors.primary : colors.borders.default,
                      opacity: pressed ? 0.75 : 1
                    }
                  ]}
                  onPress={() => {
                    selectView(position);
                    setChoosingType(false);
                  }}
                >
                  <DesignIcon name={views[position].icon ?? 'notifications'} decorative color={colors.primary} />
                  <Text style={[
                    styles.typeLabel,
                    leadingTextStyle(direction),
                    { color: colors.content.primary }
                  ]}>
                    {label}
                  </Text>
                  {selected ? <DesignIcon name="check" decorative color={colors.primary} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </AppSheet>
      ) : null}
      <FlatList
        data={hasSnapshot ? rows : []}
        keyExtractor={(item) => item.id}
        ListHeaderComponent={listHeader}
        ListHeaderComponentStyle={{ marginBottom: spacing.md }}
        ListEmptyComponent={
          hasSnapshot ? (
            <StateView
              state="empty"
              title={t(query.unreadOnly ? 'notifications.center.noUnread' : 'notifications.center.empty')}
              actionLabel={viewIndex ? t('notifications.center.showAll') : undefined}
              onAction={() => selectView(0)}
            />
          ) : notifications.isError || offline ? (
            <StateView
              state={offline ? 'offline' : 'error'}
              title={t(offline ? 'notifications.center.offline' : 'notifications.center.loadError')}
              actionLabel={t('notifications.center.retry')}
              onAction={() => notifications.refetch()}
            />
          ) : (
            <StateView state="loading" title={t('notifications.center.loading')} />
          )
        }
        renderItem={({ item }) =>
          item.kind === 'group' ? (
            <Text style={[styles.group, { color: theme.colors.textPrimary }]}>
              {item.label}
            </Text>
          ) : (
            <NotificationRow
              item={item.item}
              revealed={revealedId === item.item.id}
              unavailable={unavailableId === item.item.id}
              expired={item.item.availableActions.some(
                (action) => action.expiresAt !== null && action.expiresAt <= Date.now()
              )}
              canOpen={Boolean(routeForNotification(item.item))}
              setRevealedId={setRevealedId}
              onOpen={openNotification}
              onMarkRead={markOne}
              readPending={markingRead || markAllRead.isPending}
              onDelete={remove.supported ? setDeleteTarget : undefined}
            />
          )
        }
        ListFooterComponent={
          hasSnapshot && notifications.isFetchingNextPage ? (
            <StateView state="loading" title={t('notifications.center.loading')} />
          ) : hasSnapshot && notifications.isFetchNextPageError ? (
            <StateView
              state="error"
              title={t('notifications.center.loadMoreError')}
              actionLabel={t('notifications.center.retry')}
              onAction={() => {
                if (!notifications.isFetching) void notifications.fetchNextPage({ cancelRefetch: false });
              }}
            />
          ) : null
        }
        onEndReached={() =>
          hasSnapshot &&
          !notifications.isFetchNextPageError &&
          notifications.hasNextPage &&
          !notifications.isFetching &&
          notifications.fetchNextPage({ cancelRefetch: false })
        }
      />
      <ConfirmationDialog
        visible={Boolean(deleteTarget)}
        title={t('notifications.center.deleteTitle')}
        message={t('notifications.center.deleteMessage')}
        confirmLabel={t('notifications.center.deleteConfirm')}
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            remove.mutate({
              id: deleteTarget.id,
              operationId: `delete-${deleteTarget.id}`
            });
          }
          setDeleteTarget(null);
        }}
      />
    </View>
  );
}

const NotificationRow = React.memo(function NotificationRow({
  item,
  revealed,
  unavailable,
  setRevealedId,
  expired,
  canOpen,
  onOpen,
  onMarkRead,
  readPending,
  onDelete
}: {
  item: NotificationEvent;
  revealed: boolean;
  unavailable: boolean;
  setRevealedId: (id: string | null) => void;
  expired: boolean;
  canOpen: boolean;
  onOpen: (item: NotificationEvent) => void;
  onMarkRead: (id: string) => void;
  readPending: boolean;
  onDelete?: (item: NotificationEvent) => void;
}) {
  const theme = useTheme();
  const hideFigures = usePreferenceStore(state => !state.hydrated || state.hideBalances);
  const amount = Object.values(item.messageValues).find(
    (value) => typeof value === 'string' && /\d/.test(value)
  );
  // The translation helpers read the current locale outside React.
  const locale = usePreferenceStore((state) => state.locale);
  const timeZone = usePreferenceStore((state) => state.timeZone);
  // Live and cached wire records can contain complete localized sentences, with no messageValues.
  const copy = (key: string, fallback: string) => {
    const content = translateDynamicOr(key, fallback, item.messageValues);
    return hideFigures && /[0-9٠-٩۰-۹]/u.test(content) ? t(fallback) : content;
  };
  const headline = copy(item.titleKey, 'notifications.fallback.title');
  const body = copy(item.bodyKey, 'notifications.fallback.body');
  // Some remote messages carry only the app name as their heading.
  const title = /^(?:مصاريفي|masarifi)$/iu.test(headline.trim()) && body.trim() ? body : headline;
  const section = unavailable || !canOpen ? notificationSection(item) : null;
  const openLabel = section
    ? translateDynamic('notifications.center.goToSection', { section: t(section.label) })
    : expired
      ? t('notifications.center.viewDetails')
      : t('notifications.center.open');

  return (
    <View style={[styles.card, { borderColor: theme.colors.border, backgroundColor: theme.colors.surfaces.card }]}>
      <View style={styles.badgeRow}>
        <StyledText variant="subtitle" style={styles.cardTitle}>{title}</StyledText>
        {item.readAt === null ? (
          <View style={[styles.newBadge, { backgroundColor: theme.colors.surfaces.brandSubtle }]}>
            <View style={[styles.dot, { backgroundColor: theme.colors.primary }]} />
            <StyledText variant="caption" style={{ color: theme.colors.primary }}>notifications.center.new</StyledText>
          </View>
        ) : null}
      </View>
      <View style={[styles.badgeRow, styles.metadata]}>
        {Number.isFinite(item.occurredAt) && (
          <StyledText variant="caption" style={[styles.timestamp, { color: theme.colors.textSecondary }]}>
            {formatDateTime(item.occurredAt, locale, timeZone)}
          </StyledText>
        )}
        {item.syncStatus === 'pending' ? (
          <StatusBadge
            size="regular"
            status="sync"
            label={t('notifications.center.syncPending')}
          />
        ) : null}
        {!item.target || item.safeFailure === 'unavailable' ? (
          <StatusBadge
            size="regular"
            status="warning"
            label={t('notifications.center.unavailable')}
          />
        ) : null}
        {expired ? (
          <StatusBadge
            size="regular"
            status="warning"
            label={t('notifications.center.actionExpired')}
          />
        ) : null}
      </View>
      {body && title !== body ? (
        <StyledText style={{ color: theme.colors.textSecondary }}>
          {body}
        </StyledText>
      ) : null}
      {!hideFigures && typeof amount === 'string' ? (
        <SensitiveValue
          value={amount}
          revealed={revealed}
          onReveal={() => setRevealedId(item.id)}
          onHide={() => setRevealedId(null)}
        />
      ) : null}
      {section ? (
        <StyledText accessibilityRole={unavailable ? 'alert' : undefined}>
          {t('notifications.center.linkUnavailable')}
        </StyledText>
      ) : null}
      <View style={styles.actions}>
        {/* Short visible words; the screen reader still hears which notification. */}
        <ActionButton
          label={openLabel}
          accessibilityLabel={`${section || expired ? openLabel : t('notifications.center.openPrefix')} ${title}`}
          variant="secondary"
          onPress={() => section ? router.push(section.route) : onOpen(item)}
        />
        {item.readAt === null && (
          <ActionButton
            label={t('notifications.center.markRead')}
            accessibilityLabel={`${t('notifications.center.markRead')} ${title}`}
            variant="quiet"
            disabled={readPending}
            onPress={() => onMarkRead(item.id)}
          />
        )}
        {onDelete && (
          <IconButton
            icon="trash"
            label={`${t('notifications.center.deletePrefix')} ${title}`}
            style={styles.iconButton}
            onPress={() => onDelete(item)}
          />
        )}
      </View>
    </View>
  );
});

export function buildNotificationCenterRows(
  items: readonly NotificationEvent[],
  day = localDayStart(),
  locale?: Locale
): NotificationListRow[] {
  const rows: NotificationListRow[] = [];
  // Local days can be shorter or longer than 24 hours.
  const tomorrow = new Date(day).setHours(24, 0, 0, 0);
  let currentGroup: boolean | undefined;
  for (const item of items) {
    const group = item.occurredAt >= day && item.occurredAt < tomorrow;
    if (group !== currentGroup) {
      const key = group ? 'notifications.center.today' : 'notifications.center.earlier';
      rows.push({ kind: 'group', id: `group-${key}-${item.id}`, label: translate(key, locale) });
      currentGroup = group;
    }
    rows.push({ kind: 'notification', id: item.id, item });
  }
  return rows;
}

// Never carry an expired or rejected identifier into the section route.
function notificationSection({ target, category }: NotificationEvent) {
  switch (target?.kind ?? category) {
    case 'add_transaction':
    case 'income':
    case 'financial_activity':
    case 'transaction':
      return { route: '/(tabs)/transactions', label: 'appShell.tabs.transactions' };
    case 'account':
      return { route: '/accounts', label: 'appShell.shell.accounts' };
    case 'review':
    case 'tracking':
      return { route: '/tracking', label: 'tracking.home.title' };
    case 'budget':
      return { route: '/budgets', label: 'planning.budgets.title' };
    case 'obligation':
      return { route: '/obligations', label: 'planning.obligations.title' };
    case 'goal':
    case 'savings':
      return { route: '/savings', label: 'planning.savings.title' };
    case 'salary':
      return { route: '/salary', label: 'planning.salary.title' };
    case 'report':
      return { route: '/(tabs)/reports', label: 'appShell.tabs.reports' };
    case 'assistant':
      return { route: '/assistant', label: 'notifications.center.filter.assistant' };
    case 'settings':
      if (target?.kind === 'settings' && target.key === 'notifications')
        return { route: '/notifications/preferences', label: 'notifications.preferences.title' };
      if (target?.kind === 'settings' && target.key === 'privacy')
        return { route: '/profile/privacy', label: 'settings.privacy.title' };
      return { route: '/security/settings', label: 'notifications.center.filter.security' };
    case 'security':
      return { route: '/security/settings', label: 'notifications.center.filter.security' };
    default:
      return { route: '/(tabs)/home', label: 'appShell.tabs.home' };
  }
}

function routeForNotification(item: NotificationEvent): string | null {
  if (item.safeFailure === 'unavailable') return null;
  const view = item.availableActions.find((action) => action.kind === 'view');
  if (!view || (view.expiresAt !== null && view.expiresAt <= Date.now()))
    return null;
  return routeForTarget(item.target);
}

function routeForTarget(target: NotificationTarget | null): string | null {
  if (target?.kind === 'account' || target?.kind === 'obligation')
    return notificationDestination(target, 'view');
  if (!target) return null;
  if (target.kind === 'onboarding') return '/';
  if (target.kind === 'add_transaction') return '/(tabs)/add';
  if (target.kind === 'home') return '/(tabs)/home';
  if (target.kind === 'tracking') return '/tracking';
  if (target.kind === 'transaction')
    return path('/transactions', target.transactionId);
  if (target.kind === 'review')
    return path('/tracking/review', target.reviewId);
  if (target.kind === 'budget' && target.alertId)
    return '/budgets?budgetId=' + encodeURIComponent(target.budgetId) + '&alertId=' + encodeURIComponent(target.alertId);
  if (target.kind === 'budget')
    return path('/budgets/transactions', target.budgetId);
  if (target.kind === 'salary') return '/salary';
  if (target.kind === 'goal') return path('/savings', target.goalId);
  if (target.kind === 'report') return '/reports';
  if (target.kind === 'assistant')
    return path('/assistant', target.conversationId);
  if (target.kind === 'security') return '/security/settings';
  if (target.kind === 'settings') {
    if (target.key === 'notifications') return '/notifications/preferences';
    if (target.key === 'security') return '/security/settings';
    return '/profile/privacy';
  }
  return null;
}

function path(prefix: string, id: string): string | null {
  return /^[A-Za-z0-9_-]+$/.test(id) ? `${prefix}/${id}` : null;
}

function t(key: string) {
  return translateDynamic(key);
}

function localDayStart(): number {
  return new Date(Date.now()).setHours(0, 0, 0, 0);
}

const styles = StyleSheet.create({
  typeList: { gap: spacing.sm, paddingBottom: spacing.sm },
  typeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 54,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.md,
    borderWidth: 1,
    borderRadius: radius.control
  },
  typeLabel: { flex: 1, fontSize: 16, lineHeight: 24, fontWeight: '600' },
  container: {
    flex: 1,
    padding: 16
  },
  stack: {
    gap: 12
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'space-between'
  },
  badgeRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8
  },
  metadata: { columnGap: spacing.lg, justifyContent: 'space-between' },
  filters: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  filterButton: { paddingHorizontal: spacing.sm, gap: spacing.xs },
  markAction: { paddingHorizontal: spacing.xs, marginStart: 'auto', maxWidth: '100%' },
  iconButton: { borderWidth: 0, borderRadius: radius.control },
  cardTitle: { flexGrow: 1, flexShrink: 1, flexBasis: 180, lineHeight: 25 },
  newBadge: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radius.pill },
  dot: { width: 7, height: 7, borderRadius: radius.pill },
  unread: {
    fontSize: 18,
    fontWeight: '700'
  },
  count: {
    fontWeight: '600'
  },
  timestamp: { fontSize: 14, lineHeight: 22 },
  group: {
    marginTop: spacing.sm,
    fontSize: 17,
    fontWeight: '700'
  },
  card: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    gap: spacing.sm,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md
  },
  title: {
    fontSize: 16,
    fontWeight: '700'
  },
  actions: {
    justifyContent: 'space-between',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8
  }
});
