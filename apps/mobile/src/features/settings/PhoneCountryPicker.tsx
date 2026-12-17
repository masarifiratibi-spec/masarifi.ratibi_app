import React, { useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlatList, Modal, Pressable, StyleSheet } from 'react-native';
import {
  getCountries,
  getCountryCallingCode,
  type CountryCode
} from 'libphonenumber-js/min';

import { StyledText } from '@/components/StyledText';
import {
  NoSearchMatches,
  PickerHeading,
  PickerSearch
} from '@/design-system/components/forms/PickerSearch';
import { DesignIcon } from '@/design-system/icons';
import { translateDynamic as t } from '@/localization/i18n';
import { normalizeLocalizedNumber } from '@/domain/localized-number';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import names from './phone-country-names.json';

function CountryFlag({ code }: { code: CountryCode }) {
  // Regional indicator pairs use the ISO country code, even for shared calling codes.
  const flag = String.fromCodePoint(
    ...Array.from(code, (letter) => 0x1f1e6 + letter.charCodeAt(0) - 65)
  );
  return (
    <StyledText accessible={false} allowFontScaling={false} style={styles.flag}>
      {flag}
    </StyledText>
  );
}

export function PhoneCountryPicker({
  country,
  onSelect
}: {
  country: CountryCode;
  onSelect(country: CountryCode): void;
}) {
  const theme = useTheme();
  const locale = usePreferenceStore((state) => state.locale);
  const direction = usePreferenceStore((state) => state.direction);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const countryName = (code: CountryCode) =>
    names[code][locale === 'ar' ? 0 : 1];
  const label = (code: CountryCode) =>
    countryName(code) +
    '  ' +
    '\u2066+' +
    getCountryCallingCode(code) +
    '\u2069';
  const term = normalizeLocalizedNumber(search).toLowerCase();
  const countries = !open
    ? []
    : getCountries()
        .filter((code) =>
          [...names[code], code, '+' + getCountryCallingCode(code)].some(
            (value) => value.toLowerCase().includes(term)
          )
        )
        .sort((a, b) => countryName(a).localeCompare(countryName(b), locale));
  return (
    <>
      <StyledText>{t('appShell.auth.phone.countryCode')}</StyledText>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('appShell.auth.phone.countryCode')}
        accessibilityValue={{ text: '+' + getCountryCallingCode(country) }}
        accessibilityHint={countryName(country)}
        onPress={() => {
          setSearch('');
          setOpen(true);
        }}
        style={[styles.row, styles.selector, { direction, borderColor: theme.colors.border, backgroundColor: theme.colors.surfaces.inset }]}
      >
        <CountryFlag code={country} />
        <StyledText style={styles.label}>{label(country)}</StyledText>
        <DesignIcon
          name="chevronDown"
          size="sm"
          color={theme.colors.textSecondary}
          decorative
        />
      </Pressable>
      {open && (
        <Modal
          visible
          animationType="slide"
          onRequestClose={() => setOpen(false)}
        >
          <SafeAreaView
            style={[
              styles.panel,
              { backgroundColor: theme.colors.surface, direction }
            ]}
            accessibilityViewIsModal
          >
            <PickerHeading
              title={t('appShell.auth.phone.countryCode')}
              onClose={() => setOpen(false)}
            />
            <PickerSearch
              label={t('common.search')}
              placeholder={t('appShell.auth.phone.searchCountry')}
              value={search}
              onChangeText={setSearch}
            />
            <FlatList
              data={countries}
              ListEmptyComponent={<NoSearchMatches />}
              keyExtractor={(code) => code}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={label(item)}
                  accessibilityState={{ selected: item === country }}
                  onPress={() => {
                    onSelect(item);
                    setOpen(false);
                  }}
                  style={({ pressed }) => [
                    styles.row,
                    {
                      direction,
                      borderColor: theme.colors.borders.subtle,
                      backgroundColor:
                        item === country || pressed
                          ? theme.colors.surfaces.brandSubtle
                          : theme.colors.surface
                    }
                  ]}
                >
                  <CountryFlag code={item} />
                  <StyledText style={styles.label}>{countryName(item)}</StyledText>
                  {item === country && (
                    <DesignIcon
                      name="check"
                      size="sm"
                      color={theme.colors.primary}
                      decorative
                    />
                  )}
                  <StyledText style={[styles.code, { color: theme.colors.primary }]}>
                    {`+${getCountryCallingCode(item)}`}
                  </StyledText>
                </Pressable>
              )}
            />
          </SafeAreaView>
        </Modal>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  panel: { flex: 1, padding: 16, gap: 12 },
  selector: { borderWidth: 1, borderBottomWidth: 1, borderRadius: 12 },
  flag: {
    width: 30,
    fontSize: 22,
    lineHeight: 28,
    textAlign: 'center',
    writingDirection: 'ltr',
    includeFontPadding: false
  },
  label: { flex: 1, lineHeight: 24, fontVariant: ['tabular-nums'] },
  code: { direction: 'ltr', writingDirection: 'ltr', fontVariant: ['tabular-nums'], fontWeight: '600' },
  row: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth
  }
});
