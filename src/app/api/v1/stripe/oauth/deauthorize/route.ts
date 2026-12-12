import { z } from "zod";
import { authenticateRequest } from "@/lib/auth";
import { ok, failFrom } from "@/lib/response";
import { decryptSecret } from "@/lib/crypto";
import { stripeForAccount } from "@/lib/stripe/client";

const deauthSchema = z.object({ projectId: z.string().uuid() });

export async function POST(request: Request) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const body = deauthSchema.parse(await request.json());

    const connection = await supabase.from("stripe_connections").select("*").eq("project_id", body.projectId).single();
    if (connection.error || !connection.data || connection.data.user_id !== userId) throw new Error("forbidden: connection not found for user");
    const conn = connection.data;

    try {
      const stripe = stripeForAccount(decryptSecret(conn.encrypted_access_token), conn.stripe_user_id);
      await stripe.oauth.deauthorize({ client_id: process.env.STRIPE_CONNECT_CLIENT_ID ?? "", stripe_user_id: conn.stripe_user_id });
    } catch {
      // Deauthorize may fail if the account already disconnected; still clear locally.
    }

    await supabase.from("stripe_connections").update({ status: "revoked", updated_at: new Date().toISOString() }).eq("id", conn.id);
    await supabase.from("audit_logs").insert({ user_id: userId, project_id: body.projectId, action: "stripe.deauthorized", metadata: { stripeUserId: conn.stripe_user_id } });

    return ok({ revoked: true });
  } catch (err) {
    return failFrom(err);
  }
}
