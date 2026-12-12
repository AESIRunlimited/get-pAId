import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

export function supabaseAdmin(): SupabaseClient {
  return createClient(env.supabaseUrl(), env.supabaseServiceKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function authenticateRequest(request: Request): Promise<{ userId: string; supabase: SupabaseClient }> {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) throw new Error("not authenticated: missing Authorization: Bearer <jwt> header");

  const token = match[1];
  const admin = supabaseAdmin();
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new Error("not authenticated: invalid or expired token");

  const scoped = createClient(env.supabaseUrl(), env.supabaseAnonKey(), {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return { userId: data.user.id, supabase: scoped };
}

export async function requireOwnedRow<T extends { user_id: string }>(
  supabase: SupabaseClient,
  userId: string,
  table: string,
  id: string
): Promise<T> {
  const { data, error } = await supabase.from(table).select("*").eq("id", id).single();
  if (error || !data) throw new Error(`forbidden: ${table} ${id} not found for user`);
  if (data.user_id !== userId) throw new Error(`forbidden: ${table} ${id} not owned by user`);
  return data as T;
}
