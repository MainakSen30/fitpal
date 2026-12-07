import * as SecureStore from 'expo-secure-store';
import { publicApi } from './api';
import { createLogoutService } from './logout';
import { resolveAuthenticatedUserId } from './profile';
import { createRestTimerLogoutCleanup } from './rest-timer-persistence';
import { restTimerStorage } from './rest-timer-storage-instance';
import { session } from './session';
import { AUTH_TOKEN_KEY } from './signup-storage';

const restTimerLogoutCleanup = createRestTimerLogoutCleanup({ storage: restTimerStorage });

/** Shared by the profile overview and security screen; clear local data before revoking. */
export const profileLogoutService = createLogoutService({
  getToken: () => SecureStore.getItemAsync(AUTH_TOKEN_KEY),
  deleteToken: () => SecureStore.deleteItemAsync(AUTH_TOKEN_KEY),
  post: ({ url, headers }) => publicApi.post(url, undefined, { headers }),
  getUserId: () => resolveAuthenticatedUserId(session.getSnapshot()),
  onRemoteRevoked: (token) => {
    session.remoteRevoked(token);
  },
  cleanup: {
    run: async (userId) => {
      const result = await restTimerLogoutCleanup.clear(userId);
      if (result.kind === 'cleared') return 'cleared';
      if (result.kind === 'skipped') return 'skipped';
      return 'failed';
    },
    release: (userId) => restTimerLogoutCleanup.release(userId),
  },
});
