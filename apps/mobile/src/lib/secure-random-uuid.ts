import { randomUUID } from "expo-crypto";

/**
 * The single CSPRNG-backed source for durable offline authorization generation
 * IDs. Native Hermes has no usable `globalThis.crypto`, so production must bind
 * this explicitly; there is deliberately no fallback.
 */
export function secureRandomUUID(): string {
  return randomUUID();
}
