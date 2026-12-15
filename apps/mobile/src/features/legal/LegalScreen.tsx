import React from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { StyledText } from '@/components/StyledText';
import { translate } from '@/localization/i18n';
import { ActionButton } from '@/design-system/components/ActionButton';
import { AppBar } from '@/design-system/components/navigation/AppNavigation';
import { usePreferenceStore } from '@/state/preferences';
import { useTheme } from '@/state/theme-context';
import { LegalDocumentLinks } from './LegalDocumentLinks';
import {
  getLegalDocument,
  type LegalDocumentKind
} from './legal-documents';

export function LegalScreen({ document }: { document: LegalDocumentKind }) {
  const locale = usePreferenceStore((state) => state.locale);
  const direction = usePreferenceStore((state) => state.direction);
  const theme = useTheme();
  const back = () => router.canGoBack() ? router.back() : router.replace('/');
  const content = getLegalDocument(locale, document);
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.surfaces.page }}>
      <AppBar
        title={content.title}
        direction={direction}
        onBack={back}
      />
      <ScrollView
        key={`${locale}:${document}`}
        style={{ flex: 1 }}
        contentContainerStyle={{
          gap: theme.spacing.md,
          padding: theme.spacing.md
        }}
      >
        <LegalDocumentLinks active={document} />
        <View
          testID="legal-document-body"
          style={{ gap: theme.spacing.md, direction }}
        >
          {content.sections.map((section) => (
            <View key={section.id} style={{ gap: theme.spacing.sm }}>
              <StyledText variant="subtitle" accessibilityRole="header">
                {section.title}
              </StyledText>
              {section.paragraphs.map((paragraph, index) => (
                <StyledText key={index} style={{lineHeight: 26}}>
                  {paragraph.split(/([\w.+-]+@[\w.-]+\.[a-zA-Z]+)/g).map((part, i) =>
                    i % 2 ? '\n\u2066' + part + '\u2069' : part
                  )}
                </StyledText>
              ))}
            </View>
          ))}
        </View>
        <ActionButton variant="secondary" label={translate('appShell.navigation.close')} onPress={back} />
      </ScrollView>
    </View>
  );
}
