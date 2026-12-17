import { renderHook } from '@testing-library/react-native';
import { usePathname } from 'expo-router';
import { useScreenPerformance } from './useScreenPerformance';

jest.mock('expo-router', () => ({ usePathname: jest.fn() }));

it('does not subscribe retained screens to navigation in ordinary builds', () => {
  const { result } = renderHook(() => useScreenPerformance('home', [], 'all'));
  expect(usePathname).not.toHaveBeenCalled();
  expect(result.current).toBeUndefined();
});
