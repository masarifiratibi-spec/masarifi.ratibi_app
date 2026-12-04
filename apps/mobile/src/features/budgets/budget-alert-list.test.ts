import { pickAlertingBudgets } from './budget-alert-list';

const entry = (id: string, count: number, failed = false) => ({
  detail: { budget: { id } },
  count,
  failed
});

it('shows budgets with alerts, the focused one first, three at a time', () => {
  const result = pickAlertingBudgets(
    [entry('a', 1), entry('quiet', 0), entry('b', 2), entry('c', 1), entry('d', 3)],
    { focusId: 'd', showAll: false, seen: new Set() }
  );
  expect(result.alerting.map((e) => e.detail.budget.id)).toEqual(['d', 'a', 'b', 'c']);
  expect(result.shown.map((e) => e.detail.budget.id)).toEqual(['d', 'a', 'b']);
  expect(result.hiddenCount).toBe(1);
});

it('keeps a shown budget after its alerts are cleared, so the result stays visible', () => {
  const seen = new Set<string>();
  pickAlertingBudgets([entry('a', 1), entry('b', 1)], { showAll: false, seen });
  const after = pickAlertingBudgets([entry('a', 0), entry('b', 1)], { showAll: false, seen });
  expect(after.shown.map((e) => e.detail.budget.id)).toEqual(['a', 'b']);
});

it('offers the rest even when the hidden reads failed', () => {
  const result = pickAlertingBudgets(
    [entry('a', 1), entry('b', 1), entry('c', 1), entry('x', 0, true)],
    { showAll: false, seen: new Set() }
  );
  expect(result.hiddenCount).toBe(1);
  expect(
    pickAlertingBudgets([entry('a', 1), entry('x', 0, true)], { showAll: true, seen: new Set() })
      .hiddenCount
  ).toBe(0);
});
