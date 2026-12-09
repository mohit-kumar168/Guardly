import { describe, it, expect } from "bun:test";
import {
  generatePairingCode,
  getPublicSigningKeys,
  hashToken,
  normalizePairingCode,
  signPolicyJws,
  verifyPolicyJws,
} from "../src/utils";

describe("Crypto & Policy JWS helpers", () => {
  it("signs and verifies EdDSA policy JWS payloads", () => {
    const payload = { kind: "android", policyVersion: 4, deviceId: "dev-123" };
    const jws = signPolicyJws(payload);

    expect(jws.split(".")).toHaveLength(3);
    const verified = verifyPolicyJws(jws);
    expect(verified.valid).toBe(true);
    expect(verified.payload).toEqual(payload);

    const keys = getPublicSigningKeys();
    expect(keys).toHaveLength(1);
    expect(keys[0]?.alg).toBe("EdDSA");
    expect(keys[0]?.publicKey.length).toBeGreaterThan(20);
  });

  it("rejects tampered JWS payloads", () => {
    const jws = signPolicyJws({ version: 1 });
    const [h, , s] = jws.split(".");
    const tamperedPayload = Buffer.from(
      JSON.stringify({ version: 999 }),
    ).toString("base64url");
    const verified = verifyPolicyJws(`${h}.${tamperedPayload}.${s}`);
    expect(verified.valid).toBe(false);
  });

  it("generates and normalizes Crockford pairing codes consistently", () => {
    const code = generatePairingCode();
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(normalizePairingCode("iLo0-abcd")).toBe("1100ABCD");
    expect(hashToken("abc")).toBe(hashToken("abc"));
    expect(hashToken("abc")).not.toBe(hashToken("abd"));
  });
});
