import React from 'react';
import { View } from 'react-native';

import { UnavailableNotice } from '@/design-system/components/feedback/UnavailableNotice';
import { StyledText } from '@/components/StyledText';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { ActionButton } from '@/design-system/components/ActionButton';
import { usePreferenceStore } from '@/state/preferences';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';
import { useTheme } from '@/state/theme-context';
import { formatMinorAmount } from '@/utils/format-financial-value';
import { currentLocale, translate, type MessageKey } from '@/localization/i18n';
import { financialPlanningService } from '@/services/financial-planning-service';
import { usePlanningConflict, usePlanningMutation } from './financial-planning-queries';
import { PlanningScreen, PlanningState } from './PlanningScaffold';

export function PlanningConflictScreen({ conflictId = '' }: { conflictId?: string }) {
  const theme = useTheme();
  const id = typeof conflictId === 'string' ? conflictId.trim() : '';
  const query = usePlanningConflict(id);
  const resolve = usePlanningMutation((resolution: 'keep_local' | 'keep_later') =>
    financialPlanningService.resolveConflict(id, resolution)
  );

  if (!id) {
    return (
      <UnavailableNotice
        icon="calendar"
        title={translate('coreFinance.conflict.incomplete')}
        detail={translate('planning.conflict.detail')}
      />
    );
  }

  return (
    <PlanningScreen hideHeader titleKey="planning.conflict.title">
      {query.isLoading ? (
        <PlanningState state="loading" />
      ) : query.isError || !query.data ? (
        <PlanningState state="error" onRetry={() => void query.refetch()} />
      ) : (
        <>
          <SurfaceCard style={{ gap: 12 }}>
            <View style={{ gap: 4 }}>
              <StyledText accessibilityRole="header">{translate('planning.field.status')}</StyledText>
              <StyledText variant="subtitle">{translate(`planning.conflict.status.${query.data.status}` as MessageKey)}</StyledText>
            </View>
            <View style={{ gap: 4 }}>
              <StyledText>{translate('planning.conflict.record')}</StyledText>
              <StyledText selectable style={{ writingDirection: 'ltr' }}>
                {query.data.entityKind === 'budget'
                  ? query.data.entityId
                  : `${query.data.entityKind}: ${query.data.entityId}`}
              </StyledText>
            </View>
          </SurfaceCard>
          <ConflictVersion label="planning.conflict.local" snapshot={query.data.localSnapshot} />
          <ConflictVersion label="planning.conflict.later" snapshot={query.data.laterSnapshot} />
          {resolve.isError ? (
            <StyledText accessibilityRole="alert" style={{ color: theme.colors.status.danger }}>
              {translate('planning.conflict.status.failed')}
            </StyledText>
          ) : null}
          {query.data.status !== 'resolved' ? (
            <View style={{ gap: 12 }}>
              <ActionButton label={translate('planning.action.keepLocal')} loading={resolve.isPending} onPress={() => resolve.mutate('keep_local')} variant="secondary" />
              <ActionButton label={translate('planning.action.keepLater')} loading={resolve.isPending} onPress={() => resolve.mutate('keep_later')} variant="secondary" />
            </View>
          ) : null}
        </>
      )}
    </PlanningScreen>
  );
}

function ConflictVersion({ label, snapshot }: { label: MessageKey; snapshot: unknown }) {
  const theme = useTheme();
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed } = useSensitiveVisibility();
  const data = snapshot && typeof snapshot === 'object' ? snapshot as Record<string, unknown> : {};
  const { version, configuredExpenseLimitMinor: limit, currencyCode, id } = data;
  const validVersion = typeof version === 'number' && Number.isSafeInteger(version);
  const hasLimit = typeof limit === 'number' && Number.isSafeInteger(limit) &&
    typeof currencyCode === 'string' && /^[A-Z]{3}$/.test(currencyCode);
  return (
    <SurfaceCard style={{ gap: 8 }}>
      <StyledText accessibilityRole="header" variant="subtitle">{translate(label)}</StyledText>
      {validVersion && (
        <StyledText style={{ color: theme.colors.content.secondary }}>
          {translate('assistant.evidence.version')} {version}
        </StyledText>
      )}
      {hasLimit ? (
        <>
          <StyledText>{translate('planning.budget.expenseLimit')}</StyledText>
          <StyledText variant="subtitle">
            {hideBalances && !revealed
              ? translate('planning.state.hidden')
              : formatMinorAmount(limit, currencyCode, currentLocale())}
          </StyledText>
        </>
      ) : !validVersion ? (
        <StyledText selectable>
          {typeof id === 'string' ? id : translate('planning.conflict.valueUnavailable')}
        </StyledText>
      ) : null}
    </SurfaceCard>
  );
}
