import { CommonActions, NavigationContext, StackActions, TabActions } from '@react-navigation/native';
import { beginScreenNavigation } from '@/services/platform/screen-performance';
import React, { useCallback, useRef } from 'react';
import { Alert, AppState, Platform, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';

import { OverviewScrollView } from '@/components/OverviewScrollView';
import { MenuLink } from '@/components/MenuLink';
import { layoutDirectionStyle, leadingTextStyle } from '@/design-system/direction';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import {
  useAssistantAvailability,
  useAssistantConsent
} from '@/features/assistant/assistant-queries';
import { spacing } from '@/design-system/tokens';
import { sanitizePrimaryTabRoute } from '@/features/shell/navigation-context';
import { translate } from '@/localization/i18n';
import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { colorTokens } from '@/design-system/tokens';
import { isFixtureModeEnabled } from '@/config/demo-mode';
import { authService } from '@/features/auth/auth-flow';
import { signOutAppShellSession } from '@/features/auth/session-controller';
import { settingsKeys, useSettingsProfile } from '@/features/settings/settings-queries';
import { resolvePublicDisplayName } from '@/services/live/clerk-name';
import { getLiveClerkDisplayName } from '@/services/live/clerk-provider';
import { activeBudgetKey, localDateInTimeZone } from '@/domain/financial-period';
import { prefetchBudgetList, prefetchPlanningDestinations } from '@/features/financial-planning/financial-planning-queries';
import { prefetchNotificationPreferences } from '@/features/notifications/notification-preferences-queries';
import { prefetchAccountList, prefetchCategories } from '@/features/core-finance/core-finance-queries';
import { prefetchTrackingKeywords } from '@/features/tracking/useAutomaticTracking';
import { AccountDeletionPanel } from '@/features/settings/AccountDeletionPanel';
import { FinancialResetCard } from '@/features/settings/FinancialResetCard';
import { SocialMediaFooter } from '@/features/settings/SocialMediaLinks';

import { PhotoAvatar } from '@/features/settings/ProfilePhoto';
import { useProfilePhoto } from '@/features/settings/profile-photo';

const SHOW_SECURITY_SETTINGS = true;
const SHOW_NOTIFICATION_PREFERENCES = true;

const financePaths = ['/accounts', '/categories', '/budgets', '/salary', '/obligations'] as const;
type FinancePath = (typeof financePaths)[number];
type IndexParams = { screen: 'index' };

function financeScreen(path: FinancePath) {
  const nested = path === '/accounts' || path === '/categories';
  return { name: path.slice(1) + (nested ? '' : '/index'), nested };
}

// The deletion panel resumes existing requests on mount. Do that only
// after an actual menu visit, never as part of an idle tab preload.
function DeletionLinkOnVisit() {
  const navigation = React.useContext(NavigationContext);
  const [visited, setVisited] = React.useState(() =>
    Platform.OS !== 'android' || navigation?.isFocused?.() !== false
  );
  useFocusEffect(useCallback(() => { setVisited(true); }, []));
  return visited ? <AccountDeletionPanel presentation="link" /> : null;
}

export default function MoreRoute() {
  const params = useLocalSearchParams<{ returnTo?: string | string[] }>();
  const returnTo = sanitizePrimaryTabRoute(
    typeof params.returnTo === 'string' ? params.returnTo : null
  );

  const navigation = React.useContext(NavigationContext);
  const goBack = useCallback(() => {
    if (Platform.OS === 'android' && navigation && returnTo !== '/assistant') {
      navigation.dispatch(TabActions.jumpTo(returnTo === '/(tabs)/home' ? 'home' : 'transactions'));
    } else {
      router.navigate(returnTo);
    }
  }, [navigation, returnTo]);
  return <MoreContent goBack={goBack} />;
}

const MoreContent = React.memo(function MoreContent({ goBack }: { goBack: () => void }) {
  const loggingOut = useRef(false);
  const signOut = async () => {
    if (loggingOut.current) return;
    loggingOut.current = true;
    try {
      const completed = await signOutAppShellSession(authService, 'local');
      if (completed !== false) router.replace('/(public)/auth-pending');
    } catch {
      if (!useAppShellStore.getState().logoutRecoveryOwnerId)
        Alert.alert(translate('logout.failed'));
    } finally {
      loggingOut.current = false;
    }
  };
  const client = useQueryClient();
  const theme = useTheme();
  const locale = usePreferenceStore((state) => state.locale);
  const direction = usePreferenceStore((state) => state.direction);
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const isRtl = direction === 'rtl';

  const assistantLabel = translate('appShell.shell.assistant');
  const assistantConsent = useAssistantConsent();
  const assistantAvailability = useAssistantAvailability();

  const assistantStateLabel =
    assistantConsent.data?.status === 'disabled'
      ? translate('appShell.shell.assistantDisabled')
      : assistantAvailability.data?.status === 'limit_reached'
        ? translate('appShell.shell.assistantLimitReached')
        : null;

  const session = useAppShellStore((state) => state.session);
  const ownerId = session?.status === 'authenticated' ? session.userId : null;
  // Expo replaces an existing preloaded route with a new key on every
  // prefetch. Only prepare routes that the menu has not already requested.
  // A fresh screen: 'index' object is a second nested navigation request.
  // Keep each prepared route's params until its first push or an owner change.
  const prepared = useRef(new Map<FinancePath, IndexParams | undefined>());
  React.useEffect(() => {
    prepared.current.clear();
  }, [ownerId]);
  const menuNavigation = React.useContext(NavigationContext);
  // A staged tab can start the same owner-scoped read that opening More
  // would otherwise start. Keep all route preloads tied to actual focus.
  React.useEffect(() => {
    if (!ownerId || Platform.OS !== 'android' || menuNavigation?.isFocused?.() !== false) return;
    const idle = requestIdleCallback(() => {
      const current = useAppShellStore.getState().session;
      const state = menuNavigation.getState();
      if (AppState.currentState === 'active' && current?.status === 'authenticated' &&
          current.userId === ownerId && state.routes[state.index]?.name === 'home') {
        void prefetchAccountList(client, ownerId);
      }
    });
    return () => cancelIdleCallback(idle);
  }, [client, menuNavigation, ownerId]);
  const openFinance = (path: FinancePath) => {
    const indexParams = prepared.current.get(path);
    prepared.current.delete(path);
    if (Platform.OS === 'android') {
      const parent = menuNavigation?.getParent();
      const stack = parent?.getState();
      const { name: screen, nested } = financeScreen(path);
      if (parent && stack?.type === 'stack' && stack.routeNames.includes(screen)) {
        const params = nested ? indexParams ?? { screen: 'index' } : undefined;
        parent.dispatch(StackActions.push(screen, params));
        return;
      }
    }
    router.push(path);
  };

  useFocusEffect(
    useCallback(() => {
      if (!ownerId) return;
      const prepareData = () => {
        const now = Date.now();
        if (Platform.OS === 'android') {
          const period = activeBudgetKey(now, usePreferenceStore.getState());
          void prefetchBudgetList(client, ownerId, period);
          void prefetchAccountList(client, ownerId);
          // More already displays this query. Revalidate stale data before
          // the user enters the editor, preserving its version and save guards.
          void client.refetchQueries(
            { queryKey: settingsKeys.profile(), exact: true, type: 'active', stale: true },
            { cancelRefetch: false }
          );
          void prefetchNotificationPreferences(client, ownerId);
        }
        void prefetchCategories(client, ownerId);
        void prefetchPlanningDestinations(client, localDateInTimeZone(now, timeZone), timeZone);
        void prefetchTrackingKeywords(client, ownerId);
      };
      if (Platform.OS !== 'android') {
        prepareData();
        return;
      }

      // Keep date calculations and cache lookups off the return transition.
      // Only warm read-only overviews if the user stays in More.
      const idle: number[] = [];
      const schedule = (delay: number, work: () => void) =>
        setTimeout(() => {
          idle.push(requestIdleCallback(() => {
            const session = useAppShellStore.getState().session;
            if (AppState.currentState === 'active' &&
                session?.status === 'authenticated' && session.userId === ownerId) work();
          }));
        }, delay);
      const paths = financePaths.filter((path) => !prepared.current.has(path));
      const timers = [
        schedule(250, prepareData),
        ...paths.map((path, index) => schedule(900 + index * 1300, () => {
          const { name, nested } = financeScreen(path);
          const parent = menuNavigation?.getParent();
          const stack = parent?.getState();
          if (parent && stack?.type === 'stack' && stack.routeNames.includes(name)) {
            const params: IndexParams | undefined = nested ? { screen: 'index' } : undefined;
            prepared.current.set(path, params);
            parent.dispatch(CommonActions.preload(name, params));
          } else {
            router.prefetch(path);
            prepared.current.set(path, undefined);
          }
        }))
      ];
      return () => {
        timers.forEach((timer) => clearTimeout(timer));
        idle.forEach((id) => cancelIdleCallback(id));
      };
    }, [client, menuNavigation, ownerId, timeZone])
  );
  const profile = useSettingsProfile(Boolean(ownerId));
  const { query: photo } = useProfilePhoto();
  const userName = resolvePublicDisplayName(
    ownerId ? profile.data?.name : null,
    getLiveClerkDisplayName(ownerId),
    translate('appShell.more.defaultUserName', locale)
  );
  const accountLabel =
    (ownerId && profile.data?.googleAccount?.trim()) ||
    translate('appShell.more.defaultUserEmail', locale);
  const initial =
    Array.from(userName.trim())[0]?.toUpperCase() || (isRtl ? '\u0639' : 'M');

  return (
    <OverviewScrollView
      contentContainerStyle={[
        styles.stack,
        { backgroundColor: theme.colors.surfaces.page }
      ]}
    >
      <AppBar
        title={translate('appShell.tabs.more', locale)}
        onBack={goBack}
        direction={direction}
      />

      {/* Top Profile Summary Card */}
      <View
        style={[
          styles.profileCard,
          layoutDirectionStyle(direction),
          {
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
            flexDirection: 'row'
          }
        ]}
      >
        <PhotoAvatar size={44} initial={initial} photo={photo.isError ? undefined : photo.data} />
        <View style={styles.profileInfo}>
          <StyledText style={[styles.profileName, leadingTextStyle(direction)]} variant="body">
            {userName}
          </StyledText>
          <StyledText
            style={[
              styles.profileSub,
              accountLabel.includes('@')
                ? { writingDirection: 'ltr', textAlign: isRtl ? 'right' : 'left', direction: 'ltr' }
                : leadingTextStyle(direction),
              { color: theme.colors.content.secondary }
            ]}
          >
            {accountLabel}
          </StyledText>
        </View>
      </View>

      {/* Finance and Planning */}
      <View style={styles.section}>
        <StyledText style={[styles.sectionHeading, leadingTextStyle(direction)]} variant="subtitle">
          {translate('appShell.more.financePlanning')}
        </StyledText>
        <View
          style={[
            styles.cardGroup,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border
            }
          ]}
        >
          <MenuLink
            label={translate('appShell.shell.accounts')}
            icon="accounts"
            iconBackground={colorTokens.raw['E7F3EF']}
            iconColor={colorTokens.raw['175B4F']}
            showChevron
            hideBorder
            onPress={() => {
              beginScreenNavigation('/accounts');
              openFinance('/accounts');
            }}
          />
          <Divider />
          <MenuLink
            label={translate('coreFinance.action.categories')}
            icon="category"
            iconBackground={colorTokens.raw['EBF5EC']}
            iconColor={colorTokens.raw['1F7A5A']}
            showChevron
            hideBorder
            onPress={() => openFinance('/categories')}
          />
          <Divider />
          <MenuLink
            label={translate('planning.budgets.title')}
            icon="budget"
            iconBackground={colorTokens.raw['EAF2FB']}
            iconColor={colorTokens.raw['2E7087']}
            showChevron
            hideBorder
            onPress={() => openFinance('/budgets')}
          />
          <Divider />
          <MenuLink
            label={translate('planning.salary.title')}
            icon="profile"
            iconBackground={colorTokens.raw['E3F7F2']}
            iconColor={colorTokens.raw['0F6B58']}
            showChevron
            hideBorder
            onPress={() => openFinance('/salary')}
          />
          <Divider />
          <MenuLink
            label={translate('planning.obligations.title')}
            icon="receipt"
            iconBackground={colorTokens.raw['FCECEB']}
            iconColor={colorTokens.raw['B4473F']}
            showChevron
            hideBorder
            onPress={() => openFinance('/obligations')}
          />
        </View>
      </View>

      {/* Account and Settings */}
      <View style={styles.section}>
        <StyledText style={[styles.sectionHeading, leadingTextStyle(direction)]} variant="subtitle">
          {translate('appShell.more.accountSettings')}
        </StyledText>
        <View
          style={[
            styles.cardGroup,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border
            }
          ]}
        >
          <MenuLink
            label={translate('appShell.shell.profile')}
            icon="profile"
            iconBackground={colorTokens.raw['E7F3EF']}
            iconColor={colorTokens.raw['175B4F']}
            showChevron
            hideBorder
            onPress={() => router.push('/profile')}
          />
          <Divider />
          {SHOW_SECURITY_SETTINGS ? (
            <>
              <MenuLink
                label={translate('appShell.shell.security')}
                icon="security"
                iconBackground={colorTokens.raw['EAF2FB']}
                iconColor={colorTokens.raw['2E7087']}
                showChevron
                hideBorder
                onPress={() => router.push('/security/settings')}
              />
              <Divider />
            </>
          ) : null}
          <MenuLink
            label={translate('settings.profile.applicationOwner')}
            icon="settings"
            iconBackground={colorTokens.raw['FFF5EB']}
            iconColor={colorTokens.raw['93663D']}
            showChevron
            hideBorder
            onPress={() => router.push('/profile/application')}
          />
          <Divider />
          {SHOW_NOTIFICATION_PREFERENCES ? (
            <>
              <MenuLink
                label={translate('appShell.shell.notifications')}
                icon="notifications"
                iconBackground={colorTokens.raw['EAF2FB']}
                iconColor={colorTokens.raw['2E7087']}
                showChevron
                hideBorder
                onPress={() => router.push('/notifications/preferences')}
              />
              <Divider />
            </>
          ) : null}
          <MenuLink
            label={translate('tracking.action.openTracking')}
            icon="tracking"
            iconBackground={colorTokens.raw['F3EEF9']}
            iconColor={colorTokens.raw['68469C']}
            showChevron
            hideBorder
            onPress={() =>
              router.push(Platform.OS === 'ios' ? '/capture/ios' : '/tracking')
            }
          />
          {Platform.OS === 'android' ? (
            <>
              <Divider />
              <MenuLink
                label={translate('tracking.history.importMenu')}
                icon="history"
                iconBackground={colorTokens.raw['F3EEF9']}
                iconColor={colorTokens.raw['68469C']}
                showChevron
                hideBorder
                onPress={() => router.push('/tracking/history-import')}
              />
            </>
          ) : null}
        </View>
      </View>

      {/* Services */}
      <View style={styles.section}>
        <StyledText style={[styles.sectionHeading, leadingTextStyle(direction)]} variant="subtitle">
          {translate('appShell.more.services')}
        </StyledText>
        <View
          style={[
            styles.cardGroup,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border
            }
          ]}
        >
          <MenuLink
            label={assistantLabel}
            icon="voice"
            iconBackground={colorTokens.raw['F3EEF9']}
            iconColor={colorTokens.raw['68469C']}
            showChevron
            hideBorder
            accessibilityLabel={
              assistantStateLabel
                ? `${assistantLabel} ${assistantStateLabel}`
                : assistantLabel
            }
            accessory={
              assistantStateLabel ? (
                <StyledText style={styles.stateLabel}>
                  {assistantStateLabel}
                </StyledText>
              ) : null
            }
            onPress={() => router.push('/assistant')}
          />
          <Divider />
          <MenuLink
            label={translate('appShell.shell.support')}
            icon="info"
            iconBackground={colorTokens.raw['F1F5F3']}
            iconColor={colorTokens.raw['4B534E']}
            showChevron
            hideBorder
            onPress={() => router.push('/support')}
          />
        </View>
      </View>

      {ownerId ? <FinancialResetCard ownerId={ownerId} key={ownerId} /> : null}

      <View style={styles.actionsWrapper}>
        <View
          style={[
            styles.cardGroup,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border
            }
          ]}
        >
          <MenuLink
            label={translate('appShell.auth.signOut')}
            accessibilityRole="button"
            icon="signOut"
            iconBackground={colorTokens.raw['F1F5F3']}
            iconColor={theme.colors.content.secondary}
            hideBorder
            onPress={signOut}
          />
        </View>
        <View>
          <DeletionLinkOnVisit key={ownerId} />
          <SocialMediaFooter />
        </View>
        {isFixtureModeEnabled() ? (
          <ActionButton
            label={translate('appShell.security.mockSignOutAll')}
            onPress={async () => {
              await signOutAppShellSession(authService, 'all');
              router.replace('/(public)/auth-pending');
            }}
            variant="secondary"
          />
        ) : null}
      </View>
    </OverviewScrollView>
  );
});

function Divider() {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.divider,
        {
          backgroundColor: theme.colors.border,
          marginStart: 64
        }
      ]}
    />
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: spacing.xl,
    padding: spacing.lg,
    paddingBottom: spacing.xxl
  },
  section: {
    gap: spacing.sm
  },
  sectionHeading: {
    paddingHorizontal: spacing.xs
  },
  profileCard: {
    borderRadius: 18,
    padding: spacing.md,
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    gap: spacing.md
  },
  profileInfo: {
    flex: 1
  },
  profileName: {
    lineHeight: 25,
    fontSize: 17,
    fontWeight: '700'
  },
  profileSub: {
    fontSize: 14,
    lineHeight: 22,
    marginTop: spacing.xs
  },
  cardGroup: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden'
  },
  divider: {
    height: StyleSheet.hairlineWidth
  },
  stateLabel: {
    lineHeight: 21,
    fontSize: 14,
    marginHorizontal: spacing.sm
  },
  actionsWrapper: {
    gap: spacing.md,
    marginTop: spacing.sm
  }
});
