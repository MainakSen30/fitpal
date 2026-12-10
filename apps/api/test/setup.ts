import { configureTestEnvironment } from "./test-environment";

// Fail before any test module can create a PostgreSQL or Redis client with
// application credentials. There is deliberately no DATABASE_URL or localhost
// fallback: API tests require explicit, isolated test resources.
configureTestEnvironment(process.env);

process.env.OTP_PEPPER ||= "test-only-otp-pepper-at-least-32-characters-long";
