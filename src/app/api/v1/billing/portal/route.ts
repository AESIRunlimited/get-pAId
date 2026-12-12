import { authenticateRequest, supabaseAdmin } from "@/lib/auth";
import { ok, failFrom } from "@/lib/response";
import { env } from "@/lib/env";
import { platformStripe } from "@/lib/stripe/client";

export async function POST(request: Request) {
  try {
    const { userId } = await authenticateRequest(request);
    const customerId = (await supabaseAdmin().from("billing_customers").select("stripe_customer_id").eq("user_id", userId).single()).data?.stripe_customer_id;
    if (!customerId) throw new Error("No billing customer yet; upgrade first");

    const stripe = platformStripe();
    const session = await stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: `${env.appUrl()}/settings/billing`,
    });
    return ok({ portalUrl: session.url });
  } catch (err) {
    return failFrom(err);
  }
}
