import type { EntryRouteInput } from './resolve-entry-route';
import { resolveEntryRoute } from './resolve-entry-route';

const deepLinkTargets = new Map([
  ['home', '/(tabs)/home'],
  ['transactions', '/(tabs)/transactions'],
  ['add', '/(tabs)/add'],
  ['reports', '/(tabs)/reports'],
  ['more', '/(tabs)/more'],
  ['accounts', '/accounts'],
  ['assistant', '/assistant'],
  ['tracking', '/tracking']
]);

export function resolveDeepLinkEntry(
  url: string,
  state: Omit<EntryRouteInput, 'pendingDestination'>
) {
  return resolveEntryRoute({
    ...state,
    pendingDestination: parseDeepLinkDestination(url)
  });
}

export function parseDeepLinkDestination(url: string): string | null {
  return classifyShellLink(url)?.destination ?? null;
}

// Only exact shell roots can be retained across authentication. Expo handles child routes.
export function classifyShellLink(
  url: string
): { destination: string | null } | null {
  try {
    const parsed = new URL(url);
    const path = (parsed.hostname + parsed.pathname).replace(/^\/|\/$/g, '');
    const destination = deepLinkTargets.get(path);
    if (destination && !parsed.search && !parsed.hash) return { destination };
    if (
      /^masarifi(?:-dev|-benchmark|-testing)?:$/.test(parsed.protocol) &&
      path.includes('/') &&
      path !== 'app/sso-callback'
    ) {
      return { destination: null };
    }
    return null;
  } catch {
    return null;
  }
}
