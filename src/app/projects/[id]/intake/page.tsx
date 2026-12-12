"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AppHeader } from "@/components/app/AppHeader";
import { Badge, Button, Chip, Panel, Stat } from "@/components/ui/primitives";
import { SessionProvider, apiFetch, useSession } from "@/lib/client/session";
import type { AnswerValue, FeeBreakdown, ResolvedIntake } from "@/lib/types";

interface Catalog {
  categories: { id: string; label: string; description: string }[];
  questions: {
    id: string;
    category: string;
    order: number;
    prompt: string;
    help?: string;
    type: "single" | "multi" | "text" | "number" | "boolean";
    options?: { value: string; label: string }[];
    showWhen?: { questionId: string; includes?: string; equals?: string | boolean };
    placeholder?: string;
  }[];
}

interface SessionData {
  session: { id: string; status: string; visitedCategories: string[] };
  answers: { question_id: string; value: AnswerValue }[];
  catalog: Catalog;
}

function IntakeInner() {
  const { accessToken, loading } = useSession();
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const projectId = params.id;

  const [data, setData] = useState<SessionData | null>(null);
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [category, setCategory] = useState("business_info");
  const [resolution, setResolution] = useState<ResolvedIntake | null>(null);
  const [fees, setFees] = useState<FeeBreakdown | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (!loading && !accessToken) router.replace("/login");
  }, [loading, accessToken, router]);

  useEffect(() => {
    if (!accessToken) return;
    apiFetch<SessionData>(accessToken, `/projects/${projectId}/intake/session`)
      .then((d) => {
        setData(d);
        setAnswers(Object.fromEntries(d.answers.map((a) => [a.question_id, a.value])));
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load session"));
  }, [accessToken, projectId]);

  const visible = useMemo(() => {
    if (!data) return new Set<string>();
    const set = new Set<string>();
    for (const q of data.catalog.questions) {
      if (!q.showWhen) {
        set.add(q.id);
        continue;
      }
      const dep = answers[q.showWhen.questionId];
      if (dep === undefined) continue;
      if (q.showWhen.includes !== undefined && (Array.isArray(dep) ? dep.includes(q.showWhen.includes) : dep === q.showWhen.includes)) set.add(q.id);
      else if (q.showWhen.equals !== undefined && dep === q.showWhen.equals) set.add(q.id);
    }
    return set;
  }, [data, answers]);

  const persist = useCallback(
    async (updated: Record<string, AnswerValue>, currentCategory: string) => {
      if (!accessToken) return;
      setSaveState("saving");
      try {
        const payload = Object.entries(updated).map(([questionId, value]) => ({ questionId, value }));
        const res = await apiFetch<{ resolution: ResolvedIntake; feeBreakdown: FeeBreakdown }>(accessToken, `/projects/${projectId}/intake/answers`, {
          method: "PUT",
          body: JSON.stringify({ answers: payload, currentCategory }),
        });
        setResolution(res.resolution);
        setFees(res.feeBreakdown);
        setSaveState("saved");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Autosave failed");
        setSaveState("idle");
      }
    },
    [accessToken, projectId]
  );

  const setAnswer = (questionId: string, value: AnswerValue) => {
    const updated = { ...answers, [questionId]: value };
    setAnswers(updated);
    void persist(updated, category);
  };

  const generatePlan = async () => {
    if (!accessToken) return;
    setGenerating(true);
    try {
      await apiFetch(accessToken, `/projects/${projectId}/intake/plan`, { method: "POST" });
      router.push(`/projects/${projectId}/approvals`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Plan generation failed");
      setGenerating(false);
    }
  };

  if (!data) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">{error ?? "Loading intake…"}</div>
    );
  }

  const questions = data.catalog.questions.filter((q) => q.category === category);
  const answeredCount = Object.keys(answers).length;

  return (
    <div className="min-h-screen">
      <AppHeader livemode={false} />
      <main className="mx-auto max-w-6xl px-6 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-white">Business intake</h1>
            <p className="mt-1 text-sm text-slate-500">26 questions · 11 categories · auto-saved chip selections with conditional visibility.</p>
          </div>
          <div className="flex items-center gap-3">
            <Badge tone={saveState === "saving" ? "silver" : "emerald"}>
              {saveState === "saving" ? "Saving…" : saveState === "saved" ? "Auto-saved ✓" : `${answeredCount} answered`}
            </Badge>
            <Button onClick={generatePlan} disabled={generating || answeredCount < 4}>
              {generating ? "Generating…" : "Generate Unified Plan"}
            </Button>
          </div>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-[220px_1fr_300px]">
          {/* Category nav */}
          <nav className="space-y-1">
            {data.catalog.categories.map((c, i) => (
              <button
                key={c.id}
                onClick={() => setCategory(c.id)}
                className={`w-full rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                  category === c.id ? "border-blue-600/70 bg-blue-600/10 text-blue-200" : "border-transparent text-slate-400 hover:border-slate-700 hover:text-slate-200"
                }`}
              >
                <span className="mono mr-2 text-[10px] text-slate-600">{String(i + 1).padStart(2, "0")}</span>
                {c.label}
              </button>
            ))}
          </nav>

          {/* Questions */}
          <div className="space-y-4">
            {questions.map((q) => {
              if (!visible.has(q.id)) return null;
              const value = answers[q.id];
              return (
                <Panel key={q.id} className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-white">{q.prompt}</p>
                      {q.help && <p className="mt-1 text-xs text-slate-500">{q.help}</p>}
                    </div>
                    <span className="mono text-[10px] text-slate-600">{String(q.order).padStart(2, "0")}</span>
                  </div>
                  <div className="mt-4">
                    {q.type === "single" && (
                      <div className="flex flex-wrap gap-2">
                        {q.options?.map((o) => (
                          <Chip key={o.value} label={o.label} selected={value === o.value} onClick={() => setAnswer(q.id, o.value)} />
                        ))}
                      </div>
                    )}
                    {q.type === "multi" && (
                      <div className="flex flex-wrap gap-2">
                        {q.options?.map((o) => {
                          const arr = Array.isArray(value) ? value : [];
                          return (
                            <Chip
                              key={o.value}
                              label={o.label}
                              selected={arr.includes(o.value)}
                              onClick={() => setAnswer(q.id, arr.includes(o.value) ? arr.filter((v) => v !== o.value) : [...arr, o.value])}
                            />
                          );
                        })}
                      </div>
                    )}
                    {q.type === "boolean" && (
                      <div className="flex gap-2">
                        <Chip label="Yes" selected={value === true} onClick={() => setAnswer(q.id, true)} />
                        <Chip label="No" selected={value === false} onClick={() => setAnswer(q.id, false)} />
                      </div>
                    )}
                    {(q.type === "number" || q.type === "text") && (
                      <input
                        type={q.type === "number" ? "number" : "text"}
                        value={typeof value === "string" || typeof value === "number" ? String(value) : ""}
                        onChange={(e) => setAnswer(q.id, q.type === "number" ? Number(e.target.value) : e.target.value)}
                        placeholder={q.placeholder}
                        className="mono w-48 rounded-lg border border-slate-700 bg-black/60 px-3 py-2 text-sm text-slate-200 placeholder:text-slate-600 focus:border-cyan-400/70 focus:outline-none"
                      />
                    )}
                  </div>
                </Panel>
              );
            })}
          </div>

          {/* Live telemetry sidebar */}
          <aside className="space-y-4">
            <Panel className="p-5">
              <h3 className="text-xs font-medium uppercase tracking-wider text-slate-500">Resolved capabilities</h3>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {(resolution?.features ?? []).map((f) => (
                  <Badge key={f} tone="royal">{f}</Badge>
                ))}
                {(resolution?.features ?? []).length === 0 && <span className="text-xs text-slate-600">Answer questions to resolve features…</span>}
              </div>
            </Panel>
            <Panel className="p-5">
              <h3 className="text-xs font-medium uppercase tracking-wider text-slate-500">Conflicts & warnings</h3>
              <div className="mt-3 space-y-2">
                {(resolution?.conflicts ?? []).map((c, i) => (
                  <div key={i} className={`rounded border px-3 py-2 text-xs ${c.type === "conflict" ? "border-rose-500/40 bg-rose-500/10 text-rose-300" : "border-amber-500/40 bg-amber-500/10 text-amber-300"}`}>
                    {c.type === "conflict" ? "✕" : "⚠"} {c.message}
                  </div>
                ))}
                {(resolution?.conflicts ?? []).length === 0 && <span className="text-xs text-slate-600">No conflicts detected.</span>}
              </div>
            </Panel>
            <Panel className="p-5">
              <h3 className="text-xs font-medium uppercase tracking-wider text-slate-500">Fee projection</h3>
              {fees && (
                <div className="mt-3 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <Stat label="Monthly fees" value={`$${fees.totalMonthlyFees.toFixed(2)}`} tone="cyan" />
                    <Stat label="Gross volume" value={`$${fees.monthlyGrossVolume.toFixed(0)}`} />
                  </div>
                  {fees.lines.map((l) => (
                    <div key={l.method} className="mono flex justify-between text-[11px] text-slate-400">
                      <span>{l.method}</span>
                      <span>${l.monthlyFee.toFixed(2)} · {l.effectiveRatePct}%</span>
                    </div>
                  ))}
                  {fees.flatFeeImpactWarning && <p className="rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300">⚠ {fees.flatFeeImpactWarning}</p>}
                </div>
              )}
            </Panel>
            <Panel className="p-5">
              <Link href={`/projects/${projectId}/audit`} className="text-xs text-blue-400 hover:text-blue-300">Run code audit next →</Link>
            </Panel>
          </aside>
        </div>
      </main>
    </div>
  );
}

export default function IntakePage() {
  return (
    <SessionProvider>
      <IntakeInner />
    </SessionProvider>
  );
}
