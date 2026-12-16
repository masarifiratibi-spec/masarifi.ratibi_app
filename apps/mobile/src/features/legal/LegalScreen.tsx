import React, { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';
import { StyledText } from '@/components/StyledText';
import { translate } from '@/localization/i18n';
import { ActionButton } from '@/design-system/components/ActionButton';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { AppSheet } from '@/design-system/components/overlays/AppSheet';
import { leadingTextStyle } from '@/design-system/direction';
import { minTouchTarget, radius, spacing } from '@/design-system/tokens';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { LegalDocumentLinks } from './LegalDocumentLinks';
import { getLegalDocument, legalCopy, type LegalDocumentKind } from './legal-documents';

function formatContact(paragraph: string) {
  // A standalone address has no trailing punctuation. The accessible paragraph stays verbatim.
  const withBrand = paragraph.replace(
    /\(Masarifi & Ratibi\)/g,
    '\u2066(Masarifi\u00a0&\u00a0Ratibi)\u2069'
  );
  return withBrand.replace(/([\w.+-]+@[\w.-]+\.[a-zA-Z]+)(\.$)?/g,
    (_, address, end) => (end ? '\n' : '') + '\u2066' + address + '\u2069'
  );
}

export function LegalScreen({ document }: { document: LegalDocumentKind }) {
  const locale = usePreferenceStore((state) => state.locale);
  const direction = usePreferenceStore((state) => state.direction);
  const reducedMotion = usePreferenceStore((state) => state.reducedMotion);
  const { colors } = useTheme();
  const back = () => router.canGoBack() ? router.back() : router.replace('/');
  const content = getLegalDocument(locale, document);
  const { width, fontScale } = useWindowDimensions();
  const indexLabel = legalCopy[locale].index;
  const [indexOpen, setIndexOpen] = useState(false);
  const reader = useRef<ScrollView>(null);
  const bodyTop = useRef(0);
  const sectionTops = useRef(new Map<string, number>());
  const leading = leadingTextStyle(direction);

  function jumpTo(id: string) {
    const offset = sectionTops.current.get(id);
    setIndexOpen(false);
    if (offset !== undefined) {
      reader.current?.scrollTo({
        y: Math.max(0, bodyTop.current + offset - spacing.md),
        animated: !reducedMotion
      });
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaces.page }}>
      <AppBar
        title={content.title}
        direction={direction}
        onBack={back}
        trailingAction={
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: indexOpen }}
            onPress={() => setIndexOpen(true)}
            accessibilityLabel={indexLabel}
            style={[styles.indexButton, { direction, backgroundColor: colors.surfaces.brandSubtle }]}
          >
            {width >= 360 * fontScale ? (
              <View accessible={false} style={{ gap: spacing.xs }}>
                {[0, 1, 2].map((line) => (
                  <View key={line} style={styles.listLine}>
                    <View style={{ width: 3, backgroundColor: colors.primary }} />
                    <View style={{ width: 12, backgroundColor: colors.primary }} />
                  </View>
                ))}
              </View>
            ) : null}
            <StyledText
              style={{ color: colors.primary, fontWeight: '700', fontSize: 14, flexShrink: 1 }}
            >
              {indexLabel}
            </StyledText>
          </Pressable>
        }
      />
      <ScrollView
        ref={reader}
        key={`${locale}:${document}`}
        style={{ flex: 1 }}
        contentContainerStyle={styles.page}
      >
        <LegalDocumentLinks active={document} />
        <View
          testID="legal-document-body"
          style={{ gap: spacing.xl, direction }}
          onLayout={({ nativeEvent }) => { bodyTop.current = nativeEvent.layout.y; }}
        >
          {content.sections.map((section, index) => (
            <View
              key={section.id}
              onLayout={({ nativeEvent }) => {
                sectionTops.current.set(section.id, nativeEvent.layout.y);
              }}
              style={[
                styles.section,
                index > 0 && [styles.divider, { borderTopColor: colors.border }]
              ]}
            >
              <StyledText
                variant="subtitle"
                accessibilityRole="header"
                style={[leading, { color: colors.primary, fontSize: 18, lineHeight: 30 }]}
              >
                {section.title}
              </StyledText>
              {section.paragraphs.map((paragraph, i) => (
                <StyledText
                  key={i}
                  selectable
                  accessibilityLabel={paragraph}
                  style={[leading, { fontSize: 16, lineHeight: locale === 'ar' ? 30 : 25 }]}
                >
                  {formatContact(paragraph)}
                </StyledText>
              ))}
            </View>
          ))}
        </View>
        <ActionButton variant="secondary" label={translate('appShell.navigation.close')} onPress={back} />
      </ScrollView>
      <AppSheet title={indexLabel} visible={indexOpen} onDismiss={() => setIndexOpen(false)}>
        <ScrollView>
          {content.sections.map((section) => (
            <Pressable
              key={section.id}
              accessibilityRole="button"
              onPress={() => jumpTo(section.id)}
              style={[styles.indexItem, { borderBottomColor: colors.border }]}
            >
              <StyledText style={[leading, { fontSize: 16, lineHeight: 27 }]}>{section.title}</StyledText>
            </Pressable>
          ))}
        </ScrollView>
      </AppSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  page: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 680,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
    gap: spacing.xl
  },
  section: { gap: spacing.lg },
  divider: { borderTopWidth: 1, paddingTop: spacing.lg },
  listLine: { flexDirection: 'row', gap: 3, height: 2 },
  indexButton: {
    flexDirection: 'row',
    maxWidth: '34%',
    borderRadius: radius.sm,
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    marginHorizontal: spacing.sm,
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    justifyContent: 'center',
    alignItems: 'center'
  },
  indexItem: {
    minHeight: minTouchTarget,
    justifyContent: 'center',
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth
  }
});
