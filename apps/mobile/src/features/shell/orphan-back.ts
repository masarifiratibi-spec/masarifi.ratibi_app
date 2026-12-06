import { useEffect, useRef } from 'react';
import { BackHandler, Platform } from 'react-native';
import { router } from 'expo-router';

/**
 * Routes where an Android back press with nothing behind it should keep the
 * system default (leave the app): the entry/home roots and the signed-out
 * and onboarding flows, which own their own navigation.
 */
const exitRoots = new Set(['/', '/home', '/index']);
const ownFlowPrefixes = [
  '/security/unlock',
  '/app-update',
  '/welcome',
  '/auth-pending',
  '/legal',
  '/android-sms-permission',
  '/complete',
  '/ios-automation',
  '/ios-capture-options',
  '/profile-setup',
  '/tracking-demo',
  '/tracking-intro',
  '/tracking-keywords',
  '/tracking-preferences'
];

/**
 * A screen opened straight from a notification or link on a cold start is the
 * only entry in the stack, so the system back press would close the app.
 * Such orphan screens return to home instead.
 */
export function shouldReturnHomeOnBack(pathname: string): boolean {
  if (exitRoots.has(pathname)) return false;
  return !ownFlowPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function useOrphanBackToHome(pathname: string) {
  const current = useRef(pathname);
  current.current = pathname;
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    // Registered once at the root, before the navigator and any screen, so it
    // runs last: only when nothing else handled the back press.
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (router.canGoBack() || !shouldReturnHomeOnBack(current.current)) {
        return false;
      }
      router.replace('/(tabs)/home');
      return true;
    });
    return () => subscription.remove();
  }, []);
}
