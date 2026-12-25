// The words banks print for a currency. A Shortcut filter matches them literally.
const words: Record<string, string[]> = {
  SAR: ['SAR', 'ر.س', 'ريال', 'SR'],
  EGP: ['EGP', 'ج.م', 'جنيه'],
  AED: ['AED', 'د.إ', 'درهم']
};

export function currencyWords(currency: string) {
  return words[currency] ?? [currency];
}

export function currencyOfWord(word: string) {
  const value = word.trim().toLowerCase();
  const match = Object.entries(words).find(([, spellings]) =>
    spellings.some((spelling) => spelling.toLowerCase() === value)
  );
  return match?.[0];
}
