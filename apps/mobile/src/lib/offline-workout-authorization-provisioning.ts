import * as SecureStore from 'expo-secure-store';
import { session } from './session';
import {
  provisionOfflineWorkoutAuthorizationRecord,
  type OfflineWorkoutAuthSecureStoreLike,
  type OfflineWorkoutProvisioningResult,
} from './offline-workout-authorization-storage';
import { createWorkoutDraftStorage } from './workout-draft-storage';

/**
 * Production wiring for the single explicit opt-in action.
 *
 * Identity comes only from the live session controller. Owner and draft are
 * re-read through the existing trusted storage modules inside the workflow, so
 * a caller cannot supply an identity, owner, draft or authorization record.
 */
export function enableOfflineWorkoutAuthorization(): Promise<OfflineWorkoutProvisioningResult> {
  const secureStore: OfflineWorkoutAuthSecureStoreLike = {
    getItemAsync: (key, options) => SecureStore.getItemAsync(key, options),
    setItemAsync: (key, value, options) => SecureStore.setItemAsync(key, value, options),
    deleteItemAsync: (key, options) => SecureStore.deleteItemAsync(key, options),
  };

  return provisionOfflineWorkoutAuthorizationRecord({
    optedIn: true,
    session,
    secureStore,
    // Same platform store; the owner record is never biometric-protected.
    ownerStore: secureStore,
    draftStorage: createWorkoutDraftStorage(),
    canUseBiometrics: () => SecureStore.canUseBiometricAuthentication(),
    now: Date.now,
  });
}
