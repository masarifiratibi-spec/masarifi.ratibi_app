import React, { useLayoutEffect, useRef, useState } from 'react';
import { onlineManager } from '@tanstack/react-query';
import { StyledText } from '@/components/StyledText';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActionButton } from '@/design-system/components/ActionButton';
import { DesignIcon } from '@/design-system/icons';
import { colorTokens, spacing } from '@/design-system/tokens';
import { useTheme } from '@/state/theme-context';
import { AppSheet } from '@/design-system/components/overlays/AppSheet';
import { FinancialPlanningError } from '@/domain/financial-planning';
import { translate } from '@/localization/i18n';
import { financialPlanningService } from '@/services/financial-planning-service';
import { useAppShellStore } from '@/state/app-shell';
import { usePlanningMutation } from './financial-planning-queries';

type Target = {
  kind: 'salary' | 'obligation'; id: string; version: number; name: string; onArchived?: () => void;
  /** Replace an existing sheet's menu during confirmation instead of nesting modals. */
  renderMenu?: (row: React.ReactNode) => React.ReactNode;
  unavailable?: boolean;
  appearance?: 'button' | 'row';
};

export function PlanningArchiveAction(target: Target) {
  const session = useAppShellStore((state) => state.session);
  if (target.unavailable || session?.status !== 'authenticated' || !session.userId) return <>{target.renderMenu?.(null)}</>;
  return <OwnedArchiveAction key={JSON.stringify([session.userId, target.id, target.version])}
    {...target} owner={session.userId} />;
}

function OwnedArchiveAction({ kind, id, version, name, owner, onArchived, renderMenu, appearance = 'button' }: Target & { owner: string }) {
  const theme = useTheme();
  const [confirming, setConfirming] = useState(false);
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const mutation = usePlanningMutation<void, string>(async () => {
    const session = useAppShellStore.getState().session;
    if (session?.status !== 'authenticated' || session.userId !== owner)
      throw new FinancialPlanningError('not_found');
    if (!onlineManager.isOnline()) throw new FinancialPlanningError('offline_unavailable');
    const key = `archive:${kind}:${id}:${version}`;
    const result = kind === 'salary'
      ? await financialPlanningService.archiveSalaryProfile(id, version, key)
      : await financialPlanningService.setObligationStatus(id, version, 'archived', key);
    if (mounted.current && useAppShellStore.getState().session?.userId === owner) onArchived?.();
    return { value: id, affectedScopes: result.affectedScopes };
  }, { networkMode: 'always', retry: false });
  const label = translate(`planning.${kind}.archive`);
  const trigger = appearance === 'row' ? (
    <Pressable accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled: mutation.isPending }} disabled={mutation.isPending}
      onPress={() => setConfirming(true)} style={[styles.row, mutation.isPending && styles.busy]}>
      <DesignIcon name="archive" decorative color={theme.colors.status.danger} size="sm" />
      <StyledText style={[styles.rowLabel, { color: theme.colors.status.danger }]}>{label}</StyledText>
    </Pressable>
  ) : (
    <ActionButton label={label} variant="destructive" loading={mutation.isPending}
      onPress={() => setConfirming(true)} />
  );
  const close = () => setConfirming(false);
  const danger = theme.mode === 'dark' ? theme.colors.status.danger : colorTokens.financial.negative;
  const confirmation = (
    <View style={styles.confirmation}>
      <StyledText variant="subtitle" accessibilityRole="header">
        {translate(`planning.${kind}.archiveQuestion`)}
      </StyledText>
      <StyledText style={{ color: theme.colors.content.primary }}>
        {translate(`planning.${kind}.archiveEffect`)}
      </StyledText>
      <View style={styles.kept}>
        <DesignIcon name="checkCircle" decorative color={theme.colors.content.primary} size="sm" />
        <StyledText style={styles.keptText}>{translate(`planning.${kind}.archiveKept`)}</StyledText>
      </View>
      <View style={styles.actions}>
        <ActionButton size="large" label="coreFinance.cancel" variant="secondary"
          style={[styles.action, { borderColor: theme.colors.primary }]} onPress={close} />
        <ActionButton size="large" label={label} variant="destructive"
          style={[styles.action, { backgroundColor: danger, borderColor: danger }]}
          onPress={() => { close(); mutation.mutate(); }} />
      </View>
    </View>
  );
  return (
    <>
      {renderMenu ? (confirming ? confirmation : renderMenu(trigger)) : confirming ? (
        <AppSheet title={name} appearance="menu" visible onDismiss={close}>
          <ScrollView>{confirmation}</ScrollView>
        </AppSheet>
      ) : trigger}
      {mutation.isError && <StyledText accessibilityRole="alert">{translate('planning.archiveFailed')}</StyledText>}
    </>
  );
}

const styles = StyleSheet.create({
  confirmation: { gap: spacing.md, paddingBottom: spacing.sm },
  actions: { flexDirection: 'row', gap: spacing.md, flexWrap: 'wrap', marginTop: spacing.xs },
  action: { flexGrow: 1, flexBasis: 140, paddingHorizontal: spacing.sm },
  kept: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.xs },
  keptText: { flex: 1, fontWeight: '600' },
  row: { alignItems: 'center', flexDirection: 'row', gap: spacing.md, minHeight: 52 },
  rowLabel: { flex: 1, fontWeight: '600' },
  busy: { opacity: 0.6 }
});
