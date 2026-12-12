import { authenticateRequest } from "@/lib/auth";
import { failFrom } from "@/lib/response";
import type { ExecutionBatchDTO, ExecutionStepLogDTO } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * SSE stream of execution step logs, cursor-polled from the database so it
 * works identically on serverless (Vercel/Cloudflare) and long-lived hosts.
 */
export async function GET(request: Request, { params }: { params: { batchId: string } }) {
  try {
    // EventSource cannot set headers; accept the bearer JWT via access_token query.
    const url = new URL(request.url);
    const queryToken = url.searchParams.get("access_token");
    const authedRequest = queryToken && !request.headers.get("authorization")
      ? new Request(request.url, { headers: { ...Object.fromEntries(request.headers), Authorization: `Bearer ${queryToken}` }, signal: request.signal })
      : request;
    const { userId, supabase } = await authenticateRequest(authedRequest);
    const batch = await supabase.from("execution_batches").select("user_id, status").eq("id", params.batchId).single();
    if (batch.error || !batch.data || batch.data.user_id !== userId) throw new Error("forbidden");

    const encoder = new TextEncoder();
    let cursor = new Date(0).toISOString();
    let closed = false;
    request.signal.addEventListener("abort", () => (closed = true));

    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: string, data: unknown) => {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        };

        send("open", { batchId: params.batchId });

        while (!closed) {
          const { data: logs } = await supabase
            .from("execution_step_logs")
            .select("*")
            .eq("batch_id", params.batchId)
            .gt("created_at", cursor)
            .order("created_at");
          for (const log of logs ?? []) {
            cursor = log.created_at;
            send("step", {
              id: log.id,
              seq: log.seq,
              stepKind: log.step_kind,
              title: log.title,
              status: log.status,
              attempt: log.attempt,
              idempotencyKey: log.idempotency_key,
              provisionedResourceIds: log.provisioned_resource_ids ?? [],
              hasRevealableSecret: Boolean(log.secret_reveal_token),
              error: log.error,
              detail: log.detail ?? {},
              createdAt: log.created_at,
              finishedAt: log.finished_at,
            } satisfies ExecutionStepLogDTO);
          }

          const { data: b } = await supabase.from("execution_batches").select("status, completed_steps, failed_steps, total_steps").eq("id", params.batchId).single();
          send("progress", {
            status: b?.status,
            completedSteps: b?.completed_steps ?? 0,
            failedSteps: b?.failed_steps ?? 0,
            totalSteps: b?.total_steps ?? 0,
          } satisfies Pick<ExecutionBatchDTO, "status" | "completedSteps" | "failedSteps" | "totalSteps">);

          if (b && ["completed", "failed", "cancelled"].includes(b.status)) {
            send("done", { status: b.status });
            break;
          }
          await new Promise((r) => setTimeout(r, 1000));
        }
        controller.close();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    return failFrom(err);
  }
}
