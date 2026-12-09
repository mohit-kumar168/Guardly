import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
  type KeyObject,
} from "node:crypto";
import { env } from "../config/env";

export interface SigningKeyDescriptor {
  kid: string;
  alg: "EdDSA";
  publicKey: string;
}

interface KeyMaterial {
  kid: string;
  privateKey: KeyObject;
  publicKeySpkiBase64: string;
}

let cachedKeyMaterial: KeyMaterial | null = null;

function getKeyMaterial(): KeyMaterial {
  if (cachedKeyMaterial) return cachedKeyMaterial;

  if (env.POLICY_SIGNING_PRIVATE_KEY) {
    const privatePem = env.POLICY_SIGNING_PRIVATE_KEY.replace(/\\n/g, "\n");
    const privateKey = createPrivateKey(privatePem);
    const publicKey = createPublicKey(privateKey);
    if (privateKey.asymmetricKeyType !== "ed25519")
      throw new Error("Policy signing requires an Ed25519 key");
    const spkiDer = publicKey.export({ type: "spki", format: "der" });
    cachedKeyMaterial = {
      kid: env.POLICY_SIGNING_KID,
      privateKey,
      publicKeySpkiBase64: Buffer.from(spkiDer).toString("base64"),
    };
    return cachedKeyMaterial;
  }

  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const spkiDer = publicKey.export({ type: "spki", format: "der" });
  cachedKeyMaterial = {
    kid: env.POLICY_SIGNING_KID,
    privateKey,
    publicKeySpkiBase64: Buffer.from(spkiDer).toString("base64"),
  };
  return cachedKeyMaterial;
}

/**
 * Sign a JSON-serializable payload as an EdDSA compact JWS.
 */
export function signPolicyJws(payload: unknown): string {
  const { kid, privateKey } = getKeyMaterial();
  const headerB64 = Buffer.from(
    JSON.stringify({ alg: "EdDSA", typ: "JWS", kid }),
    "utf8",
  ).toString("base64url");
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const signingInput = `${headerB64}.${payloadB64}`;
  const signature = sign(null, Buffer.from(signingInput, "utf8"), privateKey);
  return `${signingInput}.${signature.toString("base64url")}`;
}

export function verifyPolicyJws(jws: string): {
  valid: boolean;
  payload?: unknown;
} {
  const parts = jws.split(".");
  if (parts.length !== 3) return { valid: false };
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return { valid: false };

  try {
    const { publicKeySpkiBase64 } = getKeyMaterial();
    const publicKey = createPublicKey({
      key: Buffer.from(publicKeySpkiBase64, "base64"),
      format: "der",
      type: "spki",
    });
    const ok = verify(
      null,
      Buffer.from(`${headerB64}.${payloadB64}`, "utf8"),
      publicKey,
      Buffer.from(sigB64, "base64url"),
    );
    if (!ok) return { valid: false };
    const payload = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8"),
    );
    return { valid: true, payload };
  } catch {
    return { valid: false };
  }
}

export function getPublicSigningKeys(): SigningKeyDescriptor[] {
  const { kid, publicKeySpkiBase64 } = getKeyMaterial();
  return [
    {
      kid,
      alg: "EdDSA",
      publicKey: publicKeySpkiBase64,
    },
  ];
}
