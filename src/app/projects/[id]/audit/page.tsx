"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AppHeader } from "@/components/app/AppHeader";
import { Badge, Button, Panel } from "@/components/ui/primitives";
import { SessionProvider, apiFetch, useSession } from "@/lib/client/session";
import type { CapabilityGap, CodeScanSignals, ScanFinding } from "@/lib/types";

interface ScanRow {
  id: string;
  status: string;
  file_count: number;
  stripe_sdk_version: string | null;
  stripe_api_version: string | null;
  signals: CodeScanSignals;
  gaps: CapabilityGap[];
  findings: ScanFinding[];
}

interface Connection {
  id: string;
  stripe_user_id: string;
  livemode: boolean;
  status: string;
}

const SIGNAL_LABELS: { key: keyof CodeScanSignals; label: string }[] = [
  { key: "hasStripeSdk", label: "Stripe SDK" },
  { key: "hasWebhookSignatureCheck", label: "Webhook signature check" },
  { key: "hasWebhookDeduplication", label: "Webhook deduplication" },
  { key: "hasIdempotencyKeys", label: "Idempotency keys" },
  { key: "hasCustomerPortalRoute", label: "Customer Portal route" },
  { key: "hasEntitlementsCheck", label: "Entitlements check" },
  { key: "hasCheckoutSession", label: "Checkout Sessions" },
  { key: "hasPaymentElement", label: "Payment Element / Intents" },
  { key: "hasSubscriptions", label: "Subscriptions API" },
];

function AuditInner() {
  const { accessToken, loading } = useSession();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const projectId = params.id;

  const [scan, setScan] = useState<ScanRow | null>(null);
  const [connection, setConnection] = useState<Connection | null>(null);
  const [scanning, setScanning] = useState(false);
  const [livemode, setLivemode] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !accessToken) router.replace("/login");
  }, [loading, accessToken, router]);

  const load = useCallback(async () => {
    if (!accessToken) return;
    try {
      const d = await apiFetch<{ scan: ScanRow | null }>(accessToken, `/projects/${projectId}/scan`);
      setScan(d.scan);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load scan");
    }
  }, [accessToken, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!accessToken) return;
    apiFetch<{ project: { id: string } }>(accessToken, `/projects/${projectId}`)
      .then(() => undefined)
      .catch(() => setError("Project not found"));
  }, [accessToken, projectId]);

  const runScan = async () => {
    if (!accessToken) return;
    setScanning(true);
    setError(null);
    try {
      const d = await apiFetch<{ scanRun: ScanRow & { id: string } }>(accessToken, `/projects/${projectId}/scan`, { method: "POST", body: JSON.stringify({}) });
      setScan({ ...d.scanRun, status: "completed" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Scan failed");
    }
    setScanning(false);
  };

  const connect = async (mode: boolean) => {
    if (!accessToken) return;
    try {
      const d = await apiFetch<{ authorizeUrl: string }>(accessToken, "/stripe/oauth/start", {
        method: "POST",
        body: JSON.stringify({ projectId, livemode: mode, platform: "web", confirmLivemode: mode || undefined }),
      });
      window.location.href = d.authorizeUrl;
    } catch (e) {
      setError(e instanceof Error ? e.message : "OAuth start failed");
    }
  };

  const signals = scan?.signals ?? null;
  const gaps = scan?.gaps ?? [];

  return (
    <div className="min-h-screen">
      <AppHeader livemode={connection?.livemode ?? false} stripeUserId={connection?.stripe_user_id} />
      <main className="mx-auto max-w-6xl px-6 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-white">Code audit & connect</h1>
            <p className="mt-1 text-sm text-slate-500">Deterministic AST + pattern scan across TS/JS and Python sources.</p>
          </div>
          <Button onClick={runScan} disabled={scanning}>{scanning ? "Scanning…" : scan ? "Re-scan" : "Run scan"}</Button>
        </div>

        {error && <p className="mt-4 text-xs text-rose-400">{error}</p>}

        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
          <div className="space-y-6">
            <Panel className="p-6">
              <h3 className="mb-4 text-xs font-medium uppercase tracking-wider text-slate-500">Detected capabilities</h3>
              {signals ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {SIGNAL_LABELS.map(({ key, label }) => {
                    const present = signals[key];
                    return (
                      <div key={key} className={`flex items-center justify-between rounded border px-3 py-2 text-xs ${present ? "border-emerald-500/30 bg-emerald-500/5" : "border-slate-800 bg-transparent"}`}>
                        <span className={present ? "text-slate-200" : "text-slate-500"}>{label}</span>
                        {present ? <Badge tone="emerald">✓ detected</Badge> : <Badge tone="crimson">missing</Badge>}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm text-slate-500">{scanning ? "Scanning repository…" : "No scan yet — run one."}</p>
              )}
              {scan && (
                <p className="mono mt-4 text-[11px] text-slate-600">
                  {scan.file_count} files · stripe sdk {scan.stripe_sdk_version ?? "not found"} · api {scan.stripe_api_version ?? "n/a"}
                </p>
              )}
            </Panel>

            <Panel className="p-6">
              <h3 className="mb-4 text-xs font-medium uppercase tracking-wider text-slate-500">Capability gaps ({gaps.length})</h3>
              <div className="space-y-3">
                {gaps.map((g) => (
                  <div key={g.id} className="rounded-lg border border-slate-800 p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-white">{g.title}</span>
                      <Badge tone={g.priority === "critical" ? "crimson" : g.priority === "high" ? "royal" : "silver"}>{g.priority}</Badge>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{g.description}</p>
                    <p className="mono mt-2 rounded bg-black/50 p-2.5 text-[11px] text-cyan-300/90">{g.suggestedFix}</p>
                  </div>
                ))}
                {gaps.length === 0 && <p className="text-sm text-slate-500">No gaps — or no scan yet.</p>}
              </div>
            </Panel>
          </div>

          <aside className="space-y-4">
            <Panel active className="p-6">
              <h3 className="text-xs font-medium uppercase tracking-wider text-slate-500">Stripe Connect</h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                Connect via OAuth 2.0 with signed state. Tokens are stored AES-256-GCM encrypted.
              </p>
              <div className="mt-4 space-y-2">
                <Button onClick={() => connect(false)} className="w-full">Connect Test Mode</Button>
                <Button onClick={() => connect(true)} variant="danger" className="w-full">Connect LIVE MODE</Button>
              </div>
              <p className="mt-3 text-[11px] text-slate-600">Live Mode writes require an additional confirmation at execution time.</p>
            </Panel>
            <Panel className="p-6">
              <Link href={`/projects/${projectId}/intake`} className="text-xs text-blue-400 hover:text-blue-300">← Back to intake</Link>
              <span className="mx-3 text-slate-700">|</span>
              <Link href={`/projects/${projectId}/approvals`} className="text-xs text-blue-400 hover:text-blue-300">Approvals →</Link>
            </Panel>
          </aside>
        </div>
      </main>
    </div>
  );
}

export default function AuditPage() {
  return (
    <SessionProvider>
      <AuditInner />
    </SessionProvider>
  );
}
