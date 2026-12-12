import { z } from "zod";
import { authenticateRequest, supabaseAdmin } from "@/lib/auth";
import { ok, failFrom } from "@/lib/response";
import { env } from "@/lib/env";
import { platformStripe } from "@/lib/stripe/client";

const checkoutSchema = z.object({
  tier: z.enum(["pro", "studio"]),
  interval: z.enum(["monthly", "annual"]).default("monthly"),
  platform: z.enum(["web", "android"]).default("web"),
});

export async function POST(request: Request) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const body = checkoutSchema.parse(await request.json());

    const { data: user } = await supabaseAdmin().auth.admin.getUserById(userId);
    const email = user?.user?.email ?? undefined;

    let customerId = (await supabaseAdmin().from("billing_customers").select("stripe_customer_id").eq("user_id", userId).single()).data?.stripe_customer_id;
    const stripe = platformStripe();
    if (!customerId) {
      const customer = await stripe.customers.create({ email, metadata: { supabase_user_id: userId } });
      customerId = customer.id;
      await supabaseAdmin().from("billing_customers").upsert({ user_id: userId, stripe_customer_id: customerId }, { onConflict: "user_id" });
    }

    const priceId = env.priceId(body.tier, body.interval);
    const session = await stripe.checkout.sessions.create(
      {
        customer: customerId,
        mode: "subscription",
        line_items: [{ price: priceId, quantity: 1 }],
        success_url: `${env.appUrl()}/settings/billing?checkout=success`,
        cancel_url: `${env.appUrl()}/settings/billing?checkout=cancelled`,
        metadata: { supabase_user_id: userId, tier: body.tier, interval: body.interval },
        subscription_data: { metadata: { supabase_user_id: userId } },
      },
      { idempotencyKey: `getpaid_checkout_${userId}_${body.tier}_${body.interval}` }
    );

    return ok({ checkoutUrl: session.url, platform: body.platform });
  } catch (err) {
    return failFrom(err);
  }
}
