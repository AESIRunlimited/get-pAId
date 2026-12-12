import { authenticateRequest } from "@/lib/auth";
import { ok, failFrom } from "@/lib/response";
import { runExecution } from "@/lib/execution/engine";

export async function POST(request: Request, { params }: { params: { batchId: string } }) {
  try {
    const { userId, supabase } = await authenticateRequest(request);
    const batch = await supabase.from("execution_batches").select("user_id, status").eq("id", params.batchId).single();
    if (batch.error || !batch.data || batch.data.user_id !== userId) throw new Error("forbidden");
    if (batch.data.status !== "failed") throw new Error("Only failed batches can be retried");

    await supabase.from("execution_batches").update({ status: "queued" }).eq("id", params.batchId);
    void runExecution(params.batchId).catch(async (err) => {
      await supabase.from("execution_batches").update({ status: "failed", finished_at: new Date().toISOString() }).eq("id", params.batchId);
      await supabase.from("audit_logs").insert({ user_id: userId, action: "execution.retry_error", metadata: { batchId: params.batchId, error: String(err) } });
    });

    return ok({ retried: true });
  } catch (err) {
    return failFrom(err);
  }
}
