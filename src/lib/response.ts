import { NextResponse } from "next/server";
import type { ApiEnvelope } from "@/lib/types";

export function ok<T>(data: T, init?: ResponseInit): NextResponse<ApiEnvelope<T>> {
  return NextResponse.json({ ok: true, data }, init);
}

export function fail(
  code: string,
  message: string,
  status = 400,
  details?: unknown
): NextResponse<ApiEnvelope<never>> {
  return NextResponse.json({ ok: false, error: { code, message, details } }, { status });
}

export function failFrom(err: unknown): NextResponse<ApiEnvelope<never>> {
  const message = err instanceof Error ? err.message : "Unexpected error";
  const status = message.includes("not authenticated") ? 401 : message.includes("forbidden") ? 403 : 500;
  return fail("internal_error", message, status);
}
