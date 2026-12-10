import { describe, expect, it } from "bun:test";
import {
  configureTestEnvironment,
  resolveTestEnvironment,
  TestEnvironmentError,
} from "./test-environment";

const safeDb = "postgres://unused:unused@test-db.invalid:5432/fitpal_test";
const safeRedis = "redis://test-redis.invalid:6379/15";
const appDb = "postgres://unused:unused@app-db.invalid:5432/fitpal";
const appRedis = "redis://test-redis.invalid:6379/0";

function expectRejected(env: Record<string, string | undefined>, message: RegExp): void {
  expect(() => resolveTestEnvironment(env)).toThrow(TestEnvironmentError);
  expect(() => resolveTestEnvironment(env)).toThrow(message);
}

describe("test environment safety contract", () => {
  it("rejects a missing TEST_DATABASE_URL", () => {
    expectRejected({ TEST_REDIS_URL: safeRedis }, /TEST_DATABASE_URL is required/);
  });

  it("never falls back to DATABASE_URL", () => {
    expectRejected(
      { DATABASE_URL: appDb, REDIS_URL: appRedis },
      /TEST_DATABASE_URL is required/,
    );
  });

  it("rejects a missing TEST_REDIS_URL", () => {
    expectRejected({ TEST_DATABASE_URL: safeDb }, /TEST_REDIS_URL is required/);
  });

  it("rejects a normal application database", () => {
    expectRejected(
      { TEST_DATABASE_URL: appDb, TEST_REDIS_URL: safeRedis },
      /dedicated FitPal test database/,
    );
    expectRejected(
      { TEST_DATABASE_URL: safeDb, DATABASE_URL: safeDb, TEST_REDIS_URL: safeRedis },
      /must not be the application database/,
    );
  });

  it("rejects Redis that is not an isolated logical database", () => {
    expectRejected(
      { TEST_DATABASE_URL: safeDb, TEST_REDIS_URL: "redis://test-redis.invalid:6379" },
      /isolated non-zero Redis database/,
    );
    expectRejected(
      { TEST_DATABASE_URL: safeDb, TEST_REDIS_URL: appRedis },
      /isolated non-zero Redis database/,
    );
    expectRejected(
      { TEST_DATABASE_URL: safeDb, TEST_REDIS_URL: safeRedis, REDIS_URL: safeRedis },
      /must not be the application Redis database/,
    );
  });

  it("fails before applying any environment values", () => {
    const writes: Array<[string, string]> = [];
    expect(() =>
      configureTestEnvironment({}, (key, value) => writes.push([key, value])),
    ).toThrow(TestEnvironmentError);
    expect(writes).toEqual([]);
  });

  it("accepts an explicit, isolated test configuration", () => {
    const env = {
      TEST_DATABASE_URL: safeDb,
      TEST_REDIS_URL: safeRedis,
      DATABASE_URL: appDb,
      REDIS_URL: appRedis,
    };
    expect(resolveTestEnvironment(env)).toEqual({ databaseUrl: safeDb, redisUrl: safeRedis });

    const writes: Array<[string, string]> = [];
    configureTestEnvironment(env, (key, value) => writes.push([key, value]));
    expect(writes).toEqual([
      ["DATABASE_URL", safeDb],
      ["REDIS_URL", safeRedis],
    ]);
  });
});
