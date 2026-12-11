import { useCallback, useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import { router } from 'expo-router';
import { useNavigation, usePreventRemove } from '@react-navigation/native';

type Copy = {
  title: string;
  message: string;
  keep: string;
  discard: string;
};

export function useDraftNavigationGuard({
  dirty,
  discard,
  copy,
  close = () => router.back()
}: {
  dirty: boolean;
  discard: () => void | Promise<void>;
  copy: Copy;
  close?: () => void;
}) {
  const navigation = useNavigation();
  const saved = useRef(false);
  // A retained tab may start another draft without mounting a new guard.
  useEffect(() => {
    if (!dirty) saved.current = false;
  }, [dirty]);
  const confirm = useCallback(
    (leave: () => void) => {
      if (!dirty || saved.current) {
        leave();
        return;
      }
      Alert.alert(copy.title, copy.message, [
        { text: copy.keep, style: 'cancel' },
        {
          text: copy.discard,
          style: 'destructive',
          onPress: () =>
            void Promise.resolve().then(discard).then(() => {
              saved.current = true;
              leave();
            }).catch(() => undefined)
        }
      ]);
    },
    [copy, dirty, discard]
  );

  usePreventRemove(dirty, ({ data }) =>
    confirm(() => navigation.dispatch(data.action))
  );

  return {
    requestClose: useCallback(() => confirm(close), [close, confirm]),
    leaveAfterSave: useCallback((leave: () => void) => {
      saved.current = true;
      leave();
    }, [])
  };
}
