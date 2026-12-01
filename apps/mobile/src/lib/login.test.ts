/// <reference types="bun-types" />
import { describe, expect, it } from "bun:test";
import { loginSchema, toLoginRequest } from "./login";

describe("login form contract", () => {
  it("accepts an email and sends the identifier request shape", () => {
    const parsed = loginSchema.parse({
      identifier: "ada@example.com",
      password: "secret",
    });
    expect(toLoginRequest(parsed)).toEqual({
      identifier: "ada@example.com",
      password: "secret",
    });
  });

  it("accepts an E.164 phone number with the same request shape", () => {
    const parsed = loginSchema.parse({
      identifier: "+14155550123",
      password: "secret",
    });
    expect(toLoginRequest(parsed)).toEqual({
      identifier: "+14155550123",
      password: "secret",
    });
  });

  it("rejects an empty identifier, a local phone number and an empty password", () => {
    expect(
      loginSchema.safeParse({ identifier: "", password: "secret" }).success,
    ).toBe(false);
    expect(
      loginSchema.safeParse({ identifier: "4155550123", password: "secret" })
        .success,
    ).toBe(false);
    expect(
      loginSchema.safeParse({ identifier: "ada@example.com", password: "" })
        .success,
    ).toBe(false);
  });
});
