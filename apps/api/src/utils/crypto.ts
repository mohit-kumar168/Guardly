import { randomBytes, createHash } from "node:crypto";

/**
 * Hash an opaque token with SHA-256. Use for refresh tokens, verification tokens, etc.
 */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Generate a cryptographically secure random opaque token (hex string).
 */
export function generateOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString("hex");
}

// Crockford base32 alphabet: 0-9 + A-Z minus I, L, O, U (visually ambiguous)
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * Generate a Crockford base32 pairing code — 8 characters shown as XXXX-XXXX.
 * Easily typeable and visually unambiguous.
 */
export function generatePairingCode(): string {
  const bytes = randomBytes(5); // 40 bits → 8 × 5-bit groups
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);

  let code = "";
  for (let i = 0; i < 8; i++) {
    code = (CROCKFORD[Number(n % 32n)] ?? "0") + code;
    n >>= 5n;
  }
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/**
 * Normalize user-entered pairing code: uppercase, strip separators,
 * and replace visually ambiguous chars (I→1, L→1, O→0).
 */
export function normalizePairingCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[-\s]/g, "")
    .replace(
      /[IiLlOo]/g,
      (c) => ({ I: "1", i: "1", L: "1", l: "1", O: "0", o: "0" })[c] ?? c,
    );
}

/**
 * Hash a User-Agent string to a short, non-reversible identifier for audit logs.
 * Never store the full UA in audit logs.
 */
export function hashUserAgent(ua: string | undefined): string | undefined {
  if (!ua) return undefined;
  return createHash("sha256").update(ua).digest("hex").slice(0, 16);
}
