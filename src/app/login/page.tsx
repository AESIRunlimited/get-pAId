"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Panel } from "@/components/ui/primitives";
import { SessionProvider, useSession } from "@/lib/client/session";

function LoginInner() {
  const { signIn, signUp, accessToken, loading } = useSession();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"in" | "up">("in");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && accessToken) router.replace("/dashboard");
  }, [loading, accessToken, router]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    const err = mode === "in" ? await signIn(email, password) : await signUp(email, password);
    if (err) setError(err);
    else if (mode === "in") router.replace("/dashboard");
    setBusy(false);
  };

  const configured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);

  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <Panel className="w-full max-w-sm p-8">
        <div className="mono mb-1 text-sm font-semibold text-white">GET <span className="text-blue-400">pAId</span></div>
        <h1 className="text-xl font-semibold text-white">{mode === "in" ? "Sign in" : "Create account"}</h1>
        <p className="mt-1 text-xs text-slate-500">Bearer JWT session for the API-first control plane.</p>
        {!configured && (
          <p className="mt-4 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
            Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.
          </p>
        )}
        <div className="mt-6 space-y-3">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
            className="w-full rounded-lg border border-slate-700 bg-black/60 px-3.5 py-2.5 text-sm text-slate-200 placeholder:text-slate-600 focus:border-cyan-400/70 focus:outline-none"
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            placeholder="Password"
            className="w-full rounded-lg border border-slate-700 bg-black/60 px-3.5 py-2.5 text-sm text-slate-200 placeholder:text-slate-600 focus:border-cyan-400/70 focus:outline-none"
          />
          {error && <p className="text-xs text-rose-400">{error}</p>}
          <Button onClick={submit} disabled={busy || !configured} className="w-full">
            {busy ? "Working…" : mode === "in" ? "Sign in" : "Sign up"}
          </Button>
          <button onClick={() => setMode(mode === "in" ? "up" : "in")} className="w-full text-center text-xs text-slate-500 hover:text-slate-300">
            {mode === "in" ? "No account? Sign up" : "Have an account? Sign in"}
          </button>
        </div>
        <p className="mt-6 text-center text-[11px] text-slate-600">
          <Link href="/" className="hover:text-slate-400">← Back to landing</Link>
        </p>
      </Panel>
    </main>
  );
}

export default function LoginPage() {
  return (
    <SessionProvider>
      <LoginInner />
    </SessionProvider>
  );
}
