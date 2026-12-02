import { translateDynamic } from '@/localization/i18n';

/** Keeps an LTR amount in place when it sits inside an Arabic sentence. */
export function inlineAmount(text: string): string {
  return `⁦${text}⁩`;
}

/** Day count with the right Arabic plural (يوم واحد، يومين، 3 أيام، 11 يومًا). */
export function dayCount(count: number): string {
  const rest = count % 100;
  const form = count === 1 ? 'one' : count === 2 ? 'two' : rest >= 3 && rest <= 10 ? 'few' : 'many';
  return translateDynamic(`planning.salary.dayCount.${form}`, { count });
}
