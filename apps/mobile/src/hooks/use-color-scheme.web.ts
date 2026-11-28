import { useColorScheme as useRNColorScheme } from 'react-native';

/**
 * Keep a stable light fallback when the platform has no resolved scheme.
 */
export function useColorScheme() {
  return useRNColorScheme() ?? 'light';
}
