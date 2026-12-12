"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { AppHeader } from "@/components/app/AppHeader";
import { Badge, Button, Panel, Stat } from "@/components/ui/primitives";
import { SessionProvider, apiFetch, useSession } from "@/lib/client/session";
import type { ExecutionBatchDTO, ExecutionStepLogDTO } from "@/lib/types";

const STATUS_TONE: Record<string, "emerald" | "crimson" | "royal" | "silver" | "cyan"> = {
  succeeded: "emerald",
  failed: "crimson",
  running: "cyan",
  retrying: "royal",
  skipped: "silver",
  pending: "silver",
};

interface BatchRow extends ExecutionBatchDTO {
  github_pr_url?: string | null;
  patch_bundle_markdown?: string | null;
}

function ExecutionsInner() {
  const { accessToken, loading } = useSession();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const search = useSearchParams();
  const projectId = params.id;
  const wantsLive = search.get("livemode") === "1";

  const [batches, setBatches] = useState<BatchRow[]>([]);
  const [activeBatch, setActiveBatch] = useState<string | null>(null);
  const [steps, setSteps] = useState<ExecutionStepLogDTO[]>([]);
  const [progress, setProgress] = useState<{ completed: number; failed: number; total: number; status: string } | null>(null);
  const [revealed, setRevealed] = useState<{ token: string; value: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const esRef = useRef<EventSource | null>(null);

  useEffect(() => {
    if (!loading && !accessToken) router.replace("/login");
  }, [loading, accessToken, router]);

  const load = useCallback(async () => {
    if (!accessToken) return;
    try {
      const d = await apiFetch<{ batches: BatchRow[] }>(accessToken, `/projects/${projectId}/executions`);
      setBatches(d.batches);
      if (!activeBatch && d.batches.length > 0) setActiveBatch(d.batches[0].id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load batches");
    }
  }, [accessToken, projectId, activeBatch]);

  useEffect(() => {
    void load();
  }, [load]);

  // SSE subscription
  useEffect(() => {
    if (!accessToken || !activeBatch) return;
    const url = `/api/v1/executions/${activeBatch}/stream`;
    const es = new EventSource(`${url}?access_token=${encodeURIComponent(accessToken)}`);
    esRef.current = es;

    es.addEventListener("step", (e) => {
      const step = JSON.parse((e as MessageEvent).data) as ExecutionStepLogDTO;
      setSteps((prev) => {
        const idx = prev.findIndex((s) => s.id === step.id);
        if (idx === -1) return [...prev, step];
        const next = [...prev];
        next[idx] = step;
        return next;
      });
    });
    es.addEventListener("progress", (e) => {
      const p = JSON.parse((e as MessageEvent).data);
      setProgress({ completed: p.completedSteps, failed: p.failedSteps, total: p.totalSteps, status: p.status });
    });
    es.addEventListener("done", () => es.close());
    es.onerror = () => es.close();

    return () => {
      es.close();
      esRef.current = null;
    };
  }, [accessToken, activeBatch]);

  const retry = async () => {
    if (!accessToken || !activeBatch) return;
    await apiFetch(accessToken, `/executions/${activeBatch}/retry`, { method: "POST" });
    setSteps([]);
  };

  const revealSecret = async (token: string) => {
    if (!accessToken || !activeBatch) return;
    try {
      const d = await apiFetch<{ label: string; secret: string }>(accessToken, `/executions/${activeBatch}/secret`, {
        method: "POST",
        body: JSON.stringify({ revealToken: token }),
      });
      setRevealed({ token, value: d.secret });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Reveal failed");
    }
  };

  const downloadPatch = async () => {
    if (!accessToken || !activeBatch) return;
    const d = await apiFetch<{ patch: string }>(accessToken, `/executions/${activeBatch}/patch`);
    const blob = new Blob([d.patch], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `getpaid-patch-${activeBatch.slice(0, 8)}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const active = batches.find((b) => b.id === activeBatch) ?? null;
  const pct = progress && progress.total > 0 ? Math.round(((progress.completed + progress.failed) / progress.total) * 100) : 0;

  return (
    <div className="min-h-screen">
      <AppHeader livemode={active?.livemode ?? wantsLive} />
      <main className="mx-auto max-w-6xl px-6 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-white">Executions</h1>
            <p className="mt-1 text-sm text-slate-500">Real-time SSE progress, one-time secret reveal, retries, PR and .patch output.</p>
          </div>
          <div className="flex gap-2">
            <Link href={`/projects/${projectId}/approvals`}><Button variant="secondary">← Approvals</Button></Link>
            {active && active.github_pr_url && (
              <a href={active.github_pr_url} target="_blank" rel="noreferrer"><Button variant="secondary">View PR ↗</Button></a>
            )}
            {active?.patch_bundle_markdown && <Button onClick={downloadPatch}>Download .patch</Button>}
            {active?.status === "failed" && <Button onClick={retry}>Retry failed steps</Button>}
          </div>
        </div>

        {error && <p className="mt-4 text-xs text-rose-400">{error}</p>}

        {batches.length === 0 ? (
          <Panel className="mt-6 p-8 text-center text-sm text-slate-400">
            No execution batches yet. Approve plan items, then start an execution from the approvals page.
          </Panel>
        ) : (
          <>
            <div className="mt-6 flex flex-wrap gap-2">
              {batches.map((b) => (
                <button
                  key={b.id}
                  onClick={() => { setActiveBatch(b.id); setSteps([]); }}
                  className={`mono rounded-lg border px-3 py-1.5 text-xs ${activeBatch === b.id ? "border-blue-500 bg-blue-600/10 text-blue-200" : "border-slate-800 text-slate-500 hover:text-slate-300"}`}
                >
                  {b.id.slice(0, 8)} · {b.status}
                </button>
              ))}
            </div>

            <Panel className="mt-4 p-6">
              <div className="grid gap-4 sm:grid-cols-4">
                <Stat label="Status" value={progress?.status ?? active?.status ?? "—"} />
                <Stat label="Completed" value={`${progress?.completed ?? active?.completedSteps ?? 0}/${progress?.total ?? active?.totalSteps ?? 0}`} tone="cyan" />
                <Stat label="Failed" value={progress?.failed ?? active?.failedSteps ?? 0} />
                <Stat label="Mode" value={active?.livemode ? "LIVE" : "TEST"} />
              </div>
              <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-800">
                <div className="h-full rounded-full bg-gradient-to-r from-blue-600 to-cyan-400 transition-all duration-500" style={{ width: `${pct}%` }} />
              </div>
            </Panel>

            <Panel className="mt-4 p-0">
              <div className="border-b border-slate-800 px-5 py-3 text-xs uppercase tracking-wider text-slate-500">Step log — live console</div>
              <div className="mono max-h-[480px] space-y-1 overflow-y-auto p-4 text-[12px]">
                {steps.length === 0 && <p className="text-slate-600">Waiting for step events…</p>}
                {steps.map((s) => (
                  <div key={s.id} className="flex items-start justify-between gap-3 rounded border border-slate-800/60 bg-black/40 px-3 py-2">
                    <div className="min-w-0">
                      <span className="text-slate-500">#{String(s.seq).padStart(2, "0")}</span>{" "}
                      <span className="text-slate-300">{s.title}</span>
                      {s.provisionedResourceIds.length > 0 && (
                        <span className="ml-2 text-cyan-300/80">→ {s.provisionedResourceIds.join(", ")}</span>
                      )}
                      {s.error && <div className="mt-1 text-rose-400">{s.error}</div>}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {s.hasRevealableSecret && (
                        <button
                          onClick={() => revealSecret(s.id)}
                          className="rounded border border-cyan-500/50 px-2 py-0.5 text-[10px] text-cyan-300 hover:bg-cyan-500/10"
                        >
                          Reveal whsec_
                        </button>
                      )}
                      <Badge tone={STATUS_TONE[s.status] ?? "silver"}>{s.status}</Badge>
                    </div>
                  </div>
                ))}
              </div>
            </Panel>

            {revealed && (
              <Panel className="mt-4 border-cyan-500/50 p-4">
                <p className="text-xs text-cyan-300">One-time reveal — copy now, this will not be shown again:</p>
                <div className="mono mt-2 flex items-center gap-3">
                  <code className="flex-1 overflow-x-auto rounded bg-black/70 p-3 text-xs text-cyan-200">{revealed.value}</code>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      void navigator.clipboard.writeText(revealed.value);
                      setRevealed(null);
                    }}
                  >
                    Copy & dismiss
                  </Button>
                </div>
              </Panel>
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default function ExecutionsPage() {
  return (
    <SessionProvider>
      <ExecutionsInner />
    </SessionProvider>
  );
}
