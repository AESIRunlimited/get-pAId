"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AppHeader } from "@/components/app/AppHeader";
import { Badge, Button, Panel, Stat } from "@/components/ui/primitives";
import { SessionProvider, apiFetch, useSession } from "@/lib/client/session";
import type { FeeBreakdown } from "@/lib/types";

interface ActionItem {
  id: string;
  seq: number;
  kind: "stripe_resource" | "code_change" | "config";
  title: string;
  detail: Record<string, unknown>;
  depends_on: string[];
  estimated_minutes: number;
  approval_state: "pending" | "approved" | "rejected";
}

interface ApprovalsData {
  plan: {
    id: string;
    summary: string;
    conflicts: { type: string; message: string }[];
    warnings: { type: string; message: string }[];
    feeBreakdown: FeeBreakdown;
    estimatedMinutes: number;
  } | null;
  items: ActionItem[];
}

function ApprovalsInner() {
  const { accessToken, loading } = useSession();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const projectId = params.id;

  const [data, setData] = useState<ApprovalsData | null>(null);
  const [decisions, setDecisions] = useState<Record<string, boolean>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [liveConfirm, setLiveConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !accessToken) router.replace("/login");
  }, [loading, accessToken, router]);

  const load = useCallback(async () => {
    if (!accessToken) return;
    try {
      const d = await apiFetch<ApprovalsData>(accessToken, `/projects/${projectId}/approvals`);
      setData(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load plan");
    }
  }, [accessToken, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async () => {
    if (!accessToken || !data) return;
    const entries = Object.entries(decisions);
    if (entries.length === 0) return;
    setBusy(true);
    try {
      await apiFetch(accessToken, `/projects/${projectId}/approvals`, {
        method: "POST",
        body: JSON.stringify({ decisions: entries.map(([itemId, approve]) => ({ itemId, approve, platform: "web" })) }),
      });
      await load();
      setDecisions({});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save approvals");
    }
    setBusy(false);
  };

  if (!data) return <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">{error ?? "Loading plan…"}</div>;

  const approvedCount = data.items.filter((i) => i.approval_state === "approved").length;
  const totalMinutes = data.items.filter((i) => i.approval_state !== "rejected").reduce((s, i) => s + i.estimated_minutes, 0);

  return (
    <div className="min-h-screen">
      <AppHeader livemode={liveConfirm} />
      <main className="mx-auto max-w-6xl px-6 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-white">Approvals</h1>
            <p className="mt-1 text-sm text-slate-500">Per-step approval queue. Each execution runs only approved items, idempotently.</p>
          </div>
          <Button onClick={submit} disabled={busy || Object.keys(decisions).length === 0}>
            {busy ? "Saving…" : `Submit ${Object.keys(decisions).length} decision(s)`}
          </Button>
        </div>

        {error && <p className="mt-4 text-xs text-rose-400">{error}</p>}

        {!data.plan ? (
          <Panel className="mt-6 p-8 text-center">
            <p className="text-sm text-slate-400">No unified plan yet.</p>
            <Link href={`/projects/${projectId}/intake`}><Button className="mt-4">Go to intake</Button></Link>
          </Panel>
        ) : (
          <>
            <div className="mt-6 grid gap-4 md:grid-cols-4">
              <Stat label="Approved steps" value={`${approvedCount}/${data.items.length}`} />
              <Stat label="Est. minutes" value={`${totalMinutes}m`} />
              <Stat label="Monthly fees" value={`$${data.plan.feeBreakdown?.totalMonthlyFees?.toFixed(2) ?? "0.00"}`} tone="cyan" />
              <Stat label="Conflicts" value={data.plan.conflicts.length + data.plan.warnings.length} tone={data.plan.conflicts.length ? "cyan" : "silver"} />
            </div>

            {(data.plan.conflicts.length > 0 || data.plan.warnings.length > 0) && (
              <div className="mt-4 space-y-2">
                {[...data.plan.conflicts, ...data.plan.warnings].map((c, i) => (
                  <div key={i} className={`rounded border px-3 py-2 text-xs ${c.type === "conflict" ? "border-rose-500/40 bg-rose-500/10 text-rose-300" : "border-amber-500/40 bg-amber-500/10 text-amber-300"}`}>
                    {c.message}
                  </div>
                ))}
              </div>
            )}

            <div className="mt-6 space-y-3">
              {data.items.map((item) => (
                <Panel key={item.id} className="p-4" active={item.approval_state === "approved"}>
                  <div className="flex items-center gap-3">
                    <span className="mono flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-700 text-[11px] text-slate-400">{item.seq}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-white">{item.title}</p>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
                        <Badge tone="royal">{item.kind.replace("_", " ")}</Badge>
                        <span>{item.estimated_minutes}m</span>
                        {item.depends_on.length > 0 && <span>depends: {item.depends_on.join(", ")}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={() => setExpanded(expanded === item.id ? null : item.id)} className="rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-400 hover:text-white">
                        {expanded === item.id ? "Hide diff" : "Diff"}
                      </button>
                      {item.approval_state === "pending" ? (
                        <>
                          <button
                            onClick={() => setDecisions((d) => ({ ...d, [item.id]: true }))}
                            className={`rounded border px-2.5 py-1 text-[11px] ${decisions[item.id] === true ? "border-emerald-500 bg-emerald-500/20 text-emerald-300" : "border-slate-700 text-slate-400 hover:text-white"}`}
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => setDecisions((d) => ({ ...d, [item.id]: false }))}
                            className={`rounded border px-2.5 py-1 text-[11px] ${decisions[item.id] === false ? "border-rose-500 bg-rose-500/20 text-rose-300" : "border-slate-700 text-slate-400 hover:text-white"}`}
                          >
                            Reject
                          </button>
                        </>
                      ) : (
                        <Badge tone={item.approval_state === "approved" ? "emerald" : "crimson"}>{item.approval_state}</Badge>
                      )}
                    </div>
                  </div>
                  {expanded === item.id && (
                    <pre className="mono mt-3 overflow-x-auto rounded-lg border border-slate-800 bg-black/60 p-4 text-[11px] leading-5 text-cyan-300/90">
                      {JSON.stringify(item.detail, null, 2)}
                    </pre>
                  )}
                </Panel>
              ))}
            </div>

            <Panel className="mt-8 p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-medium text-white">Execute approved steps</h3>
                  <p className="mt-1 text-xs text-slate-500">Runs against the connected Stripe account over the SSE execution stream.</p>
                </div>
                <div className="flex gap-2">
                  <Link href={`/projects/${projectId}/executions`}>
                    <Button variant="secondary">Test Mode execution →</Button>
                  </Link>
                  <Button variant="danger" onClick={() => setLiveConfirm(true)}>LIVE MODE execution</Button>
                </div>
              </div>
              {liveConfirm && (
                <div className="mt-4 rounded-lg border border-rose-500/50 bg-rose-500/10 p-4">
                  <p className="text-sm text-rose-300">⚠ You are about to write to a LIVE Stripe account (crimson mode).</p>
                  <p className="mt-1 text-xs text-rose-400/80">Confirm that {approvedCount} approved step(s) should run against live customer data. This cannot be undone.</p>
                  <div className="mt-3 flex gap-2">
                    <Button variant="danger" onClick={() => router.push(`/projects/${projectId}/executions?livemode=1`)}>I confirm — Live Mode</Button>
                    <Button variant="ghost" onClick={() => setLiveConfirm(false)}>Cancel</Button>
                  </div>
                </div>
              )}
            </Panel>
          </>
        )}
      </main>
    </div>
  );
}

export default function ApprovalsPage() {
  return (
    <SessionProvider>
      <ApprovalsInner />
    </SessionProvider>
  );
}
