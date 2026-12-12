import { authenticateRequest, supabaseAdmin } from "@/lib/auth";
import { ok, failFrom } from "@/lib/response";
import { tierFromEntitlements } from "@/lib/billing/plans";
import type { BillingStateDTO, PlanTier } from "@/lib/types";

export async function GET(request: Request) {
  try {
    const { userId } = await authenticateRequest(request);
    const db = supabaseAdmin();
    const customer = (await db.from("billing_customers").select("plan, billing_interval, stripe_customer_id").eq("user_id", userId).single()).data;
    const entitlements = (await db.from("user_entitlements").select("entitlement_key, active, updated_at").eq("user_id", userId)).data ?? [];

    const activeKeys = entitlements.filter((e) => e.active).map((e) => e.entitlement_key);
    const plan: PlanTier = (customer?.plan as PlanTier) ?? tierFromEntitlements(activeKeys);

    const state: BillingStateDTO = {
      plan,
      billingInterval: (customer?.billing_interval as "monthly" | "annual") ?? "monthly",
      stripeCustomerId: customer?.stripe_customer_id ?? null,
      entitlements: entitlements.map((e) => ({ entitlementKey: e.entitlement_key, active: e.active, updatedAt: e.updated_at })),
    };
    return ok(state);
  } catch (err) {
    return failFrom(err);
  }
}
