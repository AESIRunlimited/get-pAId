function required(name: string): string {
  const value = process.env[name];
  if (!value || value.trim().length === 0) {
    throw new Error(`Missing required environment variable: ${name}. See .env.example.`);
  }
  return value;
}

function optional(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim().length > 0 ? value : undefined;
}

export const env = {
  supabaseUrl: () => required("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseAnonKey: () => required("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  supabaseServiceKey: () => required("SUPABASE_SERVICE_ROLE_KEY"),
  tokenVaultKey: () => Buffer.from(required("TOKEN_VAULT_KEY"), "hex"),
  oauthStateSecret: () => Buffer.from(required("OAUTH_STATE_SECRET"), "hex"),
  stripeSecretKey: () => required("STRIPE_SECRET_KEY"),
  stripeWebhookSecret: () => required("STRIPE_WEBHOOK_SECRET"),
  stripeConnectClientId: () => required("STRIPE_CONNECT_CLIENT_ID"),
  stripeOAuthRedirectUri: () =>
    optional("STRIPE_OAUTH_REDIRECT_URI") ?? `${process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"}/api/v1/stripe/oauth/callback`,
  androidAppLinkHost: () => optional("ANDROID_APP_LINK_HOST"),
  githubToken: () => optional("GITHUB_TOKEN"),
  appUrl: () => process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  openRouterKey: () => optional("OPENROUTER_API_KEY"),
  googleAiKey: () => optional("GOOGLE_AI_API_KEY"),
  llmModel: () => optional("LLM_MODEL") ?? "openrouter/free",
  priceId: (tier: "pro" | "studio", interval: "monthly" | "annual") =>
    required(`STRIPE_PRICE_${tier.toUpperCase()}_${interval.toUpperCase()}`),
};
