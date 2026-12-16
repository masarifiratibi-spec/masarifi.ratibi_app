import React, { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { ActionButton } from '@/design-system/components/ActionButton';
import { translate } from '@/localization/i18n';
import { useAppShellStore } from '@/state/app-shell';
import { usePreferenceStore } from '@/state/preferences';
import { useSensitiveVisibility } from '@/state/SensitiveVisibilityProvider';

// A local reveal must not reveal balances on other screens or survive a new record.
export function usePlanningAmountPrivacy(record: string | null) {
  const ownerId = useAppShellStore((state) => state.session?.userId);
  const identity = JSON.stringify([ownerId ?? null, record]);
  const hideBalances = usePreferenceStore((state) => state.hideBalances);
  const { revealed } = useSensitiveVisibility();
  const [visibleRecord, setVisibleRecord] = useState<string | null>(null);
  const privateEdit = Boolean(record) && hideBalances && !revealed;
  const masked = privateEdit && visibleRecord !== identity;

  useEffect(() => {
    setVisibleRecord(null);
    if (!privateEdit) return;
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') setVisibleRecord(null);
    });
    return () => listener.remove();
  }, [identity, privateEdit]);

  return {
    masked,
    conceal: () => setVisibleRecord(null),
    // Keep the actual value in form state only. Never put it in the masked native input.
    amountProps: (value: string, editable = true) => ({
      value: masked ? '••••' : value,
      editable: editable && !masked,
      accessibilityValue: masked ? { text: translate('planning.state.hidden') } : undefined
    }),
    toggle: privateEdit ? (
      <ActionButton
        variant="secondary"
        label={translate(
          masked
            ? 'coreFinance.accounts.statement.revealAmounts'
            : 'coreFinance.accounts.statement.hideAmounts'
        )}
        onPress={() => setVisibleRecord(masked ? identity : null)}
      />
    ) : null
  };
}
