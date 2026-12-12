import { env } from "@/lib/env";
import { encryptSecret, signOAuthState, verifyOAuthState } from "@/lib/crypto";

export interface OAuthStartResult {
  authorizeUrl: string;
  state: string;
}

export function buildAuthorizeUrl(params: {
  userId: string;
  projectId: string;
  livemode: boolean;
  platform: "web" | "android";
}): OAuthStartResult {
  const state = signOAuthState({
    userId: params.userId,
    projectId: params.projectId,
    livemode: params.livemode,
    platform: params.platform,
    nonce: crypto.randomUUID(),
    issuedAt: Date.now(),
  });

  const url = new URL("https://connect.stripe.com/oauth/authorize");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", env.stripeConnectClientId());
  url.searchParams.set("scope", "read_write");
  url.searchParams.set("redirect_uri", env.stripeOAuthRedirectUri());
  url.searchParams.set("state", state);
  if (params.livemode) url.searchParams.set("stripe_livemode", "true");
  return { authorizeUrl: url.toString(), state };
}

export interface OAuthTokenResult {
  stripeUserId: string;
  accessToken: string;
  refreshToken: string | null;
  scope: string;
  livemode: boolean;
  encryptedAccessToken: string;
  encryptedRefreshToken: string | null;
}

export async function exchangeOAuthCode(code: string): Promise<OAuthTokenResult> {
  const body = new URLSearchParams({
    client_secret: env.stripeSecretKey(),
    code,
    grant_type: "authorization_code",
  });
  const res = await fetch("https://connect.stripe.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = (await res.json()) as {
    error?: string;
    error_description?: string;
    stripe_user_id?: string;
    access_token?: string;
    refresh_token?: string;
    scope?: string;
    livemode?: boolean;
  };
  if (!res.ok || json.error || !json.stripe_user_id || !json.access_token) {
    throw new Error(`Stripe OAuth token exchange failed: ${json.error_description ?? json.error ?? res.status}`);
  }
  return {
    stripeUserId: json.stripe_user_id,
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? null,
    scope: json.scope ?? "read_write",
    livemode: json.livemode ?? false,
    encryptedAccessToken: encryptSecret(json.access_token),
    encryptedRefreshToken: json.refresh_token ? encryptSecret(json.refresh_token) : null,
  };
}

export { verifyOAuthState };
