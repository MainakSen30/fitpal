import * as SecureStore from "expo-secure-store";
import { secureRandomUUID } from "./secure-random-uuid";
import { session } from "./session";
import { createWorkoutDraftStorage } from "./workout-draft-storage";

/**
 * Production wiring for the single provisioning entry point. This module is
 * loaded only by `enableOfflineWorkoutAuthorization` and exposes no caller
 * inputs: it returns the real session, platform store, draft storage and clock.
 * Importing it is not a provisioning capability; the workflow stays private.
 */
export function createProvisioningDependencies() {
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

  return {
    session,
    secureStore,
    // Same platform store; the owner record is never biometric-protected.
    ownerStore: secureStore,
    draftStorage: createWorkoutDraftStorage(),
    canUseBiometrics: () => SecureStore.canUseBiometricAuthentication(),
    randomUUID: secureRandomUUID,
    now: () => Date.now(),
  };
}
