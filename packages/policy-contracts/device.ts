export interface SigningKey {
  kid: string;
  alg: 'EdDSA';
  publicKey: string;
}

export interface DeviceSession {
  deviceId: string;
  accessToken: string;
  refreshToken: string;
  signingKeys: SigningKey[];
}

export interface SignedPolicy {
  jws: string;
}

export interface PairedDevice extends DeviceSession {
  serverTime: string;
  initialPolicy: SignedPolicy | null;
}

export interface PolicyEnvelope<Kind extends string, Payload> {
  kind: Kind;
  deviceId: string;
  policyVersion: number;
  validUntil: string;
  timezone: string;
  timezoneMode: 'followDevice' | 'fixed';
  dayResetTime: string;
  payload: Payload;
  unsupportedRules: string[];
}
