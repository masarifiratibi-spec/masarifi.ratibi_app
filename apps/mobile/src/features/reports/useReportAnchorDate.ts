import { buildFinancialPeriod } from '@/domain/financial-period';
import { useZonedToday } from '@/features/filters/useZonedToday';
import { useReportsViewState } from '@/state/reports-view-state';
import { usePreferenceStore } from '@/state/preferences';

export function useReportAnchorDate() {
  const anchorDate = useReportsViewState((state) => state.anchorDate);
  const followToday = useReportsViewState((state) => state.followToday);
  const timeZone = usePreferenceStore((state) => state.timeZone);
  const monthStartDay = usePreferenceStore((state) => state.monthStartDay);
  const today = useZonedToday(timeZone);
  if (followToday) return today;
  if (anchorDate <= today) return anchorDate;

  // The month picker stores the end of the selected cycle. Keep that selection
  // fixed, but never extend its running trend beyond the user's local day.
  const cycle = buildFinancialPeriod({
    anchorDate,
    monthStartDay,
    timeZone,
    preset: 'current_cycle'
  });
  return cycle.startDate <= today && anchorDate === cycle.endDate ? today : anchorDate;
}
