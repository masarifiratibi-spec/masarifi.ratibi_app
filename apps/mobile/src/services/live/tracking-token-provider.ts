import { TrackingError } from '@/services/contracts/automatic-tracking-service';

export type TokenProvider = (readOnly?: boolean) => Promise<string>;
let tokenProvider: TokenProvider = () =>
  Promise.reject(new TrackingError('permission_required'));

export function configureAutomaticTrackingTokenProvider(
  provider: TokenProvider
): void {
  tokenProvider = provider;
}

// Resolve at request time: the auth bridge can be registered after service creation.
export const requestTrackingToken: TokenProvider = readOnly =>
  tokenProvider(readOnly);
