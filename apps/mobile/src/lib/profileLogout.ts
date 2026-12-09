import * as SecureStore from "expo-secure-store";
import { publicApi } from "./api";
import { createLogoutService } from "./logout";
import { revokeOfflineWorkoutAuthorizationForUser } from "./offline-workout-authorization-storage";
import { resolveAuthenticatedUserId } from "./profile";
import { createRestTimerLogoutCleanup } from "./rest-timer-persistence";
import { secureRandomUUID } from "./secure-random-uuid";
import { restTimerStorage } from "./rest-timer-storage-instance";
import { session } from "./session";
import { AUTH_TOKEN_KEY } from "./signup-storage";

const restTimerLogoutCleanup = createRestTimerLogoutCleanup({
  storage: restTimerStorage,
});

const secureStore = {
  getItemAsync: (
    key: string,
    options?: {
      requireAuthentication?: boolean;
      authenticationPrompt?: string;
    },
  ) => SecureStore.getItemAsync(key, options),
  setItemAsync: (
    key: string,
    value: string,
    options?: {
      requireAuthentication?: boolean;
      authenticationPrompt?: string;
    },
  ) => SecureStore.setItemAsync(key, value, options),
  deleteItemAsync: (
    key: string,
    options?: {
      requireAuthentication?: boolean;
      authenticationPrompt?: string;
    },
  ) => SecureStore.deleteItemAsync(key, options),
};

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
      // Durable offline auth revocation first: it invalidates in-memory capability state
      // and records a per-user revoked marker before any remote revocation. Drafts are preserved.
      const authResult = await revokeOfflineWorkoutAuthorizationForUser(
        userId,
        {
          secureStore,
          ownerStore: secureStore,
          randomUUID: secureRandomUUID,
          now: () => Date.now(),
        },
      );

      const restTimerResult = await restTimerLogoutCleanup.clear(userId);

      if (authResult.ok !== true) return "failed";
      if (restTimerResult.kind === "cleared") return "cleared";
      if (restTimerResult.kind === "skipped") return "skipped";
      return "failed";
    },
    release: (userId) => restTimerLogoutCleanup.release(userId),
  },
});
