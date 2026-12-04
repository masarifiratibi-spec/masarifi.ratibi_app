export interface AlertingEntry<T> {
  detail: T & { budget: { id: string } };
  count: number;
  failed: boolean;
}

/**
 * Which budgets get an alert card on the budgets screen, and in what order.
 *
 * - A budget shows when it has alerts, its read failed (the card explains),
 *   or a notification points at it; that one comes first.
 * - A budget already shown keeps its place after a move or dismiss empties
 *   it, so its card can still say what happened. `seen` is updated in place.
 * - Only the first `limit` show until the user asks for all; `hiddenCount`
 *   is never 0 while something is hidden.
 */
export function pickAlertingBudgets<T>(
  entries: AlertingEntry<T>[],
  {
    focusId,
    showAll,
    seen,
    limit = 3
  }: { focusId?: string; showAll: boolean; seen: Set<string>; limit?: number }
) {
  const isFocus = (entry: AlertingEntry<T>) => entry.detail.budget.id === focusId;
  const alerting = entries
    .filter(
      (entry) =>
        entry.count > 0 || entry.failed || isFocus(entry) || seen.has(entry.detail.budget.id)
    )
    .sort((a, b) => Number(isFocus(b)) - Number(isFocus(a)));
  const shown = showAll ? alerting : alerting.slice(0, limit);
  for (const entry of shown) seen.add(entry.detail.budget.id);
  const hidden = alerting.slice(shown.length);
  return {
    alerting,
    shown,
    hiddenCount: Math.max(
      hidden.length,
      hidden.reduce((sum, entry) => sum + entry.count, 0)
    )
  };
}
