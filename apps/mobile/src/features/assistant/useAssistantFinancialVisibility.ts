import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { usePreferenceStore } from '@/state/preferences';

/** Only the separate confirmation screen uses local disclosure. Chat is always readable. */
export function useAssistantFinancialVisibility(key: string) {
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  useEffect(() => {
    setRevealedKey(null);
  }, [hideBalances, key]);
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') setRevealedKey(null);
    });
    return () => listener.remove();
  }, []);
  return {
    hidden: hideBalances && revealedKey !== key,
    reveal: () => setRevealedKey(key)
  };
}
