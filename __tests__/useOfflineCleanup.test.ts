import { renderHook } from '@testing-library/react-native';
import { useOffline } from '../src/lib/useOffline';

// A network listener with no remove(), as an unmocked module or an older
// build can hand back. Leaving the screen must still work.
jest.mock('expo-network', () => ({
  getNetworkStateAsync: () => Promise.resolve({ isConnected: true, isInternetReachable: true }),
  addNetworkStateListener: () => ({}),
}));

describe('useOffline cleanup', () => {
  it('does not throw on unmount when the listener has no remove()', () => {
    const { result, unmount } = renderHook(() => useOffline());
    expect(result.current).toBe(false);
    expect(() => unmount()).not.toThrow();
  });
});
