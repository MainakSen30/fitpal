import NetInfo, { type NetInfoState } from '@react-native-community/netinfo';
import { useEffect, useState } from 'react';

export type ConnectivityState = 'online' | 'offline' | 'unknown';

export function mapConnectivityState(
  state: Pick<NetInfoState, 'isConnected' | 'isInternetReachable'>,
): ConnectivityState {
  if (state.isConnected === false || state.isInternetReachable === false) return 'offline';
  if (state.isConnected === true && state.isInternetReachable === true) return 'online';
  return 'unknown';
}

export type ConnectivitySource = {
  addEventListener: (listener: (state: NetInfoState) => void) => () => void;
  fetch: () => Promise<NetInfoState>;
};

/**
 * Subscribes to connectivity updates. Extracted for focused testing without a DOM renderer.
 * The hook is a thin wrapper over this.
 */
export function subscribeConnectivity(
  source: ConnectivitySource,
  onState: (state: ConnectivityState) => void,
): () => void {
  let active = true;
  let sawListenerUpdate = false;

  const apply = (state: Pick<NetInfoState, 'isConnected' | 'isInternetReachable'>) => {
    if (!active) return;
    onState(mapConnectivityState(state));
  };

  const unsubscribe = source.addEventListener((state) => {
    sawListenerUpdate = true;
    apply(state);
  });

  void source.fetch().then(
    (state) => {
      if (sawListenerUpdate) return;
      apply(state);
    },
    () => {
      // Leave state as unknown when connectivity cannot be established.
    },
  );

  return () => {
    active = false;
    unsubscribe();
  };
}

export function useConnectivity(): ConnectivityState {
  const [connectivity, setConnectivity] = useState<ConnectivityState>('unknown');

  useEffect(() => {
    return subscribeConnectivity(NetInfo, (next) => {
      setConnectivity((prev) => (prev === next ? prev : next));
    });
  }, []);

  return connectivity;
}
