"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

interface SessionCtx {
  client: SupabaseClient | null;
  userId: string | null;
  accessToken: string | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<string | null>;
  signUp: (email: string, password: string) => Promise<string | null>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<SessionCtx>({
  client: null,
  userId: null,
  accessToken: null,
  loading: true,
  signIn: async () => null,
  signUp: async () => null,
  signOut: async () => undefined,
});

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
      setLoading(false);
      return;
    }
    const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    setClient(sb);
    sb.auth.getSession().then(({ data }) => {
      setAccessToken(data.session?.access_token ?? null);
      setUserId(data.session?.user.id ?? null);
      setLoading(false);
    });
    const { data: sub } = sb.auth.onAuthStateChange((_event, session) => {
      setAccessToken(session?.access_token ?? null);
      setUserId(session?.user.id ?? null);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const value = useMemo<SessionCtx>(
    () => ({
      client,
      userId,
      accessToken,
      loading,
      signIn: async (email, password) => {
        if (!client) return "Supabase not configured";
        const { error } = await client.auth.signInWithPassword({ email, password });
        return error?.message ?? null;
      },
      signUp: async (email, password) => {
        if (!client) return "Supabase not configured";
        const { error } = await client.auth.signUp({ email, password });
        return error?.message ?? null;
      },
      signOut: async () => {
        await client?.auth.signOut();
      },
    }),
    [client, userId, accessToken, loading]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): SessionCtx {
  return useContext(Ctx);
}

/** Bearer-authenticated fetch for /api/v1 — identical contract for the future Kotlin client. */
export async function apiFetch<T>(accessToken: string | null, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...init?.headers,
    },
  });
  const json = (await res.json()) as { ok: boolean; data?: T; error?: { message: string } };
  if (!json.ok) throw new Error(json.error?.message ?? `Request failed: ${res.status}`);
  return json.data as T;
}
