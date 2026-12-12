import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';

import { isDemoModeEnabled } from '@/config/demo-mode';
import {
  captureLiveClerkIdentity,
  captureLiveReadClerkIdentity
} from '@/services/live/auth-service';
import { HttpError, requestJson } from '@/services/live/http-client';
import { useAppShellStore } from '@/state/app-shell';

const photoResponse = z.object({
  photo: z
    .string()
    .max(350_000)
    .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/u)
    .nullable()
});

export const photoKey = (ownerId: string | null) =>
  ['settings', 'profile-photo', ownerId] as const;

export async function requestProfilePhoto(
  ownerId: string,
  options: {
    method: 'GET' | 'PUT' | 'DELETE';
    photo?: string;
    signal?: AbortSignal;
  }
) {
  const actor = await (options.method === 'GET'
    ? captureLiveReadClerkIdentity()
    : captureLiveClerkIdentity());
  if (
    actor.userId !== ownerId ||
    useAppShellStore.getState().session?.userId !== ownerId
  )
    throw new HttpError('session_expired', 401);
  const result = await requestJson('/api/v1/me/photo', photoResponse, {
    method: options.method,
    token: actor.token,
    recentAuth: 'manual',
    body: options.method === 'PUT' ? { photo: options.photo } : undefined,
    signal: options.signal
  });
  await actor.assertCurrent();
  return result.photo;
}

export function useProfilePhoto(enabled = true) {
  const owner = useAppShellStore((state) =>
    state.session?.status === 'authenticated' ? state.session.userId : null
  );
  const ownerId = isDemoModeEnabled() ? null : owner;
  const query = useQuery({
    queryKey: photoKey(ownerId),
    enabled: enabled && Boolean(ownerId),
    queryFn: ({ signal }) =>
      requestProfilePhoto(ownerId!, { method: 'GET', signal }),
    staleTime: 60_000,
    retry: false
  });
  return { ownerId, query };
}
