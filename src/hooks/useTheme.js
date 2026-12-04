import { useSyncExternalStore } from 'react';
import { getTheme, setTheme, subscribeTheme } from '../utils/theme';

export function useTheme() {
  const theme = useSyncExternalStore(subscribeTheme, getTheme, () => 'light');
  return { theme, isDark: theme === 'dark', toggleTheme: () => setTheme(theme === 'dark' ? 'light' : 'dark') };
}
