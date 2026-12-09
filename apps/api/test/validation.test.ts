import { expect, test } from "bun:test";
import { passwordSchema } from "../src/modules/auth/auth.types";
import { domainSchema } from "../src/utils/domain";

test("normalizes domains and rejects URLs, wildcards and IP addresses", () => {
  expect(domainSchema.parse("  BüCHER.Example.  ")).toBe(
    "xn--bcher-kva.example",
  );
  for (const input of [
    "https://example.com",
    "*.example.com",
    "example.com/path",
    "127.0.0.1",
    "example.com:443",
    "one..example.com",
    "example.com?query",
    "-bad.example",
  ]) {
    expect(domainSchema.safeParse(input).success).toBe(false);
  }
});

test("bcrypt password validation checks UTF-8 bytes", () => {
  expect(passwordSchema.safeParse("Aa7!secureSecret").success).toBe(true);
  expect(passwordSchema.safeParse(`Aa7!${"🐈".repeat(18)}`).success).toBe(
    false,
  );
});
