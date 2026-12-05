import { z } from 'zod';

/**
 * User-facing notification choices shown on the preferences screen.
 * Each group owns server event types; one switch writes one preference row
 * per event type so the API worker keeps deciding delivery per row.
 */
export const notificationGroupSchema = z.enum([
  'budget',
  'installments',
  'card_due',
  'weekly_summary'
]);
export type NotificationGroup = z.infer<typeof notificationGroupSchema>;

export const notificationGroupEventTypes: Readonly<
  Record<NotificationGroup, readonly string[]>
> = {
  // T6 adds the per-category threshold event; the assistant's whole-budget
  // 85% signal belongs here so one switch silences every budget alert.
  budget: ['planning.salary_daily_limit_crossed.v1', 'planning.budget_category_threshold.v1', 'ai.budget_threshold.v1'],
  // T9 adds the reminder before the due date.
  installments: ['planning.obligation_due_soon.v1', 'planning.obligation_overdue'],
  // T8 adds the earlier lead days to the existing due-day reminder.
  card_due: ['account.credit_card_payment_due'],
  weekly_summary: ['report.weekly_summary.v1']
};

/** Event types copied to email when the user turns on "نسخة بالإيميل". */
export const emailCopyEventTypes: readonly string[] = [
  'planning.budget_category_exceeded.v1',
  'planning.obligation_due_soon.v1',
  'planning.obligation_overdue',
  'account.credit_card_payment_due'
];

/**
 * Whether the group's own source already sends events from the server.
 * Upcoming groups still save the user's choice and show a short note.
 */
export const notificationGroupReadiness: Readonly<
  Record<NotificationGroup, 'live' | 'upcoming'>
> = {
  budget: 'live',
  installments: 'upcoming',
  card_due: 'live',
  weekly_summary: 'live'
};

export const defaultNotificationGroups: Readonly<
  Record<NotificationGroup, boolean>
> = {
  budget: true,
  installments: true,
  card_due: true,
  weekly_summary: true
};

export function notificationGroupForEventType(
  eventType: string
): NotificationGroup | null {
  for (const group of notificationGroupSchema.options) {
    if (notificationGroupEventTypes[group].includes(eventType)) return group;
  }
  return null;
}
