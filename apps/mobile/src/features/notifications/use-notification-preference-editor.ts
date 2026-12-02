import { useCallback, useEffect, useRef, useState } from 'react';

import type { NotificationGroup } from '@/domain/notification-groups';
import { useAppShellStore } from '@/state/app-shell';
import type {
  NotificationCategory,
  NotificationPreferences,
  NotificationPreferencesInput
} from '@/domain/notifications';

import {
  useNotificationPreferences,
  useSaveNotificationPreferences
} from './notification-preferences-queries';

/** One switch on the screen: a group, an "other" category, or the email copy. */
export type PreferenceSwitch =
  | { kind: 'group'; key: NotificationGroup }
  | { kind: 'category'; key: NotificationCategory }
  | { kind: 'email' };

type Pending = ReadonlyMap<string, boolean>;

function currentEditorIdentity() {
  const state = useAppShellStore.getState();
  return JSON.stringify([
    state.session?.userId,
    state.session?.issuedAt,
    state.session?.status,
    state.logoutQuiescingOwnerId
  ]);
}

export const PREFERENCE_SAVE_DELAY_MS = 600;

export function switchId(target: PreferenceSwitch): string {
  return target.kind === 'email' ? 'email' : `${target.kind}:${target.key}`;
}

export function preferenceInput(
  data: NotificationPreferences
): NotificationPreferencesInput {
  const { version: _version, updatedAt: _updatedAt, ...input } = data;
  return input;
}

export function applyPendingSwitches(
  input: NotificationPreferencesInput,
  pending: Pending
): NotificationPreferencesInput {
  const next: NotificationPreferencesInput = {
    ...input,
    groupEnabled: { ...input.groupEnabled },
    categoryEnabled: { ...input.categoryEnabled }
  };
  for (const [id, enabled] of pending) {
    if (id === 'email') next.emailCopyEnabled = enabled;
    else if (id.startsWith('group:'))
      next.groupEnabled[id.slice(6) as NotificationGroup] = enabled;
    else if (id.startsWith('category:'))
      next.categoryEnabled[id.slice(9) as NotificationCategory] = enabled;
  }
  return next;
}

function withoutSent(current: Pending, sent: Pending): Map<string, boolean> {
  const next = new Map(current);
  for (const [id, enabled] of sent)
    if (next.get(id) === enabled) next.delete(id);
  return next;
}

function isConflict(error: unknown) {
  return (error as { code?: string } | null)?.code === 'conflict';
}

/**
 * Saves each switch as soon as it changes. Quick taps within the delay go out
 * as one request; requests never overlap. A version conflict re-reads the
 * server and applies the same switches once more. A failure reverts the
 * switches it carried and reports the last one so the screen can offer retry.
 */
export function useNotificationPreferenceEditor() {
  const preferences = useNotificationPreferences();
  const save = useSaveNotificationPreferences();
  const [pending, setPending] = useState<Pending>(new Map());
  const [failed, setFailed] = useState<{
    last: string;
    entries: Pending;
  } | null>(null);
  const pendingRef = useRef<Pending>(pending);
  const pendingIdentity = useRef(currentEditorIdentity());
  const dataRef = useRef(preferences.data);
  const refetchRef = useRef(preferences.refetch);
  const saveRef = useRef(save.mutateAsync);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef(false);
  const mounted = useRef(true);
  const scheduleRef = useRef<() => void>(() => undefined);
  dataRef.current = preferences.data;
  refetchRef.current = preferences.refetch;
  saveRef.current = save.mutateAsync;

  const updatePending = useCallback((next: Pending) => {
    pendingRef.current = next;
    if (mounted.current) setPending(next);
  }, []);

  const flush = useCallback(async (): Promise<void> => {
    timer.current = null;
    if (saving.current) return;
    if (pendingIdentity.current !== currentEditorIdentity()) {
      updatePending(new Map());
      return;
    }
    const sent = pendingRef.current;
    const sentIdentity = pendingIdentity.current;
    if (sent.size === 0) return;
    saving.current = true;
    try {
      let base = dataRef.current;
      for (let attempt = 0; ; attempt += 1) {
        if (sentIdentity !== currentEditorIdentity())
          throw new Error('session_changed');
        if (!base) throw new Error('unavailable');
        try {
          const saved = await saveRef.current({
            input: applyPendingSwitches(preferenceInput(base), sent),
            expectedVersion: base.version,
            operationId: `notification-preferences:${Date.now()}:${attempt}`
          });
          if (sentIdentity !== currentEditorIdentity())
            throw new Error('session_changed');
          dataRef.current = saved.value;
          break;
        } catch (error) {
          if (!isConflict(error) || attempt > 0) throw error;
          base = (await refetchRef.current()).data;
        }
      }
      if (pendingIdentity.current === sentIdentity)
        updatePending(withoutSent(pendingRef.current, sent));
    } catch {
      if (pendingIdentity.current !== sentIdentity) return;
      updatePending(withoutSent(pendingRef.current, sent));
      const last = [...sent.keys()].pop() ?? '';
      if (mounted.current && sentIdentity === currentEditorIdentity())
        setFailed({ last, entries: sent });
    } finally {
      saving.current = false;
      if (pendingRef.current.size > 0) scheduleRef.current();
    }
  }, [updatePending]);

  scheduleRef.current = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), PREFERENCE_SAVE_DELAY_MS);
  };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Leaving the screen still saves what the user already switched.
      if (timer.current) {
        clearTimeout(timer.current);
        void flush();
      }
    };
  }, [flush]);

  const toggle = useCallback(
    (target: PreferenceSwitch, enabled: boolean) => {
      setFailed(null);
      const next = new Map(pendingRef.current);
      if (pendingIdentity.current !== currentEditorIdentity()) next.clear();
      pendingIdentity.current = currentEditorIdentity();
      next.set(switchId(target), enabled);
      updatePending(next);
      scheduleRef.current();
    },
    [updatePending]
  );

  const retry = useCallback(() => {
    if (!failed) return;
    const next = new Map(pendingRef.current);
    for (const [id, enabled] of failed.entries) next.set(id, enabled);
    setFailed(null);
    updatePending(next);
    scheduleRef.current();
  }, [failed, updatePending]);

  const value = preferences.data
    ? applyPendingSwitches(preferenceInput(preferences.data), pending)
    : null;

  return {
    preferences,
    value,
    saving: pending.size > 0 || save.isPending,
    failedSwitch: failed?.last ?? null,
    toggle,
    retry,
    flushNow: flush
  };
}
