/// <reference types="bun-types" />
import { afterAll, describe, expect, it, mock } from "bun:test";

const RANDOM_UUID = "44444444-4444-4444-8444-444444444444";
let randomUuidCalls = 0;

mock.module("expo-crypto", () => ({
  randomUUID: () => {
    randomUuidCalls += 1;
    return RANDOM_UUID;
  },
}));

const { secureRandomUUID } = await import("./secure-random-uuid");

afterAll(() => {
  mock.restore();
});

describe("secureRandomUUID", () => {
  it("delegates to expo-crypto's CSPRNG-backed randomUUID", () => {
    expect(secureRandomUUID()).toBe(RANDOM_UUID);
    expect(randomUuidCalls).toBe(1);
  });

  it("returns a UUID v4 that satisfies the authorization generation contract", () => {
    expect(secureRandomUUID()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });
});
