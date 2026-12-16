import React from 'react';
import { ScrollView } from 'react-native';

import { useTheme } from '@/state/theme-context';
import { StyledText } from '@/components/StyledText';
import { ActionButton } from '@/design-system/components/ActionButton';
import type { NotificationActionKind } from '@/domain/notifications';
import { phoneNotificationService } from '@/services/platform/phone-notification-service';

export function NativeNotificationValidationScreen() {
  const theme = useTheme();
  const [status, setStatus] = React.useState('notifications.validation.ready');

  async function present(action: NotificationActionKind, expired = false) {
    setStatus('notifications.validation.presenting');
    const createdAt = Date.now();
    const id = `native-validation-${action}-${expired ? 'expired' : 'active'}-${createdAt}`;
    try {
      await phoneNotificationService.registerCategories();
      const result = await phoneNotificationService.presentLocal({
        notificationId: id,
        title: 'Masarifi validation',
        body: 'Open the requested validation action.',
        categoryId: 'financial-change'
      });
      setStatus(result.status === 'presented' ? 'notifications.validation.presented' : 'notifications.validation.failed');
    } catch {
      setStatus('notifications.validation.failed');
    }
  }

  return (
    <ScrollView style={{ backgroundColor: theme.colors.surfaces.page }} contentContainerStyle={{ gap: 16, padding: 16, paddingBottom: 32 }}>
      <StyledText variant="title" accessibilityRole="header">notifications.validation.title</StyledText>
      <StyledText accessibilityLiveRegion="polite" style={{ lineHeight: 24 }}>{status}</StyledText>
      <ActionButton label="notifications.validation.view" onPress={() => void present('view')} />
      <ActionButton variant="secondary" label="notifications.validation.edit" onPress={() => void present('edit')} />
      <ActionButton variant="secondary" label="notifications.validation.undo" onPress={() => void present('undo')} />
      <ActionButton variant="quiet" label="notifications.validation.expired" onPress={() => void present('undo', true)} />
    </ScrollView>
  );
}
