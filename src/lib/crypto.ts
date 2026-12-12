import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  randomUUID,
  createHash,
} from "crypto";
import { env } from "@/lib/env";

const ALGORITHM = "aes-256-gcm";

export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, env.tokenVaultKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSecret(payload: string): string {
  const [version, ivB64, tagB64, dataB64] = payload.split(".");
  if (version !== "v1" || !ivB64 || !tagB64 || !dataB64) {
    throw new Error("Invalid encrypted payload format");
  }
  const decipher = createDecipheriv(ALGORITHM, env.tokenVaultKey(), Buffer.from(ivB64, "base64url"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64url")), decipher.final()]).toString("utf8");
}

// ---------------------------------------------------------------------------
// OAuth state signing: base64url(payload).hmac
// ---------------------------------------------------------------------------
export interface OAuthStatePayload {
  userId: string;
  projectId: string;
  livemode: boolean;
  platform: "web" | "android";
  nonce: string;
  issuedAt: number;
}

export function signOAuthState(payload: OAuthStatePayload): string {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", env.oauthStateSecret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyOAuthState(state: string): OAuthStatePayload {
  const [body, sig] = state.split(".");
  if (!body || !sig) throw new Error("Malformed OAuth state");
  const expected = createHmac("sha256", env.oauthStateSecret()).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error("OAuth state signature mismatch");
  }
  const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as OAuthStatePayload;
  if (Date.now() - payload.issuedAt > 15 * 60 * 1000) {
    throw new Error("OAuth state expired; restart the connection flow");
  }
  return payload;
}

function timingSafeEqual(a: Buffer, b: Buffer): boolean {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// ---------------------------------------------------------------------------
// Idempotency keys — deterministic per user/project/resource/step
// ---------------------------------------------------------------------------
export function deterministicIdempotencyKey(parts: (string | number)[]): string {
  const hash = createHash("sha256").update(parts.join("::")).digest("hex").slice(0, 32);
  return `getpaid_${hash}`;
}

export function newRevealToken(): string {
  return randomUUID();
}
