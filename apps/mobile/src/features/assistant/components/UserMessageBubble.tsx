import React from 'react';
import { View, StyleSheet, Text } from 'react-native';
import { layoutDirectionStyle, leadingTextStyle } from '@/design-system/direction';
import { StyledText } from '@/components/StyledText';
import { usePreferenceStore } from '@/state/preferences';
import { spacing } from '@/design-system/tokens';
import { useTheme } from '@/state/theme-context';
import { translateDynamic as t } from '@/localization/i18n';
import { ActionButton } from '@/design-system/components/ActionButton';
import { useAssistantFinancialVisibility } from '../useAssistantFinancialVisibility';

export interface UserMessageBubbleProps {
  message: string;
  timestamp?: string;
  testID?: string;
  status?: string;
}

export function UserMessageBubble({
  message,
  timestamp,
  status,
  testID = 'user-message-bubble'
}: UserMessageBubbleProps) {
  const { colors } = useTheme();
  const statusColors = status === 'failed' || status === 'cancelled'
    ? colors.iconBadges.danger
    : colors.iconBadges.warning;
  const direction = usePreferenceStore((state) => state.direction);
  const isRtl = direction === 'rtl';
  const { hidden, reveal, canHide, hide } = useAssistantFinancialVisibility(
    `${message}:${timestamp}`
  );

  return (
    <View
      testID={testID}
      style={[
        styles.row,
        {
          justifyContent: isRtl ? 'flex-start' : 'flex-end'
        }
      ]}
    >
      <View
        style={[
          styles.bubble,
          {
            backgroundColor: colors.surfaces.brandSubtle,
            borderColor: colors.borders.default
          },
          isRtl ? styles.bubbleRtl : styles.bubbleLtr
        ]}
      >
        <StyledText
          style={[
            styles.messageText,
            leadingTextStyle(direction),
            { color: colors.content.primary }
          ]}
        >
          {hidden ? '••••' : message}
        </StyledText>
        {hidden || canHide ? (
          <ActionButton
            label={hidden ? 'assistant.question.show' : 'assistant.question.hide'}
            variant="secondary"
            onPress={hidden ? reveal : hide}
          />
        ) : null}

        <View
          style={[
            styles.footer,
            { flexDirection: isRtl ? 'row-reverse' : 'row' }
          ]}
        >
          {timestamp && (
            <StyledText
              style={[styles.timestamp, { color: colors.content.secondary }]}
            >
              {timestamp}
            </StyledText>
          )}
          {status === undefined || status === 'completed' ? (
            <Text style={[styles.checkmarks, { color: colors.content.link }]}>
              ✓✓
            </Text>
          ) : status === 'queued' || status === 'processing' ? null : (
            <View style={[styles.status, { backgroundColor: statusColors.background }]}>
              <StyledText
                accessibilityLiveRegion="polite"
                style={[styles.timestamp, { color: statusColors.foreground, fontWeight: '600' }]}
              >
                {t(
                  `assistant.messageStatus.${status === 'failed' || status === 'cancelled' ? 'failed' : 'unknown'}`
                )}
              </StyledText>
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    ...layoutDirectionStyle('ltr'),
    flexDirection: 'row',
    marginVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    width: '100%'
  },
  bubble: {
    borderRadius: 22,
    borderWidth: 1,
    gap: 4,
    minWidth: '48%',
    maxWidth: '82%',
    flexShrink: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm
  },
  bubbleRtl: {
    borderTopLeftRadius: 4
  },
  bubbleLtr: {
    borderTopRightRadius: 4
  },
  messageText: {
    flexShrink: 0,
    alignSelf: 'stretch',
    fontSize: 16,
    fontWeight: '500',
    lineHeight: 24
  },
  footer: {
    alignItems: 'center',
    alignSelf: 'flex-end',
    flexWrap: 'wrap',
    ...layoutDirectionStyle('ltr'),
    gap: spacing.sm,
    marginTop: spacing.xs
  },
  status: {
    maxWidth: '100%',
    borderRadius: 8,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2
  },
  timestamp: {
    fontSize: 14,
    lineHeight: 22
  },
  checkmarks: {
    fontSize: 11,
    fontWeight: '700'
  }
});
