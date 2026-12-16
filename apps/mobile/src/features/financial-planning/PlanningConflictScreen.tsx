import React from 'react';
import { View } from 'react-native';

import { StyledText } from '@/components/StyledText';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { ActionButton } from '@/design-system/components/ActionButton';
import { translate, type MessageKey } from '@/localization/i18n';
import { financialPlanningService } from '@/services/financial-planning-service';
import { usePlanningConflict, usePlanningMutation } from './financial-planning-queries';
import { PlanningMetric, PlanningScreen, PlanningState } from './PlanningScaffold';

export function PlanningConflictScreen({ conflictId = '' }: { conflictId?: string }) {
  const query = usePlanningConflict(conflictId);
  const resolve = usePlanningMutation((resolution: 'keep_local' | 'keep_later') =>
    financialPlanningService.resolveConflict(conflictId, resolution)
  );

  return (
    <PlanningScreen hideHeader titleKey="planning.conflict.title">
      {!conflictId ? (
        <PlanningState state="empty" />
      ) : query.isLoading ? (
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
                {`${query.data.entityKind}: ${query.data.entityId}`}
              </StyledText>
            </View>
          </SurfaceCard>
          <PlanningMetric labelKey="planning.conflict.local" value={safeConflictValue(query.data.localSnapshot)} />
          <PlanningMetric labelKey="planning.conflict.later" value={safeConflictValue(query.data.laterSnapshot)} />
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

function safeConflictValue(value: unknown): string {
  if (value && typeof value === 'object' && 'id' in value) {
    return String((value as { id: unknown }).id);
  }
  return translate('planning.conflict.valueUnavailable');
}
