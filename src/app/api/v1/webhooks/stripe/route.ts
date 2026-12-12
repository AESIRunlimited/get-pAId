import Stripe from "stripe";
import { supabaseAdmin } from "@/lib/auth";
import { env } from "@/lib/env";
import { platformStripe } from "@/lib/stripe/client";
import { tierFromEntitlements } from "@/lib/billing/plans";

export const dynamic = "force-dynamic";

/** Signature-verified, deduplicated Stripe webhook receiver for GET pAId self-billing. */
export async function POST(request: Request) {
  const db = supabaseAdmin();
  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response("Missing stripe-signature header", { status: 400 });

  const payload = await request.text();
  let event: Stripe.Event;
  try {
    event = platformStripe().webhooks.constructEvent(payload, signature, env.stripeWebhookSecret());
  } catch (err) {
    return new Response(`Signature verification failed: ${err instanceof Error ? err.message : "unknown"}`, { status: 400 });
  }

  // Deduplicate: unique PK on event id
  const { error: insertError } = await db.from("stripe_webhook_events").insert({
    id: event.id,
    type: event.type,
    livemode: event.livemode,
    payload: event as unknown as object,
  });
  if (insertError) {
    // Duplicate delivery — already processed or processing; ack idempotently.
    return new Response(JSON.stringify({ received: true, duplicate: true }), { status: 200 });
  }

  try {
    switch (event.type) {
      case "entitlements.active_entitlement_summary.updated":
        await handleEntitlementSummary(db, event as Stripe.EntitlementsActiveEntitlementSummaryUpdatedEvent);
        break;
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        await handleSubscriptionChange(db, event);
        break;
      case "checkout.session.completed":
        await handleCheckoutCompleted(db, event as Stripe.CheckoutSessionCompletedEvent);
        break;
      default:
        break;
    }
    await db.from("stripe_webhook_events").update({ processed_at: new Date().toISOString() }).eq("id", event.id);
    return new Response(JSON.stringify({ received: true }), { status: 200 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "processing error";
    await db.from("stripe_webhook_events").update({ processing_error: message }).eq("id", event.id);
    return new Response(JSON.stringify({ received: false, error: message }), { status: 500 });
  }
}

async function resolveUserIdByCustomer(db: ReturnType<typeof supabaseAdmin>, customerId: string): Promise<string | null> {
  const { data } = await db.from("billing_customers").select("user_id").eq("stripe_customer_id", customerId).single();
  return data?.user_id ?? null;
}

/** Full-pagination reconciliation of a customer's active entitlements. */
async function handleEntitlementSummary(db: ReturnType<typeof supabaseAdmin>, event: Stripe.EntitlementsActiveEntitlementSummaryUpdatedEvent): Promise<void> {
  const customerId = event.data.object.customer as string;
  const userId = await resolveUserIdByCustomer(db, customerId);
  if (!userId) return;

  const stripe = platformStripe();
  const activeKeys: string[] = [];
  let startingAfter: string | undefined;
  do {
    const page = await (stripe.entitlements as unknown as {
      activeEntitlements: { list: (p: { customer: string; limit?: number; starting_after?: string }) => Promise<{ data: { id: string; lookup_key: string | null }[]; has_more: boolean }> };
    }).activeEntitlements.list({ customer: customerId, limit: 100, starting_after: startingAfter });
    for (const e of page.data) if (e.lookup_key) activeKeys.push(e.lookup_key);
    startingAfter = page.has_more ? page.data[page.data.length - 1]?.id : undefined;
  } while (startingAfter);

  await db.from("user_entitlements").upsert(
    activeKeys.map((key) => ({ user_id: userId, entitlement_key: key, active: true, livemode: event.livemode, source: "stripe_entitlements" })),
    { onConflict: "user_id,entitlement_key,livemode" }
  );

  const known = (await db.from("user_entitlements").select("entitlement_key").eq("user_id", userId)).data?.map((r) => r.entitlement_key) ?? [];
  const stale = known.filter((k) => !activeKeys.includes(k));
  if (stale.length > 0) {
    await db.from("user_entitlements").update({ active: false, updated_at: new Date().toISOString() }).in("entitlement_key", stale).eq("user_id", userId);
  }

  const plan = tierFromEntitlements(activeKeys);
  await db.from("billing_customers").upsert({ user_id: userId, stripe_customer_id: customerId, plan }, { onConflict: "user_id" });
}

async function handleSubscriptionChange(db: ReturnType<typeof supabaseAdmin>, event: Stripe.Event): Promise<void> {
  const sub = event.data.object as Stripe.Subscription & { current_period_end?: number };
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const userId = await resolveUserIdByCustomer(db, customerId);
  if (!userId) return;

  if (event.type === "customer.subscription.deleted" || sub.status === "canceled") {
    await db.from("billing_customers").update({ plan: "free", updated_at: new Date().toISOString() }).eq("user_id", userId);
    await db.from("user_entitlements").update({ active: false }).eq("user_id", userId);
    return;
  }
  if (sub.status !== "active" && sub.status !== "trialing") return;

  const tier = sub.metadata?.tier === "studio" ? "studio" : "pro";
  const interval = (sub as unknown as { items: { data: { price: { recurring?: { interval?: string } } }[] } }).items?.data?.[0]?.price?.recurring?.interval === "year" ? "annual" : "monthly";
  await db.from("billing_customers").upsert({ user_id: userId, stripe_customer_id: customerId, plan: tier, billing_interval: interval }, { onConflict: "user_id" });

  // Reconcile entitlements for this customer on subscription changes too.
  const stripe = platformStripe();
  const activeKeys: string[] = [];
  let startingAfter: string | undefined;
  do {
    const page = await (stripe.entitlements as unknown as {
      activeEntitlements: { list: (p: { customer: string; limit?: number; starting_after?: string }) => Promise<{ data: { id: string; lookup_key: string | null }[]; has_more: boolean }> };
    }).activeEntitlements.list({ customer: customerId, limit: 100, starting_after: startingAfter });
    for (const e of page.data) if (e.lookup_key) activeKeys.push(e.lookup_key);
    startingAfter = page.has_more ? page.data[page.data.length - 1]?.id : undefined;
  } while (startingAfter);
  if (activeKeys.length > 0) {
    await db.from("user_entitlements").upsert(
      activeKeys.map((key) => ({ user_id: userId, entitlement_key: key, active: true, livemode: event.livemode })),
      { onConflict: "user_id,entitlement_key,livemode" }
    );
  }
}

async function handleCheckoutCompleted(db: ReturnType<typeof supabaseAdmin>, event: Stripe.CheckoutSessionCompletedEvent): Promise<void> {
  const session = event.data.object;
  const userId = session.metadata?.supabase_user_id;
  if (!userId || !session.customer) return;
  const customerId = typeof session.customer === "string" ? session.customer : session.customer.id;
  await db.from("billing_customers").upsert(
    { user_id: userId, stripe_customer_id: customerId, plan: (session.metadata?.tier as "pro" | "studio") ?? "pro", billing_interval: (session.metadata?.interval as "monthly" | "annual") ?? "monthly" },
    { onConflict: "user_id" }
  );
}
