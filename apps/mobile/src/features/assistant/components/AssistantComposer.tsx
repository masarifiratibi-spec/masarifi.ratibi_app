import React, { useRef, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { StyledText } from '@/components/StyledText';
import { spacing } from '@/design-system/tokens';
import { AssistantAskCard } from './AssistantAskCard';
import { useAssistantDraft } from '../useAssistantDraft';
import { AssistantDraftStatus } from '../AssistantDraftStatus';

export interface AssistantComposerProps {
  /** True acknowledges a successful send; false preserves the question for recovery. */
  onSendMessage: (message: string) => Promise<boolean>;
  loading?: boolean;
  conversationId?: string;
  creationId?: string;
}

export function AssistantComposer({
  onSendMessage,
  conversationId,
  creationId,
  loading = false
}: AssistantComposerProps) {
  const draft = useAssistantDraft(
    conversationId ? `conversation:${conversationId}` : 'landing',
    '',
    creationId
  );
  const text = draft.text;
  const [submitting, setSubmitting] = useState(false);
  const sending = useRef(false);
  const draftRevision = useRef(0);
  const [failed, setFailed] = useState(false);

  const handleSend = async () => {
    const trimmed = text.trim();
    if (!trimmed || loading || draft.loading || sending.current) return;
    const sentRevision = draft.revision;
    const sentEdit = draftRevision.current;
    sending.current = true;
    setFailed(false);
    setSubmitting(true);
    try {
      const accepted = await onSendMessage(trimmed);
      if (accepted && draftRevision.current === sentEdit)
        await draft.discard(sentRevision).catch(() => undefined);
    } catch {
      setFailed(true);
    } finally {
      sending.current = false;
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.dock}>
      <AssistantDraftStatus draft={draft} />
      {failed && (
        <StyledText accessibilityRole="alert">assistant.state.error</StyledText>
      )}
      <AssistantAskCard
        conversation
        text={text}
        onChangeText={(value) => {
          draftRevision.current += 1;
          draft.change(value);
        }}
        loading={loading || submitting || draft.loading}
        editable={!draft.loading}
        onAskQuestion={handleSend}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  dock: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md
  }
});
