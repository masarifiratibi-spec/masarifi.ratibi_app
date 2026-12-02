import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  StyleSheet,
  View
} from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { StyledText } from '@/components/StyledText';
import { DesignIcon, type AppIconName } from '@/design-system/icons';
import { colorTokens, spacing } from '@/design-system/tokens';
import { translate } from '@/localization/i18n';
import {
  pickProfilePhoto,
  ProfilePhotoPickerError
} from '@/services/platform/profile-photo-picker';
import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import {
  photoKey,
  requestProfilePhoto,
  useProfilePhoto
} from './profile-photo';

export function PhotoAvatar({
  photo,
  initial,
  size
}: {
  photo?: string | null;
  initial: string;
  size: number;
}) {
  const dimensions = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View style={[styles.circle, dimensions]}>
      {photo ? (
        <Image
          accessibilityLabel={translate('settings.photo.title')}
          resizeMode="cover"
          source={{ uri: photo }}
          style={dimensions}
          testID="profile-photo-image"
        />
      ) : (
        <StyledText
          accessible={false}
          style={[styles.initial, { fontSize: size * 0.4 }]}
        >
          {initial}
        </StyledText>
      )}
    </View>
  );
}

export function ProfilePhotoEditor({ initial }: { initial: string }) {
  const { ownerId, query } = useProfilePhoto();
  return (
    <Editor
      key={ownerId ?? 'signed-out'}
      ownerId={ownerId}
      initial={initial}
      photo={query.isError ? undefined : query.data}
      readError={Boolean(ownerId && query.isError)}
      retry={() => {
        void query.refetch();
      }}
    />
  );
}

function Editor({
  ownerId,
  photo,
  initial,
  readError,
  retry
}: {
  ownerId: string | null;
  photo: string | null | undefined;
  initial: string;
  readError: boolean;
  retry(): void;
}) {
  const theme = useTheme();
  const direction = usePreferenceStore((s) => s.direction);
  const client = useQueryClient();
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const [error, setError] = useState('');
  const ready = !!ownerId && photo !== undefined && !busy;
  const edit = async (action: 'camera' | 'library' | 'delete') => {
    if (!ownerId || locked.current || !ready) return;
    locked.current = true;
    setBusy(true);
    setError('');
    setMenu(false);
    const key = photoKey(ownerId);
    try {
      const next = action === 'delete' ? null : await pickProfilePhoto(action);
      if (
        (!next && action !== 'delete') ||
        useAppShellStore.getState().session?.userId !== ownerId
      )
        return;
      const saved = await requestProfilePhoto(
        ownerId,
        next ? { method: 'PUT', photo: next } : { method: 'DELETE' }
      );
      await client.cancelQueries({ queryKey: key, exact: true });
      if (useAppShellStore.getState().session?.userId === ownerId)
        client.setQueryData(key, saved);
    } catch (cause) {
      setError(
        translate(
          cause instanceof ProfilePhotoPickerError &&
            cause.code === 'permission'
            ? 'settings.photo.permission'
            : 'settings.photo.failed'
        )
      );
      if (useAppShellStore.getState().session?.userId === ownerId)
        void client.invalidateQueries({ queryKey: key });
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  const remove = () =>
    Alert.alert(translate('settings.photo.removeConfirm'), undefined, [
      { text: translate('settings.photo.cancel'), style: 'cancel' },
      {
        text: translate('settings.photo.remove'),
        style: 'destructive',
        onPress: () => {
          void edit('delete');
        }
      }
    ]);
  const row = (
    label: string,
    icon: AppIconName,
    onPress: () => void,
    destructive = false
  ) => (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { direction, opacity: pressed ? 0.65 : 1 }
      ]}
    >
      <DesignIcon
        name={icon}
        decorative
        color={destructive ? theme.colors.status.danger : theme.colors.primary}
      />
      <StyledText
        style={{
          color: destructive
            ? theme.colors.status.danger
            : theme.colors.content.primary
        }}
      >
        {label}
      </StyledText>
    </Pressable>
  );
  return (
    <View style={styles.editor}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={translate('settings.photo.change')}
        accessibilityState={{ expanded: menu, disabled: !ready, busy }}
        disabled={!ready}
        onPress={() => {
          setError('');
          setMenu(!menu);
        }}
      >
        <PhotoAvatar initial={initial} photo={photo} size={80} />
        {ownerId ? (
          <View
            style={[
              styles.badge,
              {
                backgroundColor: theme.colors.primary,
                borderColor: theme.colors.surfaces.page
              }
            ]}
          >
            {busy ? (
              <ActivityIndicator
                size="small"
                color={theme.colors.textInverse}
              />
            ) : (
              <DesignIcon
                name="photoCamera"
                size="sm"
                decorative
                color={theme.colors.textInverse}
              />
            )}
          </View>
        ) : null}
      </Pressable>
      {readError ? (
        row(translate('settings.photo.retry'), 'refreshPhoto', retry)
      ) : !photo && !ownerId ? (
        <StyledText variant="caption">
          {translate('settings.profile.avatar.default')}
        </StyledText>
      ) : null}
      {menu && ready ? (
        <View
          style={[
            styles.menu,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border
            }
          ]}
        >
          {row(translate('settings.photo.capture'), 'photoCamera', () => {
            void edit('camera');
          })}
          {row(translate('settings.photo.library'), 'photoLibrary', () => {
            void edit('library');
          })}
          {photo
            ? row(translate('settings.photo.remove'), 'trash', remove, true)
            : null}
        </View>
      ) : null}
      {error ? (
        <StyledText
          accessibilityRole="alert"
          style={{ color: theme.colors.status.danger }}
        >
          {error}
        </StyledText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  editor: { alignSelf: 'stretch', alignItems: 'center', gap: spacing.sm },
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colorTokens.raw['103F37'],
    overflow: 'hidden'
  },
  initial: { color: colorTokens.raw['FFFFFF'], fontWeight: '700' },
  badge: {
    position: 'absolute',
    bottom: -2,
    end: -3,
    width: 31,
    height: 31,
    borderRadius: 16,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center'
  },
  menu: {
    alignSelf: 'stretch',
    borderRadius: 16,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderWidth: 1
  },
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xs
  }
});
