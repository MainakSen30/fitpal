/// <reference types="bun-types" />
import { beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test';

type NetInfoState = {
  isConnected: boolean | null;
  isInternetReachable: boolean | null;
};

type NetInfoListener = (state: NetInfoState) => void;

mock.module('react-native', () => ({ Platform: { OS: 'ios' } }));
mock.module('@react-native-community/netinfo', () => ({
  default: { addEventListener: () => () => {}, fetch: async () => ({ isConnected: null, isInternetReachable: null }) },
  addEventListener: () => () => {},
  fetch: async () => ({ isConnected: null, isInternetReachable: null }),
}));

let mapConnectivityState!: typeof import('./connectivity').mapConnectivityState;
let subscribeConnectivity!: typeof import('./connectivity').subscribeConnectivity;
type ConnectivitySource = import('./connectivity').ConnectivitySource;

beforeAll(async () => {
  ({ mapConnectivityState, subscribeConnectivity } = await import('./connectivity'));
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flush() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function makeSource(opts?: { fetch?: () => Promise<NetInfoState> }) {
  const listeners: NetInfoListener[] = [];
  const unsubscribe = mock(() => {});
  const addEventListener = mock((listener: NetInfoListener) => {
    listeners.push(listener);
    return unsubscribe;
  });
  const fetch = mock(opts?.fetch ?? (async () => ({ isConnected: null, isInternetReachable: null })));
  const source: ConnectivitySource = {
    addEventListener: addEventListener as unknown as ConnectivitySource['addEventListener'],
    fetch: fetch as unknown as ConnectivitySource['fetch'],
  };
  return { source, listeners, unsubscribe, addEventListener, fetch };
}

describe('mapConnectivityState', () => {
  it('maps connected + reachable to online', () => {
    expect(mapConnectivityState({ isConnected: true, isInternetReachable: true })).toBe('online');
  });

  it('maps explicitly disconnected to offline', () => {
    expect(mapConnectivityState({ isConnected: false, isInternetReachable: true })).toBe('offline');
    expect(mapConnectivityState({ isConnected: false, isInternetReachable: false })).toBe('offline');
    expect(mapConnectivityState({ isConnected: false, isInternetReachable: null })).toBe('offline');
  });

  it('maps connected but internet unreachable to offline', () => {
    expect(mapConnectivityState({ isConnected: true, isInternetReachable: false })).toBe('offline');
  });

  it('maps inconclusive reachability to unknown', () => {
    expect(mapConnectivityState({ isConnected: true, isInternetReachable: null })).toBe('unknown');
    expect(mapConnectivityState({ isConnected: null, isInternetReachable: null })).toBe('unknown');
    expect(mapConnectivityState({ isConnected: null, isInternetReachable: true })).toBe('unknown');
  });
});

describe('subscribeConnectivity', () => {
  let seen: string[];
  let onState: (s: string) => void;

  beforeEach(() => {
    seen = [];
    onState = (s) => {
      seen.push(s);
    };
  });

  it('initial state before any event is only what caller sets (hook owns unknown)', () => {
    const { source } = makeSource();
    subscribeConnectivity(source, onState);
    expect(seen).toEqual([]);
  });

  it('hydrates from initial fetch', async () => {
    const { source } = makeSource({
      fetch: async () => ({ isConnected: true, isInternetReachable: true }),
    });
    subscribeConnectivity(source, onState);
    await flush();
    expect(seen).toEqual(['online']);
  });

  it('updates from listener changes', () => {
    const { source, listeners } = makeSource();
    subscribeConnectivity(source, onState);
    listeners[0]({ isConnected: true, isInternetReachable: true });
    listeners[0]({ isConnected: false, isInternetReachable: false });
    expect(seen).toEqual(['online', 'offline']);
  });

  it('does not crash on initial fetch rejection (remains unknown by omission)', async () => {
    const { source } = makeSource({
      fetch: async () => {
        throw new Error('netinfo failed');
      },
    });
    subscribeConnectivity(source, onState);
    await flush();
    expect(seen).toEqual([]);
  });

  it('cleans up listener on unsubscribe', () => {
    const { source, unsubscribe } = makeSource();
    const unsub = subscribeConnectivity(source, onState);
    unsub();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('does not let stale initial fetch overwrite a newer listener update', async () => {
    const d = deferred<NetInfoState>();
    const { source, listeners } = makeSource({ fetch: () => d.promise });
    subscribeConnectivity(source, onState);
    listeners[0]({ isConnected: false, isInternetReachable: false });
    d.resolve({ isConnected: true, isInternetReachable: true });
    await flush();
    expect(seen).toEqual(['offline']);
  });

  it('ignores stale fetch rejection after listener update', async () => {
    const d = deferred<NetInfoState>();
    const { source, listeners } = makeSource({ fetch: () => d.promise });
    subscribeConnectivity(source, onState);
    listeners[0]({ isConnected: true, isInternetReachable: true });
    d.reject(new Error('late failure'));
    await flush();
    expect(seen).toEqual(['online']);
  });

  it('emits repeated equivalent connectivity events (hook dedupes via setState)', () => {
    const { source, listeners } = makeSource();
    const states: string[] = [];
    subscribeConnectivity(source, (s) => states.push(s));
    listeners[0]({ isConnected: true, isInternetReachable: true });
    listeners[0]({ isConnected: true, isInternetReachable: true });
    // source emits both; hook uses setState(prev===next?prev:next) to avoid re-render
    expect(states).toEqual(['online', 'online']);
  });

  it('does not emit after unsubscribe (late listener/fetch)', async () => {
    const d = deferred<NetInfoState>();
    const { source, listeners } = makeSource({ fetch: () => d.promise });
    const unsub = subscribeConnectivity(source, onState);
    unsub();
    listeners[0]({ isConnected: true, isInternetReachable: true });
    d.resolve({ isConnected: true, isInternetReachable: true });
    await flush();
    expect(seen).toEqual([]);
  });
});
