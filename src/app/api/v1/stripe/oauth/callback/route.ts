import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/auth";
import { verifyOAuthState } from "@/lib/crypto";
import { exchangeOAuthCode } from "@/lib/stripe/oauth";
import { env } from "@/lib/env";

/**
 * Stripe Connect OAuth callback. Authenticated by the signed `state` (not a
 * bearer token, since Stripe's redirect is a top-level browser navigation).
 * Redirects to the web console or the Android App Link depending on platform.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const stateRaw = url.searchParams.get("state");

  try {
    if (!code || !stateRaw) throw new Error("Missing code or state");
    const state = verifyOAuthState(stateRaw);
    const token = await exchangeOAuthCode(code);

    if (token.livemode !== state.livemode) {
      throw new Error(`Mode mismatch: requested ${state.livemode ? "live" : "test"} but Stripe returned ${token.livemode ? "live" : "test"}`);
    }

    const db = supabaseAdmin();
    const { data: existing } = await db.from("stripe_connections").select("id").eq("project_id", state.projectId).single();
    if (existing) {
      await db
        .from("stripe_connections")
        .update({
          stripe_user_id: token.stripeUserId,
          livemode: token.livemode,
          scope: token.scope,
          encrypted_access_token: token.encryptedAccessToken,
          encrypted_refresh_token: token.encryptedRefreshToken,
          status: "active",
          connected_platform: state.platform,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id);
    } else {
      await db.from("stripe_connections").insert({
        user_id: state.userId,
        project_id: state.projectId,
        stripe_user_id: token.stripeUserId,
        livemode: token.livemode,
        scope: token.scope,
        encrypted_access_token: token.encryptedAccessToken,
        encrypted_refresh_token: token.encryptedRefreshToken,
        connected_platform: state.platform,
      });
    }

    await db.from("audit_logs").insert({
      user_id: state.userId,
      project_id: state.projectId,
      action: "stripe.connected",
      actor_platform: state.platform,
      metadata: { stripeUserId: token.stripeUserId, livemode: token.livemode },
    });

    if (state.platform === "android") {
      const host = env.androidAppLinkHost();
      return NextResponse.redirect(`https://${host}/stripe/callback?project=${state.projectId}&livemode=${token.livemode}&status=connected`);
    }
    return NextResponse.redirect(`${env.appUrl()}/projects/${state.projectId}/audit?connected=1&livemode=${token.livemode}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : "OAuth callback failed";
    return NextResponse.redirect(`${env.appUrl()}/dashboard?stripe_error=${encodeURIComponent(message)}`);
  }
}
