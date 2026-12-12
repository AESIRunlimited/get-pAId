"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppHeader } from "@/components/app/AppHeader";
import { Badge, Button, Panel } from "@/components/ui/primitives";
import { SessionProvider, apiFetch, useSession } from "@/lib/client/session";

interface Project {
  id: string;
  name: string;
  source_type: string;
  source_ref: string | null;
  detected_frameworks: string[];
  inferred_business_model: string | null;
}

function DashboardInner() {
  const { accessToken, loading, signOut } = useSession();
  const router = useRouter();
  const [projects, setProjects] = useState<Project[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [repo, setRepo] = useState("");
  const [sourceType, setSourceType] = useState<"github_repo" | "snapshot">("github_repo");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && !accessToken) router.replace("/login");
  }, [loading, accessToken, router]);

  const load = useCallback(async () => {
    if (!accessToken) return;
    try {
      const data = await apiFetch<{ projects: Project[] }>(accessToken, "/projects");
      setProjects(data.projects);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load projects");
    }
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    if (!accessToken || !name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(accessToken, "/projects", {
        method: "POST",
        body: JSON.stringify({ name, sourceType, sourceRef: sourceType === "github_repo" ? repo || undefined : undefined }),
      });
      setName("");
      setRepo("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to create project");
    }
    setBusy(false);
  };

  return (
    <div className="min-h-screen">
      <AppHeader
        projectName={projects[0]?.name ?? null}
        livemode={false}
        actions={<Button variant="ghost" onClick={() => void signOut()} className="text-xs">Sign out</Button>}
      />
      <main className="mx-auto max-w-6xl px-6 py-10">
        <div className="flex items-end justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-white">Projects</h1>
            <p className="mt-1 text-sm text-slate-500">Import a GitHub repo or snapshot, then run the intake → audit → approvals → execution pipeline.</p>
          </div>
          <Badge tone="cyan">Free tier · 3 scans/mo</Badge>
        </div>

        <Panel className="mt-6 p-6">
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Project name"
              className="rounded-lg border border-slate-700 bg-black/60 px-3.5 py-2.5 text-sm text-slate-200 placeholder:text-slate-600 focus:border-cyan-400/70 focus:outline-none"
            />
            {sourceType === "github_repo" ? (
              <input
                value={repo}
                onChange={(e) => setRepo(e.target.value)}
                placeholder="owner/repo"
                className="mono rounded-lg border border-slate-700 bg-black/60 px-3.5 py-2.5 text-sm text-slate-200 placeholder:text-slate-600 focus:border-cyan-400/70 focus:outline-none"
              />
            ) : (
              <div className="flex items-center text-xs text-slate-500">Snapshot files can be uploaded on the audit page.</div>
            )}
            <div className="flex gap-2">
              <select
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as "github_repo" | "snapshot")}
                className="rounded-lg border border-slate-700 bg-black/60 px-3 text-sm text-slate-300 focus:outline-none"
              >
                <option value="github_repo">GitHub</option>
                <option value="snapshot">Snapshot</option>
              </select>
              <Button onClick={create} disabled={busy || !name.trim()}>Import</Button>
            </div>
          </div>
          {error && <p className="mt-3 text-xs text-rose-400">{error}</p>}
        </Panel>

        <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => (
            <Panel key={p.id} className="p-5 transition-colors hover:border-blue-600/50">
              <div className="flex items-center justify-between">
                <h3 className="font-medium text-white">{p.name}</h3>
                <Badge tone="silver">{p.source_type === "github_repo" ? "GitHub" : "Snapshot"}</Badge>
              </div>
              <p className="mono mt-1 truncate text-xs text-slate-500">{p.source_ref ?? "—"}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {(p.detected_frameworks ?? []).slice(0, 4).map((f) => (
                  <Badge key={f}>{f}</Badge>
                ))}
              </div>
              <div className="mt-4 flex gap-2 text-xs">
                <Link href={`/projects/${p.id}/intake`} className="rounded border border-slate-700 px-2.5 py-1 text-slate-300 hover:border-blue-500 hover:text-blue-300">Intake</Link>
                <Link href={`/projects/${p.id}/audit`} className="rounded border border-slate-700 px-2.5 py-1 text-slate-300 hover:border-blue-500 hover:text-blue-300">Audit</Link>
                <Link href={`/projects/${p.id}/approvals`} className="rounded border border-slate-700 px-2.5 py-1 text-slate-300 hover:border-blue-500 hover:text-blue-300">Approvals</Link>
                <Link href={`/projects/${p.id}/executions`} className="rounded border border-slate-700 px-2.5 py-1 text-slate-300 hover:border-blue-500 hover:text-blue-300">Executions</Link>
              </div>
            </Panel>
          ))}
          {projects.length === 0 && !loading && (
            <p className="text-sm text-slate-500">No projects yet — import a repo above to begin.</p>
          )}
        </div>

        <div className="mt-10 flex gap-3 text-sm">
          <Link href="/settings/billing" className="text-blue-400 hover:text-blue-300">Billing & plans →</Link>
          <Link href="/api/v1/openapi.json" className="text-slate-500 hover:text-slate-300">OpenAPI spec</Link>
        </div>
      </main>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <SessionProvider>
      <DashboardInner />
    </SessionProvider>
  );
}
