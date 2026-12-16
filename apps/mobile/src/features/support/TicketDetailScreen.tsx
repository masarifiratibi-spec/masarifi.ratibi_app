import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';

import { ActionButton } from '@/design-system/components/ActionButton';
import { SurfaceCard } from '@/design-system/components/SurfaceCard';
import { FormField } from '@/design-system/components/forms/FormField';
import { AppIcon } from '@/design-system/icons';
import { UnavailableNotice } from '@/design-system/components/feedback/UnavailableNotice';
import { StateView } from '@/design-system/components/feedback/StateView';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { leadingTextStyle, layoutDirectionStyle } from '@/design-system/direction';
import { formatDateTime } from '@/utils/format-financial-value';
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
  const locale = usePreferenceStore((state) => state.locale);
  const timeZone = usePreferenceStore((state) => state.timeZone);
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
        <View style={styles.empty}>
          <SurfaceCard>
            {loading ? (
              <StateView
                state="loading"
                title={translateDynamic('support.ticket.loading')}
              />
            ) : (
              <View style={{ gap: 24, paddingVertical: 12 }}>
                <UnavailableNotice
                  title={translateDynamic('support.ticket.detailError')}
                  detail={translateDynamic('support.ticket.guidance')}
                />
                <ActionButton
                  emphasized
                  size="large"
                  icon={<AppIcon name="refreshPhoto" decorative color={theme.colors.textInverse} />}
                  label="support.ticket.refresh"
                  onPress={() => void ticket.refetch({ cancelRefetch: false })}
                />
              </View>
            )}
          </SurfaceCard>
        </View>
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
        variant="leading"
        title={translateDynamic('support.ticket.detailTitle', {
          reference: ticket.data.reference
        })}
        onBack={goBack}
        direction={direction}
      />
      <SurfaceCard style={styles.card}>
        <FinancialRefreshStatus query={ticket} />
        <StyledText variant="subtitle" style={leadingTextStyle(direction)}>
          {ticket.data.subject}
        </StyledText>
        <View style={[styles.meta, layoutDirectionStyle(direction)]}>
          <StyledText style={leadingTextStyle(direction)}>
            {translateDynamic(`support.ticket.status.${ticket.data.status}`)}
          </StyledText>
          <StyledText variant="caption" style={[styles.reference, { color: theme.colors.content.secondary }]}>
            {ticket.data.reference}
          </StyledText>
        </View>
      </SurfaceCard>
      {ticket.data.messages.map(
        (message: SupportTicket['messages'][number]) => (
          <SurfaceCard
            key={message.id}
            style={[styles.card, message.author === 'support' && {
              backgroundColor: theme.colors.surfaces.brandSubtle,
              borderColor: theme.colors.iconBadges.primary.border
            }]}
          >
            <View style={[styles.meta, layoutDirectionStyle(direction)]}>
              <StyledText
                variant="subtitle"
                style={[leadingTextStyle(direction), {
                  color: message.author === 'support' ? theme.colors.content.link : theme.colors.content.primary
                }]}
              >
                {translateDynamic(`support.ticket.author.${message.author}`)}
              </StyledText>
              {Number.isFinite(new Date(message.createdAt).getTime()) ? (
                <StyledText variant="caption" style={[styles.time, leadingTextStyle(direction), { color: theme.colors.content.secondary }]}>
                  {formatDateTime(message.createdAt, locale, timeZone)}
                </StyledText>
              ) : null}
            </View>
            <StyledText style={[styles.body, leadingTextStyle(direction)]}>
              {message.body}
            </StyledText>
          </SurfaceCard>
        )
      )}
      {reply.isError ? (
        <StyledText
          accessibilityRole="alert"
          style={[styles.body, leadingTextStyle(direction), { color: theme.colors.status.danger }]}
        >
          {translateDynamic('support.ticket.replyFailed')}
        </StyledText>
      ) : null}
      {canReply ? (
        <>
          <FormField
            label="support.ticket.reply"
            multiline
            textAlignVertical="top"
            style={[styles.reply, leadingTextStyle(direction)]}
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
        <StyledText style={[styles.body, leadingTextStyle(direction), { color: theme.colors.content.secondary }]}>
          {translateDynamic('support.ticket.replyUnavailable')}
        </StyledText>
      )}
      {reply.isError || ticket.isError ? (
        <>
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
  empty: { flexGrow: 1, justifyContent: 'center', paddingBottom: 48 },
  stack: {
    gap: 12,
    padding: 16,
    paddingBottom: 32,
    minHeight: '100%'
  },
  meta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8
  },
  reference: { writingDirection: 'ltr', flexShrink: 1, fontSize: 14, lineHeight: 22 },
  time: { fontSize: 14, lineHeight: 22, flexShrink: 1 },
  body: { lineHeight: 26 },
  reply: { minHeight: 104, maxHeight: 208, paddingVertical: 12, lineHeight: 24 },
  card: {
    gap: 12
  }
});
