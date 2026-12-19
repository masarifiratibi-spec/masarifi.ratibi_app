import React from 'react';
import { View, StyleSheet, Text } from 'react-native';
import { AssistantBotAvatar } from './AssistantBotAvatar';
import { useTheme } from '@/state/theme-context';
import { layoutDirectionStyle, leadingTextStyle } from '@/design-system/direction';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import {
  currentLocale,
  translate,
  translateDynamic
} from '@/localization/i18n';
import { fontFamilyForLocale } from '@/design-system/typography';
import { usePreferenceStore } from '@/state/preferences';
import { spacing } from '@/design-system/tokens';
import type { AssistantResponse } from '@/domain/assistant';
import { colorTokens } from '@/design-system/tokens';
import { useAssistantFinancialVisibility } from '../useAssistantFinancialVisibility';

export interface AssistantMessageBubbleProps {
  response: AssistantResponse;
  conversationId?: string;
  onReviewAction?: (previewId: string) => void;
  renderAction?: (previewId: string, fallback: React.ReactNode) => React.ReactNode;
  onViewReport?: () => void;
  timestamp?: string;
  testID?: string;
}

export function AssistantMessageBubble({
  response,
  conversationId: _conversationId,
  onReviewAction,
  renderAction,
  onViewReport,
  timestamp,
  testID = 'assistant-message-bubble'
}: AssistantMessageBubbleProps) {
  const direction = usePreferenceStore((state) => state.direction);
  const isRtl = direction === 'rtl';
  const { hidden, reveal, canHide, hide } = useAssistantFinancialVisibility(response.id);
  const { colors, typography } = useTheme();
  const inlineActions = Boolean(renderAction && response.proposedActionIds?.length);
  const numberParts = (text: string, prefix: string) =>
    text
      .split(/([+\-−]?\p{N}+(?:[.,٫٬]\p{N}+)*(?:[%٪])?)/gu)
      .map((part, index) =>
        index % 2 === 1 ? (
          <Text
            key={`${prefix}-${index}`}
            style={{
              fontSize: typography.subtitle.fontSize,
              fontWeight: '600',
              fontFamily: fontFamilyForLocale(currentLocale(), 600),
              fontVariant: ['tabular-nums']
            }}
          >
            {part}
          </Text>
        ) : (
          part
        )
      );

  const textBlocks = (response.blocks ?? []).map((block, index) => (
    <View
      key={`${response.id}-block-${index}`}
      style={[
        styles.block,
        index > 0 && [styles.nextBlock, { borderTopColor: colors.borders.subtle }]
      ]}
    >
      {block.label && response.blocks.length > 1 && (
        <StyledText
          variant="subtitle"
          style={[styles.blockLabel, leadingTextStyle(direction), { color: colors.content.link }]}
        >
          {translate(`assistant.label.${block.label}`)}
        </StyledText>
      )}
      <StyledText
        style={[
          styles.answer,
          leadingTextStyle(direction),
          { color: colors.content.primary }
        ]}
      >
        {hidden
          ? '••••'
          : translateDynamic(block.key, block.values)
              .replace(/\uFFFC/gu, '')
              .split(/(\*\*[^*\r\n]+\*\*)/g)
              .map((part, partIndex) =>
                partIndex % 2 === 1 ? (
                  <Text
                    key={partIndex}
                    style={{
                      fontWeight: '700',
                      fontFamily: fontFamilyForLocale(currentLocale(), 700)
                    }}
                  >
                    {numberParts(part.slice(2, -2), `${index}-${partIndex}`)}
                  </Text>
                ) : (
                  numberParts(part, `${index}-${partIndex}`)
                )
              )}
      </StyledText>
    </View>
  ));

  return (
    <View
      testID={testID}
      style={[
        styles.row,
        {
          flexDirection: isRtl ? 'row-reverse' : 'row'
        }
      ]}
    >
      {/* Bot Avatar */}
      <AssistantBotAvatar
        size={34}
        testID="assistant-message-avatar"
        style={styles.avatar}
      />

      {/* Bubble Card */}
      <View
        style={[
          styles.bubble,
          {
            backgroundColor: colors.surfaces.card,
            borderColor: colors.borders.default
          },
          isRtl ? styles.bubbleRtl : styles.bubbleLtr
        ]}
      >
        {/* Response Blocks */}
        {!inlineActions ? textBlocks : null}

        {/* Evidence Report Link */}
        {response.snapshot?.reportReference && onViewReport && !hidden && (
          <ActionButton
            label={translate('assistant.evidence.report')}
            variant="secondary"
            onPress={onViewReport}
          />
        )}

        {(hidden || canHide) && !inlineActions ? (
          <ActionButton
            label={hidden ? 'assistant.action.revealFinancial' : 'assistant.answer.hide'}
            variant="secondary"
            onPress={hidden ? reveal : hide}
          />
        ) : null}

        {/* Proposed Actions */}
        {(response.proposedActionIds ?? []).map((previewId) => renderAction ? <React.Fragment key={previewId}>{renderAction(previewId, textBlocks)}</React.Fragment> : (
          <ActionButton
            key={previewId}
            label={translate('assistant.proposal.review')}
            variant="primary"
            onPress={() => onReviewAction?.(previewId)}
          />
        ))}

        {/* Limitations Notice */}
        {!inlineActions && (response.limitations ?? []).map((item) => (
          <StyledText key={item} style={[styles.limitationText, leadingTextStyle(direction), { color: colors.content.secondary }]}>
            {item === 'review_required_excluded'
              ? translate('assistant.limitation.reviewExcluded')
              : translateDynamic(`assistant.limitation.${item}`) ===
                  `assistant.limitation.${item}`
                ? translateDynamic('assistant.limitation.data_incomplete')
                : translateDynamic(`assistant.limitation.${item}`)}
          </StyledText>
        ))}

        {timestamp ? <StyledText style={[styles.timestamp, leadingTextStyle(direction), { color: colors.content.secondary }]}>{timestamp}</StyledText> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'flex-start',
    ...layoutDirectionStyle('ltr'),
    gap: spacing.sm,
    marginVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    width: '100%'
  },
  avatar: {
    marginTop: 4
  },
  bubble: {
    borderRadius: 22,
    borderWidth: 1,
    flex: 1,
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    shadowColor: colorTokens.raw['103F37'],
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1
  },
  bubbleRtl: {
    borderTopRightRadius: 4
  },
  bubbleLtr: {
    borderTopLeftRadius: 4
  },
  block: {
    gap: spacing.xs
  },
  nextBlock: {
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth
  },
  blockLabel: {
    fontSize: 14,
    lineHeight: 22
  },
  answer: {
    lineHeight: 27
  },
  limitationText: {
    fontSize: 13,
    lineHeight: 22
  },
  timestamp: {
    fontSize: 12,
    lineHeight: 18
  }
});
