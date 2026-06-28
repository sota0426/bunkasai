import { Platform } from 'react-native';

export const isNetworkAvailable = (): boolean => {
  if (Platform.OS !== 'web') return true;
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
};
