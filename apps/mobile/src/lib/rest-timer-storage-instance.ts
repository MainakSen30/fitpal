import { createRestTimerStorage } from './rest-timer-storage';

/**
 * One controller for every production read/write/clear. Writes and clears are
 * serialized per storage key, so the provider and explicit logout must share
 * this exact instance.
 */
export const restTimerStorage = createRestTimerStorage();
