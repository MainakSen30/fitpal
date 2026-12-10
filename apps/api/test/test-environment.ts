export type TestEnvironment = {
  databaseUrl: string;
  redisUrl: string;
};

export class TestEnvironmentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TestEnvironmentError";
  }
}

type Env = Record<string, string | undefined>;

function required(env: Env, key: "TEST_DATABASE_URL" | "TEST_REDIS_URL"): string {
  const value = env[key]?.trim();
  if (!value) {
    throw new TestEnvironmentError(
      key === "TEST_DATABASE_URL"
        ? "TEST_DATABASE_URL is required for API tests. Point it at a disposable PostgreSQL test database (fitpal_test or fitpal_test_*). Refusing to fall back to DATABASE_URL or localhost."
        : "TEST_REDIS_URL is required for API tests. Point it at an isolated Redis database (non-zero logical DB, for example redis://localhost:6379/15). Refusing to reuse the application Redis connection.",
    );
  }
  return value;
}

function parsePostgres(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new TestEnvironmentError("TEST_DATABASE_URL must be a valid PostgreSQL URL.");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new TestEnvironmentError("TEST_DATABASE_URL must use postgres:// or postgresql://.");
  }
  return url;
}

function postgresDatabase(url: URL): string {
  try {
    return decodeURIComponent(url.pathname.replace(/^\/+/, ""));
  } catch {
    throw new TestEnvironmentError("TEST_DATABASE_URL has an invalid database name.");
  }
}

function postgresTarget(url: URL): string {
  return `${url.hostname.toLowerCase()}:${url.port || "5432"}/${postgresDatabase(url)}`;
}

function assertSafeDatabase(env: Env, raw: string, url: URL): void {
  const database = postgresDatabase(url);
  if (!/^fitpal_test(?:_[A-Za-z0-9_]+)?$/.test(database)) {
    throw new TestEnvironmentError(
      "TEST_DATABASE_URL must name the dedicated FitPal test database (fitpal_test or fitpal_test_*). Refusing to use a normal application database.",
    );
  }

  const normal = env.DATABASE_URL?.trim();
  if (!normal) return;
  if (normal === raw) {
    throw new TestEnvironmentError("TEST_DATABASE_URL must not be the application database.");
  }
  let normalTarget: string | null = null;
  try {
    const normalUrl = new URL(normal);
    if (normalUrl.protocol === "postgres:" || normalUrl.protocol === "postgresql:") {
      normalTarget = postgresTarget(normalUrl);
    }
  } catch {
    // An unparseable application URL cannot be used as a fallback; the explicit
    // test URL and dedicated test database name remain the safety contract.
  }
  if (normalTarget !== null && normalTarget === postgresTarget(url)) {
    throw new TestEnvironmentError("TEST_DATABASE_URL must not be the application database.");
  }
}

function parseRedis(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new TestEnvironmentError("TEST_REDIS_URL must be a valid Redis URL.");
  }
  if (url.protocol !== "redis:" && url.protocol !== "rediss:") {
    throw new TestEnvironmentError("TEST_REDIS_URL must use redis:// or rediss://.");
  }
  return url;
}

function redisDatabase(url: URL): number {
  if (!url.pathname || url.pathname === "/") return 0;
  const match = /^\/(\d+)$/.exec(url.pathname);
  if (!match) {
    throw new TestEnvironmentError(
      "TEST_REDIS_URL must select a numeric Redis database, for example redis://localhost:6379/15.",
    );
  }
  return Number(match[1]);
}

function redisTarget(url: URL): string {
  return `${url.hostname.toLowerCase()}:${url.port || "6379"}/${redisDatabase(url)}`;
}

function assertSafeRedis(env: Env, raw: string, url: URL): void {
  const database = redisDatabase(url);
  if (!Number.isInteger(database) || database < 1 || database > 15) {
    throw new TestEnvironmentError(
      "TEST_REDIS_URL must select an isolated non-zero Redis database (1-15), for example redis://localhost:6379/15.",
    );
  }

  const normal = env.REDIS_URL?.trim();
  if (!normal) return;
  if (normal === raw) {
    throw new TestEnvironmentError("TEST_REDIS_URL must not be the application Redis database.");
  }
  let normalTarget: string | null = null;
  try {
    const normalUrl = new URL(normal);
    if (normalUrl.protocol === "redis:" || normalUrl.protocol === "rediss:") {
      normalTarget = redisTarget(normalUrl);
    }
  } catch {
    // An unparseable application URL is not a fallback; the explicit test URL
    // and its isolated logical database remain authoritative.
  }
  if (normalTarget !== null && normalTarget === redisTarget(url)) {
    throw new TestEnvironmentError("TEST_REDIS_URL must not be the application Redis database.");
  }
}

/**
 * Validate the explicit test-only configuration. This function is pure: it
 * never opens PostgreSQL or Redis and never mutates process.env.
 */
export function resolveTestEnvironment(env: Env): TestEnvironment {
  const databaseUrl = required(env, "TEST_DATABASE_URL");
  const database = parsePostgres(databaseUrl);
  assertSafeDatabase(env, databaseUrl, database);

  const redisUrl = required(env, "TEST_REDIS_URL");
  const redis = parseRedis(redisUrl);
  assertSafeRedis(env, redisUrl, redis);

  return { databaseUrl, redisUrl };
}

/**
 * Validate first, then point the shared clients at the test-only resources.
 * The applier is injectable so tests can prove nothing is written on rejection.
 */
export function configureTestEnvironment(
  env: Env,
  apply: (key: "DATABASE_URL" | "REDIS_URL", value: string) => void = (key, value) => {
    process.env[key] = value;
  },
): TestEnvironment {
  const resolved = resolveTestEnvironment(env);
  apply("DATABASE_URL", resolved.databaseUrl);
  apply("REDIS_URL", resolved.redisUrl);
  return resolved;
}
