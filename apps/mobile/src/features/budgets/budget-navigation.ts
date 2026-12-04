import { router } from 'expo-router';

/** Budget screens open from More, Reports or a notification; back returns there. */
export function leaveBudgetScreen() {
  if (router.canGoBack()) router.back();
  else router.navigate('/more');
}
