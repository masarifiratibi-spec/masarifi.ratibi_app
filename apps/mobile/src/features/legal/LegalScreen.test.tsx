import React from 'react';
import { fireEvent } from '@testing-library/react-native';
import { changeLocale } from '@/localization/i18n';
import { renderWithProviders } from '@/test-utils/render';
import { getLegalDocument, legalCopy } from './legal-documents';
import { LegalScreen } from './LegalScreen';

it.each([
  ['ar', 'terms'],
  ['en', 'privacy']
] as const)('indexes each section of %s %s in reading order', (locale, document) => {
  changeLocale(locale);
  const view = renderWithProviders(<LegalScreen document={document} />);
  const content = getLegalDocument(locale, document);
  const index = view.getByRole('button', { name: legalCopy[locale].index });
  fireEvent.press(index);
  const options = view.getAllByRole('button', { name: /^\d+\. / });
  const numbered = content.sections.filter((section) => /^\d+\. /.test(section.title));
  expect(options).toHaveLength(numbered.length);
  options.forEach((option, i) => {
    expect(option).toHaveTextContent(numbered[i].title);
  });
  fireEvent.press(options[2]);
  expect(index).toHaveAccessibilityState({ expanded: false });
  expect(view.getByRole('header', { name: numbered[2].title })).toBeTruthy();
  const firstParagraph = view.getByLabelText(content.sections[0].paragraphs[0]);
  expect(firstParagraph.props.children).toContain('\u2066(Masarifi\u00a0&\u00a0Ratibi)\u2069');
});
