import { useLocalSearchParams } from 'expo-router';

export default function BudgetAllocationRoute() {
  const { budgetId, from, to, amount } = useLocalSearchParams<{ budgetId: string; from?: string; to?: string; amount?: string }>();
  const { BudgetAllocationEditor } =
    // eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires
    require('@/features/budgets/BudgetAllocationEditor') as typeof import('@/features/budgets/BudgetAllocationEditor');
  return <BudgetAllocationEditor budgetId={budgetId} from={from} to={to} initialAmount={amount} />;
}
