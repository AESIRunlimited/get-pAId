import Stripe from "stripe";
import { env } from "@/lib/env";

/**
 * Stripe API version pinned for the execution engine.
 * The `apiVersion` string is overridable per environment for SDK compatibility;
 * all executions run against the connected account via `stripeAccount`.
 */
export const STRIPE_API_VERSION = process.env.STRIPE_API_VERSION_OVERRIDE ?? "2024-06-20";

export function stripeForAccount(secretKey: string, stripeAccount: string): Stripe {
  return new Stripe(secretKey, {
    apiVersion: STRIPE_API_VERSION as Stripe.LatestApiVersion,
    appInfo: { name: "GET pAId Copilot", version: "0.1.0" },
    maxNetworkRetries: 2,
    stripeAccount,
  });
}

export function platformStripe(): Stripe {
  return new Stripe(env.stripeSecretKey(), {
    apiVersion: STRIPE_API_VERSION as Stripe.LatestApiVersion,
    appInfo: { name: "GET pAId Copilot", version: "0.1.0" },
    maxNetworkRetries: 2,
  });
}
