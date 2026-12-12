"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppHeader } from "@/components/app/AppHeader";
import { Badge, Button, Panel } from "@/components/ui/primitives";
import { SessionProvider, apiFetch, useSession } from "@/lib/client/session";
import { PLANS } from "@/lib/billing/plans";
import type { BillingStateDTO } from "@/lib/types";

function BillingInner() {
  const { accessToken, loading } = useSession();
  const router = useRouter();
  const [state, setState] = useState<BillingStateDTO | null>(null);
  const [annual, setAnnual] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !accessToken) router.replace("/login");
  }, [loading, accessToken, router]);

  const load = useCallback(async () => {
    if (!accessToken) return;
    try {
      setState(await apiFetch<BillingStateDTO>(accessToken, "/billing/state"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load billing state");
    }
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const checkout = async (tier: "pro" | "studio") => {
    if (!accessToken) return;
    setBusy(tier);
    try {
      const d = await apiFetch<{ checkoutUrl: string }>(accessToken, "/billing/checkout", {
        method: "POST",
        body: JSON.stringify({ tier, interval: annual ? "annual" : "monthly" }),
      });
      window.location.href = d.checkoutUrl;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Checkout failed");
      setBusy(null);
    }
  };

  const portal = async () => {
    if (!accessToken) return;
    setBusy("portal");
    try {
      const d = await apiFetch<{ portalUrl: string }>(accessToken, "/billing/portal", { method: "POST" });
      window.location.href = d.portalUrl;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Portal failed");
      setBusy(null);
    }
  };

  return (
    <div className="min-h-screen">
      <AppHeader projectName="Billing" livemode={false} />
      <main className="mx-auto max-w-6xl px-6 py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-white">Billing</h1>
            <p className="mt-1 text-sm text-slate-500">Self-billed through Stripe Checkout, Customer Portal and Entitlements.</p>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={() => setAnnual((a) => !a)} className="text-xs text-slate-400 hover:text-white">
              {annual ? "Annual (−17%)" : "Monthly"}
            </button>
            <Button variant="secondary" onClick={portal} disabled={busy === "portal"}>Billing Portal</Button>
          </div>
        </div>

        {error && <p className="mt-4 text-xs text-rose-400">{error}</p>}

        {state && (
          <Panel className="mt-6 p-5">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <Badge tone="royal">Current: {state.plan.toUpperCase()}</Badge>
              <Badge>{state.billingInterval}</Badge>
              {state.stripeCustomerId && <span className="mono text-xs text-slate-500">{state.stripeCustomerId}</span>}
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {state.entitlements.filter((e) => e.active).map((e) => (
                <Badge key={e.entitlementKey} tone="cyan">{e.entitlementKey}</Badge>
              ))}
              {state.entitlements.filter((e) => e.active).length === 0 && (
                <span className="text-xs text-slate-600">No active entitlements — reconcile via the entitlements webhook.</span>
              )}
            </div>
          </Panel>
        )}

        <div className="mt-6 grid gap-5 md:grid-cols-3">
          {PLANS.map((p) => {
            const current = state?.plan === p.tier;
            return (
              <Panel key={p.tier} className={`flex flex-col p-6 ${current ? "panel-active" : ""}`}>
                <div className="flex items-center justify-between">
                  <h3 className="text-xl font-semibold text-white">{p.name}</h3>
                  {current && <Badge tone="emerald">Active</Badge>}
                </div>
                <p className="mt-1 text-xs text-slate-500">{p.tagline}</p>
                <div className="mono mt-4 text-3xl font-semibold text-white">
                  ${annual ? p.annualPrice : p.monthlyPrice}
                  <span className="text-sm text-slate-500">/{annual ? "yr" : "mo"}</span>
                </div>
                <ul className="mt-5 flex-1 space-y-2 text-sm text-slate-300">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-cyan-400" />
                      {f}
                    </li>
                  ))}
                </ul>
                {p.tier !== "free" && !current && (
                  <Button onClick={() => checkout(p.tier as "pro" | "studio")} disabled={busy === p.tier} className="mt-6">
                    {busy === p.tier ? "Redirecting…" : `Upgrade to ${p.name}`}
                  </Button>
                )}
              </Panel>
            );
          })}
        </div>
      </main>
    </div>
  );
}

export default function BillingPage() {
  return (
    <SessionProvider>
      <BillingInner />
    </SessionProvider>
  );
}
