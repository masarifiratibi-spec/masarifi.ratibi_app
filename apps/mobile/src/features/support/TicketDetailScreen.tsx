import React, { useState } from 'react';
import { StyleSheet } from 'react-native';
import { router } from 'expo-router';

import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { FormField } from '@/design-system/components/forms/FormField';
import { StateView } from '@/design-system/components/feedback/StateView';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { StyledText } from '@/components/StyledText';
import { canRateTicket, type SupportTicket } from '@/domain/support';
import {
  useRateTicket,
  useReplyToTicket,
  useSupportTicket
} from './support-queries';
import { translateDynamic } from '@/localization/i18n';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { isFixtureModeEnabled } from '@/config/demo-mode';
import { hasReadableSnapshot } from '@/services/read-snapshot';
import { FinancialRefreshStatus } from '@/features/core-finance/FinancialRefreshStatus';
import { useAppShellStore } from '@/state/app-shell';
import { KeyboardAwareScrollView } from '@/design-system/components/KeyboardAwareScrollView';

export function TicketDetailScreen({ ticketId }: { ticketId: string }) {
  const theme = useTheme();
  const direction = usePreferenceStore((state) => state.direction);
  const ticket = useSupportTicket(ticketId);
  const reply = useReplyToTicket();
  const rate = useRateTicket();
  const ownerId = useAppShellStore((state) => state.session?.userId ?? null);
  const draftScope = JSON.stringify([ownerId, ticketId]);
  const [draft, setDraft] = useState(() => ({ scope: draftScope, body: '' }));
  const body = draft.scope === draftScope ? draft.body : '';

  const goBack = () =>
    router.canGoBack() ? router.back() : router.replace('/support');

  if (ticket.isLoading || !ticket.data || !hasReadableSnapshot(ticket)) {
    const loading = ticket.isLoading || ticket.isFetching;
    return (
      <KeyboardAwareScrollView
        contentContainerStyle={[
          styles.stack,
          { backgroundColor: theme.colors.surfaces.page }
        ]}
      >
        <AppBar
          title={translateDynamic('support.ticket.listTitle')}
          onBack={goBack}
          direction={direction}
        />
        <SurfaceCard>
          {loading ? (
            <StateView
              state="loading"
              title={translateDynamic('support.ticket.loading')}
            />
          ) : (
            <StateView
              state="error"
              title={translateDynamic('support.ticket.error')}
              actionLabel="support.ticket.refresh"
              onAction={() => void ticket.refetch({ cancelRefetch: false })}
            />
          )}
        </SurfaceCard>
      </KeyboardAwareScrollView>
    );
  }
  const canReply = ['open', 'waiting_user', 'waiting_support'].includes(
    ticket.data.status
  );

  return (
    <KeyboardAwareScrollView
      contentContainerStyle={[
        styles.stack,
        { backgroundColor: theme.colors.surfaces.page }
      ]}
    >
      <AppBar
        title={translateDynamic('support.ticket.detailTitle', {
          reference: ticket.data.reference
        })}
        onBack={goBack}
        direction={direction}
      />
      <SurfaceCard style={styles.card}>
        <FinancialRefreshStatus query={ticket} />
        <StyledText variant="subtitle">{ticket.data.reference}</StyledText>
        <StyledText>{ticket.data.subject}</StyledText>
        <StyledText>
          {translateDynamic(`support.ticket.status.${ticket.data.status}`)}
        </StyledText>
      </SurfaceCard>
      {ticket.data.messages.map(
        (message: SupportTicket['messages'][number]) => (
          <SurfaceCard key={message.id}>
            <StyledText>{message.body}</StyledText>
          </SurfaceCard>
        )
      )}
      {canReply ? (
        <>
          <FormField
            label="support.ticket.reply"
            value={body}
            onChangeText={(value) =>
              setDraft({ scope: draftScope, body: value })
            }
          />
          <ActionButton
            size="large"
            label="support.ticket.sendReply"
            loading={reply.isPending}
            disabled={!body.trim()}
            onPress={() =>
              reply.mutate({
                ticketId,
                input: { description: body },
                expectedVersion: ticket.data.version,
                operationId: `support-reply-${Date.now()}`
              })
            }
          />
        </>
      ) : (
        <StyledText>
          {translateDynamic('support.ticket.replyUnavailable')}
        </StyledText>
      )}
      {reply.isError || ticket.isError ? (
        <>
          {reply.isError ? (
            <StyledText>
              {translateDynamic('support.ticket.replyFailed')}
            </StyledText>
          ) : null}
          <ActionButton
            label="support.ticket.refresh"
            variant="secondary"
            onPress={() => {
              void ticket.refetch();
            }}
          />
        </>
      ) : null}
      {isFixtureModeEnabled() && canRateTicket(ticket.data.status) ? (
        <ActionButton
          size="large"
          label="support.ticket.rate.5"
          loading={rate.isPending}
          onPress={() =>
            rate.mutate({
              ticketId,
              rating: 5,
              expectedVersion: ticket.data.version,
              operationId: `support-rate-${Date.now()}`
            })
          }
        />
      ) : null}
    </KeyboardAwareScrollView>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 12,
    padding: 16,
    minHeight: '100%'
  },
  card: {
    gap: 8
  }
});
