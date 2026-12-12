"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, Chip, Panel, Stat } from "@/components/ui/primitives";

const TelemetryScene = dynamic(() => import("@/components/landing/TelemetryScene"), {
  ssr: false,
  loading: () => <StaticTelemetry />,
});

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);
  return reduced;
}

function useWebglAvailable(): boolean {
  const [ok, setOk] = useState(true);
  useEffect(() => {
    try {
      const canvas = document.createElement("canvas");
      setOk(Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl")));
    } catch {
      setOk(false);
    }
  }, []);
  return ok;
}

function scrollProgressOf(ref: React.RefObject<HTMLElement>): number {
  if (!ref.current) return 0;
  const rect = ref.current.getBoundingClientRect();
  return Math.min(1, Math.max(0, -rect.top / Math.max(rect.height - window.innerHeight, 1)));
}

// ---------------------------------------------------------------------------
// 2D static telemetry fallback (reduced motion / no WebGL / Lite Mode)
// ---------------------------------------------------------------------------
function StaticTelemetry() {
  return (
    <div className="relative flex h-full w-full items-center justify-center" aria-hidden>
      <div className="relative h-72 w-72">
        <div className="absolute inset-0 rounded-full border border-slate-700/70" />
        <div className="absolute inset-6 rounded-full border border-blue-700/60" />
        <div className="absolute inset-14 rounded-full border border-slate-600/50" />
        <div className="absolute inset-0 m-auto h-24 w-24 rounded-full bg-blue-600/25 blur-md" />
        <div className="absolute inset-0 m-auto h-20 w-20 rounded-full border-2 border-blue-500 glow-royal" />
        <div className="pulse-ring absolute inset-0 m-auto h-20 w-20 rounded-full border border-cyan-400/60" />
        <div className="absolute -inset-10 rounded-full border border-dashed border-slate-800" />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sample audit preview (Beat hero + reused logic)
// ---------------------------------------------------------------------------
const SAMPLE_SCENARIOS = [
  { label: "webhook.php (no signature check)", critical: 2 },
  { label: "checkout.ts (no idempotency keys)", critical: 1 },
  { label: "billing/session.ts (portal + entitlements OK)", critical: 0 },
];

function AuditPreview() {
  const [value, setValue] = useState("");
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<typeof SAMPLE_SCENARIOS | null>(null);

  const run = () => {
    setRunning(true);
    setResults(null);
    setTimeout(() => {
      setResults(SAMPLE_SCENARIOS);
      setRunning(false);
    }, 900);
  };

  return (
    <div className="w-full max-w-xl">
      <div className="flex gap-2">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && run()}
          placeholder="owner/repo — instant sample audit"
          className="mono w-full rounded-lg border border-slate-700 bg-black/60 px-4 py-2.5 text-sm text-slate-200 placeholder:text-slate-600 focus:border-cyan-400/70 focus:outline-none"
        />
        <Button onClick={run} disabled={running}>
          {running ? "Scanning…" : "Scan"}
        </Button>
      </div>
      <div className="mt-3 space-y-1.5">
        {running && <div className="sweep relative h-1 w-full overflow-hidden rounded bg-slate-800" />}
        {results?.map((r) => (
          <div key={r.label} className="mono flex items-center justify-between rounded border border-slate-800 bg-black/40 px-3 py-1.5 text-xs text-slate-400">
            <span>{r.label}</span>
            {r.critical > 0 ? <Badge tone="crimson">{r.critical} critical</Badge> : <Badge tone="emerald">verified</Badge>}
          </div>
        ))}
        {results && (
          <p className="pt-1 text-[11px] text-slate-500">
            Deterministic AST + pattern scan. <Link href="/dashboard" className="text-cyan-300 hover:underline">Run it on your real repo — free →</Link>
          </p>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Beat 1: intake chips → capabilities → fee projection
// ---------------------------------------------------------------------------
const BEAT1_CHIPS = [
  { value: "subscriptions", label: "Subscriptions", minutes: 20 },
  { value: "ach", label: "ACH Debit", minutes: 5 },
  { value: "crypto", label: "Crypto", minutes: 5 },
  { value: "sepa", label: "SEPA", minutes: 5 },
  { value: "portal", label: "Customer Portal", minutes: 25 },
  { value: "entitlements", label: "Entitlements", minutes: 35 },
];

function Beat1() {
  const [selected, setSelected] = useState<string[]>(["subscriptions"]);
  const conflicts = useMemo(() => {
    const c: string[] = [];
    if (selected.includes("crypto") && selected.includes("ach")) c.push("Crypto vs ACH: different settlement rails");
    if (selected.includes("sepa") && !selected.includes("portal")) c.push("SEPA usually needs region check (EU)");
    return c;
  }, [selected]);
  const minutes = BEAT1_CHIPS.filter((c) => selected.includes(c.value)).reduce((s, c) => s + c.minutes, 0) || 0;
  const fee = selected.length * 12 + 4;

  return (
    <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
      <Panel className="p-6">
        <p className="mb-4 text-sm text-slate-400">Multi-select your billing capabilities — exactly like the 26-question intake:</p>
        <div className="flex flex-wrap gap-2">
          {BEAT1_CHIPS.map((c) => (
            <Chip
              key={c.value}
              label={c.label}
              selected={selected.includes(c.value)}
              onClick={() => setSelected((s) => (s.includes(c.value) ? s.filter((v) => v !== c.value) : [...s, c.value]))}
            />
          ))}
        </div>
        {conflicts.length > 0 && (
          <div className="mt-4 space-y-2">
            {conflicts.map((c) => (
              <div key={c} className="rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">⚠ {c}</div>
            ))}
          </div>
        )}
      </Panel>
      <Panel className="p-6">
        <div className="grid grid-cols-2 gap-4">
          <Stat label="Setup minutes" value={`${minutes}m`} />
          <Stat label="Projected Stripe fees" value={`$${fee}/mo`} tone="cyan" />
          <Stat label="Capabilities" value={selected.length} />
          <Stat label="Conflicts" value={conflicts.length} tone={conflicts.length ? "cyan" : "silver"} />
        </div>
        <p className="mt-5 text-xs leading-relaxed text-slate-500">
          Dependency resolution, conflict detection and itemized US fee estimation run on deterministic rules — no model calls in the loop.
        </p>
        <Link href="/dashboard" className="mt-4 inline-block text-sm text-blue-400 hover:text-blue-300">Try the full 26-question intake →</Link>
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Beat 2: before/after diff
// ---------------------------------------------------------------------------
const BEFORE = [
  "const event = JSON.parse(await request.text());",
  "handle(event); // no signature check, no dedup",
  "await stripe.products.create({ name });",
];
const AFTER = [
  "const event = stripe.webhooks.constructEvent(",
  "  raw, sig, whsec);",
  "if (await alreadyProcessed(event.id)) return 200;",
  "await stripe.products.create({ name }, { idempotencyKey });",
];

function DiffBlock({ title, lines, tone }: { title: string; lines: string[]; tone: "bad" | "good" }) {
  return (
    <Panel className="overflow-hidden p-0" active={tone === "good"}>
      <div className={`flex items-center justify-between border-b px-4 py-2.5 text-xs ${tone === "bad" ? "border-rose-500/30 bg-rose-500/5 text-rose-300" : "border-emerald-500/30 bg-emerald-500/5 text-emerald-300"}`}>
        <span>{title}</span>
        <Badge tone={tone === "bad" ? "crimson" : "emerald"}>{tone === "bad" ? "vulnerable" : "hardened"}</Badge>
      </div>
      <pre className="mono overflow-x-auto p-4 text-[12px] leading-6">
        {lines.map((l, i) => (
          <div key={i} className={tone === "bad" ? "text-rose-300/80" : "text-emerald-300/90"}>
            <span className="mr-3 select-none text-slate-600">{tone === "bad" ? "-" : "+"}</span>
            {l}
          </div>
        ))}
      </pre>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Beat 3: provisioning timeline
// ---------------------------------------------------------------------------
const TIMELINE = [
  { id: "prod_3xK…", label: "Product created", kind: "prod" },
  { id: "price_9dQ…", label: "Price attached (recurring)", kind: "price" },
  { id: "bpc_1aB…", label: "Billing Portal configured", kind: "portal" },
  { id: "we_7fT…", label: "Webhook endpoint + one-time whsec_", kind: "webhook" },
  { id: "feat_…", label: "Entitlements features", kind: "feature" },
  { id: "PR #42", label: "GitHub PR opened / .patch bundle", kind: "pr" },
];

function Beat3() {
  const [step, setStep] = useState(1);
  useEffect(() => {
    const t = setInterval(() => setStep((s) => (s >= TIMELINE.length ? 1 : s + 1)), 1100);
    return () => clearInterval(t);
  }, []);

  return (
    <Panel className="p-6">
      <ol className="space-y-2.5">
        {TIMELINE.map((t, i) => {
          const active = i < step;
          const isCurrent = i === step - 1;
          return (
            <li key={t.id} className={`flex items-center gap-3 rounded-lg border px-3.5 py-2.5 transition-all duration-300 ${active ? "border-blue-600/60 bg-blue-600/5" : "border-slate-800 bg-transparent opacity-50"}`}>
              <span className={`mono flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[10px] ${active ? "border-cyan-400/60 text-cyan-300" : "border-slate-700 text-slate-500"}`}>
                {i + 1}
              </span>
              <span className="flex-1 text-sm text-slate-200">{t.label}</span>
              <span className="mono text-xs text-cyan-300/90">{t.id}</span>
              {isCurrent && <span className="h-2 w-2 rounded-full bg-cyan-400 glow-cyan pulse-ring" />}
            </li>
          );
        })}
      </ol>
      <p className="mt-4 text-xs text-slate-500">
        Every step runs with a deterministic idempotency key, behind explicit per-item approval, mode-isolated to Test by default.
      </p>
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Pricing
// ---------------------------------------------------------------------------
const TIERS = [
  { name: "Free", monthly: 0, annual: 0, tagline: "Test-Mode scans to prove the pipeline", features: ["3 scans / month", "1 project", "1 execution / month", "Test Mode only", ".patch bundle download"] },
  { name: "Pro", monthly: 29, annual: 290, tagline: "Full intake, live executions and PRs", features: ["50 scans / month", "10 projects", "25 executions / month", "Live Mode w/ approvals", "GitHub PR automation", "Conflict + fee telemetry"], featured: true },
  { name: "Studio", monthly: 99, annual: 990, tagline: "Agencies running client Stripe estates", features: ["500 scans / month", "100 projects", "250 executions / month", "Multi-account Connect", "Priority queue", "Audit log exports"] },
];

function Pricing() {
  const [annual, setAnnual] = useState(false);
  return (
    <div>
      <div className="mb-6 flex items-center justify-center gap-3 text-sm">
        <button onClick={() => setAnnual(false)} className={!annual ? "text-white" : "text-slate-500"}>Monthly</button>
        <button
          onClick={() => setAnnual((a) => !a)}
          aria-label="Toggle annual billing"
          className={`relative h-6 w-11 rounded-full border transition-colors ${annual ? "border-blue-500 bg-blue-600/30" : "border-slate-700 bg-slate-800"}`}
        >
          <span className={`absolute top-0.5 h-4.5 w-4.5 h-[18px] w-[18px] rounded-full transition-all ${annual ? "left-[22px] bg-cyan-400" : "left-0.5 bg-slate-400"}`} />
        </button>
        <button onClick={() => setAnnual(true)} className={annual ? "text-white" : "text-slate-500"}>
          Annual <span className="text-cyan-300">−17%</span>
        </button>
      </div>
      <div className="grid gap-5 md:grid-cols-3">
        {TIERS.map((t) => (
          <Panel key={t.name} className={`flex flex-col p-6 ${t.featured ? "panel-active" : ""}`}>
            {t.featured && <Badge tone="royal" className="mb-3 self-start">Most popular</Badge>}
            <h3 className="text-xl font-semibold text-white">{t.name}</h3>
            <p className="mt-1 text-xs text-slate-500">{t.tagline}</p>
            <div className="mono mt-4 text-3xl font-semibold text-white">
              ${annual ? t.annual : t.monthly}
              <span className="text-sm text-slate-500">/{annual ? "yr" : "mo"}</span>
            </div>
            <ul className="mt-5 flex-1 space-y-2 text-sm text-slate-300">
              {t.features.map((f) => (
                <li key={f} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-cyan-400" />
                  {f}
                </li>
              ))}
            </ul>
            <Link href="/settings/billing" className={`mt-6 rounded-lg px-4 py-2 text-center text-sm font-medium transition-colors ${t.featured ? "bg-blue-600 text-white hover:bg-blue-500" : "border border-slate-700 text-slate-200 hover:bg-white/5"}`}>
              {t.monthly === 0 ? "Start free" : `Choose ${t.name}`}
            </Link>
          </Panel>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Landing page orchestration
// ---------------------------------------------------------------------------
export default function LandingPage() {
  const heroRef = useRef<HTMLElement>(null);
  const [progress, setProgress] = useState(0);
  const [lite, setLite] = useState(false);
  const reduced = usePrefersReducedMotion();
  const webgl = useWebglAvailable();
  const scene3d = !lite && !reduced && webgl;

  useEffect(() => {
    const onScroll = () => setProgress(scrollProgressOf(heroRef));
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <main ref={heroRef} className="relative">
      {/* Lite mode toggle */}
      <button
        onClick={() => setLite((l) => !l)}
        className="fixed bottom-4 right-4 z-50 rounded-full border border-slate-700 bg-black/70 px-3 py-1.5 text-[11px] text-slate-400 backdrop-blur hover:text-white"
      >
        {lite ? "✦ Enable 3D" : "◍ Lite Mode"}
      </button>

      {/* ---------------- Hero ---------------- */}
      <section className="relative flex min-h-screen items-center overflow-hidden">
        <div className="grid-fade absolute inset-0" />
        <div className="absolute right-0 top-0 h-full w-1/2 opacity-90 lg:opacity-100">
          {scene3d ? <TelemetryScene scrollProgress={progress} /> : <StaticTelemetry />}
        </div>

        <div className="relative z-10 mx-auto w-full max-w-6xl px-6 py-24">
          <div className="max-w-2xl">
            <div className="mb-5 flex items-center gap-2">
              <Badge tone="royal">GET pAId</Badge>
              <Badge tone="cyan">TEST MODE FIRST</Badge>
              <Badge tone="silver">STRIPE COPILOT</Badge>
            </div>
            <h1 className="text-5xl font-semibold leading-[1.05] tracking-tight text-white sm:text-6xl">
              Stripe setup that
              <span className="bg-gradient-to-r from-blue-400 via-cyan-300 to-white bg-clip-text text-transparent"> gets pAId</span>, precisely.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-400">
              Answer 26 guided questions, scan your codebase for payment gaps, then provision Products, Prices, Portal and Webhooks — idempotently, behind explicit approvals, in Test Mode first.
            </p>

            <div className="mt-7 flex flex-wrap gap-3">
              <Link href="/dashboard">
                <Button className="px-6 py-3 text-base">Start Free Test Scan</Button>
              </Link>
              <Link href="#intake-beat">
                <Button variant="secondary" className="px-6 py-3 text-base">Explore 26-Q Intake</Button>
              </Link>
            </div>

            <div className="mt-8">
              <AuditPreview />
            </div>

            <p className="mt-6 text-xs text-slate-500">
              <span className="text-cyan-300">TEST MODE</span> is the default for every action. <span className="text-rose-400">LIVE MODE</span> requires explicit confirmation. Tokens are AES-256-GCM encrypted; webhook secrets are one-time reveal.
            </p>
          </div>
        </div>

        <div className="absolute bottom-8 left-1/2 -translate-x-1/2 text-slate-600">
          <div className="flex flex-col items-center gap-1 text-[10px] uppercase tracking-widest">
            Scroll
            <span className="h-8 w-px bg-gradient-to-b from-slate-600 to-transparent" />
          </div>
        </div>
      </section>

      {/* ---------------- Beat 1 ---------------- */}
      <section id="intake-beat" className="relative mx-auto max-w-6xl px-6 py-24">
        <BeatHeader index="01" title="26-question guided intake" subtitle="Business answers map to Stripe capabilities, catch conflicts early, and project monthly fees before you write a line." />
        <Beat1 />
      </section>

      {/* ---------------- Beat 2 ---------------- */}
      <section className="relative mx-auto max-w-6xl px-6 py-24">
        <BeatHeader index="02" title="Deterministic code audit" subtitle="AST + pattern scan flags missing constructEvent checks, idempotency keys, and Portal/Entitlements flows — then synthesizes the fix as a diff or PR." />
        <div className="grid gap-5 lg:grid-cols-2">
          <DiffBlock title="webhooks/stripe.ts — before" lines={BEFORE} tone="bad" />
          <DiffBlock title="webhooks/stripe.ts — after" lines={AFTER} tone="good" />
        </div>
      </section>

      {/* ---------------- Beat 3 ---------------- */}
      <section className="relative mx-auto max-w-6xl px-6 py-24">
        <BeatHeader index="03" title="OAuth provisioning, live over SSE" subtitle="Connect your account, approve each step, watch resources land in real time — with one-time secret reveal and automated PR output." />
        <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
          <Beat3 />
          <Panel className="flex flex-col justify-between p-6">
            <div className="mono space-y-2 text-xs">
              <div className="flex justify-between text-slate-400"><span>state</span><span className="text-cyan-300">HMAC-signed · 15m TTL</span></div>
              <div className="flex justify-between text-slate-400"><span>tokens</span><span className="text-cyan-300">AES-256-GCM vault</span></div>
              <div className="flex justify-between text-slate-400"><span>idempotency</span><span className="text-cyan-300">deterministic per step</span></div>
              <div className="flex justify-between text-slate-400"><span>stream</span><span className="text-cyan-300">SSE · bearer JWT</span></div>
              <div className="flex justify-between text-slate-400"><span>output</span><span className="text-cyan-300">GitHub PR · .patch</span></div>
            </div>
            <Link href="/dashboard" className="mt-8">
              <Button className="w-full">Connect a Stripe account</Button>
            </Link>
          </Panel>
        </div>
      </section>

      {/* ---------------- Pricing ---------------- */}
      <section className="relative mx-auto max-w-6xl px-6 py-24">
        <BeatHeader index="04" title="Simple pricing" subtitle="Start free in Test Mode. Upgrade when you want live provisioning, PR automation and team-scale quotas." />
        <Pricing />
      </section>

      {/* ---------------- Final band ---------------- */}
      <section className="relative overflow-hidden px-6 py-24">
        <div className="absolute inset-0 bg-gradient-to-r from-blue-700/20 via-cyan-500/10 to-transparent" />
        <div className="relative mx-auto max-w-4xl rounded-2xl border border-blue-500/40 bg-black/60 p-12 text-center backdrop-blur glow-royal">
          <h2 className="text-3xl font-semibold text-white sm:text-4xl">Ship billing that gets pAId.</h2>
          <p className="mx-auto mt-3 max-w-lg text-sm text-slate-400">Import a repo or snapshot, answer 26 questions, and generate your unified plan in minutes.</p>
          <div className="mt-8 flex justify-center gap-3">
            <Link href="/dashboard"><Button className="px-8 py-3 text-base">Open Dashboard</Button></Link>
            <Link href="/dashboard"><Button variant="secondary" className="px-8 py-3 text-base">Start 26-Q Intake</Button></Link>
          </div>
        </div>
        <footer className="relative mx-auto mt-16 max-w-6xl text-center text-[11px] text-slate-600">
          GET pAId — API-first control plane · Bearer JWT · OpenAPI 3.1 at <a href="/api/v1/openapi.json" className="mono text-slate-400 hover:text-cyan-300">/api/v1/openapi.json</a>
        </footer>
      </section>
    </main>
  );
}

function BeatHeader({ index, title, subtitle }: { index: string; title: string; subtitle: string }) {
  return (
    <div className="mb-8 max-w-2xl">
      <div className="mono mb-2 flex items-center gap-3 text-xs text-slate-500">
        <span className="flex h-6 w-6 items-center justify-center rounded-full border border-slate-700">{index}</span>
        <span className="h-px w-10 bg-slate-700" />
        NARRATIVE BEAT
      </div>
      <h2 className="text-3xl font-semibold text-white">{title}</h2>
      <p className="mt-2 text-sm leading-relaxed text-slate-400">{subtitle}</p>
    </div>
  );
}
