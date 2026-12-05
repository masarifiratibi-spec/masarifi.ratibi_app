import { useLocalSearchParams } from 'expo-router';
import { ObligationPaymentScreen } from '@/features/obligations/ObligationPaymentScreen';

export default function ObligationPaymentRoute() {
  const { obligationId, scheduleItemId, dueDay } = useLocalSearchParams<{ obligationId: string; scheduleItemId?: string; dueDay?: string }>();
  return <ObligationPaymentScreen key={scheduleItemId ?? obligationId} obligationId={obligationId} scheduleItemId={scheduleItemId} dueDay={dueDay} />;
}
